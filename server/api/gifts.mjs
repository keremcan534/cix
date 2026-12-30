// Gifts at the server's price, and the rankings they feed.
//
//   GET  /api/catalog[?gifts=2][&family=1][&emoji=1][&levels=1][&shop=1][&shopfree=1][&marks=1][&marks=2][&bondlooks=1][&roombg=1][&giftcats=1][&shoplooks=1] → { gifts, counts, packs, vipPlans, svipXp, purchases, campaign, exchange, fx, v, emoji?, levels?, shop?, marks?, bondLooks? }
//   POST /api/gifts/send  { to, giftId, count, price?, room?, place?, ref } → { user, replay, total, mark?, markNote? }  (place: chat|moment|profile|family)
//   GET  /api/rankings?board=wealth|charm|agency&period=day|week|month → { rows }  (agency: rows carry agency, not user)
//
// The sender's coins become the recipient's diamonds 1 to 1 (app/src/data/rules.ts creatorDiamondsPerCoin);
// the app only says which gift and how many, never the price. The recipient's diamonds are also the base of
// the agency commission: recordIncome writes the income event and its commission records (agency-lib.mjs)
// in the same transaction; the commission is a platform liability paid on top, the diamonds aren't touched.
// Rankings follow Turkey's calendar (Europe/Istanbul).
//
// Canlı ayarlar (live-settings.mjs): a hidden gift or pack is left out of the catalog, and a hidden gift is
// refused (400 "Bu hediye artık yok", nothing moves; old apps still show it). The catalog also says which
// campaign runs now, the Çevir rate and the settings' version (v), which the app compares with /api/config.
// Every gift is listed and sent at the price Yönetim › Hediyeler (custom-gifts.mjs) gives it: an admin's own, or one
// of the app's with what was changed about it. `price` in a send is the price the phone showed (a newer app sends it);
// checkShownPrice refuses a gift whose price moved meanwhile, and one of the app's re-priced gifts from an older app.
// gifts=2 in the catalog: the phone draws what the server says about the app's own gifts too (name, emoji, price,
// shelf, order, icon) and trusts its list alone (giftsFormat: 2); without it the re-priced ones are left out.
// levels=1: Seviye ve VIP ayarları as the finance panel set them (levels.mjs levelsPayload); `v` grows with them too.
// shop=1: the shop's frames and entry effects as Yönetim › Mağaza has them (shop-items.mjs shopCatalog); `v` too.
// shopfree=1: a free one (price 0) as it is; without it, as 1 coin and off the shelf (an older app drops a 0).
// roombg=1: the rooms' backgrounds as Mağaza › Oda arka planı has them (room-bgs.mjs roomBgCatalog); `v` too.
// A members-only gift needs its own VIP level and at least the one the settings open `vip_gifts` at (checkVipGift:
// 403 vip_required, after the ref claim).
// A gift sent in a server room is announced to the room's voice connection from here, after it is paid
// (LiveKit SendData, so no phone can fake one); the phones draw only these, never a peer's own claim. A global gift
// (global-gifts.mjs) is also told, once paid, to every room of the sender's country; the catalog marks it `global`.
import crypto from 'node:crypto';

import { seasonalOff } from './calendar.mjs';
import { checkRankGift } from './rank-privileges.mjs';
import { assistantToLock, recordIncome } from './agency-lib.mjs';
import { addBondCoins, bondCatalog, bondGiftOf, checkBondGift } from './bonds.mjs';
import { checkRelationshipGift } from './relationship-core.mjs';
import { relationshipCatalog } from './relationships.mjs';
import { systemNotice } from './system-notices.mjs';
import { forgetCilve } from './cilve.mjs';
import { noteRoomGift } from './room-contrib.mjs';
import { HttpError, REF, auth, blockedBetween, claimRef, db, env, int, once, readJson, userId } from './core.mjs';
import { crewAgencySql, notCrew, roomCounts } from './crew-rule.mjs';
import { EXCHANGE, GIFT_COUNTS, VIP_SUBS, packsSetUp, sellMinDiamonds } from './catalog.mjs';
import { docsNow, levelsPayload, svipLevel, vipItemNeed } from './levels.mjs';
import { replacedEntries, shopCatalog, shopFx } from './shop-items.mjs';
import { roomBgCatalog } from './room-bgs.mjs';
import { catalogBagGifts, catalogCategories, catalogGifts, checkShownPrice, giftFx, giftOf, giftSoon, replacedClips } from './custom-gifts.mjs';
import { catalogV } from './catalog-version.mjs';
import { ROOM_STAFF_CAPS, SUPER_CAP } from './room-rules.mjs';
import { emojiCatalog } from './emoji.mjs';
import { fxCatalog } from './fx.mjs';
import { orderFx } from './fx-order.mjs';
import { danceFx, danceGrew, fuelDance } from './dance.mjs';
import { live } from './live-settings.mjs';
import { familyRulesOf, roomNumbersOf } from './live-registry.mjs';
import { chatChanged } from './family-assistant.mjs';
import { popularCoins } from './pack-popular.mjs';
import { forgetRoomPk } from './pk-cache.mjs';
import { scorePkGift } from './pk.mjs';
import { notify } from './push.mjs';
import { purchaseOptions } from './purchases.mjs';
import { giftCoins } from './wallet.mjs';
import { unpaidSql } from './earning-rule.mjs';
import { announceRoom, roomService } from './live.mjs';
import { announceBoss, bossGift } from './boss-seat.mjs';
import { GUARD_CARD, guardRules, guardStarted, startGuard } from './guards.mjs';
import { forgetRocket, fuelRocket, launchRockets, rocketFx } from './room-rocket.mjs';
import { lockSendAccounts } from './send-locks.mjs';
import { addHeldRoomXp, holdRoomXp } from './room-xp-add.mjs';
import { announceMarks, markGift, markOfEvent, markPushBody, marksInfo, marksLevel, withMarks } from './profile-marks.mjs';
import { catalogLooks } from './bond-looks.mjs';
import { announceGlobalGift } from './global-gifts.mjs';
import { luckyFx } from './lucky-art.mjs';

export const ROOM = /^[A-Za-z0-9_-]{1,64}$/;
const BOARDS = { wealth: 'sender', charm: 'recipient' };
export const PERIODS = ['day', 'week', 'month'];
const SINCE = `date_trunc($1, now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'`;

/**
 * How long a board is kept, in ms (RANKINGS_CACHE_MS, default 30 s; 0: every call reads it). A board sums the period's
 * gift events, the costliest query under load (docs/YUK_TESTI.md): everyone opening Sıralama at once shares one read,
 * a call while it runs waits for the same one.
 */
const BOARD_MS = Math.max(0, Number(env.RANKINGS_CACHE_MS ?? 30_000) || 0);
const boards = new Map();

/**
 * The top `n` of a board this day, week or month (Turkey's calendar): wealth = coins given in gifts, charm =
 * diamonds received, agency = the diamonds its streamers earned (the commission base, refunds taken off). Kept for
 * BOARD_MS.
 */
export async function topBoard(board, period, n = 50) {
  if (!BOARD_MS) return readBoard(board, period, n);
  const key = `${board}:${period}:${n}`;
  const hit = boards.get(key);
  if (hit && Date.now() - hit.at < BOARD_MS) return hit.rows;
  const rows = readBoard(board, period, n);
  boards.set(key, { at: Date.now(), rows });
  rows.catch(() => boards.get(key)?.rows === rows && boards.delete(key));
  return rows;
}

async function readBoard(board, period, n) {
  if (board === 'agency') {
    const r = await db.query(
      `SELECT a.id, a.name, o.avatar_url, sum(c.base_diamonds) AS score
         FROM agency_commissions c JOIN agencies a ON a.id = c.agency_id LEFT JOIN users o ON o.id = a.owner_id
        WHERE c.reclaimed_at IS NULL AND c.occurred_at >= ${SINCE} AND a.status = 'approved' AND NOT ${crewAgencySql('a')}
        GROUP BY a.id, a.name, o.avatar_url HAVING sum(c.base_diamonds) > 0 ORDER BY score DESC, a.id LIMIT $2`,
      [period, n],
    );
    return r.rows.map((x, i) => ({ rank: i + 1, agency: { id: x.id, name: x.name, avatarUrl: x.avatar_url ?? null }, score: Number(x.score) }));
  }
  const side = BOARDS[board];
  const r = await db.query(
    `SELECT u.id, u.name, u.avatar_url, sum(g.total) AS score
       FROM gift_events g JOIN users u ON u.id = g.${side}
      WHERE g.created_at >= ${SINCE} AND u.deleted_at IS NULL AND ${notCrew('u.id')}${side === 'recipient' ? ` AND NOT ${unpaidSql('g.recipient', 'g.ref')}` : ''}
      GROUP BY u.id ORDER BY score DESC, u.id LIMIT $2`,
    [period, n],
  );
  return r.rows.map((x, i) => ({ rank: i + 1, user: { id: x.id, name: x.name, avatarUrl: x.avatar_url ?? null }, score: Number(x.score) }));
}
export const PLACES = ['chat', 'moment', 'profile', 'family'];

const fmtTr = (n) => Number(n).toLocaleString('tr-TR');
/** The recipient's notice of a bond gift sent outside a room (SimilarClub Sistem, category bond). */
export function bondGiftNotice({ from, to, label, total, eventId, kind, giftId, count, written = true }) {
  return systemNotice({
    target: to,
    category: 'bond',
    ref: `bond-gift:${eventId}`,
    link: '/gelir',
    title: '🔗 Bağ hediyesi geldi',
    body: [`${from.name} sana profil üzerinden ${label} gönderdi.`, ...(written ? [`💎 ${fmtTr(total)} elmas hesabına geçti (Gelir › Profilden gelen hediyeler).`] : []), `Bağ puanınız +${fmtTr(Math.floor(total / 100))}.`].join('\n'),
    data: { kind, from: { id: from.id, name: from.name }, gift: giftId, count, diamonds: written ? total : 0, event: eventId },
  });
}
/**
 * A members-only gift needs its own VIP level and at least the one Seviye ayarları open `vip_gifts` at (vipItemNeed):
 * below it, 403 `vip_required` with the Turkish sentence in `error` (older apps read only that). Callers run it after
 * the ref claim, inside the money transaction, so the refusal moves nothing and a replay never meets it.
 */
export function checkVipGift(u, gift) {
  const need = vipItemNeed('vip_gifts', gift.minSvip);
  if (need && svipLevel(u.svip_xp) < need) throw Object.assign(new HttpError(403, `${gift.name} VIP ${need} ve üstü için`), { extra: { code: 'vip_required' } });
}

/** A server room's LiveKit name (rooms.mjs liveKitName), from its id or that name; null for anything else. */
export const liveKitRoom = (room) => {
  const m = /^(?:oda-)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(room ?? '');
  return m ? `oda-${m[1]}` : null;
};

/** Whether `userId` is banned from server room `roomId` now (rooms.mjs bans); false outside a server room. */
export async function roomBanned(q, roomId, userId) {
  if (!roomId) return false;
  return (await q.query('SELECT 1 FROM room_bans WHERE room_id = $1 AND user_id = $2 AND (until IS NULL OR until > now())', [roomId, userId])).rowCount > 0;
}

// The paid gift a sender's ref made: a Çantam send (backpack_moves 'send') has a gift event under the same unique
// (sender, ref) but is no paid gift, so its ref never reads as a paid gift's replay.
const PAID_GIFT_OF_REF = `SELECT g.id, g.total FROM gift_events g WHERE g.sender = $1 AND g.ref = $2
  AND NOT EXISTS (SELECT 1 FROM backpack_moves m WHERE m.user_id = g.sender AND m.source = 'send' AND m.ref = g.ref)`;

/**
 * One send to many people comes as one request per person; the phone ties them together with `batch` ({ id, n }: this
 * send's mark and how many people it goes to), and the room's packets carry it, so every phone draws one line for the
 * send as the sender's does (owners, 22 Dec 2026). Only a mark: nothing is paid, counted or refused by it, and a wrong
 * one is left out. `{ batch }` or `{}`, to spread into the packet.
 */
export function giftBatch(b) {
  if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !REF.test(b.id)) return {};
  return Number.isInteger(b.n) && b.n >= 1 && b.n <= 1000 ? { batch: { id: b.id, n: b.n } } : {};
}

/**
 * Tells everyone in the room's voice connection about a paid gift. Best effort: never slows or fails the gift.
 * `paid`: the gift event's { eventId, at (µs), from: { id, name, avatarUrl }, to, total }, which the room's Katkı boards
 * take at once; none for a room animation, which no board counts.
 */
export function announceGift(room, packet, paid = null) {
  // Cilveli Mod (cilve.mjs): a value read just before this gift is not served again.
  forgetCilve(room);
  // The room's Katkı boards (room-contrib.mjs) add this gift's coins where they are kept, instead of a new read.
  if (paid) noteRoomGift(room, paid);
  // Oda roketi (room-rocket.mjs): the room's kept state is read again with this gift's fuel.
  forgetRocket(room);
  // So is its PK (pk-cache.mjs): the gift's points, in both rooms of an Odalar arası PK.
  forgetRoomPk(room);
  const data = Buffer.from(JSON.stringify({ type: 'gift', ...packet })).toString('base64');
  roomService('SendData', { room, data, kind: 'RELIABLE' }, { roomAdmin: true, room }).catch((e) => console.error('livekit SendData', room, String(e).slice(0, 200)));
}

function catalogNow(url) {
  const s = live();
  const now = Date.now();
  const c = s.campaign;
  const app2 = url?.searchParams.get('gifts') === '2';
  // The Aile ve Dost shelf (custom-gifts.mjs catalogGifts): only for a phone that has it.
  const family = url?.searchParams.get('family') === '1';
  // Yakında gifts (custom-gifts.mjs giftSoon): only for a phone that draws them greyed.
  const soon = url?.searchParams.get('soon') === '1';
  // İlişki Hediyeleri (custom-gifts.mjs catalogGifts): only for a phone that locks them (rel=1); an older one, which
  // would offer them to anyone, doesn't get them.
  const rel = url?.searchParams.get('rel') === '1';
  // Ücretsiz hediye (price 0): only for a phone that shows it as free (free=1); an older one would drop it or show
  // the app's price, so it doesn't get it.
  const free = url?.searchParams.get('free') === '1';
  // The gift sheet's categories as Hediyeler › Kategoriler has them (custom-gifts.mjs catalogCategories): only for a
  // phone that draws them (giftcats=1); an older one shows each gift on its own shelf. One that is off is off for all.
  const cats = url?.searchParams.get('giftcats') === '1';
  // Profil izleri (profile-marks.mjs marksLevel): 0 an app without them, 1 G7's (hours), 2 kinds and minutes.
  const marks = marksLevel(url);
  return {
    // Every gift on the shelves in the shelves' order (custom-gifts.mjs): the admins' with their icon (an older app
    // skips them), the app's own as changed in the panel. Off the shelves (the app's paused ones unless put back,
    // catalog.mjs GIFTS_PAUSED) or hidden in Canlı ayarlar: left out, so older apps drop them too.
    // Profil izleri (profile-marks.mjs): the gifts that leave or clean a mark, and each one's `mark`, only for a phone
    // that has them (marks=1, marks=2).
    gifts: withMarks(catalogGifts({ app2, hidden: s.giftsHidden, family, soon, rel, free, cats }), marks, s),
    ...(cats ? { giftCategories: catalogCategories() } : {}),
    ...(app2 ? { giftsFormat: 2 } : {}),
    // Oda roketi's rocket-only gifts (custom-gifts.mjs catalogBagGifts): Çantam and the room draw them, no shelf.
    bagGifts: catalogBagGifts(s.giftsHidden),
    counts: GIFT_COUNTS,
    // In the panel's order, with its first-purchase gifts; `extra` (coins on every purchase) for a newer app, which an
    // older one ignores (it still gets them).
    packs: packsSetUp(s.packSetup).filter((p) => !s.packsHidden.has(p.id)).map(({ id, productId, coins, firstBonus, extra }) => ({ id, productId, coins, firstBonus, extra })),
    // Abonelik's store products (vip.mjs), sold through the same stores as the packs (`purchases`).
    // Every store product, shown or not (an older app shows its own plans and buys by product; which are shown and
    // their words are in `levels.sub`).
    vipPlans: VIP_SUBS.map(({ productId, days }) => ({ productId, days })),
    // The VIP levels' points as Seviye ayarları have them (an older app counts with its own).
    svipXp: docsNow().vip.levels.map((l) => l.points),
    // Which packs the app may offer: free test packs, and the stores this server can verify.
    purchases: purchaseOptions(),
    // Only while it runs by the server's clock; a purchase gets it by the store's purchase time (purchases.mjs).
    campaign: c && Date.parse(c.startsAt) <= now && now < Date.parse(c.endsAt) ? { percent: c.percent, startsAt: c.startsAt, endsAt: c.endsAt, label: c.label } : null,
    // minDiamonds: Çevir's; sellMinDiamonds/sellMinUsd: a sale to a Jeton Noktası's (Canlı ayarlar › sell_min_usd; an
    // older app ignores them and the server refuses under it anyway).
    exchange: { usdTry: s.usdTry, coinValueTl: s.coinValueTl, payoutUsdTry: s.payoutUsdTry, diamondsPerUsd: s.diamondsPerUsd, minDiamonds: EXCHANGE.minDiamonds, sellMinDiamonds: sellMinDiamonds(s), sellMinUsd: s.sellMinUsd },
    // The gift and entry videos the phones download and keep (fx.mjs, and the admins' gifts'); an older app ignores it.
    // Şanslı packages' videos (lucky-art.mjs) only for an app that plays them (lucky=1), and only while Şanslı hediye is
    // on (Canlı ayarlar › Şanslı hediye).
    // The most played first (fx-order.mjs): a phone downloads them in this order.
    fx: orderFx([...fxCatalog(s.giftsHidden, replacedClips(), replacedEntries()), ...giftFx(s.giftsHidden, family), ...shopFx(), ...rocketFx(), ...danceFx(), ...(s.luckyGiftsOn && url?.searchParams.get('lucky') === '1' ? luckyFx() : [])]),
    // The emoji panel's packs and stickers as they are now (emoji.mjs): only for an app that asks (emoji=1).
    ...(url?.searchParams.get('emoji') === '1' ? { emoji: emojiCatalog() } : {}),
    // Seviye ve VIP ayarları (levels.mjs): only for an app that asks (levels=1).
    ...(url?.searchParams.get('levels') === '1' ? { levels: levelsPayload() } : {}),
    // Yönetim › Mağaza (shop-items.mjs): only for an app that asks (shop=1); a free item or seat color at 0 only for
    // one that shows it as free (shopfree=1), as 1 coin and off the shelf for an older one (its parser drops a 0).
    ...(url?.searchParams.get('shop') === '1' ? { shop: shopCatalog(live(), { free: url.searchParams.get('shopfree') === '1', looks: url.searchParams.get('shoplooks') === '1' }) } : {}),
    // Mağaza › Oda arka planı (room-bgs.mjs): only for an app that draws them from the server (roombg=1).
    ...(url?.searchParams.get('roombg') === '1' ? { roomBgs: roomBgCatalog() } : {}),
    // Profil izleri (profile-marks.mjs): on or off and the Canlı ayar's hours, for an app that asks (marks=1); with
    // marks=2 also the kinds (mark-kinds.mjs: name, overlay picture, minutes).
    ...(marks ? { marks: marksInfo(s, marks) } : {}),
    // Koruma's and Bağlar's numbers as Canlı ayarlar has them, for the screens that say them (an older app says its own).
    guard: guardRules(s),
    // staff: everyone who runs a room of each level, the owner and at most superCap Süper Yönetici included (a newer
    // app shows them; an older one its compiled numbers, and the server applies these either way).
    rooms: { ...(({ micMinLevel, bossMinLevel, caps }) => ({ micMinLevel, bossMinLevel, caps }))(roomNumbersOf(s)), staff: ROOM_STAFF_CAPS, superCap: SUPER_CAP },
    family: { themes: Object.fromEntries(familyRulesOf(s).themes.map((t) => [t.id, t.minLevel])) },
    bonds: bondCatalog(s),
    // İlişki (relationships.mjs): the proposal's numbers and gifts (a newer app reads it; an older one ignores it).
    relationship: relationshipCatalog(),
    // Bağ işaretleri as staff designed them level by level (bond-looks.mjs): only for an app that draws them (bondlooks=1).
    ...(url?.searchParams.get('bondlooks') === '1' ? { bondLooks: catalogLooks() } : {}),
    // Grows with every change to what is above (catalog-version.mjs), the same as /api/config's.
    v: catalogV(s),
  };
}
/** What a catalog says, in a few letters; the server's clock in it (marks) aside, or no two would be the same. */
const catalogTag = (c) => crypto.createHash('sha256').update(JSON.stringify(c.marks ? { ...c, marks: { ...c.marks, serverNow: undefined } } : c)).digest('base64url').slice(0, 16);

export const giftRoutes = {
  /**
   * Public: the app can show prices before sign-in and cache them. `have` (a newer app): the `tag` of the answer it has,
   * or empty; when nothing changed the answer is only { same: true, tag, v, serverNow }: the whole is 186 KB unpacked
   * today, and an open app reads it again every ten minutes.
   */
  async 'GET /api/catalog'(req, url) {
    const c = catalogNow(url);
    // The packs people really buy, for Jeton Yükle's "Popüler" ribbon (pack-popular.mjs); an older app ignores it.
    const popular = await popularCoins(c.packs.map((p) => p.coins));
    c.packs = c.packs.map((p) => (popular.has(p.coins) ? { ...p, popular: true } : p));
    const have = url?.searchParams.get('have');
    if (have === null || have === undefined) return c;
    const tag = catalogTag(c);
    return have === tag ? { same: true, tag, v: c.v, serverNow: new Date().toISOString() } : { ...c, tag };
  },

  async 'POST /api/gifts/send'(req) {
    const u = await auth(req);
    // Read once: a gift that passed the check before a hide is committed; the next one is refused.
    const s = live();
    const b = await readJson(req);
    // One of the app's gifts (as changed in the panel) or an admin's on the shelves (custom-gifts.mjs), at this
    // server's price either way. A bond gift (bag-<kind>) only to someone I have that bond with (bonds.mjs).
    const gift = giftOf(b.giftId) ?? bondGiftOf(b.giftId);
    if (!gift) throw new HttpError(400, 'Bu hediye artık yok');
    const count = int(b.count ?? 1, 1, 10_000);
    if (!count || !GIFT_COUNTS.includes(count)) throw new HttpError(400, `Adet ${GIFT_COUNTS.join(', ')} olabilir`);
    const to = userId(b.to, 'alıcı');
    if (to === u.id) throw new HttpError(400, 'Kendine hediye gönderemezsin');
    const room = b.room === undefined || b.room === null ? null : String(b.room);
    if (room !== null && !ROOM.test(room)) throw new HttpError(400, 'Geçersiz oda');
    // Outside a room, where it was sent (Gelir's sources); older apps send none.
    const place = room === null && PLACES.includes(b.place) ? b.place : null;
    const total = gift.price * count;
    const label = count > 1 ? `${gift.name} ×${count}` : gift.name;
    let eventId = null;
    // When the gift event was made (µs), for the room's Katkı boards (room-contrib.mjs noteRoomGift).
    let eventAt = null;
    let levelUp = false;
    let boss = [];
    let guardNew = false;
    let rocket = null;
    let dance = null;
    let mark = null;
    // The family whose chat this gift wrote a line in (place 'family'): its members' newer phones read it at once.
    let familyLine = null;
    let markNote = null;
    let xpOwner = null;
    // False: the recipient earned nothing from it (earning-rule.mjs).
    let written = true;
    // Whether the room's level, seat, rocket, dance, PK and boards take this gift (crew-rule.mjs roomCounts).
    let counts = true;
    const out = await once(u.id, 'coin', b.ref, async (c) => {
      // Both rows in id order, so two gifts at once can't deadlock (send-locks.mjs); with them the agency assistant whose
      // share the gift's commission pays (recordIncome below).
      if (!(await lockSendAccounts(c, [u.id, to], [await assistantToLock(c, to)]))) throw new HttpError(404, 'Alıcı bulunamadı');
      await claimRef(c, u.id, 'coin', b.ref);
      // A free gift (total 0) writes no ledger row, so claimRef can't see it: its gift event is how a retry of one that
      // went through is known, answered as its replay ahead of every check below (the day's free cap counts that send).
      // A Çantam send's event is found too and then refused below (PAID_GIFT_OF_REF), as before.
      if ((await c.query('SELECT 1 FROM gift_events WHERE sender = $1 AND ref = $2', [u.id, b.ref])).rowCount) throw Object.assign(new Error('replay'), { code: '23505' });
      // A block either way, read under both people's locks: a block that commits after this read takes this gift's mark
      // off right after it (social.mjs: its clearMarks waits for these locks), one before it refuses the gift. After the
      // ref check: a retry of a gift that went through before the block gets its replay.
      if (await blockedBetween(u.id, to, c)) throw new HttpError(403, 'Bu kişiye hediye gönderemezsin');
      // Banned from this server room: no stage, rocket, PK or banner from outside it. After the ref check, so a retry
      // of a gift that went through before the ban gets its replay. Presence isn't required (it lags joins).
      if (await roomBanned(c, liveKitRoom(room)?.slice(4), u.id)) throw new HttpError(403, 'Bu odadan çıkarıldığın için buraya hediye gönderemezsin');
      // After the ref check: a retry of a gift that went through before the hide gets its replay, not a 400.
      if (s.giftsHidden.has(gift.id)) throw new HttpError(400, 'Bu hediye artık yok');
      // Yakında (custom-gifts.mjs giftSoon): shown greyed to a newer app; an older one, which offers it, is told.
      if (giftSoon(gift.id)) throw new HttpError(409, `${gift.name} yakında açılacak`);
      // A seasonal gift (calendar.mjs: a burç or a special day's) only in its season; after the ref check, so a retry of
      // one sent just before the season closed gets its replay.
      if (seasonalOff('gift', gift.id)) throw Object.assign(new HttpError(409, `${gift.name} dönemi dışında; dönemi gelince yeniden gönderilebilir`), { extra: { code: 'off_season' } });
      // Members-only (checkVipGift): after the ref check, so a retry of a gift that went through before the sender's VIP
      // level fell (or the gift's level rose) gets its replay, not a 403.
      checkVipGift(u, gift);
      // The price the phone showed (none from an older app): a gift whose price moved is refused, nothing moves.
      checkShownPrice(gift, b.price);
      if (gift.bond) await checkBondGift(c, u.id, to, gift.bond);

      // Rütbe Hediyeleri (rank-privileges.mjs checkRankGift): only a Rütbe of its tier sends it, for its coins.
      if (gift.minRank) await checkRankGift(c, u.id, gift);
      // İlişki Hediyesi (relationship-core.mjs): to the partner only, from its Kalp Seviyesi.
      if (gift.relLevel > 0) await checkRelationshipGift(c, u.id, to, gift.relLevel);
      // Koruma Kartı (guards.mjs): starts a Koruma before the gift's row, so its coins are the first points.
      if (gift.id === GUARD_CARD) guardNew = await startGuard(c, u.id, to);
      // Ücretsiz hediye (price 0 in the panel): nothing moves, so a day's sends per person are capped (Canlı ayarlar
      // free_gift_daily, Turkey's day); counted under the sender's lock, so two sends at once can't pass it together.
      if (total === 0) {
        const cap = s.freeGiftDaily ?? 0;
        const used = await c.query(
          `SELECT COALESCE(SUM(count), 0)::int AS n FROM gift_events
            WHERE sender = $1 AND total = 0 AND created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'`,
          [u.id],
        );
        if (used.rows[0].n + count > cap) throw new HttpError(429, cap ? `Bugün en çok ${cap} ücretsiz hediye gönderebilirsin; yarın yine dene` : 'Ücretsiz hediye şu an gönderilemiyor');
      }
      const g = await c.query('INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, room, place, ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, (extract(epoch FROM created_at) * 1000000)::bigint AS at_us', [
        u.id,
        to,
        gift.id,
        count,
        gift.price,
        total,
        room,
        place,
        b.ref,
      ]);
      eventId = Number(g.rows[0].id);
      eventAt = Number(g.rows[0].at_us);
      // Profil izleri: a mark left or cleaned; refused (nothing moves) for someone who refuses marks; a plain gift (the
      // answer's markNote says so) while they show a mark of another kind.
      const did = await markGift(c, { gift, from: u.id, to, eventId, s });
      mark = did?.role === 'kept' ? null : did;
      markNote = did?.role === 'kept' ? did.note : null;
      // A gift from a chat shows in that chat, for both of them (a line of its own; no message price). Its ref is a
      // server ref (':'), so no phone can take it first and hide the line or put its own words in it; the chat reads
      // the gift back from it (messages.mjs GIFT_LINE: this ref and this transaction's moment).
      if (place === 'chat') await c.query('INSERT INTO messages (sender, recipient, body, ref) VALUES ($1,$2,$3,$4) ON CONFLICT (sender, ref) DO NOTHING', [u.id, to, `Hediye gönderdi: ${label}`, `gift:${b.ref}`]);
      // A gift from the family chat: only to someone of my family, and the family chat shows it (family-more.mjs task).
      if (place === 'family') {
        const fam = await c.query(
          `SELECT a.family_id, u.name FROM family_members a JOIN family_members b ON b.family_id = a.family_id AND b.user_id = $2 JOIN users u ON u.id = $2
            WHERE a.user_id = $1`,
          [u.id, to],
        );
        if (!fam.rowCount) throw new HttpError(403, 'Aile sohbetinden yalnızca ailendeki birine hediye gönderebilirsin');
        await c.query("INSERT INTO family_messages (family_id, author, body, kind) VALUES ($1, $2, $3, 'gift')", [fam.rows[0].family_id, u.id, `Hediye gönderdi: ${label} → ${fam.rows[0].name}`.slice(0, 500)]);
        familyLine = Number(fam.rows[0].family_id);
      }
      // Whose room it is: a test account's gift moves nothing of a real person's room, nor the reverse (crew-rule.mjs).
      const roomId = liveKitRoom(room)?.slice(4);
      counts = await roomCounts(c, u.id, roomId);
      // The diamonds stay locked by where the coins came from (wallet.mjs): store 7 days, Jeton Noktası 1 day.
      // A free gift (total 0) moves no coins and counts for nothing: no diamonds, bond, PK, room XP, boss seat, rocket,
      // dance or income.
      const paid = total > 0;
      if (paid) written = await giftCoins(c, { sender: u.id, recipient: to, total, label, ref: b.ref, giftEvent: Number(g.rows[0].id) });
      if (paid) await addBondCoins(c, u.id, to, total, Number(g.rows[0].id), gift.bond ?? null);
      // Oda içi PK (pk.mjs): scores for the recipient while a PK runs in this room; never fails the gift.
      if (paid && room && counts) await scorePkGift(c, { room, eventId, sender: u.id, recipient: to, coins: total });
      // Room level (rooms.mjs roomLevel): the coins count as XP for the owner of the open server room, held here and
      // added once this commits (room-xp-add.mjs: the owner's row is never locked by a gift). Every coin counts, bought
      // or not (owners, 4 Dec 2026: a room grows with everyone's gifts; Çevir's loop keeps only ~23% each turn), unlike
      // Cömertlik (wealth-points.mjs PAID_CHANNELS).
      xpOwner = null;
      if (paid && roomId && counts) {
        xpOwner = await holdRoomXp(c, roomId, eventId, total);
        // Patron koltuğu (boss-seat.mjs): this send may sit its sender down, extend their sitting or take the seat.
        boss = await bossGift(c, { roomId, sender: u.id, coins: total });
        // Oda roketi (room-rocket.mjs): the coins fill today's rocket; a level it fills launches once this commits.
        rocket = await fuelRocket(c, { roomId, sender: u.id, coins: total });
        // Dans Pisti (dance.mjs): while the room's floor is open its level grows with the coins.
        dance = await fuelDance(c, { roomId, coins: total });
      }
      // Never fails the gift: runs in a savepoint, and the agency job backfills a missed one from gift_events.
      if (paid) await recordIncome(c, to, 'gift', `gift:${g.rows[0].id}`, total);
    });
    // once() keys on (sender, coin, ref), which spends, bonds and Jeton Noktası share: only a gift of this ref is
    // this gift's replay. Another feature's ref is refused, so a success always means the gift went.
    // A Çantam send (backpack.mjs) shares gift_events' (sender, ref) but is no paid gift: refused, not a replay.
    const sent = out.replay ? (await db.query(PAID_GIFT_OF_REF, [u.id, b.ref])).rows[0] : null;
    if (out.replay && !sent) throw new HttpError(409, 'Geçersiz istek kimliği');
    // The room XP it held reaches the owner (before the answer, so a room read after it has the new level).
    if (!out.replay && xpOwner) levelUp = await addHeldRoomXp(xpOwner, [eventId]);
    // In a room the recipient sees it on stage; elsewhere (profile, chat) they get a notification.
    const lkRoom = liveKitRoom(room);
    if (!out.replay && eventId !== null && lkRoom) {
      const packet = { giftId: gift.id, count, from: u.id, to, eventId, ...giftBatch(b.batch), ...(mark && { mark }), ...(dance && { dance: { ...dance.dance, up: dance.up } }) };
      announceGift(lkRoom, packet, counts ? { eventId, at: eventAt, from: { id: u.id, name: u.name, avatarUrl: u.avatar_url ?? null }, to, total } : null);
    }
    // A mark left or cleaned from a profile or a chat: the rooms they sit in redraw their face.
    if (!out.replay && mark && !lkRoom) void announceMarks(to).catch(() => {});
    // A new room level: the room's phones read the room again (more mics from Lv.8 on).
    if (!out.replay && levelUp && lkRoom) announceRoom(lkRoom);
    // Patron koltuğu: the room hears who sat, took it or whose time ended.
    if (!out.replay && lkRoom) await announceBoss(lkRoom.slice(4), boss);
    if (!out.replay && lkRoom && dance) danceGrew(lkRoom.slice(4), dance);
    // Oda roketi: a level this gift filled launches and is paid (not awaited: the gift is done).
    if (!out.replay && lkRoom && rocket) void launchRockets(lkRoom.slice(4), rocket);
    if (!out.replay && !room) notify([to], { title: 'Hediye geldi', body: markPushBody(mark, u.name) ?? `${u.name} sana ${label} gönderdi`, data: { type: 'gift', from: u.id } });
    // A bond gift outside a room (Bağlar, a profile; owners, 22 Nov 2026): the recipient's SimilarClub Sistem chat
    // tells who sent which and how many, and the diamonds it brought (Gelir shows only the total). After the commit,
    // once per gift (its ref); never fails the gift.
    if (!out.replay && !room && gift.bond && eventId !== null) void bondGiftNotice({ from: u, to, label, total, eventId, kind: gift.bond, giftId: gift.id, count, written });
    if (!out.replay && guardNew) guardStarted(u, to);
    if (!out.replay && familyLine) chatChanged(familyLine);
    // Global hediye (global-gifts.mjs): sent in a server room, every room of the sender's country hears of it, paced
    // (not awaited). A send from a chat, a profile, the family chat or Anlar stays between the two.
    if (!out.replay && eventId !== null && gift.global && lkRoom) void announceGlobalGift({ sender: u.id, to, gift, count, eventId, roomId: lkRoom.slice(4) });
    // A leave gift that left nothing because another kind's mark shows: `mark: null` and the sentence the new app shows
    // (an older one reads no mark and sees a plain gift).
    if (!out.replay) return { ...out, total, ...(mark && { mark }), ...(markNote && { mark: null, markNote }) };
    // A replay reports what that ref sent, not this body's gift and count (0: the ref was no gift), and the mark it
    // left (while it shows) or cleaned, so a phone whose first answer was lost draws it.
    const was = sent ? await markOfEvent(Number(sent.id), s) : null;
    return { ...out, total: Number(sent?.total ?? 0), ...(was && { mark: was }) };
  },

  async 'GET /api/rankings'(req, url) {
    await auth(req);
    const board = url.searchParams.get('board') ?? 'wealth';
    // Own keys only: 'constructor' or '__proto__' would otherwise reach the SQL as a column name.
    const known = board === 'agency' || Object.hasOwn(BOARDS, board);
    const period = url.searchParams.get('period') ?? 'week';
    if (!known || !PERIODS.includes(period)) throw new HttpError(400, 'Geçersiz sıralama');
    return { rows: await topBoard(board, period) };
  },
};
