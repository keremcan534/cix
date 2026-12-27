// The accounts a paid gift touches, locked before anything is written (gifts.mjs): the sender and the recipients, in
// id order, as every money route locks people. A follow, a message and a room follow lock their two people here too.
//
// FOR NO KEY UPDATE, not FOR UPDATE: it still waits for (and holds off) every money route's FOR UPDATE on the same
// people, but it lets a foreign-key check on them through (FOR KEY SHARE). A room action of the sender or the
// recipient (a poll, a mic invite: rows that point at the room and at them) would otherwise wait for the gift while
// holding the room's row, which the gift's Patron koltuğu then waits for: a deadlock (review of Güncelleme 7).
//
// Never FOR KEY SHARE to hold a person until the transaction ends: Postgres loses that lock when it is taken while
// another transaction's UPDATE is moving the row to a new page (the new copy is written without it). A follow lost its
// first person that way; a block locked them and waited for the second, the follow's foreign key then waited for the
// first, and one of the two failed (40P01, a 500: 26 Dec 2026, test/lost-key-lock.test.mjs). An UPDATE waits for FOR
// NO KEY UPDATE, so that one stays.
//
// The room owner's row is not taken: room XP no longer writes it inside the gift (room-xp-add.mjs). Holding it from
// the first statement made every gift of a room wait for the one before it from start to end (half a busy room's
// gift throughput), and its FOR UPDATE stopped the owner's own room actions behind the gifts.
//
// `also`: other accounts the gift writes, locked with them in the same id order: the agency assistant who brought the
// recipient (agency-lib.mjs assistantToLock), whose share the gift's commission pays into their wallet. Locked only
// there, after the sender, the recipient and the room, it deadlocked with the assistant's own gift to one of them.
/**
 * Locks `ids` (the sender first, then the recipients) and `also` in id order. True when every one of `ids` is there and
 * not deleted (`also` may be missing).
 */
export async function lockSendAccounts(c, ids, also = []) {
  ids = ids.map((x) => String(x).toLowerCase());
  const all = [...new Set([...ids, ...also.filter(Boolean).map((x) => String(x).toLowerCase())])].sort();
  const rows = (await c.query('SELECT id, deleted_at FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE', [all])).rows;
  return ids.every((id) => rows.some((r) => r.id === id && !r.deleted_at));
}
