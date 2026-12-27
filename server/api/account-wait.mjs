// Hesap silmede geri dönüş süresi (owners, 24 Dec 2026; docs/HESAP_SILME.md): the wait itself, what every way in to an
// account asks of it. The request, the erasure when the days are over and the panel's list are account-delete.mjs's.
//
// A waiting account has users.deleted_at set, as an erased one's, and users.erase_at, the moment it will be erased:
//   - to everyone else it is a deleted account. Every query that leaves deleted accounts out leaves it out as it is, and
//     what reads a person by their id alone finds "Silinmiş hesap" with no photo: name and photo wait in erase_hold;
//   - nothing of it is erased: balances, items, messages, follows, bonds, family, room, number, sign-in ways;
//   - its number, addresses and phone stay its own: nobody opens another account with them meanwhile (auth.mjs);
//   - a sign-in finds it (canSignIn). An older app's sign-in brings it back at once, since it has no screen to ask on; an
//     app that sends `askRestore` gets 403 { code: 'delete_pending', eraseAt, restoreToken } and asks the person first.
import { HttpError, db, env, tx } from './core.mjs';
import { forgetPlace } from './nearby.mjs';
import { systemNotice } from './system-notices.mjs';

/** Days an account waits after "Hesabı sil"; 0 erases at once. */
export const DELETE_DAYS = (() => {
  const n = Number(env.ACCOUNT_DELETE_DAYS ?? 7);
  return Number.isInteger(n) && n >= 0 && n <= 60 ? n : 7;
})();

/** "31 Aralık": the day `at` falls on in Türkiye. */
export const dayText = (at) => new Date(at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', timeZone: 'Europe/Istanbul' });

/** What others see of a person by the id alone, hidden while the account waits (migration 323). */
const HELD = ['name', 'avatar_url', 'avatar_anim_url'];

/** Puts account `id` (its row locked by the caller, not deleted) on the wait; returns when it will be erased. */
export async function holdAccount(c, id) {
  const r = await c.query(
    `UPDATE users SET erase_hold = jsonb_build_object(${HELD.map((k) => `'${k}', ${k}`).join(', ')}),
            name = 'Silinmiş hesap', avatar_url = NULL, avatar_anim_url = NULL,
            deleted_at = now(), erase_at = now() + make_interval(days => $2)
      WHERE id = $1 RETURNING erase_at`,
    [id, DELETE_DAYS],
  );
  // The phone's location goes at once, not after the wait (nearby.mjs).
  await forgetPlace(c, id);
  return r.rows[0].erase_at;
}

/** Audit row of the account's own deletion steps (audit_events keeps who and when, nothing personal). */
export const auditDelete = (q, id, action, detail = {}) => q.query('INSERT INTO audit_events (actor, action, target, detail) VALUES ($1, $2, $1, $3)', [id, action, JSON.stringify(detail)]);

/**
 * Brings a waiting account back as it was and tells it so; returns its row. An account another sign-in brought back a
 * moment ago is returned as it is; one the sweep erased meanwhile is refused (signing in again opens a new one).
 */
export async function restoreAccount(id) {
  const back = await tx(async (c) => {
    const u = (await c.query('SELECT deleted_at, erase_at FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!u || (u.deleted_at && !u.erase_at)) throw Object.assign(new HttpError(409, 'Bu hesabın süresi doldu ve silindi. Yeniden giriş yaparsan yeni bir hesap açılır.'), { extra: { code: 'account_gone' } });
    if (!u.deleted_at) return null;
    const r = await c.query(
      `UPDATE users SET ${HELD.map((k) => `${k} = erase_hold->>'${k}'`).join(', ')}, erase_hold = NULL, deleted_at = NULL, erase_at = NULL WHERE id = $1 RETURNING *`,
      [id],
    );
    await c.query("DELETE FROM sessions WHERE user_id = $1 AND scope = 'restore'", [id]);
    await auditDelete(c, id, 'delete_cancelled', { requestedAt: u.deleted_at });
    return { user: r.rows[0], requestedAt: u.deleted_at };
  });
  if (!back) return (await db.query('SELECT * FROM users WHERE id = $1', [id])).rows[0];
  await systemNotice({
    target: id,
    category: 'security',
    push: false,
    ref: `delete-cancelled:${new Date(back.requestedAt).getTime()}`,
    title: 'Hesabını silme isteğin iptal oldu',
    body: 'Yeniden giriş yaptığın için hesabın silinmeyecek; her şey bıraktığın gibi duruyor.\nYine de silmek istersen Ayarlar › Hesabı sil’e dokunman yeterli.',
    link: '/ayarlar',
  });
  return back.user;
}
