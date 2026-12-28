// Yarım kalan kayıt (owners, 29 Dec 2026: "cinsiyet ve doğum tarihi seçmeden kayıt olmasın"; docs/HESAP_SILME.md).
//
// The account is opened at the sign-in and the app asks gender and birth date right after; nobody goes on without them
// (app giris/profil.tsx). Someone who leaves there has an account nobody uses: it is in no count and no list
// (core.mjs unfinishedSql) and is erased here SIGNUP_UNFINISHED_HOURS after the sign-in, with its welcome coins. The
// phone, address, Google or Apple account and the handset are free again: signing in opens a new account.
//
// Never erased: whoever came back in the last hour (they may be at the form now), and any account with something in it
// that the form's screen can't make: a money row besides the welcome coins, a message, a room, an agency, a family, a
// purchase, a sanction, a support ticket. Staff, Coins Bank and test accounts aren't looked at (user-summary.mjs ACCOUNT).
//
//   SIGNUP_UNFINISHED_HOURS   how long the form is waited for (24; 0 erases nobody)
//   ACCOUNT_ERASE_SWEEP_MS    how often they are looked for (account-delete.mjs's own; default 5 min)
import { auditDelete } from './account-wait.mjs';
import { db, env, tx, unfinishedSql } from './core.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { removeUserFiles } from './media.mjs';
import { WELCOME_REF } from './referrals.mjs';
import { eraseAccount } from './social.mjs';
import { ACCOUNT } from './user-summary.mjs';

const HOURS = Math.max(0, Number(env.SIGNUP_UNFINISHED_HOURS ?? 24) || 0);

/** Accounts to erase, over `u`; $1 the Test hesapları's app IDs, $2 the hours, $3 the welcome coins' ref. */
const DUE = `${ACCOUNT} AND ${unfinishedSql('u')} AND u.created_at <= now() - make_interval(hours => $2)
  AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id AND s.last_seen_at > now() - interval '1 hour')
  AND NOT EXISTS (SELECT 1 FROM device_accounts d WHERE d.user_id = u.id AND d.last_seen_at > now() - interval '1 hour')
  AND u.diamonds = 0 AND u.game_coins = 0
  AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.user_id = u.id AND l.ref IS DISTINCT FROM $3)
  AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM store_orders o WHERE o.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.sender = u.id)
  AND NOT EXISTS (SELECT 1 FROM rooms r WHERE r.owner = u.id)
  AND NOT EXISTS (SELECT 1 FROM agencies a WHERE a.owner_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM agency_streamers s WHERE s.streamer_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM agency_assistants s WHERE s.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM family_members f WHERE f.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM user_sanctions s WHERE s.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM support_tickets t WHERE t.user_id = u.id)`;

/** Erases the sign-ups left at the form too long, each in its own transaction; returns how many went. */
export async function eraseUnfinished() {
  if (!HOURS) return 0;
  const args = [testIdsOf(live().testIds) ?? [], HOURS, WELCOME_REF];
  const ids = (await db.query(`SELECT u.id FROM users u WHERE ${DUE} ORDER BY u.created_at LIMIT 200`, args)).rows;
  let n = 0;
  for (const { id } of ids) {
    try {
      const gone = await tx(async (c) => {
        // Everything is read again under the lock: they may have come back and filled in the form meanwhile.
        const u = (await c.query('SELECT phone, created_at FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (!u || !(await c.query(`SELECT 1 FROM users u WHERE u.id = $4 AND ${DUE}`, [...args, id])).rowCount) return false;
        await eraseAccount(c, id, u.phone);
        // Their handset's link too: nobody used this account, so it is no "earlier account" of the phone, and whoever
        // signs up on it again gets the welcome coins this one took away with it (referrals.mjs phoneOf). Nothing is
        // hidden by it: an account with a sanction is never erased here.
        await c.query('DELETE FROM device_accounts WHERE user_id = $1', [id]);
        await auditDelete(c, id, 'signup_unfinished', { signedUpAt: u.created_at });
        return true;
      });
      if (!gone) continue;
      n++;
      removeUserFiles(id);
    } catch (e) {
      // It stays due: the next sweep tries again.
      console.error('unfinished sign-up erase', e.message);
    }
  }
  return n;
}

let timer = null;
let running = null;
export function startUnfinishedSweep() {
  const sweep = () => (running ??= eraseUnfinished().catch((e) => console.error('unfinished sign-up sweep', e.message)).finally(() => (running = null)));
  void sweep();
  timer ??= setInterval(sweep, Math.max(100, Number(env.ACCOUNT_ERASE_SWEEP_MS) || 300_000));
  timer.unref();
}
export const stopUnfinishedSweep = () => (clearInterval(timer), (timer = null));
