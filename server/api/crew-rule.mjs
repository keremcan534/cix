// Ekip test hesapları: who they are, in SQL, and what a refusal says (docs/EKIP_TEST.md; crew.mjs makes and ends them).
//
// A test account (a row in crew_accounts, migration 315; it stays when the test ends) lives behind a wall:
// - nothing of value passes between it and a real account, and its money never leaves the app. The database refuses
//   that itself (triggers crew_wall, codes CW001 and CW002), whichever route or job writes the row; crewErrorOf gives
//   the sentence. The routes people meet first (withdraw, sell-diamonds, invites, agencies) also say it up front.
// - it is in no ranking, bonus, commission, count or finance record: every such query takes notCrew(<the person>).
// Because of the first, the second only ever has to look at one side: a real person's gifts all come from real people.
// No project imports but HttpError: gift, agency and finance modules all use this.
import { HttpError } from './core.mjs';

/** At most this many live accounts on an Ekip cihazı. */
export const CREW_DEVICE_MAX = 5;

/** Whether account `x` (an SQL expression) is a test account, its test ended or not. */
export function crewSql(x) {
  // A bare user_id would be crew_accounts' own inside the EXISTS, and everyone a test account once there is one.
  if (x === 'user_id') throw new Error(`crewSql(${x})`);
  return `EXISTS (SELECT 1 FROM crew_accounts ca WHERE ca.user_id = ${x})`;
}
/** Whether account `x` is a real one (true for NULL). */
export const notCrew = (x) => `NOT ${crewSql(x)}`;
/** Whether `x` and `y` are on the same side of the wall: both real or both test accounts. */
export const sameSide = (x, y) => `(${crewSql(x)} = ${crewSql(y)})`;
/** Whether viewer `me` may see `x` in a public list: real people always, a test account only another one. */
export const crewSeen = (x, me) => `(${notCrew(x)} OR ${crewSql(me)})`;
/** Whether agency `a` (an alias of agencies) is a test account's. */
export const crewAgencySql = (a) => crewSql(`${a}.owner_id`);
/** Whether account `x` tries role `role` now. */
export const crewRoleSql = (x, role) => `EXISTS (SELECT 1 FROM crew_accounts ca WHERE ca.user_id = ${x} AND ca.role = '${role}' AND ca.ended_at IS NULL)`;

/** Whether `uid` is a test account. */
export const isCrew = async (q, uid) => !!uid && (await q.query('SELECT 1 FROM crew_accounts WHERE user_id = $1', [uid])).rowCount > 0;
/** Which of `ids` are test accounts. */
export async function crewOf(q, ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Set();
  return new Set((await q.query('SELECT user_id FROM crew_accounts WHERE user_id = ANY($1::uuid[])', [list])).rows.map((r) => r.user_id));
}

export const CREW_WALL_CODE = 'crew_wall';
export const CREW_ACCOUNT_CODE = 'crew_account';
/** Said to either side: a real person meets it only by trying to give something to a test account. */
export const CREW_WALL_WHY = 'Bu, ekibin test hesabı: gerçek hesaplarla arasında jeton, elmas, hediye, bağ, aile ya da ajans ilişkisi kurulmaz.';
export const CREW_CASH_WHY = 'Test hesabından para çıkmaz: çekim, elmas bozdurma ve ajans ödemesi kapalı. Buradaki jeton ve elmaslar yalnız deneme içindir.';
export const CREW_BUY_WHY = 'Test hesabıyla gerçek ödeme yapılmaz.';
export const CREW_INVITE_WHY = 'Test hesapları davet ödülüne katılmaz.';

const refusal = (code, why) => Object.assign(new HttpError(403, why), { extra: { code } });
export const crewWall = () => refusal(CREW_WALL_CODE, CREW_WALL_WHY);
export const crewCash = () => refusal(CREW_ACCOUNT_CODE, CREW_CASH_WHY);
export const crewBuy = () => refusal(CREW_ACCOUNT_CODE, CREW_BUY_WHY);
export const crewInvite = () => refusal(CREW_ACCOUNT_CODE, CREW_INVITE_WHY);

/** The refusal of a database error the wall raised (migration 315), or null for any other error. */
export function crewErrorOf(e) {
  if (e?.code === 'CW001') return crewWall();
  if (e?.code === 'CW002') return /(purchases|vip_subscriptions)$/.test(e.message ?? '') ? crewBuy() : crewCash();
  return null;
}

/**
 * Whether a gift `sender` sends in server room `roomId` counts for the room: its level, Patron koltuğu, Oda roketi,
 * Dans Pisti, PK and boards. Only when the sender and the room's owner are on the same side: the prizes of a rocket and
 * the level of a room come from everyone's gifts together. True for a room this server doesn't know.
 */
export async function roomCounts(q, sender, roomId) {
  if (!roomId) return true;
  return (await q.query(`SELECT ${sameSide('r.owner', '$1::uuid')} AS same FROM rooms r WHERE r.id = $2`, [sender, roomId])).rows[0]?.same ?? true;
}
