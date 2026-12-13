// Tek cihaz (owners, 13 Dec 2026): one account is open on one phone at a time. A sign-in (auth.mjs signedIn) ends
// the account's other app sessions at once, wherever the old phone is in the app, not only when it next enters a room:
//   - the old session is refused from then on: its row is ended (expires_at = now()) and marked replaced_at, so its
//     next call gets 401 { code: 'signed_in_elsewhere' } (core.mjs auth) and the app opens the sign-in screen with
//     "Hesabına başka bir cihazdan giriş yapıldı" (app lib/api);
//   - the old phone's open live line hears { type: 'signed_out', why: 'elsewhere' } and is closed (live-line.mjs), so
//     an app that is open signs out within a second instead of at its next poll;
//   - the account is taken out of the voice rooms it is in (room_presence), so the old phone stops speaking and
//     listening there even if it never reads the line (LiveKit itself only drops it when the new phone enters the
//     same room, with the same identity: the bug the owners saw).
// A web store session (scope 'store', web-store-routes.mjs) and an appeal session (scope 'appeal') are not ended: the
// first is a browser's shop sign-in, the second only reads a ban. The ended rows stay until they would have expired
// anyway (the device list GET /api/sessions shows only live ones), and keep last_seen_at for the "online" counts.
import { db } from './core.mjs';
import { endSessionLines } from './live-line.mjs';
import { removeFromVoice } from './live.mjs';

/** 401 code for a session another sign-in ended (core.mjs auth, app lib/api). */
export const SIGNED_IN_ELSEWHERE = 'signed_in_elsewhere';

/**
 * Ends `uid`'s other app sessions (every 'full' one but `keepHash`, the hash of the session just opened). Returns how
 * many were ended. Never fails the sign-in: the line and the voice rooms are best effort.
 */
export async function endOtherSessions(uid, keepHash) {
  const r = await db.query(
    `UPDATE sessions SET expires_at = now(), replaced_at = now()
      WHERE user_id = $1 AND token_hash <> $2 AND scope = 'full' AND expires_at > now() RETURNING token_hash`,
    [uid, keepHash],
  );
  if (!r.rowCount) return 0;
  endSessionLines(uid, new Set(r.rows.map((x) => x.token_hash)), { type: 'signed_out', why: 'elsewhere' });
  const rooms = await db.query('SELECT DISTINCT room FROM room_presence WHERE identity = $1', [String(uid)]).catch(() => ({ rows: [] }));
  for (const x of rooms.rows) await removeFromVoice(x.room, String(uid));
  return r.rowCount;
}
