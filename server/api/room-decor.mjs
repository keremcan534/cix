// Oda Süslemesi (the picture behind a server room's stage) and Oda Kapağı (the picture on the room's card in lists).
// They are two things: the background is free, paid or the owner's own picture; the cover is a free upload.
//
//   GET  /api/rooms/decor?room=[&bgs=2]                        → { decor }                       (owner or Süper Yönetici)
//   POST /api/rooms/decor/pick   { room, pick: 'free', bgId }  → { room, decor }   bgId: a free background, null = the theme's stage
//   POST /api/rooms/decor/pick   { room, pick: 'custom' | sku } → { room, decor }  what the owner has: their picture, a paid one
//   POST /api/rooms/decor/buy    { room, sku, price, days?, bgs?, ref } → { user, replay, room, decor }   (owner; a paid background)
//   POST /api/rooms/decor/custom { room, url, price?, ref? }   → { user?, replay?, charged, room, decor }   (owner)
//   POST /api/rooms/decor/custom/rank { room, url }            → { replay, room, decor }         (owner; Rütbe: özel oda arka planı)
//   POST /api/rooms/decor/custom/remove { room }               → { room, decor }                 (owner)
//   POST /api/rooms/cover        { room, url | null }          → { room }                        (owner or Süper Yönetici)
//   POST /api/rooms/cover/animated { room, url }               → { room, decor, replay }         (owner; Rütbe: dinamik oda kapağı)
//   POST /api/rooms/cover/animated/remove { room }             → { room, decor, removed }        (owner)
//   GET  /api/admin/rooms/background?room=                     (staff) → { room, owner, url, until }
//   POST /api/admin/rooms/background/remove { room, reason }   (staff) → { removed }
//   POST /api/admin/rooms/cover/remove      { room, reason }   (staff) → { removed }
//
// Who: the owner or a Süper Yönetici picks what the room shows and changes the cover (the rule the room's name
// and bulletin have); only the owner pays, and only the owner uploads, replaces or removes their own picture.
// Ücretsiz: room-bgs.mjs (the app's catalog.mjs ROOM_COVERS as the panel has them, and the panel's own), each opened by
//   the room's level, kept on the room (rooms.bg_id).
// Ücretli: room-bgs.mjs (the app's catalog.mjs ROOM_BGS as the panel has them, and the panel's own), bought for a
//   term (or for good) and owned like a shop item (economy.mjs entitlements, kind 'roombg'): a re-buy adds to the
//   term, a store refund takes the item back, account deletion revokes it, the panel deleting it refunds the rest.
// Older APKs (no bgs=2): their settings list only the app's own backgrounds they draw (the free ones as before, the
//   paid ones with a term), with the server's names, prices and days, which they show and send back; a purchase
//   that names no price, a background whose term the panel changed (they never send the days they showed), or one
//   they couldn't have shown (an admin's, one for good), is update_required.
//   The new app (bgs=2) gets every background with its name, picture and days (null: for good) and sends the days it
//   showed too: a moved price or term is price_changed. The room's `background` carries the picture's address when
//   the background has one (an older app reads `url` only for the owner's own picture, so it draws its compiled art).
// Özel: the owner pays the live price (5.000 jeton) and their own picture is the room's background for the live
//   number of days (30). In that time they replace it without paying again (3 a minute, CUSTOM_CHANGES a day) and may
//   remove it. A picture staff take down for breaking the rules ends the term with it, without a refund.
// What a room shows is worked out on every read (backgroundOf): a term that ended is not shown, so the room is back
// on its last free background at once; the sweep then deletes an ended picture's file within minutes, and a closed
// room's cover. Every change tells the phones in the room to read it again (live.mjs announceRoom).
// What was paid for belongs to the owner, not to one room (room_decor): it follows them into a room they open again.
// There is no automatic check of what a picture shows: people report the room and staff remove the picture here.
// Özel oda arka planı (Rütbe RANK_CUSTOM_ROOM_BACKGROUND, rank-media.mjs; the owners' decision, RUTBE_FAZ_PLANI #12):
//   outside a term, an owner whose Rütbe gives it starts a term with their own picture for free (no coins move; the
//   matrix's feeCoins stays 0 until the owners decide otherwise). The term is the paid one's (room_decor custom_*,
//   custom_price 0, custom_ref 'rank:…', which a client's ref can't be): it lasts the live number of days at most and
//   never past the Rütbe's end (rank-media.mjs keeps it there and ends it when the right goes); inside it the picture is
//   replaced or removed as in a paid term. Staff remove it as any owner's picture. The paid purchase is unchanged and
//   isn't open while a Rütbe term runs (already_running), as with a paid one.
// Both of these rights also come with the room's level, from the level the panel's Oda seviyeleri opens them at
//   (rank-media.mjs mediaRight; owners, 1 Jan 2027), with the same routes and terms.
// Dinamik oda kapağı (Rütbe RANK_DYNAMIC_ROOM_COVER, rank-media.mjs): the owner's video or GIF ('animsrc') made into a
//   short animated WebP for the card (anim-media.mjs), its first frame a JPEG put up as the ordinary cover. Phones read
//   the animated one in an added field (coverAnimUrl) while the owner's right holds (rooms.cover_anim_until, kept by
//   rank-media.mjs); older apps and everyone after the right ends see the still cover. A plain cover put up or taken
//   off, staff removing the cover, the room closing or the owner's account going take the animated one with it.
// Kept: room_decor while the account exists (the picture as above); deleted with the account (eraseDecor).
import { seasonalOff } from './calendar.mjs';
import { HttpError, UUID, auth, claimRef, clientIp, db, env, limit, once, readJson, text, tx } from './core.mjs';
import { grantInTx, statusOf } from './economy.mjs';
import { assertOn } from './features.mjs';
import { announceRoom } from './live.mjs';
import { live } from './live-settings.mjs';
import { keyOf, kindMax, readStored, removeFiles, verifyUpload } from './media.mjs';
import { BACKGROUND, COVER, RANK_REF, ahead, assignmentAccess, coverLimits, mediaEnd, mediaRight, rightView } from './rank-media.mjs';
import { imageInfo, makeAnimated } from './anim-media.mjs';
import { PRIVILEGE } from './rank-privilege-rules.mjs';
import { ruleFor } from './rank-privileges.mjs';
import { allRoomBgs, appRoomBg, buyLock, freeRoomBg, paidRoomBg, roomBgItem, roomBgUrl } from './room-bgs.mjs';
// rooms.mjs imports this file too; its functions are only used inside handlers, after both have loaded.
import { liveKitName, rankOf, roomLevel, roomOut, roomRow, withVoiceCounts } from './rooms.mjs';
import { audit } from './sanctions.mjs';
import { spendCoins } from './wallet.mjs';

const OWNER = 3;
const SUPER = 2;
/** How many times a day the owner may replace their picture inside a term. */
export const CUSTOM_CHANGES = 10;
const fmt = (n) => n.toLocaleString('tr-TR');
const err = (status, message, code, extra = {}) => Object.assign(new HttpError(status, message), { extra: { code, ...extra } });

const updateRequired = () => err(409, 'Bu süslemeyi almak için uygulamayı güncelle', 'update_required');

/**
 * What every phone draws behind the stage of a room row read with rooms.mjs ROOM_SELECT: the owner's own picture
 * while its term runs, a paid background while the owner owns it, else the free one (`id` null: the theme's stage).
 */
export function backgroundOf(r) {
  if (r.bg_pick === 'custom' && r.bg_custom_url && r.bg_custom_live) return { kind: 'custom', id: null, url: r.bg_custom_url, until: r.bg_custom_until };
  // Owned now: a term that runs (bg_paid_until) or one for good (bg_paid). `url`: the background's picture when the
  // panel gave it one (null: the app's own art).
  if (r.bg_pick && r.bg_pick !== 'custom' && (r.bg_paid || r.bg_paid_until) && paidRoomBg(r.bg_pick)) return { kind: 'paid', id: r.bg_pick, url: roomBgUrl(r.bg_pick), until: r.bg_paid_until ?? null };
  const id = r.bg_id ?? null;
  return { kind: 'free', id, url: id ? roomBgUrl(id) : null, until: null };
}
/** The same as everyone reads it with the room: what to draw, without when the owner's term ends (that is the
 *  settings' business, for those who may change it). */
export function shownBackground(r) {
  const { kind, id, url } = backgroundOf(r);
  return { kind, id, url };
}

/** One of `me`'s own uploads of `kind`, or a 400. */
function ownUpload(url, kind, me) {
  const key = typeof url === 'string' && url.length <= 500 ? keyOf(url, me.id) : null;
  if (!key || !key.startsWith(`${kind}/`)) throw new HttpError(400, 'Geçersiz görsel');
  return url;
}

const decorRow = async (owner) =>
  (await db.query('SELECT d.*, d.custom_until > now() AS custom_live, d.changes_day = current_date AS changes_today FROM room_decor d WHERE d.owner = $1', [owner])).rows[0] ?? null;
const iso = (t) => (t === null || t === undefined ? null : new Date(t).toISOString());

/** The room as everyone reads it now, and the phones in it told to read it again. */
async function changed(roomId) {
  announceRoom(liveKitName(roomId));
  const [fresh] = await withVoiceCounts([await roomRow(roomId)]);
  return fresh;
}
/** The owner's open room, if any, is told to read itself again (their picture ended or was taken down). */
async function announceOwner(owner) {
  for (const r of (await db.query('SELECT id FROM rooms WHERE owner = $1 AND closed_at IS NULL', [owner])).rows) announceRoom(liveKitName(r.id));
}

/**
 * Oda Süslemesi and Oda Kapağı as the room's settings show them: what is chosen, what may be chosen, the prices.
 * `full` (bgs=2, the new app): every background with its name, picture and days (null: for good) and whether the
 * owner has it; else (an older app) only the app's own it draws, as it always read them.
 */
async function decorOf(room, rank, full = false) {
  const s = live();
  const d = await decorRow(room.owner);
  const st = await statusOf(db, room.owner);
  const level = roomLevel(room.owner_room_xp ?? 0);
  const term = !!d?.custom_live;
  return {
    serverNow: iso(st.now),
    level,
    canEdit: rank >= SUPER,
    owner: rank === OWNER,
    // The free background (null: the theme's stage), what is picked over it, and what the room shows now.
    bgId: room.bg_id ?? null,
    pick: d?.pick ?? null,
    showing: backgroundOf(room),
    free: allRoomBgs()
      .filter((x) => x.section === 'free' && (x.sale || x.id === room.bg_id) && (full || appRoomBg(x.id)))
      .map((x) => ({ id: x.id, minLevel: x.minLevel, open: level >= x.minLevel, ...(full ? { name: x.name, url: x.art?.url ?? null, onSale: x.sale } : {}) })),
    paid: {
      on: !s.roomDecorOff.has('paid'),
      items: allRoomBgs()
        .filter((x) => x.section === 'paid' && (full || (appRoomBg(x.id) && x.days !== null)))
        .map((x) => {
          const has = st.items.get(x.id);
          const base = { sku: x.id, name: x.name, price: x.price, days: x.days, onSale: x.sale && !seasonalOff('roombg', x.id), until: iso(has?.until ?? null) };
          return full ? { ...base, owned: !!has, url: x.art?.url ?? null } : base;
        }),
    },
    custom: {
      on: !s.roomDecorOff.has('custom'),
      price: s.roomBgCustomPrice,
      days: s.roomBgCustomDays,
      // Inside a paid term: its end, the picture (null once removed: a new one costs nothing) and today's changes left.
      until: term ? iso(d.custom_until) : null,
      url: term ? (d.custom_url ?? null) : null,
      changesLeft: term ? Math.max(0, CUSTOM_CHANGES - (d.changes_today ? d.changes : 0)) : CUSTOM_CHANGES,
      // Staff took the last picture down for breaking the rules (shown until the next purchase).
      removed: !term && !!d?.custom_removed_at,
      // Özel oda arka planı (Rütbe): the term running is the Rütbe's, and for the owner the right (an older app reads
      // neither: a Rütbe term looks like a paid one to it, and it replaces or removes the picture as in one).
      rank: term && String(d.custom_ref ?? '').startsWith(RANK_REF),
      rankRight: rank === OWNER ? rightView(await mediaRight(db, room.owner, BACKGROUND)) : null,
    },
    cover: {
      url: room.cover_url ?? null,
      // Dinamik oda kapağı (an older app reads `url` only): the animated one kept, whether it shows now, and for the
      // owner the Rütbe right (null for a Süper Yönetici: it is the owner's) and its limits.
      animUrl: room.cover_anim_url ?? null,
      animShown: !!room.cover_anim_url && ahead(room.cover_anim_until),
      right: rank === OWNER ? rightView(await mediaRight(db, room.owner, COVER)) : null,
      limits: coverLimits(),
    },
  };
}

async function staffOf(req) {
  const u = await auth(req);
  if (u.role !== 'moderator' && u.role !== 'admin') throw new HttpError(403, 'Yetkili hesabı gerekli');
  return u;
}

/** The room and my rank in it, refused unless the room is open and I'm at least `need`. */
async function roomFor(me, id, need, refusal) {
  const room = await roomRow(id);
  const rank = await rankOf(room, me.id);
  if (rank < need) throw new HttpError(403, refusal);
  if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
  return { room, rank };
}
const EDITORS = 'Oda süslemesini ve kapağını oda sahibi veya Süper Yönetici değiştirebilir';

// --- Account deletion and the sweep ------------------------------------------------------------------------------
/**
 * Account deletion (social.mjs eraseAccount, same transaction): their decoration row goes, and so does every room's
 * cover they uploaded (their own rooms' and one they put up as someone's Süper Yönetici). The files themselves go
 * with media.mjs removeUserFiles; a cover someone else uploaded for their room goes with the sweep, once the room
 * is closed.
 */
export async function eraseDecor(c, id) {
  await c.query('DELETE FROM room_decor WHERE owner = $1', [id]);
  await c.query("UPDATE rooms SET cover_url = NULL WHERE cover_url IS NOT NULL AND position('/roomcover/' || $1::text || '/' in cover_url) > 0", [id]);
  await c.query(
    "UPDATE rooms SET cover_anim_url = NULL, cover_anim_until = NULL, cover_anim_src = NULL, cover_anim_at = NULL WHERE cover_anim_url IS NOT NULL AND position('/animcover/' || $1::text || '/' in cover_anim_url) > 0",
    [id],
  );
}

/**
 * What nobody sees any more leaves the storage: an owner's picture whose term ended (their open room is told to
 * read itself again) and the cover of a closed room. Returns how many pictures went.
 */
export async function sweepDecor() {
  const ended = await db.query(
    `UPDATE room_decor d SET custom_url = NULL, pick = CASE WHEN d.pick = 'custom' THEN NULL ELSE d.pick END, updated_at = now()
       FROM (SELECT owner, custom_url FROM room_decor WHERE custom_url IS NOT NULL AND custom_until <= now() ORDER BY custom_until LIMIT 200 FOR UPDATE SKIP LOCKED) old
      WHERE d.owner = old.owner RETURNING old.owner, old.custom_url AS url`,
  );
  removeFiles(ended.rows.map((x) => x.url));
  for (const x of ended.rows) await announceOwner(x.owner);
  const closed = await db.query(
    `UPDATE rooms r SET cover_url = NULL, cover_anim_url = NULL, cover_anim_until = NULL, cover_anim_src = NULL, cover_anim_at = NULL
       FROM (SELECT id, cover_url, cover_anim_url FROM rooms WHERE (cover_url IS NOT NULL OR cover_anim_url IS NOT NULL) AND closed_at IS NOT NULL LIMIT 200 FOR UPDATE SKIP LOCKED) old
      WHERE r.id = old.id RETURNING old.cover_url AS url, old.cover_anim_url AS anim`,
  );
  removeFiles(closed.rows.flatMap((x) => [x.url, x.anim]).filter(Boolean));
  return ended.rowCount + closed.rowCount;
}

let timer = null;
/** ROOM_DECOR_SWEEP_MS: tests run it often; otherwise every 10 minutes. */
export function startDecorSweep() {
  if (timer) return;
  const run = () => sweepDecor().catch((e) => console.error('room decor sweep', e.message));
  const every = Number(env.ROOM_DECOR_SWEEP_MS);
  timer = setInterval(run, Number.isFinite(every) && every >= 100 ? every : 10 * 60_000);
  timer.unref();
  run();
}
export function stopDecorSweep() {
  clearInterval(timer);
  timer = null;
}

// --- Routes ------------------------------------------------------------------------------------------------------
export const roomDecorRoutes = {
  async 'GET /api/rooms/decor'(req, url) {
    const me = await auth(req);
    const room = await roomRow(url.searchParams.get('room'));
    const rank = await rankOf(room, me.id);
    if (rank < SUPER) throw new HttpError(403, EDITORS);
    return { decor: await decorOf(room, rank, url.searchParams.get('bgs') === '2') };
  },

  /**
   * What the room shows: a free background (null: the theme's stage; each opens at its room level), or one of what
   * the owner has (their own picture inside its term, a paid background they own now). The free choice stays on
   * the room as the one it goes back to.
   */
  async 'POST /api/rooms/decor/pick'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { room, rank } = await roomFor(me, b.room, SUPER, EDITORS);
    const full = b.bgs === 2;
    limit(`roomedit:${me.id}`, 30, 'Çok sık değiştirdin, biraz bekle');
    if (b.pick === 'free') {
      const c = b.bgId === null ? null : freeRoomBg(b.bgId);
      if (c === undefined) throw new HttpError(400, 'Geçersiz süsleme');
      // Taken off the list: the rooms that show it keep it, nobody picks it again.
      if (c && !c.sale && room.bg_id !== c.id) throw new HttpError(409, 'Bu süsleme artık sunulmuyor');
      if (c && roomLevel(room.owner_room_xp ?? 0) < c.minLevel) throw new HttpError(403, `Bu süsleme Lv.${c.minLevel} odada açılır`);
      await db.query('UPDATE rooms SET bg_id = $2 WHERE id = $1', [room.id, c ? c.id : null]);
      await db.query('UPDATE room_decor SET pick = NULL, updated_at = now() WHERE owner = $1 AND pick IS NOT NULL', [room.owner]);
    } else if (b.pick === 'custom') {
      const d = await decorRow(room.owner);
      if (!d?.custom_live || !d.custom_url) throw new HttpError(409, 'Özel süsleme yok ya da süresi doldu');
      await db.query("UPDATE room_decor SET pick = 'custom', updated_at = now() WHERE owner = $1", [room.owner]);
    } else {
      const item = paidRoomBg(b.pick);
      if (!item) throw new HttpError(400, 'Geçersiz süsleme');
      if (!(await statusOf(db, room.owner)).items.has(item.id)) throw new HttpError(403, 'Bu süsleme oda sahibinde yok ya da süresi doldu');
      await db.query('INSERT INTO room_decor (owner, pick) VALUES ($1, $2) ON CONFLICT (owner) DO UPDATE SET pick = $2, updated_at = now()', [room.owner, item.id]);
    }
    const fresh = await changed(room.id);
    return { room: roomOut(fresh), decor: await decorOf(fresh, rank, full) };
  },

  /**
   * The owner buys a paid background for its term, at the server's price (`price` is what the app showed), and the
   * room shows it at once. One transaction: the item, the charge and the pick land together or not at all. Reward
   * coins may pay, as in the shop. Stops with Mağaza (features.mjs 'shop') and with its own live switch. Price 0:
   * taken for free (nothing charged). `bgs: 2` (the new app) sends the days it showed (null: for good) too; an older
   * app is held to the app's own backgrounds with a term (see the top).
   */
  async 'POST /api/rooms/decor/buy'(req) {
    const me = await auth(req);
    limit(`buy:${me.id}`, 30);
    const b = await readJson(req);
    const { room, rank } = await roomFor(me, b.room, OWNER, 'Ücretli süslemeyi yalnızca oda sahibi satın alır');
    const full = b.bgs === 2;
    const sku = typeof b.sku === 'string' ? b.sku : '';
    // A deleted one still goes in: a retry of a purchase that went through gets its replay.
    if (!paidRoomBg(sku) && !appRoomBg(sku) && !/^rbg[0-9]{1,9}$/.test(sku)) throw new HttpError(400, 'Geçersiz süsleme');
    assertOn('shop');
    if (live().roomDecorOff.has('paid')) throw err(503, 'Ücretli süslemeler şu an satışta değil', 'decor_off');
    const out = await once(me.id, 'coin', b.ref, async (c) => {
      const u = (await c.query('SELECT coins FROM users WHERE id = $1 FOR UPDATE', [me.id])).rows[0];
      await claimRef(c, me.id, 'coin', b.ref);
      // After the ref claim (a retry of a purchase that went through gets its replay), and holding the background's
      // row, so the panel deleting it waits for this purchase and refunds it.
      const held = await buyLock(c, sku);
      const x = paidRoomBg(sku);
      if (!x || !held) throw err(409, 'Bu süsleme artık satışta değil', 'gone');
      if (!x.sale) throw err(409, 'Bu süsleme yakında satışa çıkacak', 'not_on_sale');
      // A seasonal one (calendar.mjs) only in its season; after the ref claim, as the shop's.
      if (seasonalOff('roombg', x.id)) throw err(409, `${x.name} dönemi dışında; dönemi gelince yeniden satışa çıkar`, 'off_season');
      const moved = () => err(409, `Fiyat değişti: şimdi ${fmt(x.price)} jeton, ${x.days ? `${x.days} gün` : 'süresiz'}`, 'price_changed', { price: x.price, days: x.days });
      if (full) {
        if (!(Number.isSafeInteger(b.price) && b.price >= x.price)) throw moved();
        if (!(b.days === x.days || (x.days === null && b.days === null))) throw moved();
      } else {
        // An older app: only the app's own it draws, with a term it can show; without a price, only as it was built.
        // It never sends the days it showed, so a term the panel changed may not be the one on its screen: only the
        // app's own term is sold to it.
        const base = appRoomBg(sku);
        if (!base || base.section !== 'paid' || x.days === null || x.days !== base.days) throw updateRequired();
        if (b.price === undefined || b.price === null) {
          if (x.price !== base.price) throw updateRequired();
        } else if (!(Number.isSafeInteger(b.price) && b.price >= x.price)) throw moved();
      }
      if (Number(u.coins) < x.price) throw err(409, 'Yetersiz jeton', 'insufficient');
      const item = roomBgItem(x);
      await grantInTx(c, me.id, item, { ref: b.ref, source: 'buy', price: x.price });
      if (x.price > 0)
        await spendCoins(c, me.id, x.price, `Oda süslemesi: ${x.name} (${x.days ? `${x.days} gün` : 'süresiz'})`, b.ref, null, { use: 'items', detail: { sku: x.id, kind: 'roombg', days: x.days, room: room.id } });
      await c.query('INSERT INTO room_decor (owner, pick) VALUES ($1, $2) ON CONFLICT (owner) DO UPDATE SET pick = $2, updated_at = now()', [me.id, x.id]);
    });
    // once() keys on (person, coin, ref), shared with gifts and the shop: only this background's buy is its replay.
    if (out.replay && !(await db.query('SELECT 1 FROM entitlements WHERE user_id = $1 AND ref = $2 AND sku = $3', [me.id, b.ref, sku])).rowCount) throw new HttpError(409, 'Geçersiz istek kimliği');
    const fresh = await changed(room.id);
    return { ...out, room: roomOut(fresh), decor: await decorOf(fresh, rank, full) };
  },

  /**
   * Özel süsleme: the owner's own picture (already in the storage, kind 'roombg') becomes the room's background.
   * Outside a term it is a purchase: the live price is charged (`price` is what the app showed; `ref` makes a
   * repeated request charge once) and the term starts. Inside a term the picture is only replaced, at no charge,
   * a few times a day. The picture it replaces leaves the storage.
   */
  async 'POST /api/rooms/decor/custom'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { room, rank } = await roomFor(me, b.room, OWNER, 'Özel süslemeyi yalnızca oda sahibi yükler');
    const url = ownUpload(b.url, 'roombg', me);
    const before = await decorRow(me.id);
    /** A picture this request brought and nothing uses leaves the storage again. */
    const drop = () => void (url !== before?.custom_url && removeFiles([url], me.id));
    let out = { charged: false };
    try {
      await verifyUpload(url, 'roombg');
      if (before?.custom_live && before.custom_url === url) {
        // The picture the room already has (a purchase sent again after its answer was lost): nothing to change.
        await db.query("UPDATE room_decor SET pick = 'custom', updated_at = now() WHERE owner = $1 AND pick IS DISTINCT FROM 'custom'", [me.id]);
      } else if (before?.custom_live) {
        limit(`roombg:${me.id}`, 3, 'Çok sık değiştirdin, biraz bekle');
        // The daily cap is taken in the same statement that stores the picture, so two at once can't pass it together.
        const r = await db.query(
          `UPDATE room_decor SET custom_url = $2, pick = 'custom', updated_at = now(), changes_day = current_date,
                  changes = CASE WHEN changes_day = current_date THEN changes + 1 ELSE 1 END
            WHERE owner = $1 AND custom_until > now() AND (changes_day IS DISTINCT FROM current_date OR changes < $3) RETURNING 1`,
          [me.id, url, CUSTOM_CHANGES],
        );
        if (!r.rowCount) throw new HttpError(429, `Görseli günde en fazla ${CUSTOM_CHANGES} kez değiştirebilirsin`);
      } else {
        const s = live();
        assertOn('shop');
        if (s.roomDecorOff.has('custom')) throw err(503, 'Özel süsleme şu an satışta değil', 'decor_off');
        const price = s.roomBgCustomPrice;
        const days = s.roomBgCustomDays;
        const paid = await once(me.id, 'coin', b.ref, async (c) => {
          // The person's row is locked first, so two purchases at once run one after the other and the second
          // finds the term the first one started: nobody pays twice for the same days.
          await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [me.id]);
          await claimRef(c, me.id, 'coin', b.ref);
          if ((await c.query('SELECT 1 FROM room_decor WHERE owner = $1 AND custom_until > now()', [me.id])).rowCount) throw err(409, 'Özel süslemen zaten sürüyor; görselini ücretsiz değiştirebilirsin', 'already_running');
          if (!(Number.isSafeInteger(b.price) && b.price >= price)) throw err(409, `Fiyat değişti: şimdi ${fmt(price)} jeton`, 'price_changed', { price });
          await spendCoins(c, me.id, price, `Oda süslemesi: özel görsel (${days} gün)`, b.ref, null, { detail: { room: room.id, decor: 'custom', days } });
          await c.query(
            `INSERT INTO room_decor (owner, pick, custom_url, custom_until, custom_paid_at, custom_price, custom_ref)
             VALUES ($1, 'custom', $2, now() + make_interval(days => $3::int), now(), $4, $5)
             ON CONFLICT (owner) DO UPDATE SET pick = 'custom', custom_url = $2, custom_until = now() + make_interval(days => $3::int), custom_paid_at = now(),
               custom_price = $4, custom_ref = $5, custom_removed_at = NULL, changes = 0, changes_day = NULL, updated_at = now()`,
            [me.id, url, days, price, b.ref],
          );
        });
        const now = await decorRow(me.id);
        // once() keys on (person, coin, ref), shared with gifts and the shop: only this purchase is its replay.
        if (paid.replay && now?.custom_ref !== b.ref) throw new HttpError(409, 'Geçersiz istek kimliği');
        // A repeated request that uploaded the picture again: the first one's picture is the room's.
        if (paid.replay && now.custom_url !== url) removeFiles([url], me.id);
        out = { ...paid, charged: !paid.replay };
      }
    } catch (e) {
      drop();
      throw e;
    }
    // The picture this one replaced (also one left from a term that ended before the sweep came by).
    if (before?.custom_url && before.custom_url !== url && !out.replay) removeFiles([before.custom_url], me.id);
    const fresh = await changed(room.id);
    return { ...out, room: roomOut(fresh), decor: await decorOf(fresh, rank, b.bgs === 2) };
  },

  /**
   * Özel oda arka planı (Rütbe): outside a term, the owner's own picture (kind 'roombg', checked from its bytes: a
   * still JPEG, PNG or WebP of a sensible size) becomes the background for free while their Rütbe gives it: the term
   * lasts the live number of days at most and ends with the Rütbe. Nothing is charged and no `price` is read. The same
   * picture sent again while its term runs answers as done; another one inside a term goes the paid route's free way.
   */
  async 'POST /api/rooms/decor/custom/rank'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { room, rank } = await roomFor(me, b.room, OWNER, 'Özel süslemeyi yalnızca oda sahibi yükler');
    const url = ownUpload(b.url, 'roombg', me);
    const before = await decorRow(me.id);
    if (before?.custom_live && before.custom_url === url && String(before.custom_ref ?? '').startsWith(RANK_REF)) {
      const fresh = await changed(room.id);
      return { replay: true, room: roomOut(fresh), decor: await decorOf(fresh, rank, b.bgs === 2) };
    }
    const drop = () => void (url !== before?.custom_url && removeFiles([url], me.id));
    try {
      if (before?.custom_live) throw err(409, 'Özel süslemen zaten sürüyor; görselini ücretsiz değiştirebilirsin', 'already_running');
      limit(`roombg:${me.id}`, 3, 'Çok sık değiştirdin, biraz bekle');
      await assignmentAccess(db, me.id, BACKGROUND, false, true);
      // An added fee would be money: the owners keep it at 0 (rank-privilege-rules.mjs refuses anything else).
      if (Number(ruleFor(PRIVILEGE.get(BACKGROUND)).params?.feeCoins ?? 0) !== 0) throw err(503, 'Rütbe arka planı şu an verilemiyor', 'fee_not_open');
      await verifyUpload(url, 'roombg');
      const info = imageInfo(await readStored(keyOf(url, me.id), kindMax('roombg')));
      if (!info || info.animated) throw err(400, 'Görsel JPEG, PNG ya da WebP olmalı; başka bir görsel seç', 'bad_image');
      if (Math.min(info.width, info.height) < 240 || Math.max(info.width, info.height) > 8192) throw err(400, 'Görsel çok küçük ya da çok büyük; başka bir görsel seç', 'bad_image');
      const days = live().roomBgCustomDays;
      const ref = `${RANK_REF}${crypto.randomUUID()}`;
      await tx(async (c) => {
        // The person's row first, as the purchase does: two at once run one after the other, and the second finds
        // the term the first one started.
        await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [me.id]);
        if ((await c.query('SELECT 1 FROM room_decor WHERE owner = $1 AND custom_until > now()', [me.id])).rowCount) throw err(409, 'Özel süslemen zaten sürüyor; görselini ücretsiz değiştirebilirsin', 'already_running');
        // Checked again under the lock, with the Rütbe's end the term may not pass.
        await assignmentAccess(c, me.id, BACKGROUND, false, true);
        const end = await mediaEnd(c, me.id, BACKGROUND);
        await c.query(
          `INSERT INTO room_decor (owner, pick, custom_url, custom_until, custom_paid_at, custom_price, custom_ref)
           VALUES ($1, 'custom', $2, least($3::timestamptz, now() + make_interval(days => $4::int)), now(), 0, $5)
           ON CONFLICT (owner) DO UPDATE SET pick = 'custom', custom_url = $2, custom_until = least($3::timestamptz, now() + make_interval(days => $4::int)),
             custom_paid_at = now(), custom_price = 0, custom_ref = $5, custom_removed_at = NULL, changes = 0, changes_day = NULL, updated_at = now()`,
          [me.id, url, end, days, ref],
        );
        await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $1, $3, $4)', [
          me.id,
          'rank.room_background',
          JSON.stringify({ room: room.id, before: before?.custom_url ? { url: before.custom_url } : null, after: { url, days, width: info.width, height: info.height } }),
          clientIp(req),
        ]);
      });
    } catch (e) {
      drop();
      throw e;
    }
    // A picture left from a term that ended before the sweep came by.
    if (before?.custom_url && before.custom_url !== url) removeFiles([before.custom_url], me.id);
    const fresh = await changed(room.id);
    return { replay: false, room: roomOut(fresh), decor: await decorOf(fresh, rank, b.bgs === 2) };
  },

  /** The owner takes their picture off: the file is deleted, the room is back on its free background. The term
   *  they paid for runs on, so a new picture costs nothing until it ends. */
  async 'POST /api/rooms/decor/custom/remove'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { room, rank } = await roomFor(me, b.room, OWNER, 'Özel süslemeyi yalnızca oda sahibi kaldırır');
    limit(`roomedit:${me.id}`, 30, 'Çok sık değiştirdin, biraz bekle');
    const r = await db.query(
      `UPDATE room_decor d SET custom_url = NULL, pick = CASE WHEN d.pick = 'custom' THEN NULL ELSE d.pick END, updated_at = now()
         FROM (SELECT owner, custom_url FROM room_decor WHERE owner = $1 FOR UPDATE) old WHERE d.owner = old.owner RETURNING old.custom_url AS url`,
      [me.id],
    );
    if (r.rows[0]?.url) removeFiles([r.rows[0].url], me.id);
    const fresh = await changed(room.id);
    return { room: roomOut(fresh), decor: await decorOf(fresh, rank, b.bgs === 2) };
  },

  /**
   * Oda Kapağı: the picture on the room's card (Odalar, the room card, Mesajlar). The owner or a Süper Yönetici
   * puts up one they uploaded (kind 'roomcover'), or takes it off with null: the lists then show what they showed
   * before. Free. The picture it replaces leaves the storage.
   */
  async 'POST /api/rooms/cover'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { room } = await roomFor(me, b.room, SUPER, EDITORS);
    const url = b.url === null ? null : ownUpload(b.url, 'roomcover', me);
    limit(`roomcover:${me.id}`, 5, 'Çok sık değiştirdin, biraz bekle');
    try {
      if (url) await verifyUpload(url, 'roomcover');
    } catch (e) {
      removeFiles([url], me.id);
      throw e;
    }
    // A new plain cover (or none) takes the animated one's place too: the card shows what was chosen.
    const r = await db.query(
      `UPDATE rooms r SET cover_url = $2, cover_anim_url = NULL, cover_anim_until = NULL, cover_anim_src = NULL, cover_anim_at = NULL
         FROM (SELECT id, cover_url, cover_anim_url FROM rooms WHERE id = $1 FOR UPDATE) old WHERE r.id = old.id AND r.closed_at IS NULL
       RETURNING old.cover_url AS url, old.cover_anim_url AS anim`,
      [room.id, url],
    );
    if (!r.rowCount) {
      if (url) removeFiles([url], me.id);
      throw new HttpError(410, 'Oda kapandı');
    }
    // Whoever uploaded the old one (the owner or a Süper Yönetici): its file goes.
    if (r.rows[0].url && r.rows[0].url !== url) removeFiles([r.rows[0].url]);
    if (r.rows[0].anim) removeFiles([r.rows[0].anim]);
    return { room: roomOut(await changed(room.id)) };
  },

  /**
   * Dinamik oda kapağı: the owner's uploaded video or GIF ('animsrc') becomes the room's animated cover, its first
   * frame the still cover older apps and everyone after the right show. The owner's Rütbe right is checked (within
   * its quota of rooms; the same room's cover is only replaced) before anything is made. The same upload sent again
   * after its answer was lost answers as done. The covers it replaces leave the storage. Audited.
   */
  async 'POST /api/rooms/cover/animated'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { room, rank } = await roomFor(me, b.room, OWNER, 'Hareketli kapağı yalnızca oda sahibi koyar');
    if (typeof b.url !== 'string' || b.url.length > 500) throw new HttpError(400, 'Videoyu ya da GIF’i uygulamadan yükleyip tekrar dene');
    if (room.cover_anim_url && room.cover_anim_src === b.url) return { replay: true, room: roomOut(await changed(room.id)), decor: await decorOf(room, rank, b.bgs === 2) };
    if (!keyOf(b.url, me.id)?.startsWith('animsrc/')) throw err(400, 'Videoyu ya da GIF’i uygulamadan yükleyip tekrar dene', 'bad_upload');
    try {
      limit(`animcover:${me.id}`, 3, 'Çok sık değiştirdin, biraz bekle');
      await assignmentAccess(db, me.id, COVER, !!room.cover_anim_url && ahead(room.cover_anim_until), true);
    } catch (e) {
      removeFiles([b.url], me.id);
      throw e;
    }
    const made = await makeAnimated(b.url, me.id, coverLimits(), { kind: 'animcover', still: 'roomcover' });
    const until = await mediaEnd(db, me.id, COVER);
    const r = await db.query(
      `UPDATE rooms r SET cover_url = $2, cover_anim_url = $3, cover_anim_src = $4, cover_anim_until = $5, cover_anim_at = now()
         FROM (SELECT id, cover_url, cover_anim_url FROM rooms WHERE id = $1 AND owner = $6 FOR UPDATE) old WHERE r.id = old.id AND r.closed_at IS NULL
       RETURNING old.cover_url AS url, old.cover_anim_url AS anim`,
      [room.id, made.stillUrl, made.animUrl, b.url, until, me.id],
    );
    if (!r.rowCount) {
      removeFiles([made.animUrl, made.stillUrl], me.id);
      throw new HttpError(410, 'Oda kapandı');
    }
    const old = r.rows[0];
    removeFiles([old.url, old.anim].filter((x) => x && x !== made.stillUrl && x !== made.animUrl));
    await db.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $1, $3, $4)', [
      me.id,
      'rank.dynamic_cover',
      JSON.stringify({ room: room.id, before: old.anim ? { url: old.anim, still: old.url } : null, after: { url: made.animUrl, still: made.stillUrl, ms: made.ms, bytes: made.bytes } }),
      clientIp(req),
    ]);
    const fresh = await changed(room.id);
    return { replay: false, room: roomOut(fresh), decor: await decorOf(fresh, rank, b.bgs === 2) };
  },

  /** The owner takes the animated cover off (no Rütbe needed); its still first frame stays as the cover. */
  async 'POST /api/rooms/cover/animated/remove'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { room, rank } = await roomFor(me, b.room, OWNER, 'Hareketli kapağı yalnızca oda sahibi kaldırır');
    limit(`roomedit:${me.id}`, 30, 'Çok sık değiştirdin, biraz bekle');
    const r = await db.query(
      `UPDATE rooms r SET cover_anim_url = NULL, cover_anim_until = NULL, cover_anim_src = NULL, cover_anim_at = NULL
         FROM (SELECT id, cover_anim_url FROM rooms WHERE id = $1 AND cover_anim_url IS NOT NULL FOR UPDATE) old WHERE r.id = old.id RETURNING old.cover_anim_url AS anim`,
      [room.id],
    );
    if (r.rowCount) removeFiles([r.rows[0].anim]);
    const fresh = await changed(room.id);
    return { removed: r.rowCount > 0, room: roomOut(fresh), decor: await decorOf(fresh, rank, b.bgs === 2) };
  },

  /** Staff look at a room's own picture before deciding (the report queue's room reports). */
  async 'GET /api/admin/rooms/background'(req, url) {
    await staffOf(req);
    const id = String(url.searchParams.get('room') ?? '');
    if (!UUID.test(id)) throw new HttpError(400, 'Geçersiz oda');
    const r = (
      await db.query(
        `SELECT r.id, r.title, r.owner, r.cover_url, r.cover_anim_url, r.cover_anim_until, u.name AS owner_name, d.pick, d.custom_url, d.custom_until, d.custom_ref, d.custom_until > now() AS custom_live
           FROM rooms r JOIN users u ON u.id = r.owner LEFT JOIN room_decor d ON d.owner = r.owner WHERE r.id = $1`,
        [id],
      )
    ).rows[0];
    if (!r) throw new HttpError(404, 'Oda bulunamadı');
    const has = !!r.custom_live && !!r.custom_url;
    return { room: { id: r.id, title: r.title }, owner: { id: r.owner, name: r.owner_name }, url: has ? r.custom_url : null, until: has ? iso(r.custom_until) : null, shown: has && r.pick === 'custom', rank: has && String(r.custom_ref ?? '').startsWith(RANK_REF), coverUrl: r.cover_url ?? null, coverAnimUrl: r.cover_anim_url ?? null, coverAnimShown: !!r.cover_anim_url && ahead(r.cover_anim_until) };
  },

  /**
   * Staff take a room's own picture down for breaking the rules: the file is deleted, the term the owner paid for
   * ends with it and nothing is refunded (the purchase text says so). The room is back on its free background at
   * once. Audited with the reason. A picture that is evidence of a sanction stays in the storage (media.mjs).
   */
  async 'POST /api/admin/rooms/background/remove'(req) {
    const me = await staffOf(req);
    const b = await readJson(req);
    if (typeof b.room !== 'string' || !UUID.test(b.room)) throw new HttpError(400, 'Geçersiz oda');
    const reason = text(b.reason, 3, 300, 'Neden');
    const room = (await db.query('SELECT id, owner FROM rooms WHERE id = $1', [b.room])).rows[0];
    if (!room) throw new HttpError(404, 'Oda bulunamadı');
    const r = await db.query(
      `UPDATE room_decor d SET custom_url = NULL, custom_until = now(), custom_removed_at = now(), pick = CASE WHEN d.pick = 'custom' THEN NULL ELSE d.pick END, updated_at = now()
         FROM (SELECT owner, custom_url, custom_until, custom_price FROM room_decor WHERE owner = $1 AND custom_url IS NOT NULL FOR UPDATE) old
        WHERE d.owner = old.owner RETURNING old.custom_url AS url, old.custom_until AS until, old.custom_price AS price`,
      [room.owner],
    );
    if (!r.rowCount) throw new HttpError(404, 'Bu odanın özel süslemesi yok');
    const old = r.rows[0];
    await audit(db, { actor: me.id, role: me.role, action: 'room_background_remove', target: room.owner, detail: { room: room.id, reason, until: iso(old.until), price: Number(old.price ?? 0) } });
    removeFiles([old.url]);
    await announceOwner(room.owner);
    return { removed: true };
  },

  /** Staff take a room's card picture down for breaking the rules: the file is deleted and the lists show what they
   *  showed before. Audited with the reason. The owner may put up another one. */
  async 'POST /api/admin/rooms/cover/remove'(req) {
    const me = await staffOf(req);
    const b = await readJson(req);
    if (typeof b.room !== 'string' || !UUID.test(b.room)) throw new HttpError(400, 'Geçersiz oda');
    const reason = text(b.reason, 3, 300, 'Neden');
    const r = await db.query(
      `UPDATE rooms r SET cover_url = NULL, cover_anim_url = NULL, cover_anim_until = NULL, cover_anim_src = NULL, cover_anim_at = NULL
         FROM (SELECT id, owner, cover_url, cover_anim_url FROM rooms WHERE id = $1 AND (cover_url IS NOT NULL OR cover_anim_url IS NOT NULL) FOR UPDATE) old
        WHERE r.id = old.id RETURNING old.owner, old.cover_url AS url, old.cover_anim_url AS anim`,
      [b.room],
    );
    if (!r.rowCount) throw new HttpError(404, 'Bu odanın yüklenmiş kapağı yok');
    await audit(db, { actor: me.id, role: me.role, action: 'room_cover_remove', target: r.rows[0].owner, detail: { room: b.room, reason, ...(r.rows[0].anim && { animated: r.rows[0].anim }) } });
    removeFiles([r.rows[0].url, r.rows[0].anim].filter(Boolean));
    announceRoom(liveKitName(b.room));
    return { removed: true };
  },
};
