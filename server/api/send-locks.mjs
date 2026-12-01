// The accounts a paid gift touches, locked before anything is written (gifts.mjs): the sender and the recipients, in
// id order, as every money route locks people.
//
// FOR NO KEY UPDATE, not FOR UPDATE: it still waits for (and holds off) every money route's FOR UPDATE on the same
// people, but it lets a foreign-key check on them through (FOR KEY SHARE). A room action of the sender or the
// recipient (a poll, a mic invite: rows that point at the room and at them) would otherwise wait for the gift while
// holding the room's row, which the gift's Patron koltuğu then waits for: a deadlock (review of Güncelleme 7).
//
// The room owner's row is not taken: room XP no longer writes it inside the gift (room-xp-add.mjs). Holding it from
// the first statement made every gift of a room wait for the one before it from start to end (half a busy room's
// gift throughput), and its FOR UPDATE stopped the owner's own room actions behind the gifts.
/**
 * Locks `ids` (the sender first, then the recipients) in id order. True when every one of `ids` is there and not
 * deleted.
 */
export async function lockSendAccounts(c, ids) {
  ids = ids.map((x) => String(x).toLowerCase());
  const rows = (await c.query('SELECT id, deleted_at FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE', [[...new Set(ids)].sort()])).rows;
  return ids.every((id) => rows.some((r) => r.id === id && !r.deleted_at));
}
