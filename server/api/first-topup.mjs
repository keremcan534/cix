// The first real payment of an account, told once (owners, 2 Jan 2027; docs/GOOGLE_OLCUMU.md): the app of a person who
// allowed Google ölçümü asks here whether to send Google "sc_first_paid_topup". The server decides, never the screen.
//
//   POST /api/me/first-topup { ref, age }   → { first, over }
//     ref: the app's own random number for this account on this phone; age: seconds since the person's permission
//     first: send it now. over: this account has nothing to tell, now or later, so the app stops asking.
//
// - The first payment is the account's oldest row of `purchases` that isn't a test or sandbox one: a store's or the card's,
//   each written once per transaction after the server verified it. A Coins Bank load, a gift or a promotion has no such row.
// - One row an account (primary key), whoever asks first: two payments at once, a repeated notice, another phone or a second
//   install get no second yes. The same ref gets the same yes again, so an answer lost on the way isn't lost for good.
// - Paid before the permission, paid more than RECENT ago or given back: never told.
// - No amount, product or person is in the answer. Nothing here touches the coins; if it fails, they are long there.
import { HttpError, auth, db, limit, readJson } from './core.mjs';

const RECENT_S = 7 * 86_400;

export const firstTopupRoutes = {
  async 'POST /api/me/first-topup'(req) {
    const me = await auth(req);
    limit(`first-topup:${me.id}`, 30);
    const { ref, age } = await readJson(req);
    if (typeof ref !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(ref) || !Number.isSafeInteger(age) || age < 0) throw new HttpError(400, 'Geçersiz istek');
    const told = async () => (await db.query('SELECT ref FROM first_topup_claims WHERE user_id = $1', [me.id])).rows[0];
    const before = await told();
    if (before) return { first: before.ref === ref, over: true };
    const paid = (
      await db.query(
        `SELECT id, status = 'credited' AND created_at >= now() - make_interval(secs => $2) AS fits
           FROM purchases WHERE user_id = $1 AND platform <> 'test' AND NOT sandbox ORDER BY created_at, id LIMIT 1`,
        [me.id, Math.min(age, RECENT_S)],
      )
    ).rows[0];
    if (!paid) return { first: false, over: false };
    if (!paid.fits) return { first: false, over: true };
    await db.query('INSERT INTO first_topup_claims (user_id, ref) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING', [me.id, ref]);
    return { first: (await told())?.ref === ref, over: true };
  },
};
