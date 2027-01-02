// Asistanlar for management (owners, 2 Jan 2027: "her şeye gerektiğinde müdahale edebilmemiz gerekiyor"; the panel's
// Ajans ve yayıncı › Asistanlar, docs/AJANS_ASISTANI.md): every agency's assistants in one list, and the questions between
// an owner and an assistant that nobody answers settled by time. The rules and every write are agency-assistants.mjs's:
// staff offer, end and correct through the same functions as the app.
//
//   GET  /api/admin/agency/assistants[?agencyId=]                → { max, answerDays, assistants }
//   GET  /api/admin/agency/assistants/detail?id=                 → { assistant, history }
//   GET  /api/admin/agency/assistants/check?ownerNo=|agencyId=&no= → { agency, person, why }   (before an offer is sent)
//   POST /api/admin/agency/assistants/add    { agencyId, no, pct, reason } → { assistantId }   (an offer: the person accepts)
//   POST /api/admin/agency/assistants/remove { assistantId, reason }       → { removed, offer }
//   POST /api/admin/agency/assistants/share  { assistantId, pct, reason }  → { pct, from, replay }
//
// People are named by their app ID, never the server's. All need agencies.view / agencies.manage.
import { HttpError, auth, db, readJson, text, tx } from './core.mjs';
import { accessOf, agencyRow, audit, d4, needPlatform, nextWeekStart, settingsAt } from './agency-lib.mjs';
import { REMOVAL, centreEnd, changeShare, closeStale, endAssistant, idOf, offerRefusal, offerTo, ownerOfAgency, pctOf, rang, removalView, settlesAt, tell, toldCentreEnd, toldShare } from './agency-assistants.mjs';
import { panelDetail } from './panel.mjs';
import { whoIs } from './public-no.mjs';

const TYPE = 'agency_assistant';
/** Ended ones listed at most (the newest); the open ones are always all there. */
const ENDED_MAX = 500;

async function staff(c, req, perm) {
  const u = await auth(req, { q: c });
  await needPlatform(c, await accessOf(c, u), perm, req.url);
  return { u, s: (await settingsAt(c)).values };
}
const reasonOf = (v) => text(v, 3, 300, 'Gerekçe');

const LIST = `WITH rows AS (
  SELECT x.* FROM agency_assistants x WHERE x.ended_at IS NULL AND ($1::uuid IS NULL OR x.agency_id = $1) AND ($2::bigint IS NULL OR x.id = $2)
  UNION ALL
  (SELECT x.* FROM agency_assistants x WHERE x.ended_at IS NOT NULL AND ($1::uuid IS NULL OR x.agency_id = $1) AND ($2::bigint IS NULL OR x.id = $2) ORDER BY x.ended_at DESC LIMIT ${ENDED_MAX})
), earned AS (SELECT l.assistant_id, sum(l.amount) AS amount FROM agency_assistant_ledger l WHERE l.assistant_id IN (SELECT id FROM rows) GROUP BY 1),
brought AS (SELECT m.agency_id, m.invited_by, count(DISTINCT m.streamer_id)::int AS n, count(*) FILTER (WHERE m.ended_at IS NULL)::int AS now FROM agency_streamers m WHERE m.invited_by IN (SELECT user_id FROM rows) GROUP BY 1, 2)
SELECT x.id, x.agency_id, x.accepted_at, x.ended_at, x.end_reason, x.reminded_at, g.name AS agency_name, g.code AS agency_code, g.status AS agency_status,
       o.name AS owner_name, o.public_no::text AS owner_no, u.name, u.public_no::text AS no, u.deleted_at IS NOT NULL AS deleted,
       greatest((SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = x.user_id), (SELECT max(d.last_seen_at) FROM device_accounts d WHERE d.user_id = x.user_id)) AS seen,
       x.outside OR EXISTS (SELECT 1 FROM agency_streamers m WHERE m.streamer_id = x.user_id AND m.agency_id = x.agency_id AND m.ended_at IS NULL)
                 OR EXISTS (SELECT 1 FROM staff_assignments a WHERE a.user_id = x.user_id AND a.agency_id = x.agency_id AND a.revoked_at IS NULL) AS member,
       f.created_at AS offered_at, coalesce(cur.streamer_pct, f.streamer_pct) AS pct, nxt.streamer_pct AS next_pct, nxt.effective_from AS next_from,
       e.amount AS earned, b.n AS brought, b.now AS brought_now, r.id AS removal_id, r.reminded_at AS removal_reminded
  FROM rows x JOIN agencies g ON g.id = x.agency_id JOIN users u ON u.id = x.user_id LEFT JOIN users o ON o.id = g.owner_id
  LEFT JOIN LATERAL (SELECT s.streamer_pct, s.created_at FROM agency_assistant_shares s WHERE s.assistant_id = x.id ORDER BY s.id LIMIT 1) f ON true
  LEFT JOIN LATERAL (SELECT s.streamer_pct FROM agency_assistant_shares s WHERE s.assistant_id = x.id AND s.effective_from <= least(now(), x.ended_at) ORDER BY s.effective_from DESC, s.id DESC LIMIT 1) cur ON true
  LEFT JOIN LATERAL (SELECT s.streamer_pct, s.effective_from FROM agency_assistant_shares s WHERE s.assistant_id = x.id AND s.effective_from > now() AND x.ended_at IS NULL ORDER BY s.id DESC LIMIT 1) nxt ON true
  LEFT JOIN earned e ON e.assistant_id = x.id
  LEFT JOIN brought b ON b.agency_id = x.agency_id AND b.invited_by = x.user_id
  LEFT JOIN LATERAL (SELECT r.id, r.reminded_at FROM agency_assistant_removals r WHERE r.assistant_id = x.id AND r.status IN ('pending', 'rejected', 'disputed') ORDER BY r.id DESC LIMIT 1) r ON true
 ORDER BY x.ended_at DESC NULLS FIRST, x.assigned_at DESC`;

async function listOf(q, { agencyId = null, id = null }, days) {
  const rows = (await q.query(LIST, [agencyId, id])).rows;
  const open = rows.flatMap((x) => (x.removal_id ? [x.removal_id] : []));
  const removals = new Map(open.length ? (await q.query(`${REMOVAL} WHERE r.id = ANY($1::bigint[])`, [open])).rows.map((r) => [String(r.id), removalView(r)]) : []);
  return rows.map((x) => {
    const removal = x.ended_at ? null : (removals.get(String(x.removal_id)) ?? null);
    // offer: waits for the person; asked: a removal request waits for them; disputed: waits for management.
    const state = x.ended_at ? 'ended' : !x.accepted_at ? 'offer' : removal?.status === 'pending' ? 'asked' : removal?.status === 'disputed' ? 'disputed' : 'active';
    return {
      id: Number(x.id),
      agency: { id: x.agency_id, name: x.agency_name, code: x.agency_code, status: x.agency_status },
      owner: { name: x.owner_name ?? null, no: x.owner_no ?? null },
      assistant: { name: x.name, no: x.no ?? null, deleted: x.deleted },
      pct: x.pct ?? 0,
      upcoming: x.next_from ? { pct: x.next_pct, from: x.next_from } : null,
      offeredAt: x.offered_at ?? null,
      startedAt: x.accepted_at ?? null,
      endedAt: x.ended_at ?? null,
      endReason: x.end_reason ?? null,
      lastSeenAt: x.seen ?? null,
      earned: d4(x.earned),
      brought: { total: x.brought ?? 0, now: x.brought_now ?? 0 },
      // Left the agency with the record still open: earns nothing, holds no place.
      left: !x.ended_at && !x.member,
      state,
      removal,
      waitingSince: state === 'offer' ? x.offered_at : state === 'asked' ? removal.askedAt : null,
      settlesAt: state === 'offer' ? settlesAt(x.offered_at, days, x.reminded_at) : state === 'asked' ? settlesAt(removal.askedAt, days, x.removal_reminded) : null,
    };
  });
}

/** The agency staff named (its own id from its card, or its owner's ID), or null. */
async function agencyOf(q, { agencyId, ownerNo }) {
  if (agencyId) return agencyRow(q, agencyId);
  const owner = await whoIs(ownerNo, q);
  if (!owner) return null;
  return (await q.query("SELECT * FROM agencies WHERE owner_id = $1 AND status IN ('approved', 'suspended', 'pending', 'draft') ORDER BY status = 'approved' DESC, created_at DESC LIMIT 1", [owner.id])).rows[0] ?? null;
}

/** What ties the person to agencies now, for staff to see before an offer. */
const TIES = `SELECT g.name, 'owner' AS kind FROM agencies g WHERE g.owner_id = $1 AND g.status IN ('draft', 'pending', 'approved', 'suspended')
  UNION ALL SELECT g.name, 'streamer' FROM agency_streamers m JOIN agencies g ON g.id = m.agency_id WHERE m.streamer_id = $1 AND m.ended_at IS NULL
  UNION ALL SELECT g.name, 'staff' FROM staff_assignments s JOIN agencies g ON g.id = s.agency_id WHERE s.user_id = $1 AND s.revoked_at IS NULL
  UNION ALL SELECT g.name, CASE WHEN x.accepted_at IS NULL THEN 'offer' ELSE 'assistant' END FROM agency_assistants x JOIN agencies g ON g.id = x.agency_id WHERE x.user_id = $1 AND x.ended_at IS NULL`;

/** The open assignment staff act on, with its agency's row. */
async function openOne(c, id) {
  const r = await c.query('SELECT agency_id FROM agency_assistants WHERE id = $1 AND ended_at IS NULL', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Bu asistanlık bulunamadı ya da zaten sona ermiş');
  return agencyRow(c, r.rows[0].agency_id);
}

export const agencyAssistantAdminRoutes = {
  async 'GET /api/admin/agency/assistants'(req, url) {
    const x = await staff(db, req, 'agencies.view');
    const agencyId = url.searchParams.get('agencyId') || null;
    if (agencyId) await agencyRow(db, agencyId);
    const p = x.s.assistant_policy;
    return { max: p.max, answerDays: p.answer_days, assistants: await listOf(db, { agencyId }, p.answer_days) };
  },

  /** One with its steps, oldest first: who did what (an app person by their side, staff by their panel name). */
  async 'GET /api/admin/agency/assistants/detail'(req, url) {
    const x = await staff(db, req, 'agencies.view');
    const id = idOf(url.searchParams.get('id'));
    const one = (await listOf(db, { id }, x.s.assistant_policy.answer_days))[0];
    if (!one) throw new HttpError(404, 'Asistan bulunamadı');
    const r = await db.query(
      `SELECT l.action, l.after, l.reason, l.created_at, l.actor_id, s.user_id, u.role FROM agency_audit l
         JOIN agency_assistants s ON s.id = $2 LEFT JOIN users u ON u.id = l.actor_id
        WHERE l.target_type = 'agency' AND l.target_id = $1 AND l.action LIKE 'assistant.%' AND l.after->>'assistant' = $2::text AND l.result = 'ok' ORDER BY l.id`,
      [one.agency.id, id],
    );
    const history = r.rows.map((h) => ({
      at: h.created_at,
      action: h.action,
      by: !h.actor_id ? 'system' : h.actor_id === h.user_id ? 'assistant' : h.role === 'admin' ? 'centre' : 'owner',
      staff: h.after?.panelUser?.name ?? null,
      pct: h.after?.pct ?? null,
      from: h.after?.from ?? null,
      note: h.reason || h.after?.note || null,
    }));
    return { assistant: one, history };
  },

  async 'GET /api/admin/agency/assistants/check'(req, url) {
    const x = await staff(db, req, 'agencies.view');
    const q = (k) => url.searchParams.get(k)?.trim() || null;
    const a = q('agencyId') || q('ownerNo') ? await agencyOf(db, { agencyId: q('agencyId'), ownerNo: q('ownerNo') }) : null;
    const u = q('no') ? await whoIs(q('no')) : null;
    const owner = a && (await db.query('SELECT name, public_no::text AS no FROM users WHERE id = $1', [a.owner_id])).rows[0];
    const ties = u ? (await db.query(TIES, [u.id])).rows : [];
    const taken = a ? (await listOf(db, { agencyId: a.id }, x.s.assistant_policy.answer_days)).filter((v) => v.state !== 'ended' && !v.left).length : 0;
    const no = a && u ? await offerRefusal(db, a, u.id, x.s, { staff: true }) : null;
    return {
      agency: a && { id: a.id, name: a.name, code: a.code, owner: owner ?? null, taken, max: x.s.assistant_policy.max },
      person: u && { name: u.name, no: u.public_no === null ? null : String(u.public_no), gender: u.gender ?? null, streamer: ties.some((t) => t.kind === 'streamer'), ties },
      why: !a && q('ownerNo') ? 'Bu ID’nin bir ajansı yok.' : !u && q('no') ? 'Bu ID’de bir hesap yok.' : (no?.message ?? null),
    };
  },

  async 'POST /api/admin/agency/assistants/add'(req) {
    const b = await readJson(req);
    const out = await tx(async (c) => {
      const x = await staff(c, req, 'agencies.manage');
      const reason = reasonOf(b.reason);
      const pct = pctOf(b.pct);
      const a = await agencyRow(c, b.agencyId, true);
      const u = await whoIs(b.no, c);
      if (!u) throw new HttpError(404, 'Bu ID’de bir hesap yok.');
      const o = await offerTo(c, a, u.id, pct, { by: x.u.id, s: x.s, staff: true, reason, extra: panelDetail(x.u) });
      return { ...o, owner: a.owner_id, pct };
    });
    rang(out);
    await tell({ to: out.owner, ref: `asistan:${out.assistant.id}:yonetim`, title: 'Ajansına asistan teklifi gitti', body: `Yönetim ${out.name} kişisine ajansın için %${out.pct} payla asistanlık teklifi gönderdi. Onaylayınca başlar.`, type: TYPE });
    return { assistantId: out.assistant.id };
  },

  async 'POST /api/admin/agency/assistants/remove'(req) {
    const b = await readJson(req);
    const out = await tx(async (c) => {
      const x = await staff(c, req, 'agencies.manage');
      const id = idOf(b.assistantId);
      const reason = reasonOf(b.reason);
      return centreEnd(c, x.u.id, await openOne(c, id), id, { reason, extra: panelDetail(x.u) });
    });
    await toldCentreEnd(out);
    return { removed: true, offer: out.offer };
  },

  async 'POST /api/admin/agency/assistants/share'(req) {
    const b = await readJson(req);
    const out = await tx(async (c) => {
      const x = await staff(c, req, 'agencies.manage');
      const id = idOf(b.assistantId);
      const pct = pctOf(b.pct);
      const reason = reasonOf(b.reason);
      return { pct, ...(await changeShare(c, await openOne(c, id), id, pct, { by: x.u.id, reason, extra: panelDetail(x.u) })) };
    });
    if (out.told) await toldShare(out.told);
    return { pct: out.pct, from: nextWeekStart(new Date()), replay: out.replay };
  },
};

/**
 * Scheduled part (agency-admin.mjs runJobs): a removal request or an offer nobody answered is reminded once a day before
 * its end, then settles: the assistantship ends, the offer closes. A rejected or disputed request has no clock. Each in its
 * own transaction, checked again under its lock, so an answer given meanwhile wins and one bad row never blocks the rest.
 */
export async function assistantJobs(s) {
  const out = { assistantTimeouts: 0, assistantReminders: 0, offerTimeouts: 0, offerReminders: 0 };
  const days = s.assistant_policy.answer_days;
  const each = async (sql, fn) => {
    for (const { id } of (await db.query(sql, [days])).rows) {
      try {
        const told = await tx((c) => fn(c, id));
        for (const m of told ?? []) await tell({ type: TYPE, ...m });
      } catch (e) {
        console.error('agency assistant job', id, String(e?.message ?? e).slice(0, 200));
      }
    }
  };
  const asked = (c, id) => c.query(`${REMOVAL} WHERE r.id = $1 AND r.status = 'pending' FOR UPDATE OF r`, [id]).then((r) => r.rows[0]);
  const offer = (c, id) =>
    c.query('SELECT x.*, u.name, g.name AS agency_name, g.owner_id FROM agency_assistants x JOIN users u ON u.id = x.user_id JOIN agencies g ON g.id = x.agency_id WHERE x.id = $1 AND x.accepted_at IS NULL AND x.ended_at IS NULL FOR UPDATE OF x', [id]).then((r) => r.rows[0]);

  await each("SELECT id FROM agency_assistant_removals WHERE status = 'pending' AND created_at <= now() - make_interval(days => $1::int) AND reminded_at <= now() - interval '1 day' ORDER BY id", async (c, id) => {
    const r = await asked(c, id);
    if (!r) return;
    const ended = await endAssistant(c, r.assistant_id, null, 'timeout');
    await closeStale(c, 'r.assistant_id = $1', [r.assistant_id]);
    if (!ended) return;
    await c.query("UPDATE agency_assistant_removals SET resolution_note = 'Süre doldu: asistan cevap vermedi' WHERE id = $1", [id]);
    await audit(c, null, 'assistant.remove_timeout', 'agency', r.agency_id, { after: { request: Number(id), assistant: Number(r.assistant_id), days } });
    out.assistantTimeouts++;
    return [
      { to: r.user_id, ref: `asistan:${r.assistant_id}:bitti`, title: 'Ajans asistanlığın sona erdi', body: `${r.agency_name}: çıkarma isteğine ${days} gün içinde cevap vermediğin için asistanlığın bitti. Kazandığın elmaslar sende kalır.` },
      { to: (await ownerOfAgency(c, r.agency_id)).owner_id, ref: `asistan:${r.assistant_id}:bitti-sahip`, title: 'Ajans asistanlığı sona erdi', body: `${r.assistant_name} isteğine ${days} gün içinde cevap vermedi; artık ajans asistanın değil. Getirdiği yayıncılar ajansta kalır.` },
    ];
  });
  await each("SELECT id FROM agency_assistant_removals WHERE status = 'pending' AND reminded_at IS NULL AND created_at <= now() - make_interval(days => $1::int - 1) ORDER BY id", async (c, id) => {
    const r = await asked(c, id);
    if (!r || r.reminded_at) return;
    await c.query('UPDATE agency_assistant_removals SET reminded_at = now() WHERE id = $1', [id]);
    out.assistantReminders++;
    return [
      { to: r.user_id, ref: `asistan-cikarma:${id}:hatirlatma`, title: 'Cevabın bekleniyor', body: `${r.agency_name} seni asistanlıktan çıkarmak istiyor. Yarına kadar cevap vermezsen asistanlığın kendiliğinden biter.`, type: 'assistant_removal' },
      { to: (await ownerOfAgency(c, r.agency_id)).owner_id, ref: `asistan-cikarma:${id}:hatirlatma-sahip`, title: 'Asistanlıktan çıkarma isteği', body: `${r.assistant_name} henüz cevap vermedi. Yarına kadar vermezse asistanlığı kendiliğinden biter.` },
    ];
  });

  // An offer's share row keeps when it was sent.
  const sent = '(SELECT min(h.created_at) FROM agency_assistant_shares h WHERE h.assistant_id = x.id)';
  await each(`SELECT x.id FROM agency_assistants x WHERE x.accepted_at IS NULL AND x.ended_at IS NULL AND ${sent} <= now() - make_interval(days => $1::int) AND x.reminded_at <= now() - interval '1 day' ORDER BY x.id`, async (c, id) => {
    const o = await offer(c, id);
    if (!o || !(await endAssistant(c, id, null, 'timeout'))) return;
    await audit(c, null, 'assistant.offer_timeout', 'agency', o.agency_id, { after: { assistant: Number(id), days } });
    out.offerTimeouts++;
    return [
      { to: o.user_id, ref: `asistan:${id}:sure`, title: 'Asistanlık teklifi kapandı', body: `${o.agency_name}: teklife ${days} gün içinde cevap vermediğin için kapandı.` },
      { to: o.owner_id, ref: `asistan:${id}:sure-sahip`, title: 'Asistanlık teklifi kapandı', body: `${o.name} teklifine ${days} gün içinde cevap vermedi; teklif kapandı. İstersen yeniden gönderebilirsin.` },
    ];
  });
  await each(`SELECT x.id FROM agency_assistants x WHERE x.accepted_at IS NULL AND x.ended_at IS NULL AND x.reminded_at IS NULL AND ${sent} <= now() - make_interval(days => $1::int - 1) ORDER BY x.id`, async (c, id) => {
    const o = await offer(c, id);
    if (!o || o.reminded_at) return;
    await c.query('UPDATE agency_assistants SET reminded_at = now() WHERE id = $1', [id]);
    out.offerReminders++;
    return [
      { to: o.user_id, ref: `asistan:${id}:hatirlatma`, title: 'Cevabın bekleniyor', body: `${o.agency_name} sana asistanlık teklif etti. Yarına kadar cevap vermezsen teklif kapanır.`, type: 'assistant_removal' },
      { to: o.owner_id, ref: `asistan:${id}:hatirlatma-sahip`, title: 'Asistanlık teklifi', body: `${o.name} henüz cevap vermedi. Yarına kadar vermezse teklif kapanır.` },
    ];
  });
  return out;
}
