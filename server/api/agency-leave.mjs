// Ajanstan ayrılma (owners, 10 Dec 2026): a streamer asks to leave her agency. The agency lets her go free, names a
// fee in whole diamonds (she pays it, or withdraws), or the request times out (later tasks). Here: the streamer's side.
//
//   POST /api/agency/leave          { note?, ref }  → { leave }
//   GET  /api/agency/leave                          → { leave, withdrawable, nextAt }
//   POST /api/agency/leave/withdraw { id }          → { leave }
//   POST /api/agency/leave/pay      { id, ref }     → { leave }
//   GET  /api/agency/leaves?id=<agency>             → { leaves }   (the agency's own team only, leaves.manage)
//   POST /api/agency/leaves/decide  { id, leaveId, mode: 'free'|'paid', fee? } → { leave }
//
// Rules: at most one request per leave_policy.cooldown_hours (counted from the last request's creation, whatever
// became of it); an agency owner can't leave (close the agency first); the fee is paid with unlocked diamonds only
// (spendDiamonds) and lands in the agency's own ledger for the commission period it was paid in.
import { HttpError, REF, UUID, assertClean, auth, db, readJson, text, tx } from './core.mjs';
import { agencyRow, audit, accessOf, e4, fmt4, notice, periodOf, refusal, settingsAt } from './agency-lib.mjs';
import { unlinkStreamer } from './agency-ops.mjs';
import { center, notOwnAgency } from './agency-admin.mjs';
import { diamondState, spendDiamonds } from './wallet.mjs';
import { notify } from './push.mjs';

const bad = (m) => {
  throw new HttpError(400, m);
};
const uuid = (v) => (typeof v === 'string' && UUID.test(v) ? v : bad('Geçersiz talep'));
const ref = (v) => (typeof v === 'string' && REF.test(v) ? v : bad('Geçersiz istek kimliği'));

const ROW = `SELECT l.*, g.name AS agency_name, g.code AS agency_code, g.owner_id AS agency_owner
               FROM agency_leaves l JOIN agencies g ON g.id = l.agency_id`;

/** What the streamer sees: the agency by name and code, never its server id. */
const view = (r) => ({
  id: r.id,
  status: r.status,
  outcome: r.outcome ?? null,
  fee: r.fee === null ? null : Number(r.fee),
  note: r.note ?? null,
  createdAt: r.created_at,
  decidedAt: r.decided_at ?? null,
  paidAt: r.paid_at ?? null,
  agency: { name: r.agency_name, code: r.agency_code },
});

const OPEN = "('pending', 'awaiting_payment')";

async function ctx(c, req) {
  return { u: await auth(req, { q: c }), s: (await settingsAt(c)).values };
}

/** When the next request may be made: the last request's creation plus the cooldown; null when it may be now. */
async function nextAtOf(c, userId, s) {
  const r = await c.query(
    `SELECT created_at + make_interval(hours => $2) AS at FROM agency_leaves WHERE streamer_id = $1 AND created_at + make_interval(hours => $2) > now() ORDER BY created_at DESC LIMIT 1`,
    [userId, s.leave_policy.cooldown_hours],
  );
  return r.rows[0]?.at ?? null;
}

/**
 * Ends the streamer's membership because of an accepted leave (free, paid, timeout or by the centre): closes the
 * link ('leave'), completes the row, audits, and tells the streamer. The caller holds the leave row's lock.
 */
export async function finishLeave(c, leave, outcome, actor) {
  // She must still be in this agency (a move or removal since the request makes it void); lock order: user, leave, link.
  const link = (await c.query('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL FOR UPDATE', [leave.streamer_id])).rows[0];
  if (link?.agency_id !== leave.agency_id) throw new HttpError(409, 'Yayıncı artık bu ajansta değil');
  await unlinkStreamer(c, leave.streamer_id, 'leave');
  await c.query("UPDATE agency_leaves SET status = 'completed', outcome = $2 WHERE id = $1", [leave.id, outcome]);
  await audit(c, actor, 'leave.complete', 'agency', leave.agency_id, { after: { leave: leave.id, streamer: leave.streamer_id, outcome } });
  const name = leave.agency_name ?? (await c.query('SELECT name FROM agencies WHERE id = $1', [leave.agency_id])).rows[0]?.name ?? 'Ajans';
  notify([leave.streamer_id], { title: 'Ajanstan ayrıldın', body: `${name} ajansından ayrıldın.`, data: { type: 'agency_leave' } });
}

/**
 * Scheduled part (agency-admin.mjs runJobs): an open request whose streamer is no longer in this agency is
 * cancelled; a pending one nobody answered in decision_days is completed free; one day before that the agency is
 * reminded once. Each request in its own transaction, so one bad row never blocks the step.
 */
export async function leaveJobs(s) {
  const out = { leaveTimeouts: 0, leaveReminders: 0, leaveCancelled: 0 };
  const days = s.leave_policy.decision_days;
  const each = async (sql, vals, fn) => {
    for (const { id, streamer_id } of (await db.query(sql, vals)).rows) {
      try {
        // Lock order: the streamer's user row, the leave row (re-checked), then the link.
        await tx(async (c) => {
          await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [streamer_id]);
          await fn(c, id);
        });
      } catch (e) {
        console.error('agency leave job', id, String(e?.message ?? e).slice(0, 200));
      }
    }
  };
  const cancel = async (c, id, note, from) => {
    const r = await c.query(`UPDATE agency_leaves SET status = 'cancelled', decided_at = now(), decision_note = $2 WHERE id = $1 AND status IN ${OPEN} RETURNING agency_id`, [id, note]);
    if (r.rowCount) await audit(c, null, 'leave.cancel', 'agency', r.rows[0].agency_id, { before: { status: from }, after: { leave: id, status: 'cancelled' }, reason: note });
    return r.rowCount > 0;
  };
  // Stale: the streamer has no open link to this agency any more.
  await each(
    `SELECT l.id, l.streamer_id FROM agency_leaves l WHERE l.status IN ${OPEN}
        AND NOT EXISTS (SELECT 1 FROM agency_streamers m WHERE m.streamer_id = l.streamer_id AND m.agency_id = l.agency_id AND m.ended_at IS NULL)`,
    [],
    async (c, id) => {
      const l = (await c.query(`SELECT status FROM agency_leaves WHERE id = $1 AND status IN ${OPEN} FOR UPDATE`, [id])).rows[0];
      if (l && (await cancel(c, id, 'Yayıncı artık bu ajansta değil', l.status))) out.leaveCancelled++;
    },
  );
  // Timeout: no answer in decision_days → free.
  await each("SELECT id, streamer_id FROM agency_leaves WHERE status = 'pending' AND created_at < now() - make_interval(days => $1::int)", [days], async (c, id) => {
    const l = (await c.query(`${ROW} WHERE l.id = $1 AND l.status = 'pending' FOR UPDATE OF l`, [id])).rows[0];
    if (!l) return;
    try {
      await c.query('SAVEPOINT lv');
      await finishLeave(c, l, 'timeout', null);
      await c.query('RELEASE SAVEPOINT lv');
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      await c.query('ROLLBACK TO SAVEPOINT lv');
      await cancel(c, id, `Süresi doldu; tamamlanamadı: ${e.message}`.slice(0, 300), 'pending');
      out.leaveCancelled++;
      return;
    }
    const who = (await c.query('SELECT name FROM users WHERE id = $1', [l.streamer_id])).rows[0]?.name ?? 'Yayıncı';
    await notice(c, l.agency_id, 'transfer', `${who} için süre doldu, ayrılış ücretsiz onaylandı`, `Talebe ${days} gün içinde cevap verilmediği için yayıncı ücretsiz ayrıldı.`);
    out.leaveTimeouts++;
  });
  // Reminder: one day before the deadline, once.
  await each(
    "SELECT id, streamer_id FROM agency_leaves WHERE status = 'pending' AND reminded_at IS NULL AND created_at < now() - make_interval(days => greatest($1::int - 1, 0))",
    [days],
    async (c, id) => {
      const l = (await c.query("SELECT l.*, u.name AS streamer_name FROM agency_leaves l JOIN users u ON u.id = l.streamer_id WHERE l.id = $1 AND l.status = 'pending' AND l.reminded_at IS NULL FOR UPDATE OF l", [id])).rows[0];
      if (!l) return;
      await c.query('UPDATE agency_leaves SET reminded_at = now() WHERE id = $1', [id]);
      await notice(c, l.agency_id, 'transfer', `${l.streamer_name} için ayrılma talebinin süresi yarın doluyor`, 'Cevap verilmezse yayıncı ücretsiz ayrılır.');
      const owner = (await c.query('SELECT owner_id FROM agencies WHERE id = $1', [l.agency_id])).rows[0]?.owner_id;
      if (owner) notify([owner], { title: 'Ayrılma talebi', body: `${l.streamer_name} için süre yarın doluyor.`, data: { type: 'agency_leave', agency: l.agency_id } });
      out.leaveReminders++;
    },
  );
  return out;
}

/** Own agency only (never a parent's view rights): the owner or staff holding leaves.manage, else 403. */
async function manage(c, u, agencyId) {
  const a = await agencyRow(c, agencyId);
  const acc = await accessOf(c, u);
  if (!acc.agency.get(a.id)?.has('leaves.manage')) throw await refusal(c, u.id, 'leaves.manage', 'agency', a.id, 'Bu işlem için bu ajansta yetkin yok');
  return a;
}

export const agencyLeaveRoutes = {
  async 'POST /api/agency/leave'(req) {
    const b = await readJson(req);
    const rf = ref(b.ref);
    return tx(async (c) => {
      const x = await ctx(c, req);
      // The user lock comes first: a concurrent retry with the same ref waits here, then finds the committed row.
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [x.u.id]);
      // The same request sent twice (a retry after a lost answer) is the one already made.
      const again = (await c.query(`${ROW} WHERE l.ref = $1`, [rf])).rows[0];
      if (again) {
        if (again.streamer_id !== x.u.id) throw new HttpError(409, 'Bu istek kimliği kullanılmış');
        return { leave: view(again) };
      }
      if (!x.s.leave_policy.enabled) throw new HttpError(409, 'Ajanstan ayrılma talebi şu an kapalı');
      const note = b.note === undefined || b.note === null || b.note === '' ? null : await assertClean(text(b.note, 3, 300, 'Not'), x.u, 'agency.leave', 'note');
      if ((await c.query("SELECT 1 FROM agencies WHERE owner_id = $1 AND status IN ('draft', 'pending', 'approved', 'suspended')", [x.u.id])).rowCount) throw new HttpError(409, 'Ajans sahibi ayrılamaz; önce ajansını kapat');
      const link = (await c.query('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL FOR UPDATE', [x.u.id])).rows[0];
      if (!link) throw new HttpError(409, 'Bir ajansta değilsin');
      if ((await c.query(`SELECT 1 FROM agency_leaves WHERE streamer_id = $1 AND status IN ${OPEN}`, [x.u.id])).rowCount) throw new HttpError(409, 'Zaten açık bir ayrılma talebin var');
      const next = await nextAtOf(c, x.u.id, x.s);
      if (next) throw Object.assign(new HttpError(409, 'Yeni bir ayrılma talebini en erken belirtilen zamandan sonra açabilirsin'), { extra: { nextAt: next } });
      const id = (await c.query('INSERT INTO agency_leaves (streamer_id, agency_id, note, ref) VALUES ($1, $2, $3, $4) RETURNING id', [x.u.id, link.agency_id, note, rf])).rows[0].id;
      await audit(c, x.u.id, 'leave.request', 'agency', link.agency_id, { after: { leave: id } });
      await notice(c, link.agency_id, 'transfer', `${x.u.name} ajanstan ayrılmak istiyor`, `Talebi ${x.s.leave_policy.decision_days} gün içinde cevaplamazsan yayıncı ücretsiz ayrılır.`);
      const owner = (await c.query('SELECT owner_id FROM agencies WHERE id = $1', [link.agency_id])).rows[0]?.owner_id;
      if (owner) notify([owner], { title: 'Ayrılma talebi', body: `${x.u.name} ajanstan ayrılmak istiyor.`, data: { type: 'agency_leave', agency: link.agency_id } });
      return { leave: view((await c.query(`${ROW} WHERE l.id = $1`, [id])).rows[0]) };
    });
  },

  async 'GET /api/agency/leave'(req) {
    const x = await ctx(db, req);
    const r = await db.query(`${ROW} WHERE l.streamer_id = $1 AND l.status IN ${OPEN} ORDER BY l.created_at DESC LIMIT 1`, [x.u.id]);
    // The latest one when none is open, so the app can say how it ended.
    const row = r.rows[0] ?? (await db.query(`${ROW} WHERE l.streamer_id = $1 ORDER BY l.created_at DESC LIMIT 1`, [x.u.id])).rows[0];
    return { leave: row ? view(row) : null, withdrawable: (await diamondState(db, x.u.id)).withdrawable, nextAt: await nextAtOf(db, x.u.id, x.s) };
  },

  async 'POST /api/agency/leave/withdraw'(req) {
    const b = await readJson(req);
    const id = uuid(b.id);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const l = (await c.query(`${ROW} WHERE l.id = $1 AND l.streamer_id = $2 FOR UPDATE OF l`, [id, x.u.id])).rows[0];
      if (!l) throw new HttpError(404, 'Talep bulunamadı');
      if (l.status === 'withdrawn') return { leave: view(l) };
      if (!['pending', 'awaiting_payment'].includes(l.status)) throw new HttpError(409, 'Bu talep artık geri çekilemez');
      await c.query("UPDATE agency_leaves SET status = 'withdrawn' WHERE id = $1", [id]);
      await audit(c, x.u.id, 'leave.withdraw', 'agency', l.agency_id, { before: { status: l.status }, after: { leave: id } });
      await notice(c, l.agency_id, 'transfer', `${x.u.name} ayrılma talebini geri çekti`, '');
      return { leave: view((await c.query(`${ROW} WHERE l.id = $1`, [id])).rows[0]) };
    });
  },

  async 'POST /api/agency/leave/pay'(req) {
    const b = await readJson(req);
    const id = uuid(b.id);
    ref(b.ref);
    return tx(async (c) => {
      const x = await ctx(c, req);
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [x.u.id]);
      const l = (await c.query(`${ROW} WHERE l.id = $1 AND l.streamer_id = $2 FOR UPDATE OF l`, [id, x.u.id])).rows[0];
      if (!l) throw new HttpError(404, 'Talep bulunamadı');
      // Paid already (a retry): the finished leave, nothing taken twice.
      if (l.status === 'completed' && l.outcome === 'paid') return { leave: view(l) };
      if (l.status !== 'awaiting_payment') throw new HttpError(409, 'Bu talepte ödenecek bir ücret yok');
      const link = (await c.query('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL FOR UPDATE', [x.u.id])).rows[0];
      if (link?.agency_id !== l.agency_id) {
        // She left by another road meanwhile: the request is void (written after the rollback, so it stays).
        throw Object.assign(new HttpError(409, 'Artık bu ajansta değilsin'), {
          afterRollback: async (q) => {
            const r = await q.query("UPDATE agency_leaves SET status = 'cancelled', decided_at = now(), decision_note = $2 WHERE id = $1 AND status = 'awaiting_payment' RETURNING agency_id", [id, 'Yayıncı artık bu ajansta değil']);
            if (r.rowCount) await audit(q, null, 'leave.cancel', 'agency', r.rows[0].agency_id, { before: { status: 'awaiting_payment' }, after: { leave: id, status: 'cancelled' }, reason: 'Yayıncı artık bu ajansta değil' });
          },
        });
      }
      const fee = Number(l.fee);
      // Whole diamonds from the unlocked ones (locked ones and a fine's debt count as in every spend).
      await spendDiamonds(c, x.u.id, fee, 'Ajanstan ayrılma ücreti', `leave:${id}`);
      const period = periodOf(new Date(), x.s.commission_period);
      await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, note) VALUES ($1,'leave_fee',$2,$3,$4,$5)", [l.agency_id, fmt4(e4(fee)), `leave:${id}:get`, period, 'Ayrılma ücreti (alınan)']);
      await c.query('UPDATE agency_leaves SET paid_at = now() WHERE id = $1', [id]);
      await finishLeave(c, l, 'paid', x.u.id);
      await notice(c, l.agency_id, 'transfer', `${x.u.name} ücreti ödedi ve ayrıldı`, `${fee.toLocaleString('tr-TR')} elmas ajans defterine yazıldı.`);
      return { leave: view((await c.query(`${ROW} WHERE l.id = $1`, [id])).rows[0]) };
    });
  },

  async 'GET /api/agency/leaves'(req) {
    const x = await ctx(db, req);
    const a = await manage(db, x.u, new URL(req.url, 'http://x').searchParams.get('id'));
    const r = await db.query(
      `SELECT l.*, g.name AS agency_name, g.code AS agency_code, g.owner_id AS agency_owner, u.name AS streamer_name, u.public_no::text AS streamer_no
         FROM agency_leaves l JOIN agencies g ON g.id = l.agency_id JOIN users u ON u.id = l.streamer_id
        WHERE l.agency_id = $1 ORDER BY (l.status IN ${OPEN}) DESC, l.created_at DESC LIMIT 200`,
      [a.id],
    );
    return { leaves: r.rows.map((l) => ({ ...view(l), streamer: { name: l.streamer_name, publicNo: l.streamer_no } })) };
  },

  async 'POST /api/agency/leaves/decide'(req) {
    const b = await readJson(req);
    const leaveId = uuid(b.leaveId);
    if (b.mode !== 'free' && b.mode !== 'paid') bad('Karar ücretsiz ya da ücretli olmalı');
    // Whole diamonds, at least 1, no upper limit.
    if (b.mode === 'paid' && !(Number.isSafeInteger(b.fee) && b.fee >= 1)) bad('Ücret en az 1 tam elmas olmalı');
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await manage(c, x.u, b.id);
      const pre = (await c.query('SELECT streamer_id FROM agency_leaves WHERE id = $1 AND agency_id = $2', [leaveId, a.id])).rows[0];
      if (!pre) throw new HttpError(404, 'Talep bulunamadı');
      if (pre.streamer_id === x.u.id) throw await refusal(c, x.u.id, 'leaves.decide', 'agency', a.id, 'Kendi talebine karar veremezsin');
      // Lock order: the streamer's user row, then the leave row (then the link, in finishLeave).
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [pre.streamer_id]);
      const l = (await c.query(`${ROW} WHERE l.id = $1 FOR UPDATE OF l`, [leaveId])).rows[0];
      if (l.status !== 'pending') throw new HttpError(409, 'Bu talep için karar verilmiş ya da talep kapanmış');
      await c.query('UPDATE agency_leaves SET decided_by = $2, decided_at = now() WHERE id = $1', [leaveId, x.u.id]);
      if (b.mode === 'free') {
        await finishLeave(c, l, 'free', x.u.id);
      } else {
        await c.query("UPDATE agency_leaves SET status = 'awaiting_payment', fee = $2, fee_set_by = $3, fee_set_at = now() WHERE id = $1", [leaveId, b.fee, x.u.id]);
        await audit(c, x.u.id, 'leave.fee', 'agency', a.id, { after: { leave: leaveId, streamer: l.streamer_id, fee: b.fee } });
        notify([l.streamer_id], { title: 'Ayrılma ücreti', body: `Ayrılma ücreti: ${b.fee.toLocaleString('tr-TR')} elmas`, data: { type: 'agency_leave' } });
      }
      return { leave: view((await c.query(`${ROW} WHERE l.id = $1`, [leaveId])).rows[0]) };
    });
  },

  // Centre side (panel): fee-waiting and recently timed-out requests, or any status.
  async 'GET /api/admin/agency/leaves'(req) {
    await center(db, req, 'agencies.manage');
    const q = new URL(req.url, 'http://x').searchParams;
    const status = q.get('status');
    if (status && !['pending', 'awaiting_payment', 'completed', 'withdrawn', 'cancelled'].includes(status)) bad('Geçersiz durum');
    const where = [];
    const vals = [];
    if (status) where.push(`l.status = $${vals.push(status)}`);
    if (q.get('attention') === '1') where.push("((l.status = 'completed' AND l.outcome = 'timeout' AND l.created_at > now() - interval '30 days') OR l.status = 'awaiting_payment')");
    const r = await db.query(
      `SELECT l.*, g.name AS agency_name, g.code AS agency_code, g.owner_id AS agency_owner, u.name AS streamer_name, u.public_no::text AS streamer_no
         FROM agency_leaves l JOIN agencies g ON g.id = l.agency_id JOIN users u ON u.id = l.streamer_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY l.created_at DESC LIMIT 200`,
      vals,
    );
    return { leaves: r.rows.map((l) => ({ ...view(l), streamer: { name: l.streamer_name, publicNo: l.streamer_no } })) };
  },

  // The centre steps in (reason required, audited): lower the fee, let her go free, or close the request.
  async 'POST /api/admin/agency/leaves/act'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      // Who first (401/403 before any 400, admin-sweep), then what.
      const x = await center(c, req, 'agencies.manage');
      const leaveId = uuid(b.leaveId);
      if (!['lower', 'free', 'close'].includes(b.action)) bad('Geçersiz işlem');
      const reason = text(b.reason, 3, 300, 'Gerekçe');
      if (b.action === 'lower' && !(Number.isSafeInteger(b.fee) && b.fee >= 1)) bad('Ücret en az 1 tam elmas olmalı');
      const pre = (await c.query('SELECT streamer_id, agency_id FROM agency_leaves WHERE id = $1', [leaveId])).rows[0];
      if (!pre) throw new HttpError(404, 'Talep bulunamadı');
      // Money decisions on the person's own agency are refused (panel#7).
      if (b.action !== 'close') await notOwnAgency(c, x.u, pre.agency_id);
      // Lock order: the streamer's user row, then the leave row (re-checked), then the link (finishLeave).
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [pre.streamer_id]);
      const l = (await c.query(`${ROW} WHERE l.id = $1 FOR UPDATE OF l`, [leaveId])).rows[0];
      const was = { status: l.status, fee: l.fee === null ? null : Number(l.fee) };
      const stale = () => new HttpError(409, 'Bu talep artık bu işleme uygun değil');
      let body;
      let push = null;
      if (b.action === 'lower') {
        if (l.status !== 'awaiting_payment') throw stale();
        if (b.fee >= Number(l.fee)) bad('Yeni ücret mevcut ücretten küçük olmalı');
        await c.query('UPDATE agency_leaves SET fee = $2, fee_set_by = $3, fee_set_at = now() WHERE id = $1', [leaveId, b.fee, x.u.id]);
        body = `Yönetim ayrılma ücretini ${b.fee.toLocaleString('tr-TR')} elmasa düşürdü`;
        push = 'Ayrılma ücreti düştü';
      } else if (b.action === 'free') {
        if (!['pending', 'awaiting_payment'].includes(l.status)) throw stale();
        await c.query('UPDATE agency_leaves SET decided_by = $2, decided_at = now(), decision_note = $3 WHERE id = $1', [leaveId, x.u.id, reason]);
        await finishLeave(c, l, 'admin_free', x.u.id);
        body = 'Yönetim ayrılışını ücretsiz onayladı';
      } else {
        if (!['pending', 'awaiting_payment'].includes(l.status)) throw stale();
        await c.query("UPDATE agency_leaves SET status = 'cancelled', decided_by = $2, decided_at = now(), decision_note = $3 WHERE id = $1", [leaveId, x.u.id, reason]);
        body = 'Yönetim ayrılma talebini kapattı';
        push = 'Ayrılma talebi kapandı';
      }
      const after = (await c.query(`${ROW} WHERE l.id = $1`, [leaveId])).rows[0];
      await audit(c, x.u.id, `leave.${b.action}`, 'leave', leaveId, { before: was, after: { status: after.status, outcome: after.outcome ?? null, fee: after.fee === null ? null : Number(after.fee) }, reason });
      const who = (await c.query('SELECT name FROM users WHERE id = $1', [l.streamer_id])).rows[0]?.name ?? 'Yayıncı';
      await notice(c, l.agency_id, 'transfer', `${who}: ${body}`, reason);
      // 'free' already pushed "Ajanstan ayrıldın" through finishLeave.
      if (push) notify([l.streamer_id], { title: push, body, data: { type: 'agency_leave' } });
      return { leave: view(after) };
    });
  },
};
