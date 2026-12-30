// What a room takes of a gift that isn't sent with coins at that moment, as of one that is (gifts.mjs POST
// /api/gifts/send): Oda içi PK or Odalar arası PK, the room's level, Patron koltuğu, Oda roketi, Dans Pisti and, by
// gift_events.room, the Katkı boards and Gelir's sources. Two kinds: a paid bond request sent from the room, once it is
// accepted (bonds.mjs), and a gift from Çantam (backpack.mjs).
import { announceBoss, bossGift } from './boss-seat.mjs';
import { roomCounts } from './crew-rule.mjs';
import { danceGrew, fuelDance } from './dance.mjs';
import { roomBanned } from './gifts.mjs';
import { announceRoom, roomPacket } from './live.mjs';
import { scorePkGift } from './pk.mjs';
import { forgetRoomPk } from './pk-cache.mjs';
import { noteRoomGift } from './room-contrib.mjs';
import { forgetRocket, fuelRocket, launchRockets } from './room-rocket.mjs';
import { addHeldRoomXp, holdRoomXp } from './room-xp-add.mjs';
import { liveKitName } from './rooms.mjs';

/**
 * The room the gift of a request sent from `roomId` belongs to now: that room while it is open and `sender` isn't
 * banned from it, else null (the gift is then one outside a room, as every bond request's was).
 */
export async function roomOfRequest(c, roomId, sender) {
  if (!roomId || !(await c.query('SELECT 1 FROM rooms WHERE id = $1 AND closed_at IS NULL', [roomId])).rowCount) return null;
  return (await roomBanned(c, roomId, sender)) ? null : roomId;
}

/** Inside the transaction, after the coins moved: what the room takes of the gift. → for roomGiftDone; null: nothing. */
export async function countRoomGift(c, { roomId, eventId, at, sender, recipient, total }) {
  if (!roomId || !(total > 0) || !(await roomCounts(c, sender, roomId))) return null;
  await scorePkGift(c, { room: roomId, eventId, sender, recipient, coins: total });
  const xpOwner = await holdRoomXp(c, roomId, eventId, total);
  const boss = await bossGift(c, { roomId, sender, coins: total });
  const rocket = await fuelRocket(c, { roomId, sender, coins: total });
  const dance = await fuelDance(c, { roomId, coins: total });
  return { roomId, eventId, at, sender, recipient, total, xpOwner, boss, rocket, dance };
}

/**
 * After the commit of a gift the room hasn't seen yet (Çantam's): the owner's level first, then `show` (its 'gift'
 * packet), then what it moved, in the order a paid gift does it. `done` null: only shown. Never fails the send.
 */
export async function sentRoomGift(done, show) {
  try {
    const levelUp = done?.xpOwner ? await addHeldRoomXp(done.xpOwner, [done.eventId]) : false;
    show();
    if (!done) return;
    const { roomId, boss, rocket, dance } = done;
    if (levelUp) announceRoom(liveKitName(roomId));
    await announceBoss(roomId, boss);
    if (dance) danceGrew(roomId, dance);
    if (rocket) void launchRockets(roomId, rocket);
  } catch (e) {
    console.error('bag room gift', done?.roomId, String(e?.message ?? e).slice(0, 200));
  }
}

/**
 * After the commit of a bond's gift. The room saw the gift go when it was asked, so no second 'gift' packet plays it again: the phones
 * are only told to read the PK and the room anew.
 */
export async function roomGiftDone(done, from) {
  if (!done) return;
  const { roomId, eventId, at, recipient, total, xpOwner, boss, rocket, dance } = done;
  const name = liveKitName(roomId);
  try {
    if (xpOwner) await addHeldRoomXp(xpOwner, [eventId]);
    noteRoomGift(name, { eventId, at, from, to: recipient, total });
    forgetRocket(name);
    forgetRoomPk(name);
    void roomPacket(name, { type: 'pk', pk: `b${eventId}` }).catch(() => {});
    announceRoom(name);
    await announceBoss(roomId, boss);
    if (dance) danceGrew(roomId, dance);
    if (rocket) void launchRockets(roomId, rocket);
  } catch (e) {
    console.error('bond room gift', roomId, String(e?.message ?? e).slice(0, 200));
  }
}
