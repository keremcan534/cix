// Yönetim › Mağaza: the shop's profile frames, entry effects, chat bubbles and voice waves, changed and added from the
// finance panel without an app update (docs/MAGAZA_YONETIMI.md).
//
// The app's own (catalog.mjs SHOP, kinds frame, entry, bubble and wave, their sku as id) change the way the app's gifts
// and emoji packs do: a row with their sku holds only what was changed (name, price, days, VIP level, on the shelf,
// order, and since 25 Dec 2026 (330, owners: "normalde nasıl eşya yapabiliyorsak her şeyini düzenleyelim") the same picture,
// moving version, video, name plate, look and icon an added item has), every NULL column "as in the app", and is never
// deleted; a reset gives the app's own look back and removes the files. Everyone who has the item sees its new look. Özel
// ID and Takma isim take a picture for their card (`icon`). The admins' own frames ('sf' and a number), entry effects ('se'), chat bubbles ('sb') and voice waves ('sw') are rows of
// their own (076, 077):
//   - a frame: its picture, a transparent PNG or WebP (media.mjs shopframe), square, its empty centre's radius as a
//     share of its width (`hole`) so the photo sits inside it, where that centre is when it isn't the picture's middle
//     (`hole_x`, `hole_y`, 079: a ring under a crown is higher), and a moving version if it has one (`motion_*`, 079):
//     an animated WebP of the same picture the new app plays (the still one stays for older apps); and the part of the
//     pictures that is drawn (`art_box_*`, 098: the box round every pixel even faintly visible, soft glows included,
//     over the still picture and every frame of the moving one, measured by tools/frame-reach.py when either is saved,
//     and once at start for the frames saved before; none where Python with Pillow isn't installed, or for a WebP
//     picture where Pillow reads no WebP: phones draw as before);
//   - an entry effect: its video, a ready stacked MP4 or a transparent source (WebM, ProRes .mov, SVGA) the server
//     turns into one, as a gift's (custom-gifts.mjs videoOf and its job), its name plate (`plate`): where the
//     entering person's name is written over it, as shares of the 540 × 960 frame (x, y: the centre; w: the widest
//     the name may be, a long one is drawn smaller; size: the letters' height; colour; bold), how it looks and when
//     it shows (plateOf: written or not, capitals, letter spacing, shadow or glow, outline, a band behind it, the
//     seconds of the clip it shows between and how it comes in), and an icon (`icon_*`, 078): the picture the shop
//     shows for it;
//   - a chat bubble: its look (`look`): two colours (left to right) and the text's colour, and a picture if it has one
//     (art_*, a PNG or WebP drawn as a nine-slice: `look.slice` has its size and how far in from each edge its corners
//     go, kept as they are while the middle stretches round the message);
//   - a voice wave: its look: a style the app draws (WAVE_STYLES: a ring, two rings, turning colours, a ripple, sparks
//     turning on the ring) and its colours, and for the sparks a picture if it has one (art_*: a heart, a star).
// Every picture is uploaded as a shop picture (media.mjs shopframe) and checked here for its use.
//
//   GET  /api/admin/shop                                   → { items, limits, storage, convert, svga }
//   POST /api/admin/shop        { kind, name, price, days, minVip?, enabled?, art?, hole?, holeX?, holeY?, motion?, video?, plate?, look?, icon? } → { item }
//   POST /api/admin/shop/update { id, name?, price?, days?, minVip?, enabled?, art?, hole?, holeX?, holeY?, motion?, video?, plate?, look?, icon? } → { item }
//        (a bubble's or wave's art: null takes its picture away; an entry effect's icon and a frame's moving
//        version: null takes it away)
//        (an app's own item: the same; null for its picture or video isn't a way back, reset is)
//   POST /api/admin/shop/reset  { id, fields? }   an app's item back to the app's values → { item }
//        (fields: any of name, price, days, minVip, enabled, soon, giftable, plans, sort, look, art, video, icon; none: all but
//        its place)
//   POST /api/admin/shop/delete { id }            an admin's item, its owners refunded → { deleted, refunded }
//   POST /api/admin/shop/order  { kind, ids }     the shop's order of that kind, every item of it → { items }
//   POST /api/admin/shop/move   { id, to: 'wave', look? }  a frame to Ses halkası → { item, from }
//        (Düzenle › Bölüm, owners 24 Nov 2026: a frame and a voice wave are drawn differently, a picture round the
//        photo and a ring the app draws, so the move is a new voice wave with the frame's name, price, days, VIP
//        level and durations, `look` its style and colours (a ripple in the frame's colour if none is sent), and the
//        frame taken off the shelf: whoever has it keeps wearing it till it runs out. shop_moves (125) records it.)
// days: 0 sells it for good.
//
// What the phones get: GET /api/catalog?shop=1 → `shop: { items }` (shopCatalog): every frame, entry effect, chat bubble
// and voice wave as it is now, in order; one taken off the shelf has `off: true` (whoever has it still wears it and
// others still see it); an admin's frame its `art` ({ url, hole, at?: { x, y }, motion?: { url }, reach?: { x, top,
// bottom } }: where the hole's centre is when it isn't the middle, the moving version the new app plays, and how far
// the drawn part reaches from the hole's centre once measured (reachOf), so the frame is drawn as big as it can be
// and isn't cut; an older one centres the photo, draws the still `url` and never reads `reach`: every app's parser
// builds the art from the fields it knows), an admin's entry effect `video: true`, its
// `plate` and its `icon` ({ url }) if it has one, its clip listed in the catalog's `fx` as entry <id> (served at
// /api/fx/s/<id>.mp4), an admin's bubble or wave its `look`. An older app reads the plate's place, size, colour and
// boldness only (it writes the name even when `show` is false) and shows no icon. The app that first read this list (frames and entry effects) skips the other kinds. The catalog's and /api/config's `v` add
// shopItemsRev(). The shop sells at the price, days and VIP level set here (economy.mjs sellable). An older app never
// asks: it shows its compiled shop and buys by the app's names and prices, refused (update_required, nothing taken)
// when an item's price or days moved; it draws nothing for an admin's item someone wears. A free item or seat color
// (price 0) comes as it is only to a phone that asks with shopfree=1; every app before reads a 0 as malformed, so it
// gets 1 coin and `off` instead (drawn on whoever has it, not sold there), and no free duration. An app's own item whose
// look was changed comes with the new look only to a phone that asks with shoplooks=1; every app before draws its
// compiled look whatever the server says, so it gets the item `off`: nobody buys there what they wouldn't get. Its
// own dragon's replaced clip plays on those too (replacedEntries).
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { HttpError, auth, clientIp, db, env, int, limit, readJson, text, tx } from './core.mjs';
import { SEAT_COLORS, SEAT_DEFAULT, SHOP, SHOP_PAUSED } from './catalog.mjs';
import { BIRTHDAY_SKUS } from './birthday-rules.mjs';
import { addVideoTable, canConvert, canSvga, fitPicture, imageInfo, kickJobs, svgaFrame, videoNoteOf, videoOf } from './custom-gifts.mjs';
import { APP_LOOKS } from './app-looks.mjs';
import { artUrl } from './art.mjs';
import { ENTRY_CLIPS, FX_PATH, entryClip } from './fx.mjs';
import { keyOf, kindMax, readStored, removeFiles, sendFile, storageOn, verifyUpload, writeStored } from './media.mjs';
import { panelDetail } from './panel.mjs';
import { inSetOrder, linkNew, panelSeasonOf, refreshCalendar, relink, seasonOf, seasonalHidden, unlinkDeleted } from './calendar.mjs';
import { plansNow } from './shop-plan-rules.mjs';
import { frameUrl } from './thumbs.mjs';

const positive = (v, d) => {
  const n = Number(v ?? d);
  return Number.isSafeInteger(n) && n > 0 ? n : d;
};
const POLL_MS = positive(env.SHOP_ITEMS_POLL_MS, 5000);
/** Python with Pillow (the Dockerfile installs it), for tools/frame-reach.py; custom-gifts.mjs reads the same setting. */
const PYTHON = env.PYTHON || 'python3';
const REACH_TOOL = path.join(import.meta.dirname, 'tools', 'frame-reach.py');

/**
 * `seat`: a room's seat color (room-seat-color.mjs). A room's owner buys it for the room, not a person for themselves:
 * the shop a person buys from (shopItem, ownShopSkus: economy.mjs) never has it; seatItem has.
 */
// ride (Scooter, Spor Araba, Özel Jet; no longer shown anywhere since 23 Dec 2026): the app's own only, managed
// like the app's frames (name, price, days, VIP level, on the shelf, order; owners 25 Nov 2026), never added here.
// specialId (Özel ID, and the Takma isim beside them; owners 25 Nov 2026): the app's own only too, all "Yakında".
export const SHOP_KINDS = Object.freeze(['frame', 'entry', 'bubble', 'wave', 'seat', 'ride', 'specialId']);
/**
 * Mağaza hediyesi (economy.mjs POST /api/shop/gift): the kinds one person may buy for another. Not a seat color (a
 * room's), a special ID (one of a kind), a Rütbe (a VIP privilege itself) or a sticker pack.
 */
export const GIFT_KINDS = Object.freeze(['frame', 'entry', 'ride', 'bubble', 'wave']);
const KIND_NAME = { frame: 'Çerçeve', entry: 'Giriş efekti', bubble: 'Sohbet balonu', wave: 'Ses dalgası', seat: 'Koltuk rengi', ride: 'Giriş efekti', specialId: 'Özel ID' };
/** Kinds that are the app's own only: managed here, never added (the app draws them, or the feature is the app's). */
const APP_ONLY_KINDS = new Set(['ride', 'specialId']);
/**
 * "Yakında" (owners, 25 Nov 2026): on the shelf with a "Yakında" tag, not sold. Every Özel ID and Takma isim starts so;
 * Mağaza › Düzenle › Yakında turns it on or off for any item (`soon`, 127).
 */
export const SHOP_SOON_DEFAULT = new Set(
  // SHOP_SOON in .env replaces the list (comma separated; empty: none, as economy-special.test.mjs sells the IDs).
  env.SHOP_SOON === undefined ? ['id-777', 'id-2026', 'id-1001', 'nick-name'] : env.SHOP_SOON.split(',').map((x) => x.trim()).filter(Boolean),
);
/** An admin's item's id: this and a number. */
const PREFIX = { frame: 'sf', entry: 'se', bubble: 'sb', wave: 'sw', seat: 'sc' };
/** The color a new seat color starts with until the panel changes it (the default's). */
const SEAT_COLOR_START = SEAT_COLORS.get(SEAT_DEFAULT).color;
/**
 * The voice waves' styles the app draws (components/room/voice-wave), and how many colours each takes: a ring that
 * glows with the voice; two rings, the outer one going further with it; a ring turning in its colours; a ring with a
 * ripple leaving it again and again; a ring with four sparks turning on it (the second colour, or a picture).
 * The last nine came with the 18 new waves (owners, 28 Nov 2026: "aşırı havalı ses dalgası"; 141), drawn with Skia on the
 * new APK (app components/room/wave-skia): an equaliser's bars round the face (1–4 colours flowing round); star dust
 * (the two colours); comets racing round (ring and tail, head); a heartbeat's shockwaves (one colour each); two orbits
 * (inner, outer); a sound wave's line rippling round (1–4 colours flowing); fire (core, tips); an aurora (2–4); crackling
 * electricity (bolt, glow). The first five are drawn in neon there too. `newApp`: an app from before them reads none of
 * these styles, so it leaves such a wave out of its shop and draws the plain ring for whoever wears one (the panel says so).
 * Hareketli halka (`anim`, owners 13 Dec 2026: "örneklerdeki gibi", the 30 waves of anim-waves.mjs): a ring drawn as a
 * picture that moves, an animated WebP (its art, `motion`), which the app turns (`spin`, turns a minute) and grows and
 * brightens with the voice; its colour is the plain ring's ("Efektleri kapat", a phone that can't play it). The APKs
 * before it read no such style: out of their shop, the plain ring on whoever wears one.
 */
export const WAVE_STYLES = Object.freeze({
  ring: Object.freeze({ name: 'Halka', colors: [1, 1] }),
  double: Object.freeze({ name: 'Çift halka', colors: [2, 2] }),
  spin: Object.freeze({ name: 'Dönen renkler', colors: [2, 4] }),
  ripple: Object.freeze({ name: 'Yayılan halka', colors: [1, 1] }),
  sparkle: Object.freeze({ name: 'Parıltı', colors: [2, 2] }),
  bars: Object.freeze({ name: 'Ekolayzır', colors: [1, 4], newApp: true }),
  dots: Object.freeze({ name: 'Yıldız tozu', colors: [1, 2], newApp: true }),
  comet: Object.freeze({ name: 'Kuyruklu yıldız', colors: [2, 2], newApp: true }),
  pulse: Object.freeze({ name: 'Kalp atışı', colors: [2, 2], newApp: true }),
  orbit: Object.freeze({ name: 'Çift yörünge', colors: [2, 2], newApp: true }),
  flow: Object.freeze({ name: 'Ses dalgası', colors: [1, 4], newApp: true }),
  flame: Object.freeze({ name: 'Alev çemberi', colors: [2, 2], newApp: true }),
  aurora: Object.freeze({ name: 'Kuzey ışıkları', colors: [2, 4], newApp: true }),
  electric: Object.freeze({ name: 'Elektrik', colors: [1, 2], newApp: true }),
  anim: Object.freeze({ name: 'Hareketli halka', colors: [1, 1], newApp: true, motion: true }),
});
/** Hareketli halka's turns a minute (minus: the other way); a new one turns at WAVE_SPIN. */
export const WAVE_SPIN = Object.freeze({ min: -30, max: 30, start: 4 });
/** The look a new bubble and wave get until the panel changes it. */
export const LOOK_DEFAULT = Object.freeze({
  bubble: Object.freeze({ colors: Object.freeze(['#7C3AED', '#EC4899']), text: '#FFFFFF' }),
  wave: Object.freeze({ style: 'ring', colors: Object.freeze(['#3D9BFF']) }),
});
/** How the name may come in and go (`plate.anim`): at once, fading, growing, rising. */
export const PLATE_ANIMS = Object.freeze(['none', 'fade', 'zoom', 'rise']);
/** The soft dark shadow round the letters a plate has unless the panel changes it (the app drew it before it could). */
const PLATE_SHADOW = Object.freeze({ color: '#000000', size: 0.1 });
/**
 * The plate a new entry effect gets until the panel moves it: centred, a little below the middle, white, bold, with
 * its soft shadow, for the whole clip.
 */
export const PLATE_DEFAULT = Object.freeze({
  x: 0.5,
  y: 0.62,
  w: 0.6,
  size: 0.035,
  color: '#FFFFFF',
  bold: true,
  show: true,
  upper: false,
  spacing: 0,
  shadow: PLATE_SHADOW,
  outline: null,
  back: null,
  from: 0,
  to: 0,
  anim: 'none',
});
/** The rules the panel shows and every save checks. */
export const SHOP_LIMITS = Object.freeze({
  nameMin: 2,
  nameMax: 24,
  priceMax: 10_000_000,
  daysMax: 365,
  vipMax: 15,
  // A frame is served as uploaded: kept at what phones load comfortably (the upload kind takes more, for icons).
  frameBytes: 4 * 1024 * 1024,
  framePxMin: 128,
  framePxMax: 1024,
  holeMin: 0.1,
  holeMax: 0.45,
  holeDefault: 0.25,
  // Where the hole's centre may be (shares of the picture, each way); the photo must stay inside the picture.
  holeAtMin: 0.3,
  holeAtMax: 0.7,
  // A frame's moving version: an animated WebP, drawn on every seat that wears it, so small.
  motionBytes: 3 * 1024 * 1024,
  motionPxMin: 128,
  motionPxMax: 512,
  // The name plate: its width and letters as shares of the frame; letter spacing, shadow and outline as shares of the
  // letters' size; a band's opacity; the seconds of the clip it shows between.
  plate: Object.freeze({
    wMin: 0.1,
    wMax: 1,
    sizeMin: 0.015,
    sizeMax: 0.08,
    spacingMax: 0.4,
    shadowMin: 0.02,
    shadowMax: 0.6,
    outlineMin: 0.02,
    outlineMax: 0.15,
    backMin: 0.1,
    secondsMax: 20,
    anims: PLATE_ANIMS,
  }),
  // An entry effect's icon in the shop: a PNG or WebP, drawn small. Any size up to the upload's is taken; a bigger one
  // than phones need is made smaller on save (iconServe*, custom-gifts.mjs fitPicture), as gift icons are.
  iconBytes: kindMax('shopframe'),
  iconPxMin: 64,
  iconPxMax: 4096,
  iconServePx: 512,
  iconServeBytes: 512 * 1024,
  // A bubble's picture: drawn at a third of its size (made at 3×, as a phone's screen), its corners as they are.
  bubbleBytes: 1024 * 1024,
  bubblePxMin: 64,
  bubblePxMax: 1024,
  // A wave's spark picture: drawn small, four of them turning on the ring; made smaller on save like the icon.
  sparkBytes: kindMax('shopframe'),
  sparkPxMin: 64,
  sparkPxMax: 4096,
  sparkServePx: 512,
  sparkServeBytes: 512 * 1024,
  waveStyles: WAVE_STYLES,
  waveSpin: WAVE_SPIN,
  // The panel's own items (built-in ones don't count). 200 until 8 Dec 2026, when the special days' 22 frames and 22
  // bubbles came on top of the burç seasons' (owners' Sezonluk).
  itemsMax: 10_000,
});
const OWN_ID = /^s[febwc][0-9]{1,9}$/;
/** The app's seat colors as the shop's items: kept for good unless the panel gives them days, the default free. */
const APP_SEATS = [...SEAT_COLORS.values()].map((c) => Object.freeze({ sku: c.id, kind: 'seat', name: c.name, price: c.price, days: null, minVip: 0, color: c.color }));
const APP_ITEMS = [...[...SHOP.values()].filter((x) => SHOP_KINDS.includes(x.kind)), ...APP_SEATS];
const APP_BY_ID = new Map(APP_ITEMS.map((x) => [x.sku, x]));
/** Where the app's items sit until someone moves them: after the admins' own, in the app's order. */
const APP_SORT = new Map(APP_ITEMS.map((x, i) => [x.sku, 1000 + i]));
const num = (v) => (v === null || v === undefined ? null : Number(v));
const fmt = (n) => n.toLocaleString('tr-TR');
const lower = (s) => s.toLocaleLowerCase('tr');
const bad = (message) => new HttpError(400, message);

// --- The table in memory -------------------------------------------------------------------------------------
let snap = { rev: 0, rows: new Map() };
/** The pictures a frame's box was measured from, as art_box_of keeps them: the still one's address, a space, the moving one's. */
const boxKey = (art, motion) => `${art} ${motion ?? ''}`;
/**
 * How far a frame's drawn part (`box`, shares of the picture's sides) reaches from the hole's centre (`at`, the middle
 * when none), as shares of the picture's side: across (the further of left and right), up and down. Never less than
 * the photo's own radius (`hole`), never past the picture's edge on that side; to 0.001, rounded out (never less than
 * measured: a frame drawn by it is never cut). Null without a box.
 */
export function reachOf(box, hole, at) {
  if (!box) return null;
  const c = at ?? { x: 0.5, y: 0.5 };
  // The hole and its place are kept to 0.001 (holeOf, holeAtOf), so are the edges; the 1e-9 forgives float noise.
  const out = (n) => Math.ceil(n * 1000 - 1e-9) / 1000;
  const fit = (n, edge) => Math.min(out(Math.max(n, hole)), Math.round(edge * 1000) / 1000);
  return Object.freeze({ x: fit(Math.max(c.x - box.l, box.r - c.x), Math.max(c.x, 1 - c.x)), top: fit(c.y - box.t, c.y), bottom: fit(box.b - c.y, 1 - c.y) });
}
/** An admin's frame's pictures as a row has them; its box only while it was measured from these very pictures. */
function artOf(r) {
  const hole = Number(r.hole);
  const at = r.hole_x === null || r.hole_x === undefined ? null : Object.freeze({ x: Number(r.hole_x), y: Number(r.hole_y) });
  const measured = r.art_box_of !== null && r.art_box_of !== undefined && r.art_box_of === boxKey(r.art_url, r.motion_url);
  const box =
    measured && r.art_box_l !== null && r.art_box_l !== undefined
      ? Object.freeze({ l: Number(r.art_box_l), t: Number(r.art_box_t), r: Number(r.art_box_r), b: Number(r.art_box_b) })
      : null;
  return Object.freeze({
    url: r.art_url,
    px: num(r.art_px),
    hole,
    at,
    motion: r.motion_url ? Object.freeze({ url: r.motion_url, px: num(r.motion_px), bytes: num(r.motion_bytes) }) : null,
    box,
    reach: reachOf(box, hole, at),
  });
}
/** A stored `plans` list, read defensively (a row from before 110: none). */
const planList = (v) =>
  Object.freeze(
    (Array.isArray(v) ? v : [])
      .map((p) => ({ days: num(p?.days), price: num(p?.price) }))
      .filter((p) => Number.isSafeInteger(p.days) && p.days > 0 && Number.isSafeInteger(p.price) && p.price >= 0),
  );
const rowOf = (r) =>
  Object.freeze({
    id: r.id,
    builtin: r.builtin === true,
    kind: r.kind,
    name: r.name,
    price: num(r.price),
    days: num(r.days),
    minVip: num(r.min_vip),
    enabled: r.enabled,
    // Yakında: null "as the default" (an app's item: SHOP_SOON_DEFAULT; an admin's: not).
    soon: r.soon ?? null,
    // Hediye edilebilir: null "as the default" (yes).
    giftable: r.giftable ?? null,
    sort: num(r.sort),
    plans: planList(r.plans),
    art: r.art_url ? artOf(r) : null,
    video: r.video_url ? Object.freeze({ url: r.video_url, bytes: num(r.video_bytes), ms: num(r.video_ms), v: r.video_v }) : null,
    plate: r.plate ?? null,
    look: r.look ?? null,
    icon: r.icon_url ? Object.freeze({ url: r.icon_url, px: num(r.icon_px) }) : null,
    videoNote: videoNoteOf(r),
    job: r.job_status ? Object.freeze({ status: r.job_status, error: r.job_error ?? null, preview: r.job_preview ?? null }) : null,
    deleted: !!r.deleted_at,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by,
  });

/** Reads the table again (never back to an older copy). */
export async function refreshShopItems(q = db) {
  const r = await q.query('SELECT * FROM shop_items');
  const rev = r.rows.reduce((m, x) => Math.max(m, Number(x.rev)), 0);
  if (rev >= snap.rev) snap = { rev, rows: new Map(r.rows.map((x) => [x.id, rowOf(x)])) };
  // An item just taken off the shelf: whether someone has it, before a phone reads the catalog.
  await refreshHeld();
  return snap;
}
let timer = null;
/** Picks up another process's changes, and measures the frames saved before their pictures were (kickMeasure). */
export function startShopItems() {
  if (timer) return;
  let busy = false;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await db.query('SELECT coalesce(max(rev), 0) AS rev FROM shop_items');
      if (Number(r.rows[0].rev) !== snap.rev) await refreshShopItems();
      if (Date.now() - held.at >= HELD_MS) await refreshHeld();
    } catch (e) {
      console.error('shop items sync failed', String(e?.message ?? e).slice(0, 200));
    } finally {
      busy = false;
    }
  }, POLL_MS);
  timer.unref();
  kickMeasure();
  refreshHeld().catch((e) => console.error('shop held read failed', String(e?.message ?? e).slice(0, 200)));
}
export function stopShopItems() {
  clearInterval(timer);
  timer = null;
}
// Owners, 8 Dec 2026: an item taken off the shelf goes to phones only while someone still has it (not run out) or a
// level reward gives it (the VIP set: the VIP page shows what each level brings before anyone reaches it) or a
// Rütbe tier wears it (rank_items: the tiers' own mic effects, rank-waves.mjs); one
// nobody has isn't sent at all, so the catalog doesn't grow with every item ever made. `held` is which of those
// items someone has now, read again every HELD_MS (a grant or an item running out shows within that); null until
// first read, when every item goes as before.
const HELD_MS = positive(env.SHOP_HELD_MS, 30_000);
let held = { at: 0, skus: null, rev: 0 };
/** The panel's own items off the shelf (builtin ones always go: the app has their pictures anyway). */
const shelvedOf = (x) => !x.builtin && !x.enabled && !x.soon;
export async function refreshHeld(q = db) {
  const shelved = allShopItems().filter(shelvedOf).map((x) => x.sku);
  const r = shelved.length
    ? await q.query(
        `SELECT DISTINCT e.sku FROM entitlements e
          WHERE e.sku = ANY($1::text[]) AND e.revoked_at IS NULL AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now())
         UNION
         SELECT DISTINCT s.color FROM room_seat_colors s WHERE s.color = ANY($1::text[]) AND (s.ends_at IS NULL OR s.ends_at > now())
         UNION
         SELECT DISTINCT l.sku FROM level_rewards l WHERE l.sku = ANY($1::text[]) AND l.deleted_at IS NULL
         UNION
         SELECT DISTINCT k.sku FROM rank_items k WHERE k.sku = ANY($1::text[])`,
        [shelved],
      )
    : { rows: [] };
  const skus = new Set(r.rows.map((x) => x.sku));
  // Its part of the version comes from the set itself, so every process says the same (a phone reads the catalog
  // again whenever the version differs from its own).
  const rev = skus.size ? parseInt(crypto.createHash('sha256').update([...skus].sort().join(',')).digest('hex').slice(0, 5), 16) + 1 : 0;
  held = { at: Date.now(), skus, rev };
  return skus;
}
/** Whether a phone gets the item: on the shelf, coming soon, the app's own, or off the shelf but someone has it. */
const sent = (x) => !shelvedOf(x) || !held.skus || held.skus.has(x.sku);
/** Added to the catalog's and /api/config's version: grows with every change a phone should see. */
export const shopItemsRev = () => snap.rev + held.rev;
// An entry effect's video is made by the gifts' converter (one job at a time for both).
addVideoTable({ table: 'shop_items', rev: 'shop_item_rev', what: 'shop', refresh: () => refreshShopItems() });

// --- As they are now ---------------------------------------------------------------------------------------------
/** One of the app's items as it is now: the app's values (catalog.mjs SHOP) with what was changed (`o`). */
const appItemOf = (base, o) =>
  Object.freeze({
    sku: base.sku,
    kind: base.kind,
    builtin: true,
    name: o?.name ?? base.name,
    price: o?.price ?? base.price,
    days: o?.days === null || o?.days === undefined ? base.days : o.days === 0 ? null : o.days,
    minVip: o?.minVip ?? base.minVip,
    // A birthday item is only given (birthday.mjs), never on sale, whatever the panel saves.
    enabled: BIRTHDAY_SKUS.includes(base.sku) ? false : (o?.enabled ?? !SHOP_PAUSED.has(base.sku)),
    soon: o?.soon ?? SHOP_SOON_DEFAULT.has(base.sku),
    giftable: o?.giftable ?? true,
    sort: o?.sort ?? APP_SORT.get(base.sku),
    plans: o?.plans ?? Object.freeze([]),
    tier: null,
    // What the panel gave it instead of the app's own (330); null: as in the app.
    art: o?.art ?? null,
    video: o?.video ?? null,
    plate: o?.plate ?? null,
    // A seat color's look is its color, the panel's or the app's (the app draws every seat from it).
    look: o?.look ?? (base.kind === 'seat' ? Object.freeze({ color: base.color }) : null),
    icon: o?.icon ?? null,
    job: o?.job ?? null,
    row: o ?? null,
  });
/** Whether an app's own item is drawn anew (330) in a way only a phone that asks for it (shoplooks=1) draws. */
const drawnAnew = (x) => x.builtin && x.kind !== 'seat' && !!(x.art || x.look || (x.video && !Object.hasOwn(ENTRY_CLIPS, x.sku)));
/** An entry effect's clip as phones play it by its own id: its video, or the app's own clip when only the plate is new. */
const clipOf = (x) => (x.kind !== 'entry' ? null : x.video ? { url: fxUrl(x.sku, x.video.v), bytes: x.video.bytes, ms: x.video.ms } : x.builtin && x.plate ? entryClip(x.sku) : null);
const ownItemOf = (r) =>
  Object.freeze({
    sku: r.id,
    kind: r.kind,
    builtin: false,
    name: r.name,
    price: r.price,
    days: r.days === 0 ? null : r.days,
    minVip: r.minVip,
    enabled: r.enabled,
    soon: r.soon === true,
    giftable: r.giftable ?? true,
    sort: r.sort,
    plans: r.plans,
    tier: null,
    art: r.art,
    video: r.video,
    plate: r.plate,
    look: r.look,
    icon: r.icon,
    videoNote: r.videoNote,
    job: r.job,
    row: r,
  });
const bySort = (a, b) => a.sort - b.sort || Number(a.builtin) - Number(b.builtin) || (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0);
let memo = { snap: null, list: [], byId: new Map() };
/** Every item that isn't deleted, in the shop's order (kind by kind as the shop shows them). */
export function allShopItems() {
  if (memo.snap === snap) return memo.list;
  const list = [...APP_ITEMS.map((b) => appItemOf(b, snap.rows.get(b.sku))), ...[...snap.rows.values()].filter((r) => !r.builtin && !r.deleted).map(ownItemOf)].sort(bySort);
  memo = { snap, list, byId: new Map(list.map((x) => [x.sku, x])) };
  return list;
}
/** Any item of the list as it is now (on the shelf or not), or undefined (unknown, deleted): the panel's. */
const itemOf = (sku) => (typeof sku === 'string' ? (allShopItems(), memo.byId.get(sku)) : undefined);
/**
 * A frame, entry effect, bubble or wave as it is now (on the shelf or not), or undefined (a seat color, another kind,
 * unknown, deleted): what a person buys and wears (economy.mjs).
 */
export const shopItem = (sku) => {
  const x = itemOf(sku);
  return x?.kind === 'seat' ? undefined : x;
};
/** The admins' own items that aren't deleted, seat colors left out (economy.mjs lists them with the shop's). */
export const ownShopSkus = () => allShopItems().filter((x) => !x.builtin && x.kind !== 'seat').map((x) => x.sku);
/** A seat color as it is now (on the shelf or not), or undefined (room-seat-color.mjs). */
export const seatItem = (id) => {
  const x = itemOf(id);
  return x?.kind === 'seat' ? x : undefined;
};
/**
 * A purchase of an admin's item or seat color (economy.mjs buyInTx, room-seat-color.mjs), after the buyer's account is
 * locked and the ref claimed: whether the item is still there, read from the table (this process's copy in memory
 * lags behind a delete made in another), and its row held till the purchase commits. The panel's delete locks that
 * row before it looks for owners, so it waits for this purchase and refunds it with the others; a purchase after it
 * finds the item gone. NOWAIT: while the delete (or a save) holds the row, the purchase is refused at once with
 * nothing taken, instead of waiting on the row while it holds an account the delete may lock next (a deadlock). KEY
 * SHARE: a plain UPDATE of the row (the measuring, the video job's claim, the sort) doesn't refuse it. A row lock
 * does, for that moment and with nothing taken: the panel's save, reset or delete, and an entry effect's video job
 * when it puts a finished video in effect or gives up on one (custom-gifts.mjs convertJob and its stuck-job sweep lock
 * the row FOR UPDATE for a few milliseconds). The app's own items are never deleted: no look.
 */
export async function holdShopItem(c, sku) {
  if (typeof sku !== 'string' || !OWN_ID.test(sku)) return true;
  try {
    return (await c.query('SELECT 1 FROM shop_items WHERE id = $1 AND deleted_at IS NULL FOR KEY SHARE NOWAIT', [sku])).rowCount > 0;
  } catch (e) {
    if (e?.code === '55P03') throw new HttpError(409, 'Bu ürün şu an güncelleniyor; birkaç saniye sonra yeniden dene. Jetonun yerinde.');
    throw e;
  }
}

const fxUrl = (sku, v) => `${FX_PATH}s/${sku}.mp4?v=${v}`;
/** An admin's bubble or wave as the phones draw it: its colours (and style), and its picture with how to stretch it. */
function lookOut(x) {
  if (x.kind === 'bubble') {
    const s = x.look.slice;
    return { colors: x.look.colors, text: x.look.text, ...(x.art && s ? { art: { url: x.art.url, w: s.w, h: s.h, t: s.t, r: s.r, b: s.b, l: s.l } } : {}) };
  }
  return { style: x.look.style, colors: x.look.colors, ...(x.look.spin !== undefined ? { spin: x.look.spin } : {}), ...(x.art ? { art: { url: x.art.url } } : {}) };
}
/**
 * GET /api/catalog `shop` (?shop=1): every item in its order as it is now; `off` for one taken off the shelf; an
 * admin's frame its picture, an admin's entry effect that it has a video (in `fx`), its plate and its icon, an admin's
 * bubble or wave its look.
 */
/** An app up to 1.2.11 reads only this many items of the list (app lib/shop-live-core). */
const OLD_APP_ITEMS = 500;
/**
 * The shop for phones (GET /api/catalog?shop=1). `s`: the live settings (Çarşı süre paketleri: a 30-day item with no
 * packages of its own gets 7 and 15 days, shop-plan-rules.mjs). `free`: the phone shows a price of 0 as free
 * (shopfree=1, since 5 Dec 2026). `looks`: it draws the app's own items as the panel changed them (shoplooks=1). Every app before it drops an item, a duration or a seat color priced 0 (the default
 * seat color aside), and with it the item on whoever has it: for those a free item or seat color comes as 1 coin and
 * off the shelf (drawn on its owners, not sold there), a free duration not at all.
 */
export function shopCatalog(s, { free = false, looks = false } = {}) {
  const items = inSetOrder('shop', allShopItems().filter(sent), (x) => x.sku);
  return {
    // Past what an older app reads, what isn't sold comes last: there an old item stays undrawn, never one on the shelf.
    items: (items.length > OLD_APP_ITEMS ? [...items.filter((x) => x.enabled), ...items.filter((x) => !x.enabled)] : items).map((x) => {
      const plans = x.days ? plansNow(x, s).filter((p) => free || p.price > 0) : [];
      // A free one for an app that would drop it: drawn on whoever has it, not sold there.
      const oldFree = !free && x.price === 0 && x.sku !== SEAT_DEFAULT;
      const drawn = looks || !x.builtin;
      return {
        sku: x.sku,
        kind: x.kind,
        name: x.name,
        price: oldFree ? 1 : x.price,
        days: x.days,
        minVip: x.minVip,
        // Güncelleme 8: its other durations, each with its own price (an older app reads none and sells the main one).
        // Its own from the panel, else the automatic 7 and 15 days of a 30-day item (Çarşı süre paketleri).
        ...(plans.length ? { plans } : {}),
        ...(x.builtin ? { builtin: true } : {}),
        // A seasonal item out of its season (calendar.mjs) too: drawn on whoever has it, not sold. One that is Yakında
        // stays on the shelf greyed (soon below); the purchase refuses it.
        ...(x.enabled && !oldFree && (looks || !drawnAnew(x)) && !seasonalHidden('shop', x.sku, x.soon) ? {} : { off: true }),
        // On the shelf with a "Yakında" tag, not sold (an older app shows it as before and is refused at the purchase).
        ...(x.soon ? { soon: true } : {}),
        // Mağaza hediyesi: the panel kept it out of gifts (economy.mjs giftable); bought for oneself as before.
        ...(x.giftable === false || !GIFT_KINDS.includes(x.kind) ? { noGift: true } : {}),
        // Sezonluk: the event it waits or sells under; the app shows it in Mağaza › Sezonluk (an older app in its kind).
        ...(seasonOf('shop', x.sku) ? { season: seasonOf('shop', x.sku) } : {}),
        ...(drawn && x.kind === 'frame' && x.art
          ? {
              art: {
                url: frameUrl(x.art.url),
                hole: x.art.hole,
                ...(x.art.at && (x.art.at.x !== 0.5 || x.art.at.y !== 0.5) ? { at: x.art.at } : {}),
                ...(x.art.motion ? { motion: { url: x.art.motion.url } } : {}),
                // How far its drawn part reaches from the hole's centre, once measured (an older app never reads it).
                ...(x.art.reach ? { reach: x.art.reach } : {}),
              },
            }
          : {}),
        ...(drawn && clipOf(x) ? { video: true, plate: x.plate } : {}),
        ...(x.icon && (x.builtin ? looks : x.kind === 'entry' && x.video) ? { icon: { url: frameUrl(x.icon.url) } } : {}),
        ...(drawn && x.look && (x.kind === 'bubble' || x.kind === 'wave') ? { look: lookOut(x) } : {}),
        // A seat color: its color, and which one every room has for free (an older app skips the kind).
        ...(x.kind === 'seat' ? { look: { color: x.look.color }, ...(x.sku === SEAT_DEFAULT ? { default: true } : {}) } : {}),
      };
    }),
  };
}
/** GET /api/catalog `fx`: the admins' entry effects' videos (taken off the shelf too: whoever has one still plays it). */
export const shopFx = () =>
  allShopItems()
    .filter((x) => clipOf(x) && sent(x))
    .map((x) => {
      const { url, bytes, ms } = clipOf(x);
      return { kind: 'entry', id: x.sku, url, bytes, ms };
    });
/** The app's own entry clips (fx.mjs) the panel replaced: the clip's name in the app → the new one, for every phone. */
export const replacedEntries = () => new Map(Object.entries(ENTRY_CLIPS).flatMap(([sku, name]) => (itemOf(sku)?.video ? [[name, clipOf(itemOf(sku))]] : [])));
/** GET or HEAD /api/fx/s/<id>.mp4: an entry effect's (an admin's, or the video given to one of the app's) stacked video from the storage. */
export async function sendShopFx(req, res, name) {
  const m = /^([a-z][a-z0-9-]{1,31})\.mp4$/.exec(name);
  const x = m ? snap.rows.get(m[1]) : null;
  const key = x && !x.deleted && x.video ? keyOf(x.video.url) : null;
  if (!key) return void res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Bulunamadı');
  await sendFile(req, res, key);
}

// --- Checking what the panel sends -----------------------------------------------------------------------------
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const writeLimit = (a) => limit(`shop-admin:${a.id}`, 60, 'Çok fazla değişiklik, biraz bekle');
const audited = (c, a, action, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [a.id, action, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);

const kindOf = (v) => {
  if (!SHOP_KINDS.includes(v)) throw bad('Tür çerçeve (frame), giriş efekti (entry), sohbet balonu (bubble), ses dalgası (wave), koltuk rengi (seat) ya da özel ID (specialId) olmalı');
  return v;
};
/** A seat color's look: the cushion's color (the app tints the seat with it, the gold stays). */
function seatLookOf(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  if (!o) throw bad('Koltuk renginin görünüşü geçersiz');
  if (typeof o.color !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(o.color)) throw bad('Koltuk rengi: renk #RRGGBB biçiminde olmalı');
  return { color: o.color.toUpperCase() };
}
const nameOf = (v) => text(v, SHOP_LIMITS.nameMin, SHOP_LIMITS.nameMax, 'Ad').replace(/\s+/g, ' ');
const priceOf = (v) => {
  // 0: free (owners, 4 Dec 2026: "ücretli veya ücretsiz her şeyi yapabilmeliyiz"); the buy then takes nothing.
  const n = int(v, 0, SHOP_LIMITS.priceMax);
  if (n === null) throw bad(`Fiyat 0 ile ${fmt(SHOP_LIMITS.priceMax)} jeton arasında tam sayı olmalı (0: ücretsiz)`);
  return n;
};
/**
 * An item's other durations (Güncelleme 8: 7, 15, 30 gün …): at most 3 besides its main term, each { days, price },
 * days 1–365, none twice nor the main term's. Only for an item that has a term (a permanent one sells as it is).
 */
function plansOf(v, days) {
  if (v === null) return [];
  if (!Array.isArray(v) || v.length > 3) throw bad('Ana sürenin yanında en fazla 3 süre paketi olur');
  if (v.length && !days) throw bad('Süresiz üründe süre paketi olmaz; önce ürüne bir süre ver');
  const seen = new Set([days]);
  return v
    .map((p) => {
      const d = int(p?.days, 1, SHOP_LIMITS.daysMax);
      if (d === null) throw bad(`Paket süresi 1–${SHOP_LIMITS.daysMax} gün olmalı`);
      if (seen.has(d)) throw bad(`${d} günlük paket iki kez var (ana süre de sayılır)`);
      seen.add(d);
      const pr = int(p?.price, 0, SHOP_LIMITS.priceMax);
      if (pr === null) throw bad(`${d} günlük paketin fiyatı 0 ile ${fmt(SHOP_LIMITS.priceMax)} jeton arasında olmalı`);
      return { days: d, price: pr };
    })
    .sort((a, b) => a.days - b.days);
}
const daysOf = (v) => {
  const n = int(v, 0, SHOP_LIMITS.daysMax);
  if (n === null) throw bad(`Süre 1–${SHOP_LIMITS.daysMax} gün olmalı (0: süresiz)`);
  return n;
};
const vipOf = (v) => {
  const n = int(v, 0, SHOP_LIMITS.vipMax);
  if (n === null) throw bad(`VIP seviyesi 0–${SHOP_LIMITS.vipMax} olmalı (0: herkes)`);
  return n;
};
const boolOf = (v, what) => {
  if (typeof v !== 'boolean') throw bad(`${what} geçersiz`);
  return v;
};
const holeOf = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < SHOP_LIMITS.holeMin || n > SHOP_LIMITS.holeMax) throw bad(`Fotoğraf alanı resmin %${SHOP_LIMITS.holeMin * 100}–%${SHOP_LIMITS.holeMax * 100}'i olmalı`);
  return Math.round(n * 1000) / 1000;
};
/**
 * Where a frame's hole is: its centre as shares of the picture (`holeX` across, `holeY` down), the photo of radius
 * `hole` inside the picture. Both or neither (undefined: unchanged); the middle is stored as no place (NULL).
 */
function holeAtOf(x, y, hole) {
  if (x === undefined && y === undefined) return undefined;
  const { holeAtMin: lo, holeAtMax: hi } = SHOP_LIMITS;
  const at = [x, y].map((v) => {
    const n = Number(v);
    if (v === null || typeof v === 'boolean' || !Number.isFinite(n) || n < lo || n > hi) throw bad(`Fotoğrafın yeri resmin %${lo * 100}–%${hi * 100}'inde olmalı (yatay ve dikey)`);
    return Math.round(n * 1000) / 1000;
  });
  if (at.some((n) => n - hole < -0.001 || n + hole > 1.001)) throw bad('Fotoğraf alanı resmin dışına taşıyor: yerini ortaya yaklaştırın ya da alanı küçültün');
  return at[0] === 0.5 && at[1] === 0.5 ? null : { x: at[0], y: at[1] };
}
/**
 * The name plate: shares of the 540 × 960 frame, a colour and bold or not; null: none (the app's usual banner). Its
 * look and timing, each with a default when left out: `show` (false: no name over the clip), `upper` (capitals),
 * `spacing` (between the letters), `shadow` (a soft shadow or a glow round the letters: its colour and reach; null:
 * none), `outline` (a line round them: its colour and width), the reaches and widths as shares of the letters' size,
 * `back` (a rounded band behind the name: its colour and opacity), `from` / `to` (the seconds of the clip the name
 * shows between; `to` 0: until the clip ends) and `anim` (how it comes in and goes, PLATE_ANIMS).
 */
export function plateOf(v) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  if (!o) throw bad('İsim plakası geçersiz');
  const P = SHOP_LIMITS.plate;
  const shareOf = (val, min, max, what) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < min || n > max) throw bad(`İsim plakası: ${what} %${Math.round(min * 1000) / 10}–%${Math.round(max * 1000) / 10} olmalı`);
    return Math.round(n * 1000) / 1000;
  };
  const share = (k, min, max, what) => shareOf(o[k], min, max, what);
  const colorIn = (c, what) => {
    if (typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c)) return c.toUpperCase();
    throw bad(`İsim plakası: ${what} #RRGGBB biçiminde olmalı`);
  };
  const flag = (k, d, what) => {
    if (o[k] === undefined) return d;
    if (typeof o[k] !== 'boolean') throw bad(`İsim plakası: ${what} seçimi geçersiz`);
    return o[k];
  };
  /** A colour and how much of it (`size` or a band's `alpha`); null: none; left out: `d`. */
  const paint = (k, amount, min, max, d, what) => {
    if (o[k] === undefined) return d && { ...d };
    if (o[k] === null) return null;
    const p = o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) ? o[k] : null;
    if (!p) throw bad(`İsim plakası: ${what} geçersiz`);
    return { color: colorIn(p.color, `${what} rengi`), [amount]: shareOf(p[amount], min, max, what) };
  };
  const seconds = (k, what) => {
    if (o[k] === undefined) return 0;
    if (typeof o[k] !== 'number' || !Number.isFinite(o[k]) || o[k] < 0 || o[k] > P.secondsMax) throw bad(`İsim plakası: ${what} 0–${P.secondsMax} saniye olmalı`);
    return Math.round(o[k] * 10) / 10;
  };
  const color = colorIn(o.color, 'renk');
  if (o.bold !== undefined && typeof o.bold !== 'boolean') throw bad('İsim plakası: kalın yazı seçimi geçersiz');
  const plate = { x: share('x', 0, 1, 'yatay yer'), y: share('y', 0, 1, 'dikey yer'), w: share('w', P.wMin, P.wMax, 'genişlik'), size: share('size', P.sizeMin, P.sizeMax, 'yazı boyu'), color, bold: o.bold !== false };
  const from = seconds('from', 'görünme anı');
  const to = seconds('to', 'kaybolma anı');
  if (to && to < from + 0.5) throw bad('İsim plakası: kaybolma anı görünme anından en az yarım saniye sonra olmalı (0: video bitene kadar)');
  const anim = o.anim === undefined ? 'none' : PLATE_ANIMS.includes(o.anim) ? o.anim : null;
  if (!anim) throw bad('İsim plakası: belirme şekli geçersiz');
  return {
    ...plate,
    show: flag('show', true, 'ad yazılsın'),
    upper: flag('upper', false, 'büyük harf'),
    spacing: o.spacing === undefined ? 0 : share('spacing', 0, P.spacingMax, 'harf aralığı'),
    shadow: paint('shadow', 'size', P.shadowMin, P.shadowMax, PLATE_SHADOW, 'gölge'),
    outline: paint('outline', 'size', P.outlineMin, P.outlineMax, null, 'kontur'),
    back: paint('back', 'alpha', P.backMin, 1, null, 'arka plan'),
    from,
    to,
    anim,
  };
}
/** A shop picture (uploaded as media.mjs shopframe), read and measured: a PNG or WebP of at most `max` bytes. */
async function pictureOf(url, what, max) {
  const key = typeof url === 'string' ? keyOf(url) : null;
  if (!key?.startsWith('shopframe/')) throw bad(`${what} önce yükle`);
  await verifyUpload(url, 'shopframe');
  const buf = await readStored(key, max);
  const info = imageInfo(buf);
  if (!info) throw bad(`${what} PNG ya da WebP olmalı`);
  return { ...info, bytes: buf.length, buf, key };
}
/** A small picture kept as uploaded when phones can take it, else made smaller (custom-gifts.mjs fitPicture). */
async function served(url, info, maxPx, maxBytes, what) {
  if (info.bytes <= maxBytes && Math.max(info.width, info.height) <= maxPx) return { url, px: info.width };
  const small = await fitPicture(info.buf, info.key, { maxPx, maxBytes, what, size: `${info.width} × ${info.height}` });
  const px = imageInfo(await readStored(keyOf(small), maxBytes))?.width ?? Math.min(info.width, maxPx);
  return { url: small, px };
}
/**
 * A frame's picture: a transparent PNG or WebP, square or nearly, 128–1024 px, still (the moving one goes apart).
 * `buf`: the file, for measuring its drawn part (measureFrame).
 */
async function frameArt(url) {
  const info = await pictureOf(url, 'Çerçeve resmini', SHOP_LIMITS.frameBytes);
  if (info.animated) throw bad('Bu resim hareketli: onu "Hareketli hali"ne yükleyin; çerçeve resmi durağan bir PNG ya da WebP olmalı (eski telefonlar onu gösterir)');
  if (!info.alpha) throw bad('Çerçeve resminde saydamlık yok: ortası (fotoğrafın yeri) ve çevresi saydam olmalı');
  if (Math.abs(info.width - info.height) > Math.max(2, info.width * 0.02)) throw bad(`Çerçeve resmi kare olmalı (bu ${info.width} × ${info.height})`);
  if (info.width < SHOP_LIMITS.framePxMin || info.width > SHOP_LIMITS.framePxMax) throw bad(`Çerçeve resmi ${SHOP_LIMITS.framePxMin}–${SHOP_LIMITS.framePxMax} piksel olmalı (bu ${info.width})`);
  return { url, px: info.width, buf: info.buf };
}
/** A bubble's picture: a PNG or WebP, 64–1024 px each way, up to 1 MB; its width and height go into its slice. */
async function bubbleArt(url) {
  const info = await pictureOf(url, 'Balon resmini', SHOP_LIMITS.bubbleBytes);
  const { bubblePxMin: lo, bubblePxMax: hi } = SHOP_LIMITS;
  if (info.width < lo || info.height < lo || info.width > hi || info.height > hi) throw bad(`Balon resmi her yönde ${lo}–${hi} piksel olmalı (bu ${info.width} × ${info.height})`);
  return { url, px: info.width, w: info.width, h: info.height };
}
/**
 * A frame's moving version: an animated WebP, transparent, square or nearly, 128–512 px, up to 3 MB. It is the same
 * frame as the still picture (the same hole). A GIF isn't taken (its edges are jagged); an SVGA becomes this WebP first
 * (POST /api/admin/shop/frame-svga), since the app has no SVGA player.
 */
async function motionArt(url) {
  const info = await pictureOf(url, 'Hareketli çerçeveyi', SHOP_LIMITS.motionBytes);
  if (info.type !== 'webp' || !info.animated) throw bad('Hareketli hali hareketli bir WebP olmalı (GIF, SVGA ya da durağan resim değil)');
  if (!info.alpha) throw bad('Hareketli çerçevede saydamlık yok: ortası (fotoğrafın yeri) ve çevresi saydam olmalı');
  if (Math.abs(info.width - info.height) > Math.max(2, info.width * 0.02)) throw bad(`Hareketli çerçeve kare olmalı (bu ${info.width} × ${info.height})`);
  const { motionPxMin: lo, motionPxMax: hi } = SHOP_LIMITS;
  if (info.width < lo || info.width > hi) throw bad(`Hareketli çerçeve ${lo}–${hi} piksel olmalı (bu ${info.width}); telefon onu küçük çizer, büyüğü boşuna yer kaplar`);
  return { url, px: info.width, bytes: info.bytes, buf: info.buf };
}

// --- How much of a frame's picture is drawn (tools/frame-reach.py, 098) ----------------------------------------
/**
 * The environment the tool runs in: where programs are and UTF-8, nothing of the API's own (its database password,
 * keys and the rest never reach a program that reads files the admins uploaded).
 */
const PYTHON_ENV = Object.freeze({ PATH: env.PATH || '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', PYTHONIOENCODING: 'utf-8' });
/** Runs Python, never through a shell: { code, out, err }; code -1 when it couldn't start or took too long. */
function python(args, timeout) {
  return new Promise((resolve) => {
    let child;
    try {
      child = execFile(PYTHON, args, { env: PYTHON_ENV, timeout, killSignal: 'SIGKILL', maxBuffer: 64 * 1024, windowsHide: true }, (e, out, err) =>
        resolve({ code: !e ? 0 : typeof e.code === 'number' && !e.killed ? e.code : -1, out: String(out ?? ''), err: String(err || e?.message || '') }),
      );
    } catch (e) {
      return resolve({ code: -1, out: '', err: String(e?.message ?? e) });
    }
    // Measuring gives way to the API's own work.
    if (child.pid) {
      try {
        os.setPriority(child.pid, 10);
      } catch {}
    }
  });
}
let pillow = null;
/**
 * What can be measured here (the tool asked once): null where nothing can (no Python with Pillow, no tool), else
 * `{ webp }`: whether this Pillow reads WebP too; without it a frame with a WebP picture (a moving version always is)
 * is left unmeasured, for a machine that reads it.
 */
const canMeasure = () =>
  (pillow ??= python(['-I', REACH_TOOL, '--check'], 20_000).then((r) => {
    let webp = null;
    try {
      webp = r.code === 0 ? JSON.parse(r.out).webp : null;
    } catch {}
    if (typeof webp !== 'boolean') return null;
    if (!webp) console.error('shop frame measure: this Pillow reads no WebP; frames with a WebP picture stay unmeasured');
    return { webp };
  }));
/** Whether a file is a WebP (RIFF … WEBP). */
const isWebp = (buf) => buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP';
/** The tool's box, its edges moved out to 0.0001 (never smaller than measured); throws when it isn't one. */
function boxIn(j) {
  const v = ['l', 't', 'r', 'b'].map((k) => (j && typeof j[k] === 'number' ? j[k] : NaN));
  if (!v.every(Number.isFinite)) throw new Error(`not a box: ${JSON.stringify(j)?.slice(0, 100)}`);
  const [l, t] = v.slice(0, 2).map((n) => Math.max(0, Math.floor(n * 1e4) / 1e4));
  const [r, b] = v.slice(2).map((n) => Math.min(1, Math.ceil(n * 1e4) / 1e4));
  if (!(l < r && t < b)) throw new Error(`not a box: ${JSON.stringify(j)?.slice(0, 100)}`);
  return { l, t, r, b };
}
/**
 * The drawn part of a frame's still picture and its moving version (`bufs`: their files, null for none), over every
 * frame of the moving one: { box: { l, t, r, b } } as shares of the pictures' sides; { box: null } when they can't be
 * read or nothing in them is drawn (known: not measured again; the tool's exit 3, only for the files' own faults);
 * null when it couldn't run here (no Python or Pillow, a Pillow without WebP for a WebP picture, too slow, out of
 * memory, any other failure): nothing is known, and it is tried again later (kickMeasure). Never refuses a save.
 */
async function measureFrame(bufs) {
  const can = await canMeasure();
  if (!can || (!can.webp && bufs.some((b) => b && isWebp(b)))) return null;
  let dir = null;
  try {
    dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'shop-frame-'));
    const files = [];
    for (const [i, buf] of bufs.entries()) {
      if (!buf) continue;
      files.push(path.join(dir, `picture-${i}`));
      await fs.promises.writeFile(files.at(-1), buf);
    }
    const r = await python(['-I', REACH_TOOL, ...files], 60_000);
    if (r.code === 3) return { box: null };
    if (r.code !== 0) throw new Error(`${r.code} ${r.err.slice(-300)}`);
    return { box: boxIn(JSON.parse(r.out)) };
  } catch (e) {
    console.error('shop frame measure', String(e?.message ?? e).slice(0, 300));
    return null;
  } finally {
    if (dir) fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
/** A stored picture's file, or null when the storage can't give it now. */
const storedPicture = (url, max) => {
  const key = keyOf(url);
  return key ? readStored(key, max).catch(() => null) : Promise.resolve(null);
};
/** A frame's box columns for a measurement (measureFrame) of the pictures `art` and `motion`; all null when it couldn't run. */
const boxCols = (m, art, motion) => ({
  art_box_l: m?.box?.l ?? null,
  art_box_t: m?.box?.t ?? null,
  art_box_r: m?.box?.r ?? null,
  art_box_b: m?.box?.b ?? null,
  art_box_of: m ? boxKey(art, motion) : null,
});

let measuring = false;
let measureAgain = false;
/**
 * Measures, one after another in the background, the admins' frames whose pictures aren't measured: saved before 098
 * (once, at start), or when it couldn't run on save or two saves at once measured each other's old pictures. Each is
 * stored with a new rev, so phones read the catalog again (only when the box is new to it). One that can't be
 * measured now (no Python here, the storage) is left for the next start; one whose pictures changed meanwhile is
 * left to its save (which kicks this again when it couldn't measure them itself).
 */
export function kickMeasure() {
  if (measuring) {
    measureAgain = true;
    return;
  }
  measuring = true;
  void (async () => {
    try {
      do {
        measureAgain = false;
        const seen = [];
        for (;;) {
          const r = await db.query(
            `SELECT id, art_url, motion_url FROM shop_items
              WHERE kind = 'frame' AND deleted_at IS NULL AND art_url IS NOT NULL
                AND art_box_of IS DISTINCT FROM art_url || ' ' || coalesce(motion_url, '') AND NOT (id = ANY($1::text[]))
              ORDER BY id LIMIT 1`,
            [seen],
          );
          if (!r.rowCount || !(await canMeasure())) break;
          const row = r.rows[0];
          seen.push(row.id);
          const still = await storedPicture(row.art_url, SHOP_LIMITS.frameBytes);
          const motion = row.motion_url ? await storedPicture(row.motion_url, SHOP_LIMITS.motionBytes) : null;
          const m = still && (!row.motion_url || motion) ? await measureFrame([still, motion]) : null;
          if (!m) continue;
          const c = boxCols(m, row.art_url, row.motion_url);
          const u = await db.query(
            `UPDATE shop_items SET art_box_l = $4, art_box_t = $5, art_box_r = $6, art_box_b = $7, art_box_of = $8, rev = nextval('shop_item_rev')
              WHERE id = $1 AND art_url = $2 AND motion_url IS NOT DISTINCT FROM $3 AND deleted_at IS NULL AND art_box_of IS DISTINCT FROM $8`,
            [row.id, row.art_url, row.motion_url, c.art_box_l, c.art_box_t, c.art_box_r, c.art_box_b, c.art_box_of],
          );
          if (!u.rowCount) continue;
          await refreshShopItems();
          console.log(`shop frame measured: ${row.id}${m.box ? ` ${m.box.l}–${m.box.r} × ${m.box.t}–${m.box.b}` : ', nothing to measure'}`);
        }
      } while (measureAgain);
    } catch (e) {
      console.error('shop frame measuring', String(e?.message ?? e).slice(0, 200));
    } finally {
      measuring = false;
    }
  })();
}
/** An entry effect's icon in the shop: a PNG or WebP, 64–4096 px each way; phones get at most 512 px and 512 KB. */
async function iconArt(url) {
  const info = await pictureOf(url, 'İkon resmini', SHOP_LIMITS.iconBytes);
  const { iconPxMin: lo, iconPxMax: hi } = SHOP_LIMITS;
  if (info.width < lo || info.height < lo || info.width > hi || info.height > hi) throw bad(`İkon her yönde ${lo}–${hi} piksel olmalı (bu ${info.width} × ${info.height})`);
  return served(url, info, SHOP_LIMITS.iconServePx, SHOP_LIMITS.iconServeBytes, 'İkon');
}
/**
 * Hareketli halka's picture: an animated WebP, transparent, square, 128–512 px, up to 3 MB (as a frame's moving
 * version), the ring round an empty middle where the photo goes; kept as uploaded.
 */
async function waveMotionArt(url) {
  const info = await pictureOf(url, 'Hareketli halkayı', SHOP_LIMITS.motionBytes);
  if (info.type !== 'webp' || !info.animated) throw bad('Hareketli halka hareketli bir WebP olmalı (GIF, SVGA ya da durağan resim değil)');
  if (!info.alpha) throw bad('Hareketli halkada saydamlık yok: ortası (fotoğrafın yeri) ve çevresi saydam olmalı');
  if (Math.abs(info.width - info.height) > Math.max(2, info.width * 0.02)) throw bad(`Hareketli halka kare olmalı (bu ${info.width} × ${info.height})`);
  const { motionPxMin: lo, motionPxMax: hi } = SHOP_LIMITS;
  if (info.width < lo || info.width > hi) throw bad(`Hareketli halka ${lo}–${hi} piksel olmalı (bu ${info.width}); telefon onu küçük çizer, büyüğü boşuna yer kaplar`);
  return { url, px: info.width };
}
/** A wave's spark picture: a transparent PNG or WebP, 64–4096 px; phones get at most 512 px and 512 KB. */
async function sparkArt(url) {
  const info = await pictureOf(url, 'Parıltı resmini', SHOP_LIMITS.sparkBytes);
  if (!info.alpha) throw bad('Parıltı resminde saydamlık yok: şeklin çevresi saydam olmalı');
  const { sparkPxMin: lo, sparkPxMax: hi } = SHOP_LIMITS;
  if (info.width < lo || info.height < lo || info.width > hi || info.height > hi) throw bad(`Parıltı resmi her yönde ${lo}–${hi} piksel olmalı (bu ${info.width} × ${info.height})`);
  return served(url, info, SHOP_LIMITS.sparkServePx, SHOP_LIMITS.sparkServeBytes, 'Parıltı resmi');
}
const colorOf = (v, what) => {
  if (typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v)) return v.toUpperCase();
  throw bad(`${what}: renk #RRGGBB biçiminde olmalı`);
};
const objOf = (v, what) => {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  throw bad(`${what} geçersiz`);
};
/** A bubble's colours: two (left to right; the same twice for one colour) and the text's. */
function bubbleLookOf(v) {
  const o = objOf(v, 'Balonun görünüşü');
  if (!Array.isArray(o.colors) || o.colors.length !== 2) throw bad('Balonun iki rengi olmalı (tek renk için ikisi aynı)');
  return { colors: o.colors.map((c, i) => colorOf(c, `Balonun ${i + 1}. rengi`)), text: colorOf(o.text ?? '#FFFFFF', 'Yazının rengi') };
}
/**
 * How a bubble's picture is stretched: how far in (px of the picture) from each edge its corners go. They stay as they
 * are; the middle between them stretches round the message, which is written there. Default: a third of each side.
 */
function sliceOf(v, w, h) {
  const o = v === undefined || v === null ? { t: Math.floor(h / 3), r: Math.floor(w / 3), b: Math.floor(h / 3), l: Math.floor(w / 3) } : objOf(v, 'Balon resminin köşeleri');
  const at = (k, what) => {
    const n = Number(o[k]);
    if (!Number.isSafeInteger(n) || n < 1) throw bad(`Balon resmi: ${what} en az 1 piksel olmalı`);
    return n;
  };
  const s = { w, h, t: at('t', 'üst köşe'), r: at('r', 'sağ köşe'), b: at('b', 'alt köşe'), l: at('l', 'sol köşe') };
  if (s.l + s.r > w - 2) throw bad(`Balon resmi: sol ve sağ köşe birlikte en çok ${w - 2} piksel olabilir; ortası uzar`);
  if (s.t + s.b > h - 2) throw bad(`Balon resmi: üst ve alt köşe birlikte en çok ${h - 2} piksel olabilir; ortası uzar`);
  return s;
}
/** A wave's style and its colours (as many as the style takes). */
function waveLookOf(v) {
  const o = objOf(v, 'Dalganın görünüşü');
  const style = typeof o.style === 'string' && Object.hasOwn(WAVE_STYLES, o.style) ? o.style : null;
  if (!style) throw bad(`Dalganın stili şunlardan biri olmalı: ${Object.values(WAVE_STYLES).map((x) => x.name).join(', ')}`);
  const [lo, hi] = WAVE_STYLES[style].colors;
  if (!Array.isArray(o.colors) || o.colors.length < lo || o.colors.length > hi) throw bad(`${WAVE_STYLES[style].name} ${lo === hi ? lo : `${lo}–${hi}`} renk alır`);
  const colors = o.colors.map((c, i) => colorOf(c, `Dalganın ${i + 1}. rengi`));
  if (!WAVE_STYLES[style].motion) return { style, colors };
  const spin = o.spin === undefined || o.spin === null ? WAVE_SPIN.start : Number(o.spin);
  if (!Number.isFinite(spin) || spin < WAVE_SPIN.min || spin > WAVE_SPIN.max || Math.round(spin * 10) !== spin * 10)
    throw bad(`Dönüş hızı dakikada ${WAVE_SPIN.min} ile ${WAVE_SPIN.max} tur arası olmalı (en çok bir ondalık; eksi: öbür yöne)`);
  return { style, colors, spin };
}
/**
 * A bubble's or wave's look and picture as they are to be saved. `sent`: the look the panel sent now (undefined: the
 * one in use, or the default for a new item); `url`: the picture (null: none); `cur`: the item now, so a picture that
 * stays isn't read again (its size is in its slice). A bubble's picture has its slice: the one sent now, else the one
 * in use while the picture stays, else the default for the new picture. A wave's picture is its sparks', so only the
 * sparkle style takes one.
 */
async function lookAndArt(kind, sent, url, cur) {
  // A moving ring's turns stay as they are when the look sent says nothing of them (an older panel's).
  const keepSpin = sent && typeof sent === 'object' && sent.spin === undefined && cur?.look?.spin !== undefined;
  const lookIn = sent !== undefined ? (keepSpin ? { ...sent, spin: cur.look.spin } : sent) : (cur?.look ?? LOOK_DEFAULT[kind]);
  const same = url !== null && url === cur?.art?.url;
  if (kind === 'bubble') {
    const look = bubbleLookOf(lookIn);
    if (url === null) return { look, art: null };
    const pic = same ? { url, px: cur.art.px, w: cur.look.slice.w, h: cur.look.slice.h } : await bubbleArt(url);
    look.slice = sliceOf(sent?.slice ?? (same ? cur.look.slice : undefined), pic.w, pic.h);
    return { look, art: { url: pic.url, px: pic.px } };
  }
  const look = waveLookOf(lookIn);
  // The picture kept as it is only for the same style: a spark's picture is not a moving ring, nor the other way.
  const kept = same && cur?.look?.style === look.style;
  if (WAVE_STYLES[look.style].motion) {
    if (url === null) throw bad('Hareketli halkanın hareketli WebP dosyasını yükleyin');
    return { look, art: kept ? { url, px: cur.art.px } : await waveMotionArt(url) };
  }
  if (url === null) return { look, art: null };
  if (look.style !== 'sparkle') throw bad('Resim yalnız Parıltı ve Hareketli halka stillerinde kullanılır; resmi kaldırın ya da stili değiştirin');
  return { look, art: kept ? { url, px: cur.art.px } : await sparkArt(url) };
}
const idOf = (v) => {
  if (typeof v === 'string' && (OWN_ID.test(v) || APP_BY_ID.has(v))) return v;
  throw bad('Geçersiz eşya');
};
const liveItem = (id) => {
  const x = itemOf(id);
  if (!x) throw new HttpError(404, 'Eşya bulunamadı');
  return x;
};
/** No other item of the kind with this name (the app's own included, by its name now and in the app). */
function nameFree(kind, name, self) {
  const n = lower(name);
  const taken = allShopItems().some((x) => x.kind === kind && x.sku !== self && lower(x.name) === n) || APP_ITEMS.some((x) => x.kind === kind && x.sku !== self && lower(x.name) === n);
  if (taken) throw new HttpError(409, `Bu adda bir ${lower(KIND_NAME[kind])} zaten var`);
}
async function saving(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e?.code === '23505' && e.constraint === 'shop_items_name') throw new HttpError(409, 'Bu adda bir eşya zaten var');
    throw e;
  }
}
/** UPDATE … SET from a column → value map (undefined left out), the row's rev and who changed it; RETURNING *. */
async function setRow(c, id, cols, actor) {
  const vals = [id];
  const sets = [];
  for (const [col, v] of Object.entries(cols)) {
    if (v === undefined) continue;
    vals.push((col === 'plate' || col === 'look') && v !== null ? JSON.stringify(v) : v);
    sets.push(`${col} = $${vals.length}`);
  }
  vals.push(actor);
  sets.push(`updated_by = $${vals.length}`, 'updated_at = now()', "rev = nextval('shop_item_rev')");
  return (await c.query(`UPDATE shop_items SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals)).rows[0];
}
/** The voice wave a frame becomes when none is chosen: a ripple, in the app frame's own colour (catalog.mjs SHOP). */
const moveLookOf = (cur) => ({ style: 'ripple', colors: [cur.builtin ? (APP_BY_ID.get(cur.sku)?.color?.[0] ?? '#13D9DF') : '#13D9DF'] });
/**
 * A frame moved to Ses halkası (POST /api/admin/shop/move): a new voice wave with its name, price, days, VIP level and
 * durations, first on the shelf, and the frame off the shelf. In the caller's transaction; returns the wave's id.
 */
async function moveToWave(c, cur, look, actor) {
  if (cur.kind !== 'frame') throw bad('Yalnız çerçeve Ses halkası bölümüne taşınır');
  // Moved before (owners, 4 Dec 2026: no limits in the panel): it may be moved again, a new wave each time; the row
  // keeps the last move.
  nameFree('wave', cur.name, null);
  const id = `${PREFIX.wave}${(await c.query("SELECT nextval('shop_item_no') AS n")).rows[0].n}`;
  const r = await c.query(
    `INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort, look, plans, created_by, updated_by)
     VALUES ($1, 'wave', $2, $3, $4, $5, true, $6, $7, $8, $9, $9) RETURNING *`,
    [id, cur.name, cur.price, cur.days ?? 0, cur.minVip ?? 0, firstSort('wave'), JSON.stringify(look), cur.plans?.length ? JSON.stringify(cur.plans) : null, actor],
  );
  if (cur.builtin) await appRow(c, cur.sku, actor);
  const was = (await c.query('SELECT * FROM shop_items WHERE id = $1', [cur.sku])).rows[0];
  const off = (
    await c.query("UPDATE shop_items SET enabled = false, updated_by = $2, updated_at = now(), rev = nextval('shop_item_rev') WHERE id = $1 RETURNING *", [cur.sku, actor])
  ).rows[0];
  await c.query(
    'INSERT INTO shop_moves (from_id, to_id, moved_by) VALUES ($1, $2, $3) ON CONFLICT (from_id) DO UPDATE SET to_id = EXCLUDED.to_id, moved_by = EXCLUDED.moved_by, moved_at = now()',
    [cur.sku, id, actor],
  );
  return { id, wave: r.rows[0], was, off };
}

/**
 * The owners' moves done once at start (owners, 24 Nov 2026): Çerçeveler's "Ses Halkası" (fr-neon) to Ses halkası, as
 * the panel's move would. A move already recorded (shop_moves) is skipped, so it runs once; SHOP_OWNER_MOVES=0 turns it
 * off (the tests, which sell that frame).
 */
export async function ownerShopMoves() {
  if (env.SHOP_OWNER_MOVES === '0') return;
  const cur = itemOf('fr-neon');
  if (!cur) return;
  const moved = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['shop_owner_moves']);
    if ((await c.query('SELECT 1 FROM shop_moves WHERE from_id = $1', ['fr-neon'])).rowCount) return null;
    const m = await moveToWave(c, cur, moveLookOf(cur), null);
    await c.query("INSERT INTO audit_events (actor, action, target, detail) VALUES (NULL, 'shop.move', NULL, $1)", [
      JSON.stringify({ item: m.id, from: 'fr-neon', to: m.id, why: 'Sahiplerin kararı (24 Kasım 2026): Çerçeveler › Ses Halkası, Ses halkası bölümüne', before: auditOf(m.was), after: auditOf(m.wave) }),
    ]);
    return m.id;
  });
  if (moved) {
    await refreshShopItems();
    console.log(`shop: fr-neon moved to ${moved}`);
  }
}

/**
 * The 18 voice waves the owners asked for (28 Nov 2026: "oyuna 15-20 ses dalgası daha", then "aşırı havalı"), cheapest
 * first: name, style (WAVE_STYLES), colours, price. Four in the styles every app with the panel's waves draws, fourteen
 * in the new APK's (newApp: an older app leaves those out of its shop). The new APK draws all of them with Skia.
 */
export const OWNER_WAVES = Object.freeze([
  ['Kar Tanesi', 'sparkle', ['#A8E6FF', '#FFFFFF'], 2000],
  ['Buz Kristali', 'double', ['#E0FBFF', '#5AC8FA'], 2500],
  ['Yakut Halka', 'ripple', ['#FF2D55'], 2500],
  ['Gün Batımı', 'spin', ['#FF5E3A', '#FFB340', '#FF2D55', '#FFD60A'], 3000],
  ['Ateş Böceği', 'dots', ['#FFD60A', '#FF9F0A'], 3500],
  ['Ses Dalgası', 'flow', ['#13D9DF', '#3D9BFF', '#FF5FA2'], 4000],
  ['Yıldız Tozu', 'dots', ['#FFFFFF', '#FFD60A'], 4000],
  ['Ekolayzır', 'bars', ['#13D9DF', '#3D9BFF'], 4500],
  ['Kalp Atışı', 'pulse', ['#FF2D55', '#FF8FB1'], 4500],
  ['Renk Dalgası', 'flow', ['#FF3B30', '#FFD60A', '#34C759', '#3D9BFF'], 5000],
  ['Kuyruklu Yıldız', 'comet', ['#3D9BFF', '#FFFFFF'], 5500],
  ['Disko', 'bars', ['#FF2D55', '#FFD60A', '#13D9DF', '#34C759'], 6000],
  ['Elektrik', 'electric', ['#E0FBFF', '#3D9BFF'], 6500],
  ['Çift Yörünge', 'orbit', ['#F6BD60', '#FFFFFF'], 7000],
  ['Kuzey Işıkları', 'aurora', ['#34C759', '#13D9DF', '#3D9BFF', '#FF5FA2'], 7500],
  ['Alev Çemberi', 'flame', ['#FFD60A', '#FF3B30'], 8000],
  ['Mavi Alev', 'flame', ['#B9F2FF', '#3D9BFF'], 8500],
  ['Altın Frekans', 'bars', ['#F6BD60', '#FFE29A'], 9000],
]);
const OWNER_WAVES_KEY = 'waves-2026-11';

/**
 * OWNER_WAVES added once at start as the team's own waves (as if in Yönetim › Mağaza: the panel changes or deletes
 * them), for good, no VIP level, above every wave on the shelf in their order, each with its `shop.create` in
 * audit_events. A name already taken (the team's, or an app's renamed one) is skipped, never doubled. shop_seeds (141)
 * records it, so it runs once even after they are deleted; SHOP_OWNER_WAVES=0 turns it off (the tests, whose shop
 * starts empty; shop-waves.test.mjs runs it). The catalog's version moves, so phones fetch the shop again.
 */
export async function ownerShopWaves() {
  if (env.SHOP_OWNER_WAVES === '0') return;
  await refreshShopItems();
  const added = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['shop_owner_waves']);
    if ((await c.query('SELECT 1 FROM shop_seeds WHERE key = $1', [OWNER_WAVES_KEY])).rowCount) return null;
    const top = firstSort('wave') + 1 - OWNER_WAVES.length;
    const ids = [];
    for (const [i, [name, style, colors, price]] of OWNER_WAVES.entries()) {
      const taken = allShopItems().some((x) => x.kind === 'wave' && lower(x.name) === lower(name)) || APP_ITEMS.some((x) => x.kind === 'wave' && lower(x.name) === lower(name));
      if (taken) continue;
      const look = waveLookOf({ style, colors });
      const id = `${PREFIX.wave}${(await c.query("SELECT nextval('shop_item_no') AS n")).rows[0].n}`;
      const r = await c.query(
        `INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort, look)
         VALUES ($1, 'wave', $2, $3, 0, 0, true, $4, $5)
         ON CONFLICT (kind, lower(name)) WHERE NOT builtin AND deleted_at IS NULL DO NOTHING RETURNING *`,
        [id, name, price, top + i, JSON.stringify(look)],
      );
      if (!r.rowCount) continue;
      await c.query("INSERT INTO audit_events (actor, action, target, detail) VALUES (NULL, 'shop.create', NULL, $1)", [
        JSON.stringify({ item: id, why: 'Sahiplerin isteği (28 Kasım 2026): 18 yeni ses dalgası', before: null, after: auditOf(r.rows[0]) }),
      ]);
      ids.push(id);
    }
    await c.query('INSERT INTO shop_seeds (key, items) VALUES ($1, $2)', [OWNER_WAVES_KEY, ids]);
    return ids;
  });
  if (added) {
    await refreshShopItems();
    console.log(`shop: ${added.length} owner waves added`);
  }
}

/** The row for one of the app's items, made the first time anything about it changes (every column null). */
const appRow = (c, id, actor) =>
  c.query('INSERT INTO shop_items (id, builtin, kind, created_by, updated_by) VALUES ($1, true, $2, $3, $3) ON CONFLICT (id) DO NOTHING', [id, APP_BY_ID.get(id).kind, actor]);
const auditOf = (r) => r && Object.fromEntries(Object.entries(r).filter(([k]) => !['created_at', 'updated_at', 'created_by', 'updated_by', 'rev', 'job_at', 'job_tries'].includes(k)));

/** How many people have each item now (entitlements, economy.mjs), and how many rooms each seat color (bought, not run out). */
async function owners(skus = null) {
  const r = await db.query(
    `SELECT e.sku, count(DISTINCT e.user_id)::int AS n FROM entitlements e
      WHERE e.kind = ANY($1::text[]) AND e.revoked_at IS NULL AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now())
        AND ($2::text[] IS NULL OR e.sku = ANY($2::text[])) GROUP BY e.sku
     UNION ALL
     SELECT s.color, count(*)::int FROM room_seat_colors s
      WHERE (s.ends_at IS NULL OR s.ends_at > now()) AND ($2::text[] IS NULL OR s.color = ANY($2::text[])) GROUP BY s.color`,
    [SHOP_KINDS, skus],
  );
  return new Map(r.rows.map((x) => [x.sku, x.n]));
}
const CHANGED = ['name', 'price', 'days', 'minVip', 'enabled', 'soon', 'giftable', 'look', 'icon'];
/** What was changed about an app's item, as RESET names it (a bubble's or wave's picture is part of its look). */
const changedOf = (r) =>
  r ? [...CHANGED.filter((k) => r[k] !== null && r[k] !== undefined), ...(r.kind === 'frame' && r.art ? ['art'] : []), ...(r.video || r.plate || r.job ? ['video'] : []), ...(r.plans?.length ? ['plans'] : [])] : [];
/** What the Sezonluk page draws an item with (calendar.mjs choices): the app's own as the app has it until it is changed. */
export const seasonLook = (x) => {
  const pic = x.art?.url ?? x.icon?.url ?? (x.builtin && ['frame', 'entry'].includes(x.kind) ? artUrl('shop', x.sku) : null);
  const look = x.art ? null : (x.look ?? (x.builtin ? APP_LOOKS[x.sku] : null));
  return { pic, ...(look ? { look } : {}), ...(x.builtin ? { changed: changedOf(x.row) } : {}) };
};
/** An item as the panel shows it. */
function itemView(x, owned) {
  const base = APP_BY_ID.get(x.sku);
  return {
    id: x.sku,
    kind: x.kind,
    builtin: x.builtin,
    name: x.name,
    price: x.price,
    days: x.days,
    minVip: x.minVip,
    enabled: x.enabled,
    soon: x.soon,
    // Hediye edilebilir (Mağaza hediyesi): only for the kinds that can be given at all (GIFT_KINDS).
    giftable: GIFT_KINDS.includes(x.kind) ? x.giftable : null,
    sort: x.sort,
    // Its other durations (Güncelleme 8), each with its price.
    plans: x.plans,
    owners: owned.get(x.sku) ?? 0,
    art: x.art
      ? {
          url: x.art.url,
          px: x.art.px,
          hole: x.art.hole,
          at: x.art.at ?? { x: 0.5, y: 0.5 },
          motion: x.art.motion ? { url: x.art.motion.url, px: x.art.motion.px, bytes: x.art.motion.bytes } : null,
          // The drawn part of its pictures (shares of their sides) and how far it reaches from the hole's centre, as
          // phones get it; null: not measured (yet), or nothing to measure.
          box: x.art.box,
          reach: x.art.reach,
        }
      : null,
    video: x.video ? { url: fxUrl(x.sku, x.video.v), bytes: x.video.bytes, ms: x.video.ms } : null,
    plate: x.plate,
    look: x.look,
    icon: x.icon ? { url: x.icon.url, px: x.icon.px } : null,
    videoNote: x.videoNote ?? null,
    job: x.job,
    ...(base
      ? {
          original: { name: base.name, price: base.price, days: base.days, minVip: base.minVip, enabled: !SHOP_PAUSED.has(base.sku), giftable: true, ...(base.kind === 'seat' ? { look: { color: base.color } } : APP_LOOKS[base.sku] ? { look: APP_LOOKS[base.sku] } : {}),
            // How it looks in the app itself: its picture (tools/panel-art.py) and its clip, where it has one.
            pic: artUrl('shop', base.sku),
            video: base.kind === 'entry' && entryClip(base.sku) ? { url: entryClip(base.sku).url, ms: entryClip(base.sku).ms } : null,
          },
          changed: changedOf(x.row),
        }
      : {}),
    ...(x.kind === 'seat' && x.sku === SEAT_DEFAULT ? { default: true } : {}),
    updatedAt: x.row?.updatedAt ?? null,
  };
}
async function adminItems() {
  const owned = await owners();
  return allShopItems().map((x) => placed(x, itemView(x, owned)));
}
/** Sezonluk: an item linked to a calendar event says which (the panel's Sezonluk page lists it, Mağaza doesn't). */
const placed = (x, v) => {
  const season = panelSeasonOf('shop', x.sku);
  return season ? { ...v, season } : v;
};
/** Off the shelf (Kapalı) in the caller's transaction (calendar.mjs: taken out of its season). → whether it was on. */
export async function closeShopItem(c, id, actor) {
  if (APP_BY_ID.has(id)) await appRow(c, id, actor);
  const on = (await c.query('SELECT enabled FROM shop_items WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
  if (!on || on.enabled === false) return false;
  await setRow(c, id, { enabled: false }, actor);
  return true;
}
const oneItem = async (id) => {
  const x = itemOf(id);
  return x ? placed(x, itemView(x, await owners([id]))) : null;
};
/** The place before every item of `kind` (a new one goes first). */
const firstSort = (kind) => Math.min(1, ...allShopItems().filter((x) => x.kind === kind).map((x) => x.sort)) - 1;
/** For anim-waves.mjs: the sort just above the kind's shelf, and a wave's look checked as the panel's is. */
export const firstSortOf = firstSort;
export const waveLook = (v) => waveLookOf(v);

/** What a reset gives back, and the columns it empties. A bubble's or wave's look and picture go together. */
const PICTURE = ['art_url', 'art_px', 'hole', 'hole_x', 'hole_y', 'motion_url', 'motion_px', 'motion_bytes', 'art_box_l', 'art_box_t', 'art_box_r', 'art_box_b', 'art_box_of'];
const COLUMNS = {
  name: ['name'],
  price: ['price'],
  days: ['days'],
  minVip: ['min_vip'],
  enabled: ['enabled'],
  soon: ['soon'],
  giftable: ['giftable'],
  sort: ['sort'],
  plans: ['plans'],
  look: ['look', ...PICTURE],
  art: ['look', ...PICTURE],
  video: ['video_url', 'video_bytes', 'video_ms', 'video_v', 'plate', 'job_status', 'job_source', 'job_error', 'job_preview', 'job_fill'],
  icon: ['icon_url', 'icon_px'],
};
const RESET = Object.keys(COLUMNS);
/** The columns that hold a stored file's address. */
const FILE_COLUMNS = ['art_url', 'motion_url', 'video_url', 'job_source', 'job_preview', 'icon_url'];

export const shopRoutes = {
  async 'GET /api/admin/shop'(req) {
    await admin(req);
    return {
      // Without the app's rides (owners, 23 Dec 2026): off the shelf, kept only for older apps' GET /api/catalog.
      items: (await adminItems()).filter((x) => x.kind !== 'ride'),
      limits: { ...SHOP_LIMITS, plateDefault: PLATE_DEFAULT, lookDefault: { ...LOOK_DEFAULT, seat: { color: SEAT_COLOR_START } }, seatDefault: SEAT_DEFAULT },
      storage: storageOn(),
      convert: await canConvert(),
      svga: await canSvga(),
    };
  },

  /**
   * An SVGA for a frame, uploaded as a gift's source: answers the still picture and the moving WebP made from it, the
   * addresses a frame is then saved with (art, motion). The SVGA itself is deleted once it is converted.
   */
  async 'POST /api/admin/shop/frame-svga'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req);
    if (typeof b.source !== 'string' || !b.source) throw bad('SVGA dosyasını önce yükle');
    const out = await svgaFrame(b.source, SHOP_LIMITS.motionBytes);
    const name = `shopframe/${keyOf(b.source).split('/')[1]}/${Date.now().toString(36)}-${crypto.randomBytes(6).toString('base64url')}`;
    const art = await writeStored(`${name}.png`, out.still, 'image/png');
    const motion = await writeStored(`${name}.webp`, out.motion, 'image/webp');
    removeFiles([b.source]);
    await audited(db, a, 'shop.frame_svga', { art, motion, px: out.px, bytes: out.motion.length }, req);
    return { art, motion, px: out.px, bytes: out.motion.length, note: out.note };
  },

  /**
   * An admin's own frame (with its picture), entry effect (with its video and name plate), chat bubble or voice wave
   * (with its look, and a picture if it has one), first of its kind.
   */
  async 'POST /api/admin/shop'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 8192);
    const kind = kindOf(b.kind);
    if (APP_ONLY_KINDS.has(kind)) throw bad(`${KIND_NAME[kind]} uygulamanın kendisinin: yenisi eklenmez, var olanlar düzenlenir`);
    const name = nameOf(b.name);
    const price = priceOf(b.price);
    const days = daysOf(b.days);
    const plans = b.plans === undefined ? [] : plansOf(b.plans, days);
    const minVip = vipOf(b.minVip ?? 0);
    if (kind === 'seat' && minVip) throw bad('Koltuk renginde VIP seviyesi olmaz: rengi oda sahibi odası için alır');
    // Made for a season (`season`: { id, year? }, Sezonluk › Ürün ekle): linked in the same transaction, closed unless said.
    const season = b.season ?? null;
    if (season && kind === 'seat') throw bad('Koltuk rengi sezona bağlanmaz');
    const enabled = b.enabled === undefined ? !season : boolOf(b.enabled, 'Açık / kapalı');
    const soon = b.soon === undefined ? null : boolOf(b.soon, 'Yakında');
    const giftable = b.giftable === undefined || !GIFT_KINDS.includes(kind) ? null : boolOf(b.giftable, 'Hediye edilebilir');
    nameFree(kind, name, null);
    if (allShopItems().filter((x) => !x.builtin).length >= SHOP_LIMITS.itemsMax) throw bad(`En fazla ${SHOP_LIMITS.itemsMax} eşya eklenebilir`);
    let art = null;
    let hole = null;
    let video = null;
    let plate = null;
    let look = null;
    let icon = null;
    let motion = null;
    let at = null;
    let box = boxCols(null, null, null);
    if (kind !== 'bubble' && kind !== 'wave' && kind !== 'seat' && b.look !== undefined) throw bad(`${KIND_NAME[kind]} için renk ve stil buradan değil, resmiyle ya da videosuyla gelir`);
    if (kind !== 'entry' && b.icon !== undefined && b.icon !== null) throw bad(`${KIND_NAME[kind]} mağazada kendi görünüşüyle durur; ikon yalnız giriş efektine eklenir`);
    if (kind !== 'frame' && b.motion !== undefined && b.motion !== null) throw bad('Hareketli hali yalnız çerçevede olur');
    if (kind === 'frame') {
      if (b.video !== undefined || b.plate !== undefined) throw bad('Çerçevenin videosu ya da isim plakası olmaz');
      art = await frameArt(b.art);
      hole = holeOf(b.hole ?? SHOP_LIMITS.holeDefault);
      at = holeAtOf(b.holeX, b.holeY, hole) ?? null;
      if (b.motion !== undefined && b.motion !== null) motion = await motionArt(b.motion);
      box = boxCols(await measureFrame([art.buf, motion?.buf ?? null]), art.url, motion?.url ?? null);
    } else if (kind === 'entry') {
      if (b.art !== undefined || b.hole !== undefined || b.holeX !== undefined || b.holeY !== undefined) throw bad('Giriş efektinin çerçeve resmi olmaz');
      video = await videoOf(b.video ?? null);
      if (!video) throw bad('Giriş efektinin videosunu önce yükle');
      plate = plateOf(b.plate === undefined ? PLATE_DEFAULT : b.plate);
      if (b.icon !== undefined && b.icon !== null) icon = await iconArt(b.icon);
    } else if (kind === 'seat') {
      if (b.art !== undefined || b.video !== undefined || b.plate !== undefined || b.hole !== undefined || b.holeX !== undefined || b.holeY !== undefined)
        throw bad('Koltuk renginin resmi, videosu ya da plakası olmaz: yalnız rengi');
      look = seatLookOf(b.look ?? { color: SEAT_COLOR_START });
    } else {
      if (b.video !== undefined || b.plate !== undefined || b.hole !== undefined || b.holeX !== undefined || b.holeY !== undefined) throw bad(`${KIND_NAME[kind]} için video, isim plakası ya da fotoğraf alanı olmaz`);
      ({ look, art } = await lookAndArt(kind, b.look, b.art ?? null, null));
    }
    const source = video?.kind === 'source' ? video : null;
    const stacked = video?.kind === 'stacked' ? video : null;
    const id = await saving(() =>
      tx(async (c) => {
        const id = `${PREFIX[kind]}${(await c.query("SELECT nextval('shop_item_no') AS n")).rows[0].n}`;
        const r = await c.query(
          `INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort, art_url, art_px, hole, video_url, video_bytes, video_ms, video_v, plate,
                                   job_status, job_source, job_fill, job_opaque, look, icon_url, icon_px, motion_url, motion_px, motion_bytes, hole_x, hole_y,
                                   art_box_l, art_box_t, art_box_r, art_box_b, art_box_of, created_by, updated_by, plans, soon, giftable)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28,
                   $29, $30, $31, $32, $33, $34, $34, $35, $36, $37) RETURNING *`,
          [id, kind, name, price, days, minVip, enabled, firstSort(kind), art?.url ?? null, art?.px ?? null, hole, stacked?.url ?? null, stacked?.bytes ?? null, stacked?.ms ?? null,
            stacked?.v ?? null, plate ? JSON.stringify(plate) : null, source ? 'processing' : null, source?.url ?? null, source?.fill ?? null, source?.opaque === true,
            look ? JSON.stringify(look) : null, icon?.url ?? null, icon?.px ?? null, motion?.url ?? null, motion?.px ?? null, motion?.bytes ?? null, at?.x ?? null, at?.y ?? null,
            box.art_box_l, box.art_box_t, box.art_box_r, box.art_box_b, box.art_box_of, a.id, plans.length ? JSON.stringify(plans) : null, soon, giftable],
        );
        await audited(c, a, 'shop.create', { item: id, before: null, after: auditOf(r.rows[0]) }, req);
        if (season) await linkNew(c, req, a, season, 'shop', id);
        return id;
      }),
    );
    // The season first: this process never lists the new item outside it.
    if (season) await refreshCalendar();
    await refreshShopItems();
    if (source) kickJobs();
    // A frame whose measuring couldn't run now: once more in the background (and at the next start).
    if (kind === 'frame' && box.art_box_of === null) kickMeasure();
    return { item: await oneItem(id) };
  },

  /** Changes what the body names; a new picture or video replaces the old file, which is then deleted. */
  async 'POST /api/admin/shop/update'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 8192);
    const id = idOf(b.id);
    const cur = liveItem(id);
    const cols = {};
    // The name it already has is kept as it is: the birthday items' own are longer than a new name may be.
    if (b.name !== undefined && b.name !== cur.name) {
      cols.name = nameOf(b.name);
      // Only a new name is checked: the panel sends the name with every save, and an item that already shares its
      // name with another (an app's own color and one the admins added, as Lila) must still save its price and days.
      if (lower(cols.name) !== lower(cur.name)) nameFree(cur.kind, cols.name, id);
    }
    // Every room's free default seat color stays free, for good and on the shelf: its name and color change.
    const isDefault = cur.kind === 'seat' && id === SEAT_DEFAULT;
    if (isDefault && b.price !== undefined && Number(b.price) !== 0) throw bad(`${cur.name} her odanın ücretsiz rengidir; fiyatı olmaz`);
    if (isDefault && b.days !== undefined && Number(b.days) !== 0) throw bad(`${cur.name} her odanın rengidir; süresi olmaz`);
    if (isDefault && b.enabled === false) throw bad(`${cur.name} her odanın varsayılan rengidir; satıştan kalkmaz`);
    if (cur.kind === 'seat' && b.minVip !== undefined && Number(b.minVip) !== 0) throw bad('Koltuk renginde VIP seviyesi olmaz: rengi oda sahibi odası için alır');
    if (b.price !== undefined && !isDefault) cols.price = priceOf(b.price);
    if (b.days !== undefined && !isDefault) cols.days = daysOf(b.days);
    if (b.minVip !== undefined) cols.min_vip = vipOf(b.minVip);
    if (b.enabled !== undefined) cols.enabled = boolOf(b.enabled, 'Açık / kapalı');
    if (b.soon !== undefined) cols.soon = boolOf(b.soon, 'Yakında');
    if (b.giftable !== undefined) {
      if (!GIFT_KINDS.includes(cur.kind)) throw bad(`${KIND_NAME[cur.kind]} hediye edilmez; bu ayar yalnız çerçeve, giriş efekti, sohbet balonu ve ses dalgasında var`);
      cols.giftable = boolOf(b.giftable, 'Hediye edilebilir');
    }
    // Its other durations, checked against the main term it will have after this save.
    if (b.plans !== undefined || (cols.days !== undefined && cur.plans.length)) {
      const main = cols.days !== undefined ? cols.days : (cur.days ?? 0);
      if (isDefault && b.plans?.length) throw bad(`${cur.name} her odanın ücretsiz rengidir; süre paketi olmaz`);
      const list = plansOf(b.plans === undefined ? cur.plans : b.plans, main);
      cols.plans = list.length ? JSON.stringify(list) : null;
    }
    const drop = [];
    if (cur.kind === 'ride' || cur.kind === 'specialId') {
      const other = ['art', 'hole', 'holeX', 'holeY', 'video', 'plate', 'look', 'motion', ...(cur.kind === 'ride' ? ['icon'] : [])];
      if (other.some((k) => b[k] !== undefined && b[k] !== null)) throw bad(cur.kind === 'ride' ? 'Bu eşya artık mağazada yok; görseli değişmez' : 'Özel ID’nin yalnız kart resmi değişir');
      // The card's picture (330); null gives the app's own back.
      if (cur.kind === 'specialId' && b.icon !== undefined && b.icon !== (cur.icon?.url ?? null)) {
        const icon = b.icon === null ? null : await iconArt(b.icon);
        Object.assign(cols, { icon_url: icon?.url ?? null, icon_px: icon?.px ?? null });
        if (cur.icon) drop.push(cur.icon.url);
      }
    } else if (cur.kind === 'seat') {
      if (['art', 'hole', 'holeX', 'holeY', 'video', 'plate', 'icon', 'motion'].some((k) => b[k] !== undefined && b[k] !== null)) throw bad('Koltuk renginin resmi, videosu ya da plakası olmaz: yalnız rengi');
      if (b.look !== undefined) cols.look = seatLookOf(b.look);
    } else if (cur.kind !== 'entry' && b.icon !== undefined && b.icon !== null) {
      throw bad(`${KIND_NAME[cur.kind]} mağazada kendi görünüşüyle durur; ikon yalnız giriş efektine eklenir`);
    } else if (cur.kind !== 'frame' && b.motion !== undefined && b.motion !== null) {
      throw bad('Hareketli hali yalnız çerçevede olur');
    } else if (cur.kind !== 'bubble' && cur.kind !== 'wave' && b.look !== undefined) {
      throw bad(`${KIND_NAME[cur.kind]} için renk ve stil buradan değil, resmiyle ya da videosuyla gelir`);
    } else if (cur.kind === 'bubble' || cur.kind === 'wave') {
      if (b.video !== undefined || b.plate !== undefined || b.hole !== undefined || b.holeX !== undefined || b.holeY !== undefined) throw bad(`${KIND_NAME[cur.kind]} için video, isim plakası ya da fotoğraf alanı olmaz`);
      if (b.look !== undefined || b.art !== undefined) {
        const next = await lookAndArt(cur.kind, b.look, b.art === undefined ? (cur.art?.url ?? null) : b.art, cur);
        cols.look = next.look;
        if ((next.art?.url ?? null) !== (cur.art?.url ?? null)) {
          Object.assign(cols, { art_url: next.art?.url ?? null, art_px: next.art?.px ?? null });
          if (cur.art) drop.push(cur.art.url);
        }
      }
    } else if (cur.kind === 'frame') {
      if (b.video !== undefined || b.plate !== undefined) throw bad('Çerçevenin videosu ya da isim plakası olmaz');
      // An app's frame keeps the app's picture, hole and motion until it is given a picture of its own.
      if (!cur.art && b.art === undefined && ['hole', 'holeX', 'holeY', 'motion'].some((k) => b[k] !== undefined && b[k] !== null)) throw bad('Önce çerçevenin yeni resmini yükleyin');
      let still = null;
      if (b.art !== undefined && b.art !== cur.art?.url) {
        still = await frameArt(b.art);
        Object.assign(cols, { art_url: still.url, art_px: still.px, ...(cur.art ? {} : { hole: SHOP_LIMITS.holeDefault }) });
        if (cur.art) drop.push(cur.art.url);
      }
      if (b.hole !== undefined) cols.hole = holeOf(b.hole);
      // The hole's place: the one sent, else the one in use checked again when the hole grew (it must stay inside).
      const hole = cols.hole ?? cur.art?.hole ?? SHOP_LIMITS.holeDefault;
      const at = b.holeX !== undefined || b.holeY !== undefined ? holeAtOf(b.holeX, b.holeY, hole) : cols.hole !== undefined && cur.art?.at ? holeAtOf(cur.art.at.x, cur.art.at.y, hole) : undefined;
      if (at !== undefined) Object.assign(cols, { hole_x: at?.x ?? null, hole_y: at?.y ?? null });
      // A new moving version replaces the old file; null takes it away (the still picture alone).
      let moving = null;
      if (b.motion !== undefined && b.motion !== (cur.art?.motion?.url ?? null)) {
        moving = b.motion === null ? null : await motionArt(b.motion);
        Object.assign(cols, { motion_url: moving?.url ?? null, motion_px: moving?.px ?? null, motion_bytes: moving?.bytes ?? null });
        if (cur.art?.motion) drop.push(cur.art.motion.url);
      }
      // New pictures: their drawn part measured again, over both (the one that stays read back from the storage).
      if (cols.art_url !== undefined || cols.motion_url !== undefined) {
        const artUrl = cols.art_url ?? cur.art?.url ?? null;
        const motionUrl = cols.motion_url !== undefined ? cols.motion_url : (cur.art?.motion?.url ?? null);
        const stillBuf = still ? still.buf : artUrl ? await storedPicture(artUrl, SHOP_LIMITS.frameBytes) : null;
        const motionBuf = moving ? moving.buf : motionUrl ? await storedPicture(motionUrl, SHOP_LIMITS.motionBytes) : null;
        const m = stillBuf && (!motionUrl || motionBuf) ? await measureFrame([stillBuf, motionBuf]) : null;
        Object.assign(cols, boxCols(m, artUrl, motionUrl));
      }
    } else {
      if (b.art !== undefined || b.hole !== undefined || b.holeX !== undefined || b.holeY !== undefined) throw bad('Giriş efektinin çerçeve resmi olmaz');
      if (b.plate !== undefined) cols.plate = plateOf(b.plate);
      // A new icon replaces the old file; null takes it away (the shop shows the banner alone).
      if (b.icon !== undefined && b.icon !== (cur.icon?.url ?? null)) {
        const icon = b.icon === null ? null : await iconArt(b.icon);
        Object.assign(cols, { icon_url: icon?.url ?? null, icon_px: icon?.px ?? null });
        if (cur.icon) drop.push(cur.icon.url);
      }
      if (b.video === null) throw bad(cur.builtin ? 'Uygulamadaki haline dönmek için Orijinaline dön’ü kullanın' : 'Giriş efektinin videosu kaldırılamaz; yenisini yükle');
      const video = await videoOf(b.video);
      if (cur.builtin) {
        // The name is written over a video: an app's effect drawn in code has none until it is given one.
        if (!video && cols.plate && !cur.video && !cur.job && !entryClip(id)) throw bad('İsim plakası videonun üstüne yazılır; önce videosunu yükleyin');
        if (video && cols.plate === undefined && !cur.plate) cols.plate = PLATE_DEFAULT;
      }
      if (video?.kind === 'stacked') {
        Object.assign(cols, { video_url: video.url, video_bytes: video.bytes, video_ms: video.ms, video_v: video.v, job_status: null, job_source: null, job_error: null, job_preview: null, job_tries: 0 });
        if (cur.video) drop.push(cur.video.url);
        if (cur.job?.preview) drop.push(cur.job.preview);
      } else if (video?.kind === 'source') {
        // The video in use stays until the new one is ready (custom-gifts.mjs convertJob puts it in effect).
        Object.assign(cols, { job_status: 'processing', job_source: video.url, job_fill: video.fill, job_opaque: video.opaque === true, job_error: null, job_tries: 0, job_at: new Date() });
        if (cur.job?.preview) {
          cols.job_preview = null;
          drop.push(cur.job.preview);
        }
      }
    }
    if (!Object.keys(cols).length) throw bad('Değişecek bir şey yok');
    const saved = await saving(() =>
      tx(async (c) => {
        if (cur.builtin) await appRow(c, id, a.id);
        const before = (await c.query('SELECT * FROM shop_items WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (before.job_source && cols.job_source !== undefined && before.job_source !== cols.job_source) drop.push(before.job_source);
        const r = await setRow(c, id, cols, a.id);
        await audited(c, a, 'shop.update', { item: id, before: auditOf(before), after: auditOf(r) }, req);
        return r;
      }),
    );
    removeFiles(drop.filter(Boolean));
    await refreshShopItems();
    if (cols.job_status === 'processing') kickJobs();
    // A frame whose pictures as stored now aren't the ones its box was measured from: measuring couldn't run, or two
    // saves ran at once (one a new picture, the other a new moving version, each measured with the other's old file).
    // The row lock orders them, so the later one sees both: once more in the background (and at the next start).
    if (saved.kind === 'frame' && saved.art_url && saved.art_box_of !== boxKey(saved.art_url, saved.motion_url)) kickMeasure();
    return { item: await oneItem(id) };
  },

  /** One of the app's items back to the app's values (all of them but its place, or `fields`). */
  async 'POST /api/admin/shop/reset'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req);
    const id = idOf(b.id);
    if (!APP_BY_ID.has(id)) throw bad('Yalnız uygulamanın kendi eşyası orijinaline döner');
    let fields = RESET.filter((f) => f !== 'sort');
    if (b.fields !== undefined) {
      if (!Array.isArray(b.fields) || !b.fields.length || !b.fields.every((f) => RESET.includes(f))) throw bad(`Geri alınabilenler: ${RESET.join(', ')}`);
      fields = [...new Set(b.fields)];
    }
    if (fields.includes('name')) nameFree(APP_BY_ID.get(id).kind, APP_BY_ID.get(id).name, id);
    const drop = [];
    await tx(async (c) => {
      await appRow(c, id, a.id);
      const before = (await c.query('SELECT * FROM shop_items WHERE id = $1 FOR UPDATE', [id])).rows[0];
      const r = await setRow(c, id, Object.fromEntries(fields.flatMap((f) => COLUMNS[f]).map((col) => [col, null])), a.id);
      drop.push(...FILE_COLUMNS.filter((col) => before[col] && !r[col]).map((col) => before[col]));
      await audited(c, a, 'shop.reset', { item: id, fields, before: auditOf(before), after: auditOf(r) }, req);
    });
    removeFiles(drop);
    await refreshShopItems();
    return { item: await oneItem(id) };
  },

  /**
   * An admin's own item; its files go too. Since 4 Dec 2026 (owners: no limits in the panel) one somebody has goes as
   * well: each owner's is taken back with its unused part's coins (economy.mjs refundOwners), a seat color from each
   * room that has it with its buyer's (the room goes back to the default), and they hear it. The item's row is locked
   * first: a purchase holds it while it charges (holdShopItem), so this waits for one under way and every later one
   * is refused; the owners found next are all there are.
   */
  async 'POST /api/admin/shop/delete'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req);
    const id = idOf(b.id);
    if (APP_BY_ID.has(id)) throw bad('Uygulamanın kendi eşyası silinmez; satıştan kaldırmak için kapat');
    liveItem(id);
    // economy.mjs imports this file and needs the server's settings at load: read here, where it is used.
    const { refundNotices, refundOwners, refundSpend, unusedPart } = await import('./economy.mjs');
    let paid = [];
    let name = id;
    let rooms = [];
    let back = { people: 0, coins: 0, rooms: 0 };
    const files = await tx(async (c) => {
      const cur = (await c.query('SELECT * FROM shop_items WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
      if (!cur) throw new HttpError(404, 'Eşya bulunamadı');
      name = cur.name;
      if (cur.kind === 'seat') {
        const had = (await c.query('SELECT room_id, buyer, price, ref, created_at, ends_at FROM room_seat_colors WHERE color = $1 AND (ends_at IS NULL OR ends_at > now()) ORDER BY room_id', [id])).rows;
        if (had.length) {
          await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[...new Set(had.map((x) => x.buyer))]]);
          const per = new Map();
          for (const x of had) {
            const coins = unusedPart(x.price, x.created_at, x.ends_at);
            const got = await refundSpend(c, { uid: x.buyer, spendRef: x.ref, coins, reason: `İade: ${cur.name} kaldırıldı`, ref: `seatdel:${x.room_id}:${id}`, actor: a.id, detail: { room: x.room_id, seatColor: id } });
            per.set(x.buyer, (per.get(x.buyer) ?? 0) + got);
          }
          // Ended now, so the row stays as the record of the purchase; the rooms go back to the default at once. Only
          // the rows refunded above: a room's color ends with its coins given back.
          await c.query("UPDATE room_seat_colors SET ends_at = greatest(now(), created_at + interval '1 millisecond') WHERE color = $1 AND room_id = ANY($2::uuid[]) AND (ends_at IS NULL OR ends_at > now())", [
            id,
            had.map((x) => x.room_id),
          ]);
          rooms = (await c.query('UPDATE rooms SET seat_color = NULL WHERE seat_color = $1 RETURNING id', [id])).rows.map((x) => x.id);
          paid = [...per].map(([uid, coins]) => ({ uid, coins }));
          back = { people: per.size, coins: paid.reduce((s, x) => s + x.coins, 0), rooms: had.length };
        }
      } else {
        const r = await refundOwners(c, id, { name: cur.name, actor: a.id });
        paid = r.paid;
        back = { people: r.people, coins: r.coins, rooms: 0 };
      }
      await c.query("UPDATE shop_items SET deleted_at = now(), job_status = NULL, job_source = NULL, rev = nextval('shop_item_rev'), updated_by = $2, updated_at = now() WHERE id = $1", [id, a.id]);
      await unlinkDeleted(c, 'shop', id);
      await audited(c, a, 'shop.delete', { item: id, before: auditOf(cur), after: null, refunded: back }, req);
      return [cur.art_url, cur.video_url, cur.job_source, cur.job_preview, cur.icon_url, cur.motion_url];
    });
    removeFiles(files.filter(Boolean));
    await refreshShopItems();
    await refreshCalendar();
    if (rooms.length) {
      const { pushRoomMeta } = await import('./rooms.mjs');
      for (const r of rooms) await pushRoomMeta(r).catch(() => {});
    }
    await refundNotices(paid, { name, key: id });
    return { deleted: true, refunded: back };
  },

  /** A frame to Ses halkası (Düzenle › Bölüm): a new voice wave like it, the frame off the shelf (moveToWave). */
  async 'POST /api/admin/shop/move'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 4096);
    const id = idOf(b.id);
    const cur = liveItem(id);
    if (b.to !== 'wave') throw bad('Eşya yalnız Ses halkası bölümüne taşınabilir');
    const look = b.look === undefined || b.look === null ? moveLookOf(cur) : waveLookOf(b.look);
    const out = await saving(() =>
      tx(async (c) => {
        const m = await moveToWave(c, cur, look, a.id);
        // A seasonal frame's wave takes its place in its season (never on sale outside it), closed if the frame was.
        if (panelSeasonOf('shop', cur.sku)) {
          await relink(c, 'shop', cur.sku, m.id);
          if (!cur.enabled) await closeShopItem(c, m.id, a.id);
        }
        await audited(c, a, 'shop.move', { item: m.id, from: id, before: auditOf(m.was), after: auditOf(m.wave) }, req);
        return m.id;
      }),
    );
    await refreshCalendar();
    await refreshShopItems();
    return { item: await oneItem(out), from: await oneItem(id) };
  },

  /** The shop's order of one kind: `ids` is every item of it but the seasonal ones (Sezonluk orders those), first to last. */
  async 'POST /api/admin/shop/order'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 16_384);
    const kind = kindOf(b.kind);
    const now = allShopItems().filter((x) => x.kind === kind).map((x) => x.sku);
    const ids = Array.isArray(b.ids) ? b.ids : [];
    const must = now.filter((id) => !panelSeasonOf('shop', id));
    if (new Set(ids).size !== ids.length || !ids.every((id) => now.includes(id)) || !must.every((id) => ids.includes(id))) throw bad('Sıra, bu türün bütün eşyalarını bir kez içermeli');
    await tx(async (c) => {
      for (const [i, id] of ids.entries()) {
        if (APP_BY_ID.has(id)) await appRow(c, id, a.id);
        await c.query("UPDATE shop_items SET sort = $2, rev = nextval('shop_item_rev'), updated_by = $3, updated_at = now() WHERE id = $1", [id, i, a.id]);
      }
      await audited(c, a, 'shop.order', { kind, before: now, after: ids }, req);
    });
    await refreshShopItems();
    return { items: await adminItems() };
  },
};
