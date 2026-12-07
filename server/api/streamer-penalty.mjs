// Yayıncı cezaları (owners, 5 Dec 2026; migration 231, docs/AJANS_HIYERARSI.md): the centre fines a streamer in proven
// cases, in diamonds, as it fines agencies (agency-admin.mjs penalty). Her diamonds can't go below zero, so the fine
// takes the diamonds that may leave now and the rest is a debt (users.fine_debt): while she owes, that many of her
// diamonds can't leave (wallet.mjs diamondState), and every diamond that unlocks or comes in pays it first
// (wallet.mjs settleFineDebt: before any spend, and every 10 minutes here). Locked gift diamonds are never taken.
//
//   GET  /api/admin/agency/streamer-penalty-types        → { types }
//   POST /api/admin/agency/streamer-penalty-types        { id?, name, diamonds, active, sort? } → { type }
//   POST /api/admin/agency/streamer-penalty              { streamer, typeId, diamonds, reason, ref } → { penalty, taken, debt, replay }
//   POST /api/admin/agency/streamer-penalty/cancel       { id, reason } → { penalty, replay }
//   GET  /api/admin/agency/streamer-penalties?streamer=  → { penalties } (newest 200)
//
// Rights as agency fines: fining, cancelling and the types need agencies.ledger, the lists agencies.view. Nobody fines
// an account the panel says is theirs. The streamer gets a SimilarClub Sistem notice (category 'performance' — shown as Uyarı until the app gets its own Ceza category), her agency
// a notice. Older apps see the ledger rows ("Ceza: …", "Ceza borcu ödendi", "Ceza iptal: …") and, when she tries to
// spend held diamonds, the server's sentence.
import { HttpError, REF, UUID, auth, db, env, move, readJson, text, tx } from './core.mjs';
import { accessOf, audit, needPlatform, notice } from './agency-lib.mjs';
import { ownAccounts, panelDetail } from './panel.mjs';
import { systemNotice } from './system-notices.mjs';
import { diamondState, settleFineDebt } from './wallet.mjs';

const bad = (m) => {
  throw new HttpError(400, m);
};
const uuid = (v, what) => (typeof v === 'string' && UUID.test(v) ? v : bad(`Geçersiz ${what}`));
const reasonOf = (v) => text(v, 3, 300, 'Gerekçe');
const fmt = (n) => Number(n).toLocaleString('tr-TR');
export const PENALTY_MAX = 1e10;

async function center(c, req, perm) {
  const u = await auth(req, { q: c });
  const acc = await accessOf(c, u);
  await needPlatform(c, acc, perm, req.url);
  return { u };
}

const typeView = (t) => ({ id: t.id, name: t.name, diamonds: Number(t.diamonds), active: t.active, sort: t.sort, updatedAt: t.updated_at });
const penaltyView = (p) => ({
  id: Number(p.id),
  streamerId: p.user_id,
  agencyId: p.agency_id ?? null,
  typeId: p.type_id,
  typeName: p.type_name,
  diamonds: Number(p.diamonds),
  taken: Number(p.taken),
  reason: p.reason,
  at: p.created_at,
  cancelledAt: p.cancelled_at ?? null,
  cancelReason: p.cancel_reason ?? null,
  debtDropped: p.debt_dropped === null || p.debt_dropped === undefined ? null : Number(p.debt_dropped),
  returned: p.returned === null || p.returned === undefined ? null : Number(p.returned),
});

/** The account row of a streamer, locked as a gift locks its people (send-locks.mjs). */
async function lockAccount(c, id) {
  const r = await c.query('SELECT id, name, public_no, deleted_at FROM users WHERE id = $1 FOR NO KEY UPDATE', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Yayıncı bulunamadı');
  return r.rows[0];
}
const agencyOf = async (c, id) => (await c.query('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [id])).rows[0]?.agency_id ?? null;
const notOwn = (u, id) => {
  if (ownAccounts(u).includes(id)) throw Object.assign(new HttpError(409, 'Bu yayıncı hesabı senin; başka bir yetkili yapsın.'), { extra: { code: 'own_account' } });
};

export const streamerPenaltyRoutes = {
  async 'GET /api/admin/agency/streamer-penalty-types'(req) {
    await center(db, req, 'agencies.view');
    const r = await db.query('SELECT * FROM streamer_penalty_types ORDER BY active DESC, sort, id');
    return { types: r.rows.map(typeView) };
  },

  /** Adds (no id) or changes a kind of fine: its name, default amount (0: typed each time) and whether it can be picked. */
  async 'POST /api/admin/agency/streamer-penalty-types'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      const name = text(b.name, 2, 60, 'Ceza türünün adı');
      if (!Number.isSafeInteger(b.diamonds) || b.diamonds < 0 || b.diamonds > PENALTY_MAX) bad('Varsayılan tutar 0 ya da pozitif bir elmas sayısı olmalı');
      if (typeof b.active !== 'boolean') bad('Açık ya da kapalı seç');
      const sort = b.sort === undefined ? 0 : Number.isSafeInteger(b.sort) && b.sort >= 0 && b.sort <= 1000 ? b.sort : bad('Sıra 0–1000 olmalı');
      // Postgres' lower() in the C locale doesn't fold İ: Turkish names are compared here.
      const key = (v) => v.toLocaleLowerCase('tr-TR');
      const all = await c.query('SELECT id, name FROM streamer_penalty_types WHERE id <> $1', [Number.isSafeInteger(b.id) ? b.id : 0]);
      if (all.rows.some((t) => key(t.name) === key(name))) throw new HttpError(409, 'Bu adla bir ceza türü zaten var');
      let before = null;
      let row;
      if (b.id === undefined || b.id === null) {
        row = (await c.query('INSERT INTO streamer_penalty_types (name, diamonds, active, sort, updated_by) VALUES ($1,$2,$3,$4,$5) RETURNING *', [name, b.diamonds, b.active, sort, x.u.id])).rows[0];
      } else {
        before = (await c.query('SELECT * FROM streamer_penalty_types WHERE id = $1 FOR UPDATE', [Number.isSafeInteger(b.id) ? b.id : 0])).rows[0];
        if (!before) throw new HttpError(404, 'Ceza türü bulunamadı');
        row = (await c.query('UPDATE streamer_penalty_types SET name = $2, diamonds = $3, active = $4, sort = $5, updated_by = $6, updated_at = now() WHERE id = $1 RETURNING *', [b.id, name, b.diamonds, b.active, sort, x.u.id])).rows[0];
      }
      await audit(c, x.u.id, 'streamer.penalty_type', 'penalty_type', String(row.id), { before: before && typeView(before), after: typeView(row) });
      return { type: typeView(row) };
    });
  },

  /**
   * Fines streamer `streamer` `diamonds` of type `typeId` for `reason`, once per `ref`: the diamonds that may leave
   * go now, the rest is her debt.
   */
  async 'POST /api/admin/agency/streamer-penalty'(req) {
    const b = await readJson(req);
    const out = await tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      if (typeof b.ref !== 'string' || !REF.test(b.ref)) bad('Geçersiz istek kimliği');
      const id = uuid(b.streamer, 'yayıncı');
      notOwn(x.u, id);
      const same = (await c.query('SELECT * FROM streamer_penalties WHERE ref = $1', [b.ref])).rows[0];
      if (same) {
        if (same.user_id !== id) throw new HttpError(409, 'Bu istek kimliği başka bir ceza için kullanıldı');
        return { penalty: penaltyView(same), taken: Number(same.taken), debt: (await diamondState(c, id)).debt, replay: true };
      }
      const user = await lockAccount(c, id);
      if (user.deleted_at) throw new HttpError(409, 'Bu hesap silinmiş');
      const t = (await c.query('SELECT * FROM streamer_penalty_types WHERE id = $1', [Number.isSafeInteger(b.typeId) ? b.typeId : 0])).rows[0];
      if (!t || !t.active) bad('Ceza türünü seç');
      if (!Number.isSafeInteger(b.diamonds) || b.diamonds < 1 || b.diamonds > PENALTY_MAX) bad('Ceza tutarını elmas olarak yaz (en az 1)');
      const reason = reasonOf(b.reason);
      // An earlier debt is paid first with what may leave, so this fine takes only what is left.
      await settleFineDebt(c, id);
      const s = await diamondState(c, id);
      const taken = Math.min(b.diamonds, s.withdrawable);
      const agency = await agencyOf(c, id);
      const ins = await c.query(
        'INSERT INTO streamer_penalties (ref, user_id, agency_id, type_id, type_name, diamonds, taken, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (ref) DO NOTHING RETURNING *',
        [b.ref, id, agency, t.id, t.name, b.diamonds, taken, reason, x.u.id],
      );
      // The same ref sent twice at once: the second waits for the first and gets its fine.
      if (!ins.rowCount) {
        const p = (await c.query('SELECT * FROM streamer_penalties WHERE ref = $1', [b.ref])).rows[0];
        return { penalty: penaltyView(p), taken: Number(p.taken), debt: (await diamondState(c, id)).debt, replay: true };
      }
      const p = ins.rows[0];
      const note = `Ceza: ${t.name}`;
      const owed = b.diamonds - taken;
      if (owed > 0) await c.query('UPDATE users SET fine_debt = fine_debt + $2 WHERE id = $1', [id, owed]);
      if (taken > 0) await move(c, id, 'diamond', -taken, note, `ceza:${p.id}`, null, { channel: 'ceza', actor: x.u.id, detail: { penalty: Number(p.id), owed } });
      if (agency)
        await notice(c, agency, 'violation', 'Yayıncına ceza kesildi', `${user.name}: ${t.name}, ${fmt(b.diamonds)} elmas. ${reason}`);
      await audit(c, x.u.id, 'streamer.penalty', 'streamer', id, { after: { penalty: Number(p.id), type: t.name, diamonds: b.diamonds, taken, owed, agency, ...panelDetail(x.u) }, reason });
      return { penalty: penaltyView(p), taken, debt: s.debt + owed, replay: false, notice: { id, title: 'Hesabına ceza kesildi', body: `${t.name}: ${fmt(b.diamonds)} elmas. ${reason}${owed > 0 ? ` Bakiyenden ${fmt(taken)} elmas alındı; kalan ${fmt(owed)} elmas ceza borcun. Gelen elmasların önce bu borcu kapatır, borç bitene kadar elmas çekemez ve bozduramazsın.` : ' Tutar bakiyenden alındı.'}` } };
    });
    if (out.notice) {
      const { id, title, body } = out.notice;
      await systemNotice({ target: id, category: 'performance', title, body, ref: `ceza:${out.penalty.id}` });
      delete out.notice;
    }
    return out;
  },

  /**
   * Cancels fine `id` (an accepted appeal, a mistake): what she still owes of it is dropped and what was paid comes
   * back as diamonds that may leave. With several fines the debt is one sum: up to the fine's amount of it is dropped
   * first, the rest of the amount comes back (so in all she is as if this fine never was).
   */
  async 'POST /api/admin/agency/streamer-penalty/cancel'(req) {
    const b = await readJson(req);
    const out = await tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      if (!Number.isSafeInteger(b.id)) bad('Geçersiz ceza');
      const p0 = (await c.query('SELECT user_id FROM streamer_penalties WHERE id = $1', [b.id])).rows[0];
      if (!p0) throw new HttpError(404, 'Ceza bulunamadı');
      notOwn(x.u, p0.user_id);
      await lockAccount(c, p0.user_id);
      const p = (await c.query('SELECT * FROM streamer_penalties WHERE id = $1 FOR UPDATE', [b.id])).rows[0];
      if (p.cancelled_at) return { penalty: penaltyView(p), replay: true };
      const reason = reasonOf(b.reason);
      const debt = Number((await c.query('SELECT fine_debt FROM users WHERE id = $1', [p.user_id])).rows[0].fine_debt);
      const dropped = Math.min(debt, Number(p.diamonds));
      const returned = Number(p.diamonds) - dropped;
      if (dropped > 0) await c.query('UPDATE users SET fine_debt = fine_debt - $2 WHERE id = $1', [p.user_id, dropped]);
      if (returned > 0) {
        await move(c, p.user_id, 'diamond', returned, `Ceza iptal: ${p.type_name}`, `ceza:${p.id}:iptal`, null, { channel: 'ceza', actor: x.u.id, detail: { penalty: Number(p.id) } });
      }
      const done = (
        await c.query('UPDATE streamer_penalties SET cancelled_at = now(), cancelled_by = $2, cancel_reason = $3, debt_dropped = $4, returned = $5 WHERE id = $1 RETURNING *', [p.id, x.u.id, reason, dropped, returned])
      ).rows[0];
      await audit(c, x.u.id, 'streamer.penalty_cancel', 'streamer', p.user_id, { before: { penalty: Number(p.id), cancelled: false }, after: { cancelled: true, dropped, returned, ...panelDetail(x.u) }, reason });
      const what = [returned > 0 && `${fmt(returned)} elmas bakiyene geri yazıldı`, dropped > 0 && `${fmt(dropped)} elmas ceza borcun silindi`].filter(Boolean).join(', ');
      return { penalty: penaltyView(done), replay: false, notice: { id: p.user_id, title: 'Cezan iptal edildi', body: `${p.type_name}: ${what}. ${reason}` } };
    });
    if (out.notice) {
      const { id, title, body } = out.notice;
      await systemNotice({ target: id, category: 'performance', title, body, ref: `ceza:${out.penalty.id}:iptal` });
      delete out.notice;
    }
    return out;
  },

  /** Fines, newest first: all, or one streamer's (`streamer`). */
  async 'GET /api/admin/agency/streamer-penalties'(req, url) {
    await center(db, req, 'agencies.view');
    const streamer = url.searchParams.get('streamer');
    const r = await db.query(
      `SELECT p.*, s.name AS streamer_name, s.public_no, s.fine_debt, a.name AS agency_name, a.code AS agency_code, u.name AS by_name, cu.name AS cancelled_by_name
         FROM streamer_penalties p JOIN users s ON s.id = p.user_id LEFT JOIN agencies a ON a.id = p.agency_id
         LEFT JOIN users u ON u.id = p.created_by LEFT JOIN users cu ON cu.id = p.cancelled_by
        ${streamer ? 'WHERE p.user_id = $1' : ''} ORDER BY p.id DESC LIMIT 200`,
      streamer ? [uuid(streamer, 'yayıncı')] : [],
    );
    return {
      penalties: r.rows.map((p) => ({
        ...penaltyView(p),
        streamerName: p.streamer_name,
        streamerNo: p.public_no ?? null,
        streamerDebt: Number(p.fine_debt),
        agencyName: p.agency_name ?? null,
        agencyCode: p.agency_code ?? null,
        by: p.by_name,
        cancelledBy: p.cancelled_by_name,
      })),
    };
  },
};

/** Pays every open debt with the diamonds that unlocked since (one account per transaction). */
export async function sweepFineDebts() {
  const r = await db.query('SELECT id FROM users WHERE fine_debt > 0 ORDER BY id LIMIT 500');
  let paid = 0;
  for (const { id } of r.rows) {
    paid += await tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [id]);
      return settleFineDebt(c, id);
    });
  }
  return paid;
}

let timer = null;
/** Every 10 minutes (FINE_DEBT_SWEEP_MS for tests), the first a minute after the start. */
export function startFineDebts() {
  if (timer) return;
  const every = Number(env.FINE_DEBT_SWEEP_MS) || 600_000;
  const schedule = (ms) => {
    timer = setTimeout(async () => {
      await sweepFineDebts().catch((e) => console.error('fine debts', String(e?.message ?? e).slice(0, 200)));
      if (timer) schedule(every);
    }, ms);
    timer.unref?.();
  };
  schedule(Math.min(every, 60_000));
}
export function stopFineDebts() {
  clearTimeout(timer);
  timer = null;
}
