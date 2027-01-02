// Telefonla giriş tanımla (owners, 1 Jan 2027: "telefonuna format atmış tekrar hesabına giriş yapamıyor … telefon numarası
// tanımlayabilelim"). An account opened with Google, Apple or e-mail does not sign in by SMS, its number is only a badge.
// The panel's Süper yönetici names a number for such an account (admin.mjs POST /api/admin/users/phone-login); who proves
// that number with an SMS code within PHONE_LOGIN_DAYS signs in to it (auth.mjs accountFor). Only then is the number
// written to the account, so a wrong one never stands there as verified. Table phone_logins (356).
import { HttpError, canSignIn, db } from './core.mjs';
import { systemNotice } from './system-notices.mjs';

export const PHONE_LOGIN_DAYS = 7;

/** "+905•••••••47": enough to recognise a number, not to read it. */
export const maskedPhone = (p) => (p ? `${p.slice(0, 4)}•••${p.slice(-2)}` : null);
/** "ki•••4@gmail.com": enough for its owner to recognise the address. */
export function maskedEmail(e) {
  if (!e) return null;
  const at = e.lastIndexOf('@');
  const name = e.slice(0, at);
  return name.length < 5 ? `${name.slice(0, 1)}•••${e.slice(at)}` : `${name.slice(0, 2)}•••${name.slice(-1)}${e.slice(at)}`;
}

/** Names `phone` for the account, in the place of one still waiting. Inside a transaction that holds the account's row. */
export async function grantPhoneLogin(c, id, phone) {
  const taken = (await c.query('SELECT 1 FROM users WHERE phone = $1 AND id <> $2', [phone, id])).rowCount;
  if (taken) throw new HttpError(409, 'Bu numara başka bir hesaba bağlı');
  await c.query('DELETE FROM phone_logins WHERE phone = $1 AND user_id <> $2 AND expires_at <= now()', [phone, id]);
  try {
    const r = await c.query(
      `INSERT INTO phone_logins (user_id, phone, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))
       ON CONFLICT (user_id) DO UPDATE SET phone = EXCLUDED.phone, expires_at = EXCLUDED.expires_at, used_at = NULL, created_at = now() RETURNING expires_at`,
      [id, phone, PHONE_LOGIN_DAYS],
    );
    return r.rows[0].expires_at;
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'Bu numara başka bir hesap için tanımlandı ve kodun girilmesi bekleniyor');
    throw e;
  }
}

/** The account waiting for this number, or null. */
export async function phoneLoginFor(phone, q = db, lock = false) {
  const r = await q.query(
    `SELECT u.* FROM phone_logins l JOIN users u ON u.id = l.user_id WHERE l.phone = $1 AND l.expires_at > now() AND ${canSignIn('u')} ${lock ? 'FOR UPDATE OF u' : ''}`,
    [phone],
  );
  return r.rows[0] ?? null;
}

/** Whether the account may sign in by SMS with its own number: a proved grant, or one waiting for that very number. */
export async function phoneLoginOpen(id, phone) {
  return !!(await db.query('SELECT 1 FROM phone_logins WHERE user_id = $1 AND (used_at IS NOT NULL OR (phone = $2 AND expires_at > now()))', [id, phone])).rowCount;
}

/** The number was proved by a code: the grant no longer runs out. */
export const provePhoneLogin = (c, id) => c.query('UPDATE phone_logins SET used_at = now(), phone = NULL WHERE user_id = $1 AND used_at IS NULL', [id]);

/** Tells the account that a number was named for it, so its owner can object. */
export const phoneLoginNotice = (id, phone, until) =>
  systemNotice({
    target: id,
    category: 'security',
    ref: `phone-login:${until.getTime()}`,
    title: 'Hesabına telefonla giriş tanımlandı',
    body: [`Destek ekibi, sonu ${phone.slice(-2)} olan telefon numarasıyla hesabına girilebilmesini sağladı.`, 'Bunu sen istemediysen hemen Destek’e yaz.'].join('\n'),
    link: '/destek',
  });
