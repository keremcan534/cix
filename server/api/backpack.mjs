// Çantam: catalog gifts a person got free from a reward the server decided, sent later from the gift panel's Çantam
// shelf without coins.
//
//   GET  /api/backpack                                        → { items, sources }
//   POST /api/backpack/send { to, giftId, count, room, ref }  → { user, replay, total, items }
//
// What fills it (inside the reward's own transaction): Görevler's call task (call-log.mjs, grantBackpack) gives
// backpack_call_task Kalp a day (Canlı ayarlar, live-registry.mjs; 0 stops it), the demo's "Görev ödülü"; Oda roketi
// (room-rocket.mjs, grantBagGift) gives the gift a level's prize names, the app's own or an admin's (owners, 21 Dec
// 2026: party gifts as rocket prizes); Rüzgâr (wind.mjs) the gift its wheel stops on. The demo's other sources (the daily check-in, events) have no reward on the
// server, so nothing else puts gifts in here.
//
// A send takes the gifts out (never below 0, in the same transaction) and makes a gift event, so the room's stage,
// Yankı and the boards count it like any gift. The recipient gets the gift's value in diamonds, locked as diamonds
// from free coins are (channel 'cantam', the store lock: 7 days), never withdrawable at once. In its room it counts as
// one paid with coins does, at its value and wherever it was won (owners, 30 Dec 2026: "hediye hediyedir bu değişiklik
// göstermemeli"; room-gift.mjs): PK, the room's level, Oda roketi, Dans Pisti, Patron koltuğu, the bond between the two
// and a global gift's announcement. No coins moved, so its sender gets no Cömertlik (as with any coins nobody bought)
// and no spending limit counts it. No agency commission: its income event is a 'bonus' (agency-lib.mjs income_types, off by default), which also keeps the
// agency job's backfill from booking the gift as paid income. The receiver rules of a paid gift hold (not myself, no
// deleted account, no block either way, no hidden gift); a send is only in a server room, where the shelf is, and not
// by someone banned from that room (gifts.mjs roomBanned).
// Kept while the account exists and deleted with it (social.mjs eraseAccount): what is in the backpack and each move
// in and out. The gift events stay as accounting records like any gift.
import { recordIncome } from './agency-lib.mjs';
import { GIFTS, GIFT_COUNTS } from './catalog.mjs';
import { HttpError, REF, auth, blockedBetween, db, int, limit, readJson, selfUser, tx, userId } from './core.mjs';
import { addBondCoins } from './bonds.mjs';
import { bagGiftOf, giftOf } from './custom-gifts.mjs';
import { announceGlobalGift } from './global-gifts.mjs';
import { ROOM, announceGift, giftBatch, liveKitRoom, roomBanned } from './gifts.mjs';
import { BACKPACK_TASK_GIFT } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { countRoomGift, sentRoomGift } from './room-gift.mjs';
import { LOCK_HOURS, giftDiamonds } from './wallet.mjs';
import { WIND_GIFTS } from './wind-rules.mjs';

/** Where gifts come from: the label the panel shows, and the gift and count the live settings give now. */
const SOURCES = {
  call_task: { label: 'Görev ödülü', gift: () => BACKPACK_TASK_GIFT, count: (s) => s.backpackCallTask },
  // Given by the launch itself (grantBagGift), not by the live settings.
  rocket: { label: 'Oda roketi ödülü', gift: () => null, count: () => 0 },
  // The wheel's own draw (wind.mjs).
  wind: { label: 'Rüzgâr ödülü', gift: () => null, count: () => 0 },
};

/**
 * What one gift from the bag is worth to who gets it: the app's own at the app's price (a reward keeps the value it was
 * given at: a price changed in Yönetim › Hediyeler doesn't make the bag's gifts worth more), an admin's at its price. One
 * the wheel gives (wind-rules.mjs) is never worth more than its price on the shelf now: the wheel's share is reckoned
 * with that, and c13 is 2.999 there but 19.999 in the app's own list.
 */
const bagPrice = (g) => (WIND_GIFTS.has(g.id) ? Math.min(g.appPrice, g.price) : g.appPrice);
/**
 * A gift Çantam holds and sends now, at bagPrice, under the name it has now; not hidden in Canlı ayarlar.
 * { id, name, price, ... } or undefined.
 */
export function bagGift(id, s = live()) {
  const g = bagGiftOf(id);
  return g && !s.giftsHidden.has(g.id) ? { ...g, price: bagPrice(g) } : undefined;
}

/** What `source` gives now, or null (switched off, or its gift hidden). */
function grantOf(source, s = live()) {
  const x = SOURCES[source];
  const giftId = x?.gift();
  const count = x ? x.count(s) : 0;
  return giftId && GIFTS.has(giftId) && count > 0 && !s.giftsHidden.has(giftId) ? { giftId, count } : null;
}

/** The sources that give something now, for the panel's empty shelf and Görevler. */
const sourcesNow = (s = live()) =>
  Object.entries(SOURCES).flatMap(([key, x]) => {
    const g = grantOf(key, s);
    return g ? [{ key, label: x.label, ...g }] : [];
  });

/**
 * Puts the gifts `source` gives now in `userId`'s backpack, once per `ref` (a repeat adds nothing). In the reward's
 * transaction. Returns { giftId, count } added, or null.
 */
export async function grantBackpack(c, userId, source, ref) {
  const g = grantOf(source);
  if (!g) return null;
  const r = await c.query('INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, source, ref) DO NOTHING RETURNING id', [
    userId,
    g.giftId,
    g.count,
    source,
    ref,
  ]);
  if (!r.rowCount) return null;
  await c.query(
    `INSERT INTO backpack_items (user_id, gift_id, count) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, gift_id) DO UPDATE SET count = backpack_items.count + EXCLUDED.count, updated_at = now()`,
    [userId, g.giftId, g.count],
  );
  return g;
}

/**
 * Puts `count` of `giftId` in `userId`'s backpack from `source` (Oda roketi: 'rocket', Rüzgâr: 'wind'), once per `ref` (a repeat adds
 * nothing). In the reward's transaction; the caller checked the gift (bagGift). Returns { giftId, count } added, or null.
 */
export async function grantBagGift(c, userId, { giftId, count, source, ref }) {
  if (!SOURCES[source] || !(Number.isSafeInteger(count) && count > 0)) throw new TypeError(`grantBagGift: source ${source}, count ${count}`);
  const r = await c.query('INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, source, ref) DO NOTHING RETURNING id', [userId, giftId, count, source, ref]);
  if (!r.rowCount) return null;
  await c.query(
    `INSERT INTO backpack_items (user_id, gift_id, count) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, gift_id) DO UPDATE SET count = backpack_items.count + EXCLUDED.count, updated_at = now()`,
    [userId, giftId, count],
  );
  return { giftId, count };
}

/**
 * What is in my backpack: gifts Çantam may still send (bagGift: the app's, an admin's on the shelves, not hidden), each
 * with where the last of it came from. An admin's gift taken off the shelves waits here until it is back.
 */
export async function itemsOf(q, userId) {
  const s = live();
  const r = await q.query(
    `SELECT i.gift_id, i.count,
            (SELECT m.source FROM backpack_moves m WHERE m.user_id = i.user_id AND m.gift_id = i.gift_id AND m.delta > 0 ORDER BY m.id DESC LIMIT 1) AS source
       FROM backpack_items i WHERE i.user_id = $1 AND i.count > 0 ORDER BY i.gift_id`,
    [userId],
  );
  return r.rows
    .filter((x) => bagGift(x.gift_id, s))
    .map((x) => ({ giftId: x.gift_id, count: x.count, source: x.source, label: SOURCES[x.source]?.label ?? 'Çanta' }));
}

/** The send of mine with this ref, or null: { total } of its gift event. */
async function sentOf(userId, ref) {
  const r = await db.query("SELECT g.total FROM backpack_moves m JOIN gift_events g ON g.id = m.gift_event WHERE m.user_id = $1 AND m.source = 'send' AND m.ref = $2", [userId, ref]);
  return r.rowCount ? { total: Number(r.rows[0].total) } : null;
}

const answer = async (userId, replay, total) => {
  const u = (await db.query('SELECT * FROM users WHERE id = $1', [userId])).rows[0];
  return { user: selfUser(u), replay, total, items: await itemsOf(db, userId) };
};

export const backpackRoutes = {
  async 'GET /api/backpack'(req) {
    const u = await auth(req);
    return { items: await itemsOf(db, u.id), sources: sourcesNow() };
  },

  async 'POST /api/backpack/send'(req) {
    const u = await auth(req);
    // Read once: a send that passed the check before a hide is committed; the next one is refused.
    const s = live();
    const b = await readJson(req);
    if (!REF.test(b.ref ?? '')) throw new HttpError(400, 'Geçersiz istek kimliği');
    // At bagPrice, as bagGift; hidden ones are refused below, under the locks.
    const found = bagGiftOf(b.giftId);
    const gift = found ? { ...found, price: bagPrice(found) } : null;
    if (!gift) throw new HttpError(400, 'Bu hediye artık yok');
    const count = int(b.count ?? 1, 1, 10_000);
    if (!count || !GIFT_COUNTS.includes(count)) throw new HttpError(400, `Adet ${GIFT_COUNTS.join(', ')} olabilir`);
    const to = userId(b.to, 'alıcı');
    if (to === u.id) throw new HttpError(400, 'Kendine hediye gönderemezsin');
    const room = b.room === undefined || b.room === null ? '' : String(b.room);
    const lkRoom = ROOM.test(room) ? liveKitRoom(room) : null;
    if (!lkRoom) throw new HttpError(400, 'Çantadan hediye yalnızca bir odada gönderilir');
    // A copy of a send that went through gets its answer again, before any check that may have changed since.
    const done = await sentOf(u.id, b.ref);
    if (done) return answer(u.id, true, done.total);
    if (await blockedBetween(u.id, to)) throw new HttpError(403, 'Bu kişiye hediye gönderemezsin');
    limit(`backpack:${u.id}`, 60);
    const total = gift.price * count;
    const label = count > 1 ? `${gift.name} ×${count}` : gift.name;
    let eventId = null;
    // When the gift event was made (µs), for the room's Katkı boards (room-contrib.mjs noteRoomGift).
    let eventAt = null;
    // What the room takes of it (room-gift.mjs countRoomGift); null: nothing.
    let counted = null;
    try {
      await tx(async (c) => {
        // Lock both rows in id order, as a paid gift does (gifts.mjs), so two sends at once can't deadlock.
        const locked = await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE', [[u.id, to]]);
        if (locked.rowCount < 2) throw new HttpError(404, 'Alıcı bulunamadı');
        // A copy of this send that committed while this one waited on the locks (sentOf ran before them): its replay,
        // ahead of the hide and ban checks below, as the 23505 path in the catch.
        const sent = await c.query("SELECT 1 FROM backpack_moves WHERE user_id = $1 AND source = 'send' AND ref = $2", [u.id, b.ref]);
        if (sent.rowCount) throw Object.assign(new Error('çanta gönderimi zaten yapıldı'), { code: '23505' });
        if (s.giftsHidden.has(gift.id)) throw new HttpError(400, 'Bu hediye artık yok');
        // Banned from this room: nothing on its stage (as a paid gift, gifts.mjs). A send that went through before the
        // ban got its replay above (sentOf).
        if (await roomBanned(c, lkRoom.slice(4), u.id)) throw new HttpError(403, 'Bu odadan çıkarıldığın için buraya hediye gönderemezsin');
        // The gift event first: a second copy of this request waits on its (sender, ref) and then fails as a replay.
        const g = await c.query("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, room, ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, (extract(epoch FROM created_at) * 1000000)::bigint AS at_us", [
          u.id,
          to,
          gift.id,
          count,
          gift.price,
          total,
          room,
          b.ref,
        ]);
        eventId = Number(g.rows[0].id);
        eventAt = Number(g.rows[0].at_us);
        const left = await c.query('UPDATE backpack_items SET count = count - $3, updated_at = now() WHERE user_id = $1 AND gift_id = $2 AND count >= $3 RETURNING count', [u.id, gift.id, count]);
        if (!left.rowCount) {
          const have = Number((await c.query('SELECT count FROM backpack_items WHERE user_id = $1 AND gift_id = $2', [u.id, gift.id])).rows[0]?.count ?? 0);
          throw Object.assign(new HttpError(409, `Çantanda ${have} ${gift.name} var, bu gönderim için ${count} gerekiyor`), { extra: { code: 'bag_short', have } });
        }
        await c.query("INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref, gift_event) VALUES ($1, $2, $3, 'send', $4, $5)", [u.id, gift.id, -count, b.ref, eventId]);
        // Free value: the store lock, like gifted coins from a free source (wallet.mjs CHANNELS 'cantam').
        const parts = [{ lot: null, channel: 'cantam', amount: total, lockHours: LOCK_HOURS.store }];
        await giftDiamonds(c, { sender: u.id, recipient: to, parts, total, label, ref: b.ref, giftEvent: eventId, reason: `Çanta hediyesi alındı: ${label}` });
        await addBondCoins(c, u.id, to, total, eventId, null);
        counted = await countRoomGift(c, { roomId: lkRoom.slice(4), eventId, at: eventAt, sender: u.id, recipient: to, total });
        // Income without commission ('bonus'); never fails the send (a savepoint inside).
        await recordIncome(c, to, 'bonus', `gift:${eventId}`, total);
      });
    } catch (e) {
      if (e.code !== '23505') throw e;
      // The same ref went first: this send's replay, or another gift's ref (refused, nothing moved).
      const again = await sentOf(u.id, b.ref);
      if (!again) throw new HttpError(409, 'Geçersiz istek kimliği');
      return answer(u.id, true, again.total);
    }
    // The room sees it on stage like any gift. A test account's gift is on no board of a real person's room, nor the
    // reverse (crew-rule.mjs: `counted` is null then).
    await sentRoomGift(counted, () => {
      const packet = { giftId: gift.id, count, from: u.id, to, eventId, ...giftBatch(b.batch), ...(counted?.dance && { dance: { ...counted.dance.dance, up: counted.dance.up } }) };
      announceGift(lkRoom, packet, counted ? { eventId, at: eventAt, from: { id: u.id, name: u.name, avatarUrl: u.avatar_url ?? null }, to, total } : null);
    });
    if (giftOf(gift.id)?.global) void announceGlobalGift({ sender: u.id, to, gift, count, eventId, roomId: lkRoom.slice(4) });
    return answer(u.id, false, total);
  },
};
