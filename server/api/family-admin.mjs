// Aile for staff (Panel › Aileler; docs/AILE_SISTEMI_PLAN.md Faz 1) and the family count every minute.
//
//   GET  /api/admin/families?q=&status=&issue=&offset=   → { families, total, more }   (admin; q: name, Aile ID or the
//                                                          leader's 8-digit ID; issue=1: families with a leadership issue)
//   GET  /api/admin/families/overview                    → { overview }
//   GET  /api/admin/families/detail?id=                  → { family, members, log, transfer, reports }
//   POST /api/admin/families/status { id, status, reason, until? } → { family }   (active | restricted | suspended)
//   POST /api/admin/families/edit   { id, field, value? }          → { family }   (moderation: name, tag, slogan,
//                                                          description, announcement cleared or rewritten; cover taken off)
//   POST /api/admin/families/leader { id, user }         → { family }   (staff name the leader: a member, by ID or 8-digit no)
//   POST /api/admin/families/create { name, founder }    → { family }   (a family founded by staff, free; owners 25 Nov 2026)
//   POST /api/admin/families/recount { full? }           → { counted }  (the minute's count now; full: Anıt's past days too)
//   GET  /api/admin/families/chat?id=&before=            → { messages, more }   (Faz 2: the chat with deleted lines)
//   POST /api/admin/families/chat/delete { id, message, reason } → { ok }       (moderation; audited)
//   POST /api/admin/families/cooldown/reset { user, reason } → { reset, before } (a person's wait after leaving a family
//                                                          lifted: a wrong join; owners 15 Dec 2026; audited)
//
// Every change writes audit_events (before and after, the panel user) and the family's staff history. Restricted: out of
// the lists, no new members. Suspended: also no chat and no changes by its members. `until` ends a status by itself.
//
// The minute's count (startFamilySweep): each open family's members, power (gift coins since joining; each member's
// part from the weeks before this one stored once a week, families.mjs settlePower), this week's, members seen in the
// app in 7 days and joins in 7 days into family_stats; disbands that are due close; offers that ran out end; statuses
// whose time ran out lift. One server at a time (an advisory lock).
import { HttpError, PLAN_PER_CALL, UUID, auth, clientIp, db, env, publicNoOf, readJson, text, tx, userId } from './core.mjs';
import { notify } from './push.mjs';
import { panelDetail } from './panel.mjs';
import { whoIs } from './public-no.mjs';
import { SETTLE_TO, WEEK, addMember, closeFamily, familyCapacity, familyId, familyLevel, familyView, iso, lockFamily, logFamily, myMembership, rankHasRoom, settlePower } from './families.mjs';
import { roleOfRank } from './family-rules.mjs';
import { assistantSay, chatChanged } from './family-assistant.mjs';
import { growthLevel, growthLevels, growthSweep } from './family-score.mjs';
import { competeOn, competeSweep } from './family-compete.mjs';
import { ecoSweep, recountMonumentDays } from './family-eco.mjs';
import { guardScan, suspicionCounts } from './family-guard.mjs';
import { familyRulesOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { crewSql, notCrew } from './crew-rule.mjs';

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const audit = (c, a, action, target, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [a.id, action, target, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);

/** A person from the panel: their id, or their 8-digit number (or a special ID). */
async function personOf(v) {
  if (typeof v === 'string' && UUID.test(v)) {
    const r = await db.query('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [v]);
    if (r.rowCount) return r.rows[0];
  }
  const u = typeof v === 'string' || typeof v === 'number' ? await whoIs(String(v)) : null;
  if (!u) throw new HttpError(404, 'Bu numarada kimse yok: kişinin ID’sini kontrol et');
  return u;
}

/**
 * A family_cooldowns row ({ family_id, family_name?, until, any_until }) as staff see it: the family left, until when no
 * other family (a streamer's), until when no family at all (everyone's). Times as they are stored, run out or not.
 */
export const waitView = (r) => ({
  family: r.family_id === null || r.family_id === undefined ? null : { id: String(r.family_id), name: r.family_name ?? null },
  until: iso(r.until),
  anyUntil: iso(r.any_until),
});
const STATUSES = ['active', 'restricted', 'suspended'];
const EDITABLE = { name: [2, 24], tag: [0, 8], slogan: [0, 60], description: [0, 300], announcement: [0, 200] };

/** The panel's row of a family. */
const rowView = (x) => ({
  id: String(x.id),
  name: x.name,
  tag: x.tag ?? '',
  createdAt: new Date(x.created_at).toISOString(),
  leader: { id: x.leader, name: x.leader_name, no: x.leader_no === null || x.leader_no === undefined ? null : String(x.leader_no), seenAt: iso(x.leader_seen) },
  members: x.members,
  weekly: Number(x.weekly ?? 0),
  active7: x.active7 ?? 0,
  joined7: x.joined7 ?? 0,
  status: x.status,
  statusReason: x.status_reason ?? '',
  statusUntil: iso(x.status_until),
  access: x.join_mode,
  disbandAt: iso(x.disband_at),
  leaderIssue: x.leader_issue ?? null,
});

export const familyAdminRoutes = {
  /** (admin) The open families: name, leader (name and ID), members, the week, status and warnings. A test account's
   * family (crew-rule.mjs) only when it is looked for. */
  async 'GET /api/admin/families'(req, url) {
    await admin(req);
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 40);
    const status = STATUSES.includes(url.searchParams.get('status')) ? url.searchParams.get('status') : null;
    const issue = url.searchParams.get('issue') === '1';
    const offset = Math.min(Math.max(Number(url.searchParams.get('offset')) || 0, 0), 100_000);
    const args = [];
    const p = (v) => `$${args.push(v)}`;
    let where = 'f.closed_at IS NULL';
    if (!q) where += ` AND ${notCrew('f.leader')}`;
    else {
      const digits = q.replace(/\D/g, '');
      const leader = digits.length === 8 ? await whoIs(digits) : null;
      where += ` AND (f.name ILIKE ${p(`%${q.replace(/[\\%_]/g, '\\$&')}%`)}${/^\d{1,18}$/.test(q) ? ` OR f.id = ${p(Number(q))}` : ''}${leader ? ` OR f.leader = ${p(leader.id)}` : ''})`;
    }
    if (status) where += ` AND f.status = ${p(status)}`;
    if (issue) where += " AND (f.leader_issue IS NOT NULL OR f.disband_at IS NOT NULL OR (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = f.leader) < now() - interval '15 days')";
    const total = Number((await db.query(`SELECT count(*) AS n FROM families f WHERE ${where}`, args)).rows[0].n);
    const r = await db.query(
      `${q ? `${PLAN_PER_CALL} ` : ''}SELECT f.*, u.name AS leader_name, u.public_no AS leader_no, (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = f.leader) AS leader_seen,
              (SELECT count(*)::int FROM family_members m WHERE m.family_id = f.id) AS members, st.weekly, st.active7, st.joined7
         FROM families f JOIN users u ON u.id = f.leader LEFT JOIN family_stats st ON st.family_id = f.id
        WHERE ${where} ORDER BY f.created_at DESC LIMIT 101 OFFSET ${p(offset)}`,
      args,
    );
    return { families: r.rows.slice(0, 100).map(rowView), total, more: r.rowCount > 100 };
  },

  /** (admin) Aileler at a glance, without the test accounts' families. */
  async 'GET /api/admin/families/overview'(req) {
    await admin(req);
    const n = async (sql, args = []) => Number((await db.query(sql, args)).rows[0].n ?? 0);
    const families = `families f WHERE f.closed_at IS NULL AND ${notCrew('f.leader')}`;
    const [total, newWeek, members, activeFamilies, seenDay, seenWeek, leaving, restricted, suspended, disbanding, issues, rooms] = await Promise.all([
      n(`SELECT count(*) AS n FROM ${families}`),
      n(`SELECT count(*) AS n FROM ${families} AND f.created_at > now() - interval '7 days'`),
      n(`SELECT count(*) AS n FROM family_members m WHERE ${notCrew('m.user_id')}`),
      n(`SELECT count(*) AS n FROM family_stats st JOIN families f ON f.id = st.family_id AND f.closed_at IS NULL WHERE st.active7 > 0 AND ${notCrew('f.leader')}`),
      n(`SELECT count(DISTINCT fm.user_id) AS n FROM family_members fm JOIN sessions s ON s.user_id = fm.user_id WHERE s.last_seen_at > now() - interval '1 day' AND ${notCrew('fm.user_id')}`),
      n(`SELECT count(DISTINCT fm.user_id) AS n FROM family_members fm JOIN sessions s ON s.user_id = fm.user_id WHERE s.last_seen_at > now() - interval '7 days' AND ${notCrew('fm.user_id')}`),
      // The week's leaving, counted in people (someone who left twice is one): all who left or were put out, and of
      // them those who were in a family a week ago (their membership began before: no join of theirs in that family
      // since, before the leaving); with the members who have been in one since, that is last week's people.
      db
        .query(
          `WITH w AS (SELECT now() - interval '7 days' AS since),
                l AS (SELECT l.target, NOT EXISTS (SELECT 1 FROM family_log j, w WHERE j.family_id = l.family_id AND j.kind = 'joined' AND j.target = l.target AND j.id < l.id AND j.created_at > w.since) AS was_in
                        FROM family_log l, w WHERE l.kind IN ('left', 'removed') AND l.scope = 'social' AND l.target IS NOT NULL AND l.created_at > w.since AND ${notCrew('l.target')})
           SELECT (SELECT count(DISTINCT target) FROM l)::int AS left_people, (SELECT count(DISTINCT target) FROM l WHERE was_in)::int AS left_of_base,
                  (SELECT count(*) FROM family_members m, w WHERE m.joined_at <= w.since AND ${notCrew('m.user_id')})::int AS stayed`,
        )
        .then((r) => r.rows[0]),
      n(`SELECT count(*) AS n FROM ${families} AND f.status = 'restricted'`),
      n(`SELECT count(*) AS n FROM ${families} AND f.status = 'suspended'`),
      n(`SELECT count(*) AS n FROM ${families} AND f.disband_at IS NOT NULL`),
      n(`SELECT count(*) AS n FROM ${families} AND f.leader_issue IS NOT NULL`),
      n(`SELECT count(*) AS n FROM rooms r WHERE r.closed_at IS NULL AND r.owner IN (SELECT f.leader FROM ${families})`),
    ]);
    return {
      overview: {
        total,
        active: activeFamilies,
        newWeek,
        members,
        averageSize: total ? Math.round((members / total) * 10) / 10 : 0,
        seenDay,
        seenWeek,
        // People who left or were put out this week (each once).
        leftWeek: leaving.left_people,
        // Of the people in families a week ago (leaveBase), the share that left or were put out this week (leftOfBase;
        // one who joined this week is not of them). ‰ would hide it.
        leaveRate: leaving.stayed + leaving.left_of_base ? Math.round((leaving.left_of_base / (leaving.stayed + leaving.left_of_base)) * 1000) / 10 : 0,
        leaveBase: leaving.stayed + leaving.left_of_base,
        leftOfBase: leaving.left_of_base,
        restricted,
        suspended,
        disbanding,
        leaderIssues: issues,
        openRooms: rooms,
        // Faz 6: flags to look at and points held.
        suspicious: await suspicionCounts(),
      },
    };
  },

  async 'GET /api/admin/families/detail'(req, url) {
    await admin(req);
    const id = familyId(url.searchParams.get('id'));
    const f = (await db.query('SELECT f.*, u.name AS leader_name, u.public_no AS leader_no FROM families f JOIN users u ON u.id = f.leader WHERE f.id = $1', [id])).rows[0];
    if (!f) throw new HttpError(404, 'Bu aile yok');
    const family = f.closed_at ? { id: String(f.id), name: f.name, closedAt: iso(f.closed_at), closedReason: f.closed_reason } : await familyView(id);
    const members = (
      await db.query(
        `SELECT fm.user_id, fm.rank, fm.joined_at, u.name, u.public_no, (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = fm.user_id) AS seen
           FROM family_members fm JOIN users u ON u.id = fm.user_id WHERE fm.family_id = $1
          ORDER BY array_position(ARRAY['reis','yardimci','yonetici','kidemli','uye']::text[], fm.rank), fm.joined_at`,
        [id],
      )
    ).rows.map((x) => ({ id: x.user_id, name: x.name, no: publicNoOf(x), rank: x.rank, joinedAt: iso(x.joined_at), seenAt: iso(x.seen) }));
    const log = (
      await db.query(
        `SELECT l.id, l.kind, l.scope, l.detail, l.created_at, a.name AS actor_name, a.public_no AS actor_no, t.name AS target_name, t.public_no AS target_no
           FROM family_log l LEFT JOIN users a ON a.id = l.actor LEFT JOIN users t ON t.id = l.target WHERE l.family_id = $1 ORDER BY l.id DESC LIMIT 100`,
        [id],
      )
    ).rows.map((x) => ({
      id: String(x.id),
      kind: x.kind,
      scope: x.scope,
      at: iso(x.created_at),
      actor: x.actor_name ? { name: x.actor_name, no: x.actor_no === null ? null : String(x.actor_no) } : null,
      target: x.target_name ? { name: x.target_name, no: x.target_no === null ? null : String(x.target_no) } : null,
      detail: x.detail,
    }));
    const t = (await db.query("SELECT t.expires_at, u.name, u.public_no FROM family_transfers t JOIN users u ON u.id = t.to_user WHERE t.family_id = $1 AND t.outcome IS NULL AND t.expires_at > now()", [id])).rows[0];
    const reports = Number((await db.query("SELECT count(*) AS n FROM reports WHERE target_type = 'family' AND target_id = $1", [String(id)])).rows[0].n);
    return {
      family: { ...family, leader: { id: f.leader, name: f.leader_name, no: f.leader_no === null ? null : String(f.leader_no) }, statusReason: f.status_reason, statusUntil: iso(f.status_until), leaderIssue: f.leader_issue ?? null },
      members,
      log,
      transfer: t ? { to: { name: t.name, no: t.public_no === null ? null : String(t.public_no) }, expiresAt: iso(t.expires_at) } : null,
      reports,
    };
  },

  async 'POST /api/admin/families/status'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = familyId(b.id);
    if (!STATUSES.includes(b.status)) throw new HttpError(400, 'Durum: active, restricted ya da suspended');
    const reason = b.status === 'active' ? '' : text(b.reason, 3, 300, 'Gerekçe');
    let until = null;
    if (b.status !== 'active' && b.until !== undefined && b.until !== null && b.until !== '') {
      until = new Date(b.until);
      if (Number.isNaN(until.getTime()) || until <= new Date()) throw new HttpError(400, 'Bitiş zamanı ileride olmalı');
    }
    const name = await tx(async (c) => {
      const f = await lockFamily(c, id);
      const before = { status: f.status, reason: f.status_reason, until: iso(f.status_until) };
      await c.query('UPDATE families SET status = $2, status_reason = $3, status_until = $4 WHERE id = $1', [id, b.status, reason, until]);
      await logFamily(c, id, 'status', { actor: a.id, detail: { from: f.status, to: b.status, reason, until: iso(until) }, scope: 'staff' });
      await audit(c, a, 'family.status', f.leader, { family: String(id), before, after: { status: b.status, reason, until: iso(until) } }, req);
      return f.name;
    });
    const lead = (await db.query("SELECT user_id FROM family_members WHERE family_id = $1 AND rank = 'reis'", [id])).rows[0]?.user_id;
    const body = { active: 'Aileniz yeniden tamamen açık', restricted: `Aileniz kısıtlandı: listelerde görünmez ve yeni üye alamaz. Gerekçe: ${reason}`, suspended: `Aileniz askıya alındı: sohbet ve değişiklikler kapalı. Gerekçe: ${reason}` }[b.status];
    if (lead) notify([lead], { title: name, body, data: { type: 'family_status', family: String(id) } });
    return { family: await familyView(id) };
  },

  /** Moderation of what a family wrote: a text cleared or rewritten (the name must be rewritten), the cover taken off. */
  async 'POST /api/admin/families/edit'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = familyId(b.id);
    const field = b.field;
    if (field !== 'cover' && !EDITABLE[field]) throw new HttpError(400, 'Alan: name, tag, slogan, description, announcement ya da cover');
    let value = null;
    if (field !== 'cover') {
      const [min, max] = EDITABLE[field];
      value = text(b.value ?? '', min, max, 'Yeni değer');
      if (field === 'tag' && value && !/^[\p{L}\p{N}]+$/u.test(value)) throw new HttpError(400, 'Aile etiketi yalnızca harf ve rakam olabilir');
    }
    const column = field === 'cover' ? 'cover_url' : field;
    await tx(async (c) => {
      const f = await lockFamily(c, id);
      if (field === 'name' && (await c.query('SELECT 1 FROM families WHERE lower(name) = lower($1) AND closed_at IS NULL AND id <> $2', [value, id])).rowCount) throw new HttpError(409, 'Bu isimde bir aile var');
      await c.query(`UPDATE families SET ${column} = $2 WHERE id = $1`, [id, value]);
      await logFamily(c, id, 'staff_edit', { actor: a.id, detail: { field }, scope: 'staff' });
      await audit(c, a, 'family.edit', f.leader, { family: String(id), field, before: f[column] ?? null, after: value }, req);
    });
    return { family: await familyView(id) };
  },

  /** Staff name the leader (a leadership issue): a member of the family, by id or 8-digit number. */
  async 'POST /api/admin/families/leader'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = familyId(b.id);
    const who = await personOf(b.user);
    const name = await tx(async (c) => {
      const f = await lockFamily(c, id);
      const m = (await c.query('SELECT rank FROM family_members WHERE user_id = $1 AND family_id = $2', [who.id, id])).rows[0];
      if (!m) throw new HttpError(404, `${who.name} bu ailede değil`);
      const old = (await c.query("SELECT user_id FROM family_members WHERE family_id = $1 AND rank = 'reis'", [id])).rows[0]?.user_id ?? null;
      if (old !== who.id) {
        if (old) {
          let down = 'uye';
          for (const r of ['yardimci', 'yonetici', 'kidemli']) if (await rankHasRoom(c, id, r, who.id)) { down = r; break; }
          await c.query('UPDATE family_members SET rank = $2, role = $3 WHERE user_id = $1', [old, down, roleOfRank(down)]);
        }
        await c.query("UPDATE family_members SET rank = 'reis', role = 'owner' WHERE user_id = $1", [who.id]);
        await c.query("UPDATE family_transfers SET outcome = 'cancelled', answered_at = now() WHERE family_id = $1 AND outcome IS NULL", [id]);
      }
      await c.query('UPDATE families SET leader = $2, leader_issue = NULL, leader_issue_at = NULL WHERE id = $1', [id, who.id]);
      await logFamily(c, id, 'leader', { actor: a.id, target: who.id, detail: { from: old, staff: true } });
      if (old !== who.id) await assistantSay(c, id, 'leader', { ad: who.name });
      await audit(c, a, 'family.leader', who.id, { family: String(id), before: { leader: old, issue: f.leader_issue }, after: { leader: who.id } }, req);
      return f.name;
    });
    notify([who.id], { title: name, body: 'Yönetim seni ailenin reisi yaptı', data: { type: 'family_rank', family: String(id) } });
    return { family: await familyView(id) };
  },

  /**
   * (admin) Lifts a person's wait after leaving a family (families.mjs leave: everyone `any_until`, a streamer `until`
   * for other families): someone who joined the wrong family by mistake goes back to theirs (owners, 15 Dec 2026).
   * `user`: their id or 8-digit number; `reason` required. Answers what was there: { reset, before } — reset: a wait that
   * still held was lifted; before: the row (family, until, anyUntil) or null when there was none. An audit_events row
   * with the reason and the old values whenever a row came off.
   */
  async 'POST /api/admin/families/cooldown/reset'(req) {
    const a = await admin(req);
    const b = await readJson(req, 2048);
    const who = await personOf(b.user);
    const reason = text(b.reason, 3, 300, 'Gerekçe');
    const row = await tx(async (c) => {
      const r = (
        await c.query(
          `WITH d AS (DELETE FROM family_cooldowns WHERE user_id = $1 RETURNING family_id, until, any_until)
           SELECT d.*, f.name AS family_name FROM d LEFT JOIN families f ON f.id = d.family_id`,
          [who.id],
        )
      ).rows[0];
      if (!r) return null;
      const before = waitView(r);
      await audit(c, a, 'family.cooldown_reset', who.id, { user: who.id, reason, before, after: null }, req);
      return before;
    });
    const now = Date.now();
    const held = !!row && [row.until, row.anyUntil].some((d) => d && new Date(d).getTime() > now);
    return { reset: held, before: row };
  },

  /**
   * (admin) A family founded by staff (owners, 25 Nov 2026): { name, founder } — free (no founding fee, no conditions);
   * the founder leads it. Refused if the founder is already in a family or the name is taken; told to the founder.
   */
  async 'POST /api/admin/families/create'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const name = text(b.name, 2, 24, 'Aile adı');
    const founder = userId(b.founder, 'kurucu');
    const f = await tx(async (c) => {
      const u = (await c.query('SELECT id, name, public_no FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [founder])).rows[0];
      if (!u) throw new HttpError(404, 'Kullanıcı bulunamadı');
      if (await myMembership(founder, c)) throw new HttpError(409, `${u.name} zaten bir ailede`);
      if ((await c.query('SELECT 1 FROM families WHERE lower(name) = lower($1) AND closed_at IS NULL', [name])).rowCount) throw new HttpError(409, 'Bu isimde bir aile var');
      const row = (await c.query('INSERT INTO families (name, leader) VALUES ($1, $2) RETURNING id', [name, founder])).rows[0];
      const id = Number(row.id);
      await addMember(c, id, founder, 'reis', { actor: a.id, via: 'staff' });
      await logFamily(c, id, 'created', { actor: a.id, detail: { name, staff: true }, scope: 'staff' });
      await audit(c, a, 'family.create', founder, { family: String(id), name, free: true }, req);
      return { id: String(id), name, leader: { name: u.name, no: publicNoOf(u) } };
    });
    notify([founder], { title: f.name, body: 'Yönetim senin için bu aileyi kurdu; ailenin reisi sensin', data: { type: 'family_joined', family: f.id } });
    return { family: f };
  },

  /** (admin) A family's chat as staff read it: deleted lines too, who wrote and who deleted them, by 8-digit ID. */
  async 'GET /api/admin/families/chat'(req, url) {
    await admin(req);
    const id = familyId(url.searchParams.get('id'));
    const before = Number(url.searchParams.get('before'));
    const r = await db.query(
      `${PLAN_PER_CALL} SELECT m.id, m.kind, m.body, m.media_url, m.media_ms, m.created_at, m.deleted_at, m.pinned_at, u.name, u.public_no, d.name AS deleted_name, d.public_no AS deleted_no
         FROM family_messages m LEFT JOIN users u ON u.id = m.author LEFT JOIN users d ON d.id = m.deleted_by
        WHERE m.family_id = $1 AND ($2::bigint IS NULL OR m.id < $2) ORDER BY m.id DESC LIMIT 101`,
      [id, Number.isSafeInteger(before) && before > 0 ? before : null],
    );
    const no = (v) => (v === null || v === undefined ? null : String(v));
    return {
      messages: r.rows.slice(0, 100).map((x) => ({
        id: String(x.id),
        kind: x.kind,
        text: x.body,
        media: x.media_url ? { url: x.media_url, ms: x.media_ms ?? null } : null,
        at: iso(x.created_at),
        author: x.name ? { name: x.name, no: no(x.public_no) } : null,
        pinned: !!x.pinned_at,
        deleted: x.deleted_at ? { at: iso(x.deleted_at), by: x.deleted_name ? { name: x.deleted_name, no: no(x.deleted_no) } : null } : null,
      })),
      more: r.rowCount > 100,
    };
  },

  /** (admin) Deletes a line of a family's chat (moderation): the family sees "Bu mesaj silindi"; audited with the reason. */
  async 'POST /api/admin/families/chat/delete'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = familyId(b.id);
    const msg = Number(b.message);
    if (!Number.isSafeInteger(msg) || msg < 1) throw new HttpError(400, 'Geçersiz mesaj');
    const reason = text(b.reason, 3, 300, 'Gerekçe');
    await tx(async (c) => {
      const m = (await c.query('SELECT author, body, deleted_at FROM family_messages WHERE id = $1 AND family_id = $2 FOR UPDATE', [msg, id])).rows[0];
      if (!m) throw new HttpError(404, 'Bu mesaj yok');
      if (m.deleted_at) throw new HttpError(409, 'Bu mesaj zaten silinmiş');
      await c.query('UPDATE family_messages SET deleted_at = now(), deleted_by = $2, pinned_at = NULL, pinned_by = NULL WHERE id = $1', [msg, a.id]);
      await logFamily(c, id, 'staff_chat_deleted', { actor: a.id, target: m.author, detail: { message: String(msg), reason }, scope: 'staff' });
      await audit(c, a, 'family.chat_delete', m.author, { family: String(id), message: String(msg), reason, before: { text: m.body } }, req);
    });
    chatChanged(id, { id: String(msg) });
    return { ok: true };
  },

  async 'POST /api/admin/families/recount'(req) {
    await admin(req);
    // full: Birlik Anıtı's past days of the month too (after a data fix; otherwise they're counted once a day).
    if ((await readJson(req).catch(() => ({})))?.full === true) recountMonumentDays();
    return { counted: await familySweep({ force: true }) };
  },
};

/**
 * Each open family's numbers into family_stats in one statement (the lists read these), then the due disbands, ended
 * offers and statuses whose time ran out. Returns how many families were counted.
 */
/** Days of family_day_counts / family_day_peers kept (docs/AILE_FAZ6.md). */
export const DAY_COUNTS_KEPT = 70;
let prunedOn = '';
/** Where the members' stored power was last moved to (families.mjs settlePower), so the move runs once a week. */
let settledTo = '';
/** The minute's count; `force` (staff's recount): the steps that run less often run now too. */
export async function familySweep({ force = false } = {}) {
  const c = await db.connect();
  let counted = 0;
  const closed = [];
  // Each step's time; a slow count (Aile Faz 6 load test) says which step in the log.
  const took = {};
  let t0 = performance.now();
  const lap = (k) => {
    const t = performance.now();
    took[k] = Math.round(t - t0);
    t0 = t;
  };
  try {
    // A forced count (staff's Yeniden say) waits for a minute's count in progress instead of skipping: it would
    // answer "counted" having counted nothing.
    if (force) await c.query('SELECT pg_advisory_lock(746101)');
    else if (!(await c.query('SELECT pg_try_advisory_lock(746101) AS ok')).rows[0].ok) return 0;
    try {
      const today = (
        await c.query(`SELECT (date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul'))::date AS w, (now() AT TIME ZONE 'Europe/Istanbul')::date AS d, ${WEEK} AS ws, ${SETTLE_TO} AS settle`)
      ).rows[0];
      // Aile Asistanı's week: last week's summary in each family once, before this count starts the new week.
      const ended = (
        await c.query(
          `SELECT st.family_id, st.active7, RANK() OVER (PARTITION BY ${crewSql('f.leader')} ORDER BY ${competeOn() ? "st.app" : "st.points DESC, st.weekly"} DESC)::int AS pos FROM family_stats st JOIN families f ON f.id = st.family_id AND f.closed_at IS NULL
            WHERE st.week IS NOT NULL AND st.week < $1 AND st.members > 0`,
          [today.w],
        )
      ).rows;
      for (const x of ended) await assistantSay(c, x.family_id, 'weekly', { aktif: x.active7, sıra: x.pos }, { push: true }).catch((e) => console.error('family weekly', e.message));
      // Once a week (and on staff's recount) each member's power up to SETTLE_TO is stored, so the count below sums
      // only the gifts since (Dec 2026 audit: everyone's whole gift history every minute, 4 s of a core at 4M gifts).
      if (force || settledTo !== today.settle.toISOString())
        await settlePower(c)
          .then(() => (settledTo = today.settle.toISOString()))
          .catch((e) => console.error('family power', e.message));
      lap('power');
      // Power: the stored parts, plus the gifts since SETTLE_TO ($3) in one pass by time; a member the weekly move
      // left behind (busy at that moment) also gets theirs up to it, by sender.
      const rules = familyRulesOf(live());
      const r = await c.query(
        `WITH m AS (SELECT fm.family_id, count(*)::int AS n,
                           sum(fm.power_settled + CASE WHEN COALESCE(fm.power_settled_to, fm.joined_at) < $3::timestamptz
                                 THEN (SELECT COALESCE(sum(g.total), 0) FROM gift_events g
                                        WHERE g.sender = fm.user_id AND g.created_at >= COALESCE(fm.power_settled_to, fm.joined_at) AND g.created_at < $3::timestamptz)
                                 ELSE 0 END)::bigint AS settled
                      FROM family_members fm GROUP BY fm.family_id),
              p AS (SELECT fm.family_id, sum(g.total) FILTER (WHERE g.created_at >= COALESCE(fm.power_settled_to, fm.joined_at))::bigint AS live,
                           sum(g.total) FILTER (WHERE g.created_at >= GREATEST(fm.joined_at, $2::timestamptz))::bigint AS weekly
                      FROM gift_events g JOIN family_members fm ON fm.user_id = g.sender WHERE g.created_at >= $3::timestamptz GROUP BY fm.family_id),
              a AS (SELECT fm.family_id, count(*)::int AS n FROM family_members fm
                     WHERE EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = fm.user_id AND s.last_seen_at > now() - interval '7 days') GROUP BY fm.family_id),
              j AS (SELECT family_id, count(*)::int AS n FROM family_log WHERE kind = 'joined' AND created_at > now() - interval '7 days' GROUP BY family_id),
              -- Aile sıralaması (owners, 21 Dec 2026): each member's week in points, capped per member (live settings
              -- family_rank_*): active (a gift or a family chat message) $5, a point per $6 coins up to $7, a point per
              -- $8 messages of $4+ letters up to $9; only since they joined.
              pt AS (SELECT fm.family_id, sum(CASE WHEN gg.coins > 0 OR mm.n > 0 THEN $5::int ELSE 0 END
                                             + LEAST(gg.coins / $6::bigint, $7::int) + LEAST(mm.n / $8::int, $9::int))::int AS points
                       FROM family_members fm
                       CROSS JOIN LATERAL (SELECT COALESCE(sum(g.total), 0)::bigint AS coins FROM gift_events g
                                            WHERE g.sender = fm.user_id AND g.created_at >= GREATEST(fm.joined_at, $2::timestamptz)) gg
                       CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM family_messages fmsg
                                            WHERE fmsg.author = fm.user_id AND fmsg.family_id = fm.family_id AND fmsg.created_at >= GREATEST(fm.joined_at, $2::timestamptz)
                                              AND fmsg.kind = 'text' AND fmsg.deleted_at IS NULL AND char_length(btrim(fmsg.body)) >= $4::int) mm
                      GROUP BY fm.family_id)
         INSERT INTO family_stats (family_id, members, power, weekly, points, active7, joined7, week, updated_at)
         SELECT f.id, COALESCE(m.n, 0), COALESCE(m.settled, 0) + COALESCE(p.live, 0), COALESCE(p.weekly, 0), COALESCE(pt.points, 0), COALESCE(a.n, 0), COALESCE(j.n, 0), $1, now()
           FROM families f LEFT JOIN m ON m.family_id = f.id LEFT JOIN p ON p.family_id = f.id LEFT JOIN a ON a.family_id = f.id LEFT JOIN j ON j.family_id = f.id
                LEFT JOIN pt ON pt.family_id = f.id
          WHERE f.closed_at IS NULL
         ON CONFLICT (family_id) DO UPDATE SET members = EXCLUDED.members, power = EXCLUDED.power, weekly = EXCLUDED.weekly, points = EXCLUDED.points,
                                               active7 = EXCLUDED.active7, joined7 = EXCLUDED.joined7, week = EXCLUDED.week, updated_at = now()
          WHERE (family_stats.members, family_stats.power, family_stats.weekly, family_stats.points, family_stats.active7, family_stats.joined7, family_stats.week)
                IS DISTINCT FROM (EXCLUDED.members, EXCLUDED.power, EXCLUDED.weekly, EXCLUDED.points, EXCLUDED.active7, EXCLUDED.joined7, EXCLUDED.week)`,
        [today.w, today.ws, today.settle, rules.growth.chatMinChars, rules.rank.active, rules.rank.giftCoins, rules.rank.giftCap, rules.rank.chatPer, rules.rank.chatCap],
      );
      // Only changed rows are written (Faz 6: every family's row rewritten every minute left 10.000 dead rows a
      // minute); `counted` stays the open families.
      counted = Number((await c.query('SELECT count(*) AS n FROM families WHERE closed_at IS NULL')).rows[0].n);
      lap('stats');
      // A level reached: Aile Asistanı says it once (the first count only remembers the level; a level lost when members
      // leave is remembered quietly).
      // Aile Faz 3: points of the minute (room, talk, gifts), the transition's starting experience, the activity status.
      await growthSweep().catch((e) => console.error('family growth', e.message));
      lap('growth');
      // Aile Faz 4: the weekly prestige, the week's close and rewards, the challenges that ended.
      await competeSweep({ force }).catch((e) => console.error('family compete', e.message));
      lap('compete');
      // Aile Faz 5: pieces earned by level, Birlik Anıtı's month and its stages.
      await ecoSweep().catch((e) => console.error('family eco', e.message));
      lap('eco');
      // Aile Faz 6: the hourly suspicious-activity scan (it only flags).
      await guardScan().catch((e) => console.error('family guard', e.message));
      lap('guard');
      const levels = (await c.query('SELECT st.family_id, st.power, st.level, f.xp FROM family_stats st JOIN families f ON f.id = st.family_id AND f.closed_at IS NULL')).rows;
      const levelOf = growthLevels();
      for (const x of levels) {
        const g = levelOf(x.xp);
        const now = g ? g.level : familyLevel(Number(x.power));
        if (now === x.level) continue;
        if (x.level > 0 && now > x.level) await assistantSay(c, x.family_id, 'level', { seviye: now, kapasite: g ? g.capacity : familyCapacity(now) }, { push: true }).catch((e) => console.error('family level', e.message));
        await c.query('UPDATE family_stats SET level = $2 WHERE family_id = $1', [x.family_id, now]);
      }
      lap('levels');
      // A family's birthday, once a day.
      const born = (
        await c.query(
          `SELECT f.id, extract(year FROM age($1::date, (f.created_at AT TIME ZONE 'Europe/Istanbul')::date))::int AS years FROM families f JOIN family_stats st ON st.family_id = f.id
            WHERE f.closed_at IS NULL AND (st.day IS NULL OR st.day < $1::date) AND to_char(f.created_at AT TIME ZONE 'Europe/Istanbul', 'MM-DD') = to_char($1::date, 'MM-DD')
              AND (f.created_at AT TIME ZONE 'Europe/Istanbul')::date <= $1::date - interval '1 year'`,
          [today.d],
        )
      ).rows;
      for (const x of born) await assistantSay(c, x.id, 'anniversary', { yıl: x.years }, { push: true }).catch((e) => console.error('family anniversary', e.message));
      await c.query('UPDATE family_stats SET day = $1 WHERE day IS NULL OR day < $1', [today.d]);
      // Once a day (and on staff's recount): the day counts nothing reads any more (Görev Merkezi shows 60 days, the
      // scan looks at 30; Faz 6 load test: ~45 MB a day at 10.000 families, kept forever otherwise).
      if (force || prunedOn !== String(today.d)) {
        await c.query(`DELETE FROM family_day_counts WHERE day < $1::date - ${DAY_COUNTS_KEPT}`, [today.d]);
        await c.query(`DELETE FROM family_day_peers WHERE day < $1::date - ${DAY_COUNTS_KEPT}`, [today.d]);
        prunedOn = String(today.d);
      }
      await c.query("UPDATE family_transfers SET outcome = 'expired', answered_at = now() WHERE outcome IS NULL AND expires_at <= now()");
      const lifted = await c.query("UPDATE families SET status = 'active', status_reason = '', status_until = NULL WHERE closed_at IS NULL AND status <> 'active' AND status_until <= now() RETURNING id");
      for (const x of lifted.rows) await logFamily(c, x.id, 'status', { detail: { to: 'active', ended: true }, scope: 'staff' });
      const due = (await c.query('SELECT id FROM families WHERE closed_at IS NULL AND disband_at <= now()')).rows.map((x) => Number(x.id));
      for (const id of due) {
        try {
          await c.query('BEGIN');
          const f = (await c.query('SELECT name FROM families WHERE id = $1 AND closed_at IS NULL AND disband_at <= now() FOR UPDATE', [id])).rows[0];
          if (f) closed.push({ id, name: f.name, members: await closeFamily(c, id, 'disbanded') });
          await c.query('COMMIT');
        } catch (e) {
          await c.query('ROLLBACK');
          console.error('family disband', id, e.message);
        }
      }
      lap('rest');
    } finally {
      await c.query('SELECT pg_advisory_unlock(746101)');
    }
  } finally {
    c.release();
  }
  if (Object.values(took).reduce((a, b) => a + b, 0) > Number(process.env.FAMILY_SWEEP_WARN_MS ?? 5000)) console.warn('family sweep slow', JSON.stringify(took));
  for (const x of closed) notify(x.members, { title: x.name, body: 'Aile dağıldı. Yeni bir aileye katılabilir ya da kendi aileni kurabilirsin.', data: { type: 'family_closed', family: String(x.id) } });
  return counted;
}

let timer = null;
export function startFamilySweep() {
  const run = () => familySweep().catch((e) => console.error('family sweep', e.message));
  timer ??= setInterval(run, Number(env.FAMILY_SWEEP_MS ?? 60_000));
  timer.unref();
  // The first count soon after start, so the lists aren't empty for a minute after a deploy.
  setTimeout(run, 2_000).unref();
}
export const stopFamilySweep = () => (clearInterval(timer), (timer = null));

