// "Hesabı sil" (docs/HESAP_SILME.md): the request, the erasure once the wait is over, and the panel's list of the
// accounts that wait. The wait itself is account-wait.mjs's; what an erasure takes away is social.mjs eraseAccount's.
//
//   DELETE /api/me                    → { deleted: true, eraseAt } (eraseAt null: erased at once, ACCOUNT_DELETE_DAYS=0)
//   GET    /api/admin/users/deleting  → { users, total, days } (admins and the panel: who waits, the next to go first)
//
//   ACCOUNT_DELETE_DAYS       the wait (7; 0 erases at once, as it was before 24 Dec 2026)
//   ACCOUNT_ERASE_SWEEP_MS    how often the accounts whose days are over are looked for (default 5 min)
//
// An admin's own delete (Panel › Kullanıcılar › Sil, admin.mjs) doesn't wait.
import { DELETE_DAYS, auditDelete, holdAccount } from './account-wait.mjs';
import { assertRecentSignIn } from './auth.mjs';
import { HttpError, auth, db, env, publicNoOf, tx } from './core.mjs';
import { removeFromVoice } from './live.mjs';
import { removeUserFiles } from './media.mjs';
import { autoCloseRoom } from './room-autoclose.mjs';
import { eraseAccount, leaveNow } from './social.mjs';

/**
 * Takes the account off everything that is live now and starts its wait; returns when it will be erased. A second
 * request at the same moment finds the wait begun and answers its day.
 */
async function startWait(id) {
  const { eraseAt, rooms, seen } = await tx(async (c) => {
    const u = (await c.query('SELECT deleted_at, erase_at FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (u.deleted_at) return { eraseAt: u.erase_at, rooms: [], seen: [] };
    await leaveNow(c, id);
    const eraseAt = await holdAccount(c, id);
    await auditDelete(c, id, 'delete_requested', { eraseAt });
    return {
      eraseAt,
      rooms: (await c.query('SELECT id FROM rooms WHERE owner = $1 AND closed_at IS NULL', [id])).rows,
      seen: (await c.query('SELECT DISTINCT room FROM room_presence WHERE identity = $1', [String(id)])).rows,
    };
  });
  // Out of the voice rooms, and their own room rests: it keeps its admins, members and settings for their return, and
  // nobody opens it meanwhile (rooms.mjs openRefusal). Best effort: the request itself is done.
  for (const x of seen) await removeFromVoice(x.room, String(id));
  for (const x of rooms) await autoCloseRoom(x.id, { reason: 'owner_gone' }).catch((e) => console.error('account wait: room', e.message));
  return eraseAt;
}

/** Erases the accounts whose wait is over, each in its own transaction; returns how many went. */
export async function eraseDue() {
  const due = await db.query('SELECT id FROM users WHERE erase_at <= now() ORDER BY erase_at LIMIT 200');
  let n = 0;
  for (const { id } of due.rows) {
    try {
      const gone = await tx(async (c) => {
        // Read again under the lock: a sign-in may have brought it back meanwhile (account-wait.mjs restoreAccount).
        const u = (await c.query('SELECT phone FROM users WHERE id = $1 AND erase_at <= now() FOR UPDATE', [id])).rows[0];
        if (!u) return false;
        await eraseAccount(c, id, u.phone);
        return true;
      });
      if (!gone) continue;
      n++;
      removeUserFiles(id);
    } catch (e) {
      // It stays due: the next sweep tries again.
      console.error('account erase', e.message);
    }
  }
  return n;
}

let timer = null;
let running = null;
export function startEraseSweep() {
  const sweep = () => (running ??= eraseDue().catch((e) => console.error('account erase sweep', e.message)).finally(() => (running = null)));
  void sweep();
  timer ??= setInterval(sweep, Math.max(100, Number(env.ACCOUNT_ERASE_SWEEP_MS) || 300_000));
  timer.unref();
}
export const stopEraseSweep = () => (clearInterval(timer), (timer = null));

export const accountDeleteRoutes = {
  async 'DELETE /api/me'(req) {
    const u = await auth(req);
    // With every way in: only a recent sign-in, never a session that may have been taken (audit auth#4).
    assertRecentSignIn(u);
    if (DELETE_DAYS > 0) return { deleted: true, eraseAt: await startWait(u.id) };
    await tx((c) => eraseAccount(c, u.id, u.phone));
    // Their photos and music leave the storage too, once the account is gone.
    removeUserFiles(u.id);
    return { deleted: true, eraseAt: null };
  },

  /** What staff may be asked about an account that waits: what it holds, and what of ours hangs on it. */
  async 'GET /api/admin/users/deleting'(req) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const r = await db.query(
      `SELECT u.public_no, u.erase_hold->>'name' AS name, u.deleted_at, u.erase_at, u.created_at, u.coins, u.diamonds,
              (SELECT a.name FROM agencies a WHERE a.owner_id = u.id AND a.status IN ('approved', 'suspended') ORDER BY a.created_at LIMIT 1) AS agency,
              (SELECT f.name FROM families f WHERE f.leader = u.id AND f.closed_at IS NULL LIMIT 1) AS family,
              (SELECT count(*)::int FROM withdrawals w WHERE w.user_id = u.id AND w.status = 'pending') AS withdrawals,
              count(*) OVER () AS total
         FROM users u WHERE u.erase_at IS NOT NULL ORDER BY u.erase_at, u.id LIMIT 500`,
    );
    return {
      users: r.rows.map((x) => ({
        publicNo: publicNoOf(x),
        name: x.name,
        requestedAt: x.deleted_at,
        eraseAt: x.erase_at,
        createdAt: x.created_at,
        coins: Number(x.coins),
        diamonds: Number(x.diamonds),
        // The open agency they own and the family they lead: nobody else takes it over by itself.
        agency: x.agency,
        family: x.family,
        withdrawals: x.withdrawals,
      })),
      total: Number(r.rows[0]?.total ?? 0),
      days: DELETE_DAYS,
    };
  },
};
