// Aile güvenliği (the owners' family spec §31; Aile Faz 6): a scan every hour flags what looks like points made the
// wrong way, and staff decide in the panel's Şüpheli tab. Proportional, as the spec asks: a flag takes nothing away;
// staff look at it (incele), pause the person's points in that family while they look (beklet; the person can write
// an appeal), take back their recent points (geri al) or close it (temizle). Every decision has a reason and goes to
// the audit log.
//
// What is flagged (thresholds in Canlı ayarlar › Aile güvenliği):
//   shared_device  members of one family who used the same phone in the last 30 days (several accounts, one hand);
//   join_hop       someone who joined families again and again in 7 days (moving for rewards or to pad a family);
//   gift_ring      two members who sent each other large gifts back and forth in 7 days (gifts arranged to make points);
//   reward_hop     someone who took task rewards in several families in 30 days.
//
//   GET  /api/admin/families/suspicions?status=&kind=   → { suspicions, counts }   (admin, panel)
//   POST /api/admin/families/suspicions/decide { id, action: hold|release|clear|reverse, reason, days? } → { ok }
//   POST /api/admin/families/suspicions/scan     → { found, counts }   (admin: scan now, not at the hour)
//   POST /api/family/appeal { text }                     → { ok }    (someone whose points are held)
import { HttpError, auth, clientIp, db, int, limit, publicText, readJson, tx } from './core.mjs';
import { familyRulesOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { panelDetail } from './panel.mjs';

export const KIND_NAME = { shared_device: 'Aynı cihazdan birden çok üye', join_hop: 'Sık aile değiştirme', gift_ring: 'Karşılıklı büyük hediye', reward_hop: 'Birçok ailede görev ödülü' };
const guard = () => familyRulesOf(live()).guard;

let scannedAt = 0;
/** The hour's scan (from the minute's count, family-admin.mjs): new flags, and open ones kept up to date. */
/** Days a decision (cleared, points taken back) stands before the same finding opens the flag again. */
export const REOPEN_DAYS = 30;
export async function guardScan({ force = false } = {}) {
  const g = guard();
  if (!g.on) return { found: 0, fresh: 0, off: true };
  if (!force && Date.now() - scannedAt < g.everyMin * 60_000) return { found: 0, fresh: 0 };
  scannedAt = Date.now();
  // Seen again: an open or held flag gets the new detail; a closed one (cleared, or points taken back) opens again
  // once its decision is REOPEN_DAYS old (a shared home phone isn't asked about every hour, a repeat is seen).
  const upsert = `ON CONFLICT (kind, user_id, family_id) DO UPDATE SET detail = EXCLUDED.detail, last_at = now(),
         status = CASE WHEN family_suspicions.status IN ('cleared', 'reversed') THEN 'open' ELSE family_suspicions.status END,
         first_at = CASE WHEN family_suspicions.status IN ('cleared', 'reversed') THEN now() ELSE family_suspicions.first_at END,
         decided_by = CASE WHEN family_suspicions.status IN ('cleared', 'reversed') THEN NULL ELSE family_suspicions.decided_by END,
         decided_at = CASE WHEN family_suspicions.status IN ('cleared', 'reversed') THEN NULL ELSE family_suspicions.decided_at END,
         reason = CASE WHEN family_suspicions.status IN ('cleared', 'reversed') THEN NULL ELSE family_suspicions.reason END,
         appeal = CASE WHEN family_suspicions.status IN ('cleared', 'reversed') THEN NULL ELSE family_suspicions.appeal END
       WHERE family_suspicions.status IN ('open', 'held') OR family_suspicions.decided_at < now() - interval '${REOPEN_DAYS} days'
       RETURNING first_at = now() AS fresh`;
  // found: flags seen this time; fresh: new ones (or opened again).
  let found = 0;
  let fresh = 0;
  const run = async (sql, args) => {
    const r = await db.query(sql, args);
    found += r.rowCount;
    fresh += r.rows.filter((x) => x.fresh).length;
  };
  await run(
      `INSERT INTO family_suspicions (family_id, user_id, kind, detail)
       SELECT DISTINCT ON (fm.family_id, fm.user_id) fm.family_id, fm.user_id, 'shared_device', jsonb_build_object('accounts', x.n)
         FROM family_members fm JOIN device_accounts da ON da.user_id = fm.user_id AND da.last_seen_at > now() - interval '30 days'
         JOIN (SELECT d2.device_id, m2.family_id, count(DISTINCT m2.user_id)::int AS n FROM device_accounts d2 JOIN family_members m2 ON m2.user_id = d2.user_id
                WHERE d2.last_seen_at > now() - interval '30 days' GROUP BY 1, 2 HAVING count(DISTINCT m2.user_id) >= $1) x ON x.device_id = da.device_id AND x.family_id = fm.family_id
        ORDER BY fm.family_id, fm.user_id, x.n DESC
       ${upsert}`,
      [g.deviceAccounts],
  );
  await run(
      `INSERT INTO family_suspicions (family_id, user_id, kind, detail)
       SELECT fm.family_id, fm.user_id, 'join_hop', jsonb_build_object('joins', j.n) FROM family_members fm
         JOIN (SELECT target, count(*)::int AS n FROM family_log WHERE kind = 'joined' AND target IS NOT NULL AND created_at > now() - interval '7 days' GROUP BY 1 HAVING count(*) >= $1) j ON j.target = fm.user_id
       ${upsert}`,
      [g.hops],
  );
  await run(
      `WITH g AS (SELECT sender, recipient, sum(total)::bigint AS t FROM gift_events WHERE created_at > now() - interval '7 days' AND sender <> recipient GROUP BY 1, 2),
            ring AS (SELECT a.sender AS u, a.recipient AS v, a.t AS sent, b.t AS got FROM g a JOIN g b ON b.sender = a.recipient AND b.recipient = a.sender WHERE a.t >= $1 AND b.t >= $1)
       INSERT INTO family_suspicions (family_id, user_id, kind, detail)
       SELECT DISTINCT ON (fm.family_id, r.u) fm.family_id, r.u, 'gift_ring', jsonb_build_object('with', (SELECT public_no::text FROM users WHERE id = r.v), 'sent', r.sent, 'received', r.got)
         FROM ring r JOIN family_members fm ON fm.user_id = r.u JOIN family_members fv ON fv.user_id = r.v AND fv.family_id = fm.family_id
        ORDER BY fm.family_id, r.u, r.sent DESC
       ${upsert}`,
      [g.ringCoins],
  );
  await run(
      `INSERT INTO family_suspicions (family_id, user_id, kind, detail)
       SELECT fm.family_id, fm.user_id, 'reward_hop', jsonb_build_object('families', x.n) FROM family_members fm
         JOIN (SELECT user_id, count(DISTINCT family_id)::int AS n FROM family_task_claims WHERE user_id IS NOT NULL AND claimed_at > now() - interval '30 days' GROUP BY 1 HAVING count(DISTINCT family_id) >= $1) x ON x.user_id = fm.user_id
       ${upsert}`,
      [g.rewardFamilies],
  );
  return { found, fresh };
}

/** Whether `uid`'s points in family `fid` are held while staff look (family-score.mjs award skips them). */
export async function isHeld(q, uid, fid) {
  return (await q.query("SELECT 1 FROM family_suspicions WHERE user_id = $1 AND family_id = $2 AND status = 'held' LIMIT 1", [uid, fid])).rowCount > 0;
}

/** Open and held flags, for the panel's overview and the alerts. */
export async function suspicionCounts(q = db) {
  const r = (await q.query("SELECT count(*) FILTER (WHERE status = 'open')::int AS open, count(*) FILTER (WHERE status = 'held')::int AS held FROM family_suspicions")).rows[0];
  return { open: r.open, held: r.held };
}

const audit = (c, a, action, target, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [a.id, action, target, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const ACTIONS = { hold: 'held', release: 'open', clear: 'cleared', reverse: 'reversed' };

// Monday of this week, Turkey's time (as family-score.mjs counts a member's week).
const WEEK_DAY = `(date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul'))::date`;

/**
 * The points `uid` earned in family `fid` while held, into the totals now (staff let them go or closed the flag). `c`
 * is in a transaction holding the family row. Returns how many events came in.
 */
export async function releaseHeld(c, uid, fid) {
  const s = (
    await c.query(
      `WITH e AS (UPDATE family_score_events SET held_at = NULL WHERE user_id = $1 AND family_id = $2 AND held_at IS NOT NULL AND reversed_at IS NULL RETURNING akp, axp, abp, day)
       SELECT count(*)::int AS n, COALESCE(sum(akp), 0)::int AS akp, COALESCE(sum(axp), 0)::int AS axp, COALESCE(sum(abp), 0)::int AS abp,
              COALESCE(sum(akp) FILTER (WHERE day >= ${WEEK_DAY}), 0)::int AS week FROM e`,
      [uid, fid],
    )
  ).rows[0];
  if (!s.n) return 0;
  await c.query('UPDATE families SET xp = xp + $2, abp = abp + $3 WHERE id = $1', [fid, s.axp, s.abp]);
  await c.query(
    `UPDATE family_members SET akp = akp + $3, akp_week = CASE WHEN akp_week_of = ${WEEK_DAY} THEN akp_week + $4 ELSE $4 END, akp_week_of = ${WEEK_DAY}
      WHERE user_id = $1 AND family_id = $2`,
    [uid, fid, s.akp, s.week],
  );
  return s.n;
}

export const familyGuardRoutes = {
  async 'GET /api/admin/families/suspicions'(req, url) {
    await admin(req);
    const status = url.searchParams.get('status');
    const kind = url.searchParams.get('kind');
    const r = await db.query(
      `SELECT s.*, f.name AS family_name, f.tag AS family_tag, u.name, u.public_no, d.name AS by_name, d.public_no AS by_no FROM family_suspicions s
         JOIN families f ON f.id = s.family_id JOIN users u ON u.id = s.user_id LEFT JOIN users d ON d.id = s.decided_by
        WHERE ($1::text IS NULL OR s.status = $1) AND ($2::text IS NULL OR s.kind = $2)
        ORDER BY (s.status = 'held' AND s.appeal IS NOT NULL) DESC, s.last_at DESC LIMIT 201`,
      [Object.values(ACTIONS).includes(status) ? status : null, Object.hasOwn(KIND_NAME, kind ?? '') ? kind : null],
    );
    const no = (v) => (v === null || v === undefined ? null : String(v));
    return {
      suspicions: r.rows.slice(0, 200).map((x) => ({
        id: String(x.id),
        family: { id: String(x.family_id), name: x.family_name, tag: x.family_tag || null },
        person: { name: x.name, no: no(x.public_no) },
        kind: x.kind,
        kindName: KIND_NAME[x.kind],
        detail: x.detail,
        firstAt: x.first_at,
        lastAt: x.last_at,
        status: x.status,
        reason: x.reason,
        decided: x.decided_at ? { at: x.decided_at, by: x.by_name ? { name: x.by_name, no: no(x.by_no) } : null } : null,
        appeal: x.appeal ? { text: x.appeal, at: x.appeal_at } : null,
      })),
      // More than the 200 shown (filter by status or kind to see the rest).
      more: r.rowCount > 200,
      counts: await suspicionCounts(),
      kinds: KIND_NAME,
    };
  },

  /** A decision on a flag: hold the person's points in that family, let them go, take back recent points, or close it. */
  async 'POST /api/admin/families/suspicions/decide'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(Number(b.id), 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz kayıt');
    if (!Object.hasOwn(ACTIONS, b.action)) throw new HttpError(400, 'Karar: beklet, serbest bırak, temizle ya da puanları geri al');
    const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (reason.length < 3 || reason.length > 300) throw new HttpError(400, 'Gerekçe 3–300 harf olmalı');
    const days = b.action === 'reverse' ? (int(Number(b.days ?? 7), 1, 30) ?? null) : null;
    if (b.action === 'reverse' && !days) throw new HttpError(400, 'Geri alınacak gün sayısı 1–30 olmalı');
    let reversed = 0;
    let released = 0;
    await tx(async (c) => {
      const s = (await c.query('SELECT * FROM family_suspicions WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!s) throw new HttpError(404, 'Bu kayıt yok');
      if (b.action === 'release' && s.status !== 'held') throw new HttpError(409, 'Yalnız bekletilen puanlar serbest bırakılır');
      if (s.status === 'reversed' && b.action !== 'clear') throw new HttpError(409, 'Bu kişinin puanları zaten geri alındı');
      // The family row before anything (award takes it before it asks whether someone is held), so no point lands
      // between the decision and its effect.
      await c.query('SELECT 1 FROM families WHERE id = $1 FOR UPDATE', [s.family_id]);
      if (b.action === 'reverse') {
        // The last `days` days' points, and every point that waited while held (never in the totals: cancelled).
        const ev = (
          await c.query(
            `UPDATE family_score_events SET reversed_at = now(), reversed_by = $3, reverse_reason = $4
              WHERE user_id = $1 AND family_id = $2 AND reversed_at IS NULL AND (created_at > now() - make_interval(days => $5) OR held_at IS NOT NULL)
              RETURNING akp, axp, abp, held_at, day >= ${WEEK_DAY} AS this_week`,
            [s.user_id, s.family_id, a.id, reason, days],
          )
        ).rows;
        reversed = ev.length;
        const sum = (k, only = () => true) => ev.filter((e) => !e.held_at && only(e)).reduce((t, e) => t + e[k], 0);
        await c.query('UPDATE families SET xp = GREATEST(0, xp - $2), abp = GREATEST(0, abp - $3) WHERE id = $1', [s.family_id, sum('axp'), sum('abp')]);
        // The member's week holds only this week's points (akp_week_of): earlier weeks' come off the total alone.
        await c.query(
          `UPDATE family_members SET akp = GREATEST(0, akp - $3), akp_week = CASE WHEN akp_week_of = ${WEEK_DAY} THEN GREATEST(0, akp_week - $4) ELSE akp_week END
            WHERE user_id = $1 AND family_id = $2`,
          [s.user_id, s.family_id, sum('akp'), sum('akp', (e) => e.this_week)],
        );
      }
      await c.query('UPDATE family_suspicions SET status = $2, decided_by = $3, decided_at = now(), reason = $4 WHERE id = $1', [id, ACTIONS[b.action], a.id, reason]);
      // Let go or closed, and nothing else holds them here: what waited comes in.
      if ((b.action === 'release' || b.action === 'clear') && !(await isHeld(c, s.user_id, s.family_id))) released = await releaseHeld(c, s.user_id, s.family_id);
      await audit(c, a, `family.suspicion_${b.action}`, s.user_id, { suspicion: String(id), family: String(s.family_id), kind: s.kind, reason, days, reversed, released, before: { status: s.status } }, req);
    });
    return { ok: true, reversed, released };
  },

  async 'POST /api/admin/families/suspicions/scan'(req) {
    await admin(req);
    // found: flags seen now (new and already open); fresh: new ones; off: the scan is switched off (nothing ran).
    const r = await guardScan({ force: true });
    return { found: r.found, fresh: r.fresh, off: r.off === true, counts: await suspicionCounts() };
  },

  /** Someone whose points are held writes why it was all right; staff read it beside the flag. */
  async 'POST /api/family/appeal'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    limit(`family-appeal:${me.id}`, 5, 'Çok sık');
    const text = await publicText(b.text, 10, 500, 'İtiraz', me, 'family.appeal', 'text');
    const r = await db.query(
      "UPDATE family_suspicions SET appeal = $2, appeal_at = now() WHERE user_id = $1 AND status = 'held' AND family_id = (SELECT family_id FROM family_members WHERE user_id = $1) RETURNING id",
      [me.id, text],
    );
    if (!r.rowCount) throw new HttpError(409, 'Bekletilen bir puanın yok');
    return { ok: true };
  },
};
