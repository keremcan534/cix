// Yönetim › Hediyeler: gifts the admins add, change, take down and order from the panel, with no app update
// (docs/HEDIYE_YONETIMI.md), and the app's own gifts (catalog.mjs GIFTS, in step with the app) changed the same way:
// name, emoji, price, shelf, VIP level, order, on the shelves or not, icon and video, each back to the app's value at
// will. `mark`: the profile mark the gift leaves or cleans ({ role: 'leave'|'clean', kind, minutes? (or hours?) } or
// null; Profil izleri, profile-mark-rules.mjs, 101, 105): the kind one of Hediyeler › İz türleri (mark-kinds.mjs), and
// a gift that cleans a kind must cost more than every gift that leaves it, or the save is refused. Both live in the custom_gifts table (066, 069): an admin's gift is a row of its own ('a' and a number); a row
// with a compiled gift's id (builtin) holds only what was changed about it, every NULL column "as in the app".
//
//   GET  /api/admin/gifts[?builtin=1]                      → { gifts, limits, convert, storage, globalMinPrice }  (builtin=1: the app's own too)
//   POST /api/admin/gifts        { name, price, cat, minSvip?, emoji?, enabled?, icon, video?, mark?, global?, layer?, place?, hitMs? } → { gift }
//   POST /api/admin/gifts/update { id, …any of the above; video: null takes it off }        → { gift }
//        an app's own gift too: icon: null gives it the app's picture again, video: null stops its video
//   POST /api/admin/gifts/reset  { id, fields? }           → { gift }   an app's own gift back to the app's values
//        (fields: any of name, emoji, price, cat — with its VIP level —, enabled, sort, icon, video, mark, global, layer; none: all)
//   POST /api/admin/gifts/delete { id }                    → { deleted }  (an admin's gift; the app's own can't go)
//   POST /api/admin/gifts/order  { ids }                   → { gifts }   (each id's place: its index; lower first)
//   POST /api/admin/gifts/fetch  { slot: 'icon'|'video', url } → { url, link, kind, type, bytes, video, svga }
//        a file from a link the admin pasted, downloaded once here and stored as if uploaded (fetchRoute below);
//        create and update take iconLink / videoLink with it, so the panel can fetch the same link again.
//   POST /api/admin/gifts/opening { id, video, videoLink? } → { gift }  Açılış videosu (gift_openings, 362): plays once over
//        the whole screen before the video over the receivers (place 'seat'); video as in update (null takes it off)
//   GET|HEAD /api/fx/g/<id>.mp4                            → a gift's stacked video (sendCustomFx, public); /api/fx/o/<id>.mp4 its opening's
//
// The app's own gifts in older apps: they draw the compiled name, picture and price whatever the server says, so a
// gift whose price was changed is left out of their catalog (a newer app asks for ?gifts=2) and refused from them at
// send (checkShownPrice: a newer app sends the price it showed, 409 price_changed when it moved meanwhile). A replaced
// video reaches every app since the admins' gifts came (preview with /api/fx/g/); a gift put back on the shelves only
// the apps that trust the server's list (gifts=2) show, the others keep the compiled pause list (catalog.mjs).
//
// global: true marks a Global hediye (global-gifts.mjs, 102: announced in every room), from
// Canlı ayarlar' minimum price on (GET answers it as globalMinPrice), never a bond gift or Koruma Kartı (globalSave).
//
// Admins only; every change is an audit_events row (who, what, before and after, from where). `icon` and `video.url`
// are files uploaded first (media.mjs kinds gifticon, giftvideo, giftsource). video: { url, kind: 'stacked' } is a
// ready stacked MP4 (colour in the top half, alpha below, docs/SEFFAF_VIDEO_POC.md), checked and used as it is;
// { url, kind: 'source', fill? } a transparent WebM (VP8/VP9 alpha), a ProRes 4444 .mov or an SVGA 2.x animation that
// this server turns into one in the background (ffmpeg; an SVGA through tools/svga-to-fx.py, `fill` its size on the
// screen), one at a time; the video in effect stays until the new one is done. Nothing here removes a background: a
// source without transparency is refused, and the panel says so.
//
// What the phones get: GET /api/catalog lists every gift on the shelves in the shelves' order (catalogGifts: an
// admin's with icon, emoji, custom: true; the app's own with what was changed, an icon only when it was replaced) and
// the videos in `fx`, the replaced and the admins' at /api/fx/g/<id>.mp4?v=… (giftFx; fx.mjs leaves out the app's
// clips that were replaced or stopped, replacedClips). An app older than the admins' gifts shows only the gifts
// compiled into it, and its fx filter refuses that address, so it never downloads a clip it can't use. The catalog's
// and /api/config's `v` add customGiftsRev(), so a change here makes the phones read the catalog again. A gift is
// sent at this server's price like any other (gifts.mjs giftOf).
//
// The table is kept in memory (refreshCustomGifts after every change here, and every CUSTOM_GIFTS_POLL_MS for
// another process's). FFMPEG / FFPROBE / PYTHON: the programs (default ffmpeg, ffprobe, python3 with numpy and
// Pillow; the Dockerfile installs them).
import { nobleTierOf } from './levels.mjs';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';

import { artUrl, phoneArt } from './art.mjs';
import { inSetOrder, linkNew, panelSeasonOf, refreshCalendar, seasonOf, seasonalHidden, unlinkDeleted } from './calendar.mjs';
import { BOND_GIFTS, GIFTS, GIFTS_PAUSED, GIFTS_SOON } from './catalog.mjs';
import { HttpError, PLAN_PER_CALL, auth, clientIp, db, env, int, limit, readJson, text, tx } from './core.mjs';
import { FX_PATH, giftClip, mp4Duration } from './fx.mjs';
import { globalMinPrice, globalNow, globalSave } from './global-gifts.mjs';
import { DEFAULT_PROPOSAL_GIFT } from './relationship-rules.mjs';
import { GUARD_CARD } from './guard-rules.mjs';
import { panelDetail } from './panel.mjs';
import { appMarkOf, markInput, markPriceProblem, storedMark } from './profile-mark-rules.mjs';
import { download, linkOf } from './link-fetch.mjs';
import { downloadStored, keyOf, kindMax, readStored, removeFiles, sendFile, storageOn, storeFile, storedUrl, verifyUpload, writeStored } from './media.mjs';
import { thumbUrl } from './thumbs.mjs';
import { notCrew } from './crew-rule.mjs';

const positive = (v, d) => {
  const n = Number(v ?? d);
  return Number.isSafeInteger(n) && n > 0 ? n : d;
};
const POLL_MS = positive(env.CUSTOM_GIFTS_POLL_MS, 5000);
const FFMPEG = env.FFMPEG || 'ffmpeg';
const FFPROBE = env.FFPROBE || 'ffprobe';
const PYTHON = env.PYTHON || 'python3';
const SVGA_TOOL = path.join(import.meta.dirname, 'tools', 'svga-to-fx.py');
const ICON_TOOL = path.join(import.meta.dirname, 'tools', 'icon-fit.py');
const FRAME_TOOL = path.join(import.meta.dirname, 'tools', 'svga-to-webp.py');
/** A conversion that fails for no reason of the file's own (storage, a restart) is tried this many times. */
const MAX_TRIES = 3;

// rank: Rütbe Hediyeleri (156; the owners' Rütbe şartnamesi §15): an admin's own gift a Rütbe of its tier sends.
export const CATS = ['hot', 'couple', 'family', 'gameplay', 'privilege', 'rank'];
/** The rules the panel shows and every save checks. */
export const LIMITS = Object.freeze({
  nameMin: 2,
  nameMax: 24,
  priceMax: 1_000_000,
  svipMax: 10,
  iconBytes: kindMax('gifticon'),
  iconMinPx: 128,
  iconMaxPx: 4096,
  // What phones get: a bigger icon is made smaller here (checkIcon, tools/icon-fit.py).
  iconServePx: 1024,
  iconServeBytes: 1024 * 1024,
  videoBytes: kindMax('giftvideo'),
  sourceBytes: kindMax('giftsource'),
  svgaBytes: kindMax('giftsource', 'application/x-svga'),
  videoMinMs: 1000,
  videoMaxMs: 15_000,
  // What a source becomes: the size the phones show (stacked: twice as high), as the compiled clips (server/api/fx).
  width: 540,
  height: 960,
  fps: 20,
  // An SVGA's size on the screen (the share of the frame its canvas takes): the whole screen, as the app's own gift
  // videos, unless the admin picks a smaller one.
  fills: [0.45, 0.6, 0.8, 1],
  fill: 1,
});
/** An admin's gift's id; the app's own are catalog.mjs GIFTS keys (g1, h15, c13, v12, …, never 'a'). */
const ID = /^a[0-9]{1,9}$/;
/** One of the team's own categories (gift_categories, 330); the app's six are CATS. */
const OWN_CATEGORY = /^k[0-9]{1,9}$/;
const fmt = (n) => n.toLocaleString('tr-TR');
const mb = (n) => (n / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
const lower = (s) => s.toLocaleLowerCase('tr');
/** Where an app's gift sits on its shelf until someone moves it: after the admins' own, in the app's order. */
const APP_SORT = new Map([...GIFTS.keys()].map((id, i) => [id, 1000 + i]));
const num = (v) => (v === null || v === undefined ? null : Number(v));

// --- The table in memory -----------------------------------------------------------------------------------
/**
 * rev: the largest rev of custom_gifts and gift_categories (one sequence; 0: none yet); rows: id → the row as the rest
 * of the server reads it; cats: the gift sheet's categories that aren't deleted, in their order (330, gift-categories.mjs).
 */
let snap = { rev: 0, rows: new Map(), cats: CATS.map((id, sort) => Object.freeze({ id, builtin: true, name: null, sort, visible: true })), openings: new Map() };

/** A row as it is stored; on an app's gift (builtin) every null is "as in the app". */
const viewOf = (r) =>
  Object.freeze({
    id: r.id,
    builtin: r.builtin === true,
    name: r.name,
    emoji: r.emoji,
    price: num(r.price),
    cat: r.cat,
    // The team's own category it stands in (330); null: its cat's.
    categoryId: r.category_id ?? null,
    minSvip: num(r.min_svip),
    minRank: Number(r.min_rank ?? 0),
    sort: num(r.sort),
    enabled: r.enabled,
    deleted: !!r.deleted_at,
    icon: r.icon_url,
    video: r.video_url ? Object.freeze({ url: r.video_url, bytes: Number(r.video_bytes), ms: Number(r.video_ms ?? 0), v: r.video_v }) : null,
    videoOff: r.video_off === true,
    global: r.global === true,
    // Katman (308): 'back' plays over the room's background, under its mics and chat; null over everything.
    layer: r.fx_layer ?? null,
    place: r.fx_place ?? null,
    hitMs: r.fx_hit_ms ?? null,
    // Yakında (115): null on an app's gift is "as in the app" (catalog.mjs GIFTS_SOON).
    soon: r.soon ?? null,
    // İlişki teklifinde kullanılır (151): null on an app's gift is "as in the app" (only bag-cift).
    proposal: r.proposal ?? null,
    // İlişki Hediyesi (155): the Kalp Seviyesi it needs, partners only; null on an app's gift is "as in the app" (none).
    relLevel: r.rel_level ?? null,
    job: r.job_status ?? null,
    // Profil izleri (profile-mark-rules.mjs): undefined as in the app (or a plain admin's gift), null none, else the rule.
    mark: storedMark(r),
    updatedAt: r.updated_at ?? null,
  });

/** Reads the table again (never back to an older copy). */
export async function refreshCustomGifts(q = db) {
  const r = await q.query('SELECT * FROM custom_gifts ORDER BY sort, length(id), id');
  const c = await q.query('SELECT * FROM gift_categories ORDER BY sort, id');
  const o = await q.query('SELECT * FROM gift_openings');
  const rev = [...r.rows, ...c.rows, ...o.rows].reduce((m, x) => Math.max(m, Number(x.rev)), 0);
  if (rev >= snap.rev) {
    const cats = c.rows.filter((x) => !x.deleted_at).map((x) => Object.freeze({ id: x.id, builtin: x.builtin, name: x.name, sort: Number(x.sort), visible: x.visible }));
    snap = { rev, rows: new Map(r.rows.map((x) => [x.id, viewOf(x)])), cats, openings: new Map(o.rows.map((x) => [x.id, x])) };
  }
  return snap;
}

let timer = null;
/** Picks up another process's changes, and goes on with a conversion a restart cut off. */
export function startCustomGifts() {
  if (timer) return;
  let busy = false;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await db.query(
        "SELECT greatest(coalesce(max(rev), 0), (SELECT coalesce(max(rev), 0) FROM gift_categories), (SELECT coalesce(max(rev), 0) FROM gift_openings)) AS rev, count(*) FILTER (WHERE job_status = 'processing') + (SELECT count(*) FROM gift_openings WHERE job_status = 'processing') AS jobs, count(*) FILTER (WHERE video_enlarge IS NOT NULL) AS enlarge FROM custom_gifts",
      );
      if (Number(r.rows[0].rev) !== snap.rev) await refreshCustomGifts();
      if (Number(r.rows[0].jobs) > 0 || Number(r.rows[0].enlarge) > 0) kickJobs();
    } catch (e) {
      console.error('custom gifts sync failed', String(e?.message ?? e).slice(0, 200));
    } finally {
      busy = false;
    }
  }, POLL_MS);
  timer.unref();
  kickJobs();
}
export function stopCustomGifts() {
  clearInterval(timer);
  timer = null;
}

/** Added to the live settings' version in the catalog and /api/config: grows with every change a phone should see. */
export const customGiftsRev = () => snap.rev;

/**
 * An app's own gift as it is now: the app's values (catalog.mjs GIFTS) with what the admins changed (`o`, its row as
 * viewOf reads it, or null). `icon` and `video` are only the replaced ones (null: the app's own picture, and its own
 * clip unless videoOff).
 */
function appGiftOf(base, o) {
  const cat = o?.cat ?? base.cat;
  return {
    id: base.id,
    builtin: true,
    name: o?.name ?? base.name,
    emoji: o?.emoji ?? base.emoji,
    price: o?.price ?? base.price,
    cat,
    categoryId: o?.categoryId ?? null,
    minSvip: cat === 'privilege' ? Math.max(1, o?.minSvip ?? base.minSvip) : 0,
    sort: o?.sort ?? APP_SORT.get(base.id),
    enabled: o?.enabled ?? !GIFTS_PAUSED.has(base.id),
    icon: o?.icon ?? null,
    video: o?.video ?? null,
    videoOff: !!o?.videoOff,
    mark: appMarkOf(base.id, o?.mark),
    global: o?.global === true,
    layer: o?.layer ?? null,
    place: o?.place ?? null,
    hitMs: o?.hitMs ?? null,
    soon: o?.soon ?? GIFTS_SOON.has(base.id),
    proposal: o?.proposal ?? base.id === DEFAULT_PROPOSAL_GIFT,
    relLevel: o?.relLevel ?? 0,
  };
}
/** One of the app's gifts as it is now (appGiftOf); undefined for an id that isn't one of them. */
export function builtinGift(id) {
  const base = typeof id === 'string' ? GIFTS.get(id) : undefined;
  return base ? appGiftOf(base, snap.rows.get(id) ?? null) : undefined;
}
/** An admin's gift as the rest of this module reads it. */
const customGift = (r) => ({ ...r, builtin: false, videoOff: false, mark: r.mark ?? null, proposal: r.proposal === true, relLevel: r.relLevel ?? 0 });

// --- The gift sheet's categories (330; owners, 25 Dec 2026) ---------------------------------------------------------
/** The categories that aren't deleted, in the sheet's order: { id, builtin, name (null: the app's own), sort, visible }. */
export const giftCategories = () => snap.cats;
const categoryById = (id) => snap.cats.find((c) => c.id === id);
/** The category a gift stands in: the team's own it was put in, else its cat's. */
export const categoryOf = (g) => (g.categoryId && categoryById(g.categoryId) ? g.categoryId : g.cat);
/** Whether the gift's category is off in the app ("Görünmesin"): no shelf on any phone shows the gift, Çantam still does. */
const categoryHidden = (g) => categoryById(categoryOf(g))?.visible === false;
const CAT_ORDER = (g) => {
  const i = snap.cats.findIndex((c) => c.id === categoryOf(g));
  return i < 0 ? snap.cats.length : i;
};
/** The shelves' order: shelf, place on it, an admin's before the app's at the same place, then the older first. */
const byShelf = (a, b) =>
  CAT_ORDER(a) - CAT_ORDER(b) || a.sort - b.sort || Number(a.builtin) - Number(b.builtin) || (APP_SORT.get(a.id) ?? 0) - (APP_SORT.get(b.id) ?? 0) || a.id.length - b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

let memo = { snap: null, all: [] };
/** Every gift that isn't deleted, as it is now (the admins' and the app's own), in the shelves' order. */
export function allGifts() {
  if (memo.snap !== snap) {
    const all = [...[...snap.rows.values()].filter((r) => !r.builtin && !r.deleted).map(customGift), ...[...GIFTS.keys()].map(builtinGift)];
    memo = { snap, all: all.sort(byShelf) };
  }
  return memo.all;
}
/** The gifts on the shelves now, in their order. */
const listed = () => allGifts().filter((g) => g.enabled);

/**
 * A gift that may be sent now, at this server's price: an app's own one (as changed in the panel; also while it is off
 * the shelves, as the app's paused gifts always were: an older app or Çantam may still send it), or an admin's that is
 * on the shelves ({ id, name, price, cat, minSvip, emoji, custom: true }); `mark`: the profile mark it leaves or cleans
 * (profile-mark-rules.mjs), null for none. Undefined for anything else.
 */
export function giftOf(id) {
  // A bond gift goes as a bond request (bonds.mjs), which holds its coins until the other person answers.
  if (typeof id !== 'string' || BOND_GIFTS.has(id)) return undefined;
  const app = builtinGift(id);
  if (app) return { id, name: app.name, emoji: app.emoji, price: app.price, cat: app.cat, minSvip: app.minSvip, builtin: true, mark: app.mark, ...(app.relLevel > 0 ? { relLevel: app.relLevel } : {}), ...(globalNow(app) ? { global: true, icon: phoneArt(app.icon) } : {}) };
  const g = snap.rows.get(id);
  return g && !g.builtin && g.enabled && !g.deleted
    ? { id: g.id, name: g.name, emoji: g.emoji, price: g.price, cat: g.cat, minSvip: g.minSvip, ...(g.minRank ? { minRank: g.minRank } : {}), custom: true, mark: g.mark ?? null, ...(g.relLevel > 0 ? { relLevel: g.relLevel } : {}), ...(globalNow(g) ? { global: true, icon: phoneArt(g.icon) } : {}) }
    : undefined;
}
// --- Rocket-only gifts (owners, 21 Dec 2026: the Parti Işıkları gifts are off the shelves, given only by Oda roketi) ---
/** The gift ids Oda roketi's prizes name now (room-rocket.mjs sets them when its settings are read or saved). */
let rocketGifts = { ids: new Set(), rev: 0 };
export function setRocketGifts(ids) {
  const next = new Set(ids);
  if (next.size === rocketGifts.ids.size && [...next].every((id) => rocketGifts.ids.has(id))) return;
  rocketGifts = { ids: next, rev: rocketGifts.rev + 1 };
}
/** Added to the catalog's version (catalog-version.mjs): the catalog's bagGifts and fx change with the prizes. */
export const rocketGiftsRev = () => rocketGifts.rev;
/** An admin's gift off the shelves that a rocket prize names: Çantam holds and sends it, the shops never sell it. */
const rocketOnly = (g) => !g.builtin && !g.enabled && !g.deleted && rocketGifts.ids.has(g.id);
/** An admin's gift phones know off every shelf: a rocket prize, or one whose category is off (Çantam may hold it). */
const offShelf = (g) => rocketOnly(g) || (!g.builtin && g.enabled && !g.deleted && categoryHidden(g) && !seasonOf('gift', g.id));

/**
 * GET /api/catalog `bagGifts` (an older app ignores it): the rocket-only gifts and those of a category that is off ({ id, name, price, cat, minSvip, emoji,
 * icon, custom: true }, as `gifts` lists an admin's), so a phone draws one in Çantam, in the room and in the rocket's
 * sheet; never on a shelf. Not the hidden ones (Canlı ayarlar).
 */
export const catalogBagGifts = (hidden = new Set()) =>
  [...snap.rows.values()]
    .filter((g) => offShelf(g) && !hidden.has(g.id))
    .map((g) => ({ id: g.id, name: g.name, price: g.price, cat: g.cat, minSvip: g.minSvip, emoji: g.emoji, icon: thumbUrl(phoneArt(g.icon)), custom: true }));

/**
 * A gift Çantam may hold and send now (backpack.mjs): one of the app's own (as changed in the panel; also while it is
 * off the shelves, as giftOf), or an admin's that is on the shelves and not deleted, or off them but named by a rocket
 * prize (rocket-only, owners 21 Dec 2026: once given it stays sendable while it isn't deleted); never a bond gift. `appPrice`: for
 * one of the app's own, the app's price (a reward keeps the value it was given at, backpack.mjs). { id, name, emoji,
 * price, cat, minSvip, minRank, relLevel, soon, icon, builtin } or undefined. Hidden gifts (Canlı ayarlar) the caller
 * leaves out.
 */
export function bagGiftOf(id) {
  if (typeof id !== 'string' || BOND_GIFTS.has(id)) return undefined;
  const app = builtinGift(id);
  if (app)
    return { id, name: app.name, emoji: app.emoji, price: app.price, appPrice: GIFTS.get(id).price, cat: app.cat, minSvip: app.minSvip, minRank: 0, relLevel: app.relLevel, soon: app.soon, icon: phoneArt(app.icon) ?? null, builtin: true };
  const g = snap.rows.get(id);
  return g && !g.builtin && !g.deleted
    ? { id, name: g.name, emoji: g.emoji, price: g.price, appPrice: g.price, onShelf: g.enabled === true, cat: g.cat, minSvip: g.minSvip, minRank: g.minRank ?? 0, relLevel: g.relLevel ?? 0, soon: g.soon === true, icon: phoneArt(g.icon) ?? null, builtin: false }
    : undefined;
}
/**
 * Whether the Rütbe shelf has a gift on it now (rank-privileges.mjs: the Rütbe gift rights count as built only then, so
 * the Rütbe page never sells an empty shelf): any tier, or the top tier's own catalog (`top`, minRank 5).
 */
export const hasRankGifts = (top = false) => listed().some((g) => !categoryHidden(g) && !g.builtin && g.cat === 'rank' && (top ? g.minRank >= 5 : g.minRank >= 1));
/** Yakında (owners, 22 Nov 2026): one of the app's gifts shown greyed on its shelf that can't be sent now. */
export const giftSoon = (id) => (builtinGift(id) ?? snap.rows.get(id))?.soon === true;
/**
 * İlişki teklif hediyeleri (relationships.mjs, owners 29 Nov 2026): the Çift shelf's gifts the panel marked "İlişki
 * teklifinde kullanılır" (bag-cift, Kalbim Seninle, unless unmarked), on the shelf and not Yakında, in the shelf's order.
 */
export const proposalGifts = () => listed().filter((g) => g.proposal === true && g.cat === 'couple' && !g.soon);
/** One of proposalGifts as a proposal holds it ({ id, name, price, emoji, icon }), or undefined. */
export function proposalGiftOf(id) {
  const g = typeof id === 'string' ? proposalGifts().find((x) => x.id === id) : undefined;
  return g ? { id: g.id, name: g.name, price: g.price, emoji: g.emoji, icon: phoneArt(g.icon) ?? null } : undefined;
}
/** A gift's name now, a taken-down or deleted one's too (history lines); null when nothing has this id. */
export const giftNameOf = (id) => builtinGift(id)?.name ?? snap.rows.get(id)?.name ?? null;
/** A gift's emoji now, a taken-down or deleted one's too (Profil izleri's badge); null when nothing has this id. */
export const giftEmojiOf = (id) => builtinGift(id)?.emoji ?? snap.rows.get(id)?.emoji ?? null;
/**
 * How a text line names a gift (Profil izleri's push): its name when staff gave it a picture (its emoji may be an old
 * one: Kar Topu became Büyülü Meşale and kept ❄️), else its emoji. Null when nothing has this id.
 */
export function giftWordOf(id) {
  const g = builtinGift(id) ?? snap.rows.get(id);
  if (!g) return null;
  return g.icon && g.name ? g.name : g.emoji;
}
/** Every admin's gift that isn't deleted (the profile's Vitrin counts them; the app's own it counts anyway). */
export const customGiftIds = () => [...snap.rows.values()].filter((g) => !g.builtin && !g.deleted).map((g) => g.id);

/**
 * The price a phone showed for `gift` (a newer app sends it with the gift, `shown`): a gift whose price changed since
 * the phone read the catalog is refused and nothing moves (409 price_changed with the price now; the phone reads the
 * catalog again). An older app sends none and shows the app's own price: one of the app's gifts whose price was
 * changed in the panel is refused there (409 update_required). An admin's gift has no price of the app's.
 */
export function checkShownPrice(gift, shown) {
  if (shown !== undefined && shown !== null) {
    if (shown === gift.price) return;
    throw Object.assign(new HttpError(409, `${gift.name} hediyesinin fiyatı değişti: artık ${gift.price ? `${fmt(gift.price)} jeton` : 'ücretsiz'}. Yeni fiyatı görüp yeniden gönder.`), {
      extra: { code: 'price_changed', giftId: gift.id, price: gift.price },
    });
  }
  const base = GIFTS.get(gift.id);
  if (base && base.price !== gift.price) {
    throw Object.assign(new HttpError(409, `${gift.name} hediyesinin fiyatı değişti. Göndermek için uygulamayı güncelle.`), { extra: { code: 'update_required' } });
  }
}

/**
 * GET /api/catalog `gifts`: every gift on the shelves, in the shelves' order. An admin's: { id, name, price, cat,
 * minSvip, emoji, icon, custom: true } (an older app skips it); the app's own: { id, name, emoji, price, cat, minSvip }
 * as changed, and `icon` when it was replaced (an app reading gifts=2 draws these; an older one only takes the id).
 * `app2`: the phone reads it all (?gifts=2); otherwise the app's gifts whose price was changed are left out, since
 * that app would show its own price. `family`: the phone has the Aile ve Dost shelf (?family=1); an older one gets no
 * bond gifts and sees that shelf's other gifts on Çift (İkili before), where Koruma Kartı was. A global gift (global-gifts.mjs
 * globalNow) also says global: true, which an older app ignores (it shows it on its shelf as any gift).
 * A gift whose category is off (Kategoriler › Görünmesin) goes to no phone, older ones too. `cats`: the phone draws the
 * panel's categories (?giftcats=1): a gift in one of the team's says which (`category`); an older one shows it on its
 * cat's shelf.
 */
export function catalogGifts({ app2 = false, hidden = new Set(), family = false, soon = false, rel = false, free = false, cats = false } = {}) {
  const out = [];
  for (const g of inSetOrder('gift', listed(), (x) => x.id)) {
    // A free gift (price 0) only for a phone that shows it as free (?free=1).
    if (g.price === 0 && !free) continue;
    // An İlişki Hediyesi only for a phone that locks it to the partner (?rel=1), with the level it needs.
    if (g.relLevel > 0 && !rel) continue;
    const relOf = g.relLevel > 0 ? { relLevel: g.relLevel } : {};
    const cat = family || g.cat !== 'family' ? g.cat : 'couple';
    // Yakında (an admin's gift too): a phone that draws it (?soon=1) gets it greyed; an older one, which would offer
    // it, doesn't get it.
    if (g.soon && !soon) continue;
    // A seasonal gift out of its season (calendar.mjs): off every phone's shelf, older ones too. One that is Yakında
    // waits there greyed; the send refuses it (gifts.mjs).
    if (seasonalHidden('gift', g.id, g.soon)) continue;
    // Sezonluk: the event it waits or sells under (the app's Sezonluk shelf; an older app keeps it on its own shelf).
    const season = seasonOf('gift', g.id);
    // A seasonal gift stands on Sezonluk, whatever its category.
    if (!season && categoryHidden(g)) continue;
    const at = categoryOf(g);
    const more = { ...relOf, ...(season ? { season } : {}), ...(cats && at !== g.cat ? { category: at } : {}) };
    if (g.builtin) {
      if (hidden.has(g.id) || (!family && BOND_GIFTS.has(g.id)) || (!app2 && g.price !== GIFTS.get(g.id).price)) continue;
      out.push({ id: g.id, name: g.name, emoji: g.emoji, price: g.price, cat, minSvip: g.minSvip, ...(g.icon ? { icon: thumbUrl(phoneArt(g.icon)) } : {}), ...(globalNow(g) ? { global: true } : {}), ...(g.soon ? { soon: true } : {}), ...more });
    } else out.push({ id: g.id, name: g.name, price: g.price, cat, minSvip: g.minSvip, ...(g.minRank ? { minRank: g.minRank } : {}), emoji: g.emoji, icon: thumbUrl(phoneArt(g.icon)), custom: true, ...(globalNow(g) ? { global: true } : {}), ...(g.soon ? { soon: true } : {}), ...more });
  }
  return out;
}
/**
 * GET /api/catalog `giftCategories` (?giftcats=1): the categories in sight, in their order; `name` only for one the
 * panel named (the app says its own six in the phone's language).
 */
export const catalogCategories = () => snap.cats.filter((c) => c.visible).map((c) => ({ id: c.id, ...(c.name ? { name: c.name } : {}) }));
const fxUrl = (id, v) => `${FX_PATH}g/${id}.mp4?v=${v}`;
/** A gift's opening video (gift_openings row) where phones and the panel get it, or null. */
const openingFx = (x) => (x?.video_url ? { url: `${FX_PATH}o/${x.id}.mp4?v=${x.video_v}`, bytes: Number(x.video_bytes), ms: Number(x.video_ms ?? 0) } : null);
/** The panel's view of it: the video, its job, where it was fetched from. */
const openingView = (x) => ({
  video: openingFx(x),
  videoLink: x?.video_link ?? null,
  videoNote: videoNoteOf(x),
  job: x?.job_status ? { status: x.job_status, error: x.job_error ?? null, preview: x.job_preview ?? null } : null,
});
/**
 * GET /api/catalog `fx`, next to fx.mjs's list: the admins' gifts' videos (those on the shelves, and the rocket-only
 * ones: Çantam sends them) and the videos the
 * app's own gifts were given instead of theirs (on the shelves or not: they can still be sent), at this server.
 */
export const giftFx = (hidden = new Set(), family = false) =>
  allGifts()
    .filter((g) => g.video && !hidden.has(g.id) && (g.builtin || g.enabled || rocketOnly(g)) && (family || !BOND_GIFTS.has(g.id)))
    .map((g) => ({ kind: 'gift', id: g.id, url: fxUrl(g.id, g.video.v), bytes: g.video.bytes, ms: g.video.ms, ...(g.layer === 'back' ? { layer: 'back' } : {}), ...(g.place === 'seat' ? { at: 'seat', ...(g.hitMs ? { hit: g.hitMs } : {}), ...(openingFx(snap.openings.get(g.id)) ? { open: openingFx(snap.openings.get(g.id)) } : {}) } : {}) }));
/** The app's gifts whose own clip (fx.mjs) isn't played: given another video, or stopped. fx.mjs leaves them out. */
export const replacedClips = () => new Set([...snap.rows.values()].filter((r) => r.builtin && (r.video || r.videoOff)).map((r) => r.id));

/** GET or HEAD /api/fx/g/<id>.mp4: the gift's stacked video from the storage (a taken-down one's too, for the panel's preview). */
export async function sendCustomFx(req, res, name) {
  const m = /^([a-z][a-z0-9-]{0,31})\.mp4$/.exec(name);
  const g = m ? snap.rows.get(m[1]) : null;
  const key = g && !g.deleted && g.video ? keyOf(g.video.url) : null;
  if (!key) return void res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Bulunamadı');
  await sendFile(req, res, key);
}

/** GET or HEAD /api/fx/o/<id>.mp4: the gift's opening video. */
export async function sendOpeningFx(req, res, name) {
  const m = /^([a-z][a-z0-9-]{0,31})\.mp4$/.exec(name);
  const x = m ? snap.openings.get(m[1]) : null;
  const key = x?.video_url && !snap.rows.get(x.id)?.deleted ? keyOf(x.video_url) : null;
  if (!key) return void res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Bulunamadı');
  await sendFile(req, res, key);
}

// --- Checking the files ------------------------------------------------------------------------------------
/** A refusal about the file itself, shown to the admin as it is (a conversion that ends with one is not tried again). */
class FileError extends Error {
  /** `preview`: what came out (a stacked MP4) when the file converted but can't be used, so the panel can show it. */
  constructor(message, preview = null) {
    super(message);
    this.preview = preview;
  }
}

/**
 * A PNG's or WebP's size, whether it can be transparent and whether it moves (an animated WebP, an APNG), from its
 * first bytes; null for anything else.
 */
export function imageInfo(b) {
  if (b.length >= 33 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a && b.toString('latin1', 12, 16) === 'IHDR') {
    const type = b[25];
    // Grey + alpha, RGBA, or a palette / colour key with a tRNS chunk before the pixels; an APNG's acTL comes before
    // them too.
    let alpha = type === 4 || type === 6;
    let animated = false;
    for (let p = 8; p + 8 <= b.length; ) {
      const len = b.readUInt32BE(p);
      const name = b.toString('latin1', p + 4, p + 8);
      if (name === 'tRNS') alpha = true;
      if (name === 'acTL') animated = true;
      if (name === 'IDAT' || name === 'IEND') break;
      p += 12 + len;
    }
    return { type: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20), alpha, animated };
  }
  if (b.length >= 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = b.toString('latin1', 12, 16);
    if (chunk === 'VP8X') return { type: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3), alpha: (b[20] & 0x10) !== 0, animated: (b[20] & 0x02) !== 0 };
    if (chunk === 'VP8L' && b[20] === 0x2f) {
      const bits = b.readUInt32LE(21);
      return { type: 'webp', width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff), alpha: ((bits >>> 28) & 1) === 1, animated: false };
    }
    if (chunk === 'VP8 ' && b.readUIntBE(23, 3) === 0x9d012a) return { type: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff, alpha: false, animated: false };
  }
  return null;
}

let pillow;
const canFitIcon = () => (pillow ??= run(PYTHON, ['-I', '-c', 'import PIL'], { timeout: 20_000 }).then((r) => r.code === 0 && fs.existsSync(ICON_TOOL)));

/**
 * The icon at `url`: uploaded as a gift icon, a transparent PNG or WebP, square or nearly, 128–4096 px, up to 10 MB.
 * Phones load every icon of the gift panel, so one bigger than they need (over 1024 px or 1 MB) is made smaller here
 * (tools/icon-fit.py: an optimised PNG, transparency kept). { url: the icon to keep, upload: the file it replaced,
 * to remove once the gift is saved (null: kept as uploaded) }.
 */
export async function checkIcon(url) {
  const key = keyOf(url);
  if (!key?.startsWith('gifticon/')) throw new HttpError(400, 'İkonu önce yükle');
  await verifyUpload(url, 'gifticon');
  // A stand-in storage (most tests) has nothing to read.
  if (env.UPLOAD_VERIFY === '0') return { url, upload: null };
  const buf = await readStored(key, LIMITS.iconBytes);
  const info = imageInfo(buf);
  if (!info) throw new HttpError(400, 'İkon PNG ya da WebP olmalı');
  const { width: w, height: h } = info;
  if (Math.min(w, h) < LIMITS.iconMinPx || Math.max(w, h) > LIMITS.iconMaxPx) throw new HttpError(400, `İkon ${LIMITS.iconMinPx}–${LIMITS.iconMaxPx} piksel olmalı (bu ${w} × ${h})`);
  if (Math.max(w, h) / Math.min(w, h) > 1.25) throw new HttpError(400, `İkon kare olmalı (bu ${w} × ${h})`);
  if (!info.alpha) throw new HttpError(400, 'İkon saydam olmalı: arka planı silinmiş PNG ya da WebP yükle');
  if (buf.length <= LIMITS.iconServeBytes && Math.max(w, h) <= LIMITS.iconServePx) return { url, upload: null };
  return { url: await fitPicture(buf, key, { maxPx: LIMITS.iconServePx, maxBytes: LIMITS.iconServeBytes, what: 'İkon', size: `${w} × ${h}` }), upload: url };
}

/**
 * A stored picture (`buf`, at storage key `key`) made small enough for phones: at most `maxPx` on its longer side and
 * `maxBytes` (tools/icon-fit.py: an optimised PNG, transparency kept), stored beside the upload under the same folder.
 * Resolves with its address; a 400 in Turkish when it can't (no Pillow here, unreadable, too detailed). Also used by
 * Yönetim › Mağaza (shop-items.mjs) for entry effect icons and wave sparks.
 */
export async function fitPicture(buf, key, { maxPx, maxBytes, what, size = '' }) {
  const big = `${what} en fazla ${maxPx} piksel ve ${maxBytes >= 1024 * 1024 ? `${mb(maxBytes)} MB` : `${Math.round(maxBytes / 1024)} KB`} olabilir`;
  if (!(await canFitIcon())) throw new HttpError(400, `${big}${size ? ` (bu ${size})` : ''}: bu sunucu küçültemiyor`);
  const small = await temp(async (dir) => {
    const input = path.join(dir, 'icon');
    const output = path.join(dir, 'small.png');
    await fs.promises.writeFile(input, buf);
    const r = await run(PYTHON, ['-I', ICON_TOOL, input, output, '--max-px', String(maxPx), '--max-bytes', String(maxBytes)], { timeout: 60_000, keep: 4096, nice: true });
    if (r.code !== 0) {
      console.error('picture fit', r.code, r.err.slice(-300));
      throw new HttpError(400, /too detailed/.test(r.err) ? `${big}: bu resim küçültünce de çok büyük kalıyor, daha sade bir resim yükle` : `${what} okunamadı: PNG ya da WebP olmalı`);
    }
    return fs.promises.readFile(output);
  });
  // Under the uploader's folder, like every stored file (media.mjs FILE_KEY).
  const [kind, folder] = key.split('/');
  const smallKey = `${kind}/${folder}/${Date.now().toString(36)}-${crypto.randomBytes(6).toString('base64url')}.png`;
  return writeStored(smallKey, small, 'image/png');
}

/** Runs a program; resolves with its exit code, its stdout (up to `keep` bytes) and the end of its stderr. Never through a shell. */
function run(cmd, args, { timeout = 60_000, keep = 1 << 20, nice = false } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      return resolve({ code: -1, out: Buffer.alloc(0), err: String(e?.message ?? e) });
    }
    // Conversions give way to the API's own work.
    if (nice && child.pid) {
      try {
        os.setPriority(child.pid, 10);
      } catch {}
    }
    const out = [];
    let size = 0;
    let err = '';
    child.stdout.on('data', (d) => {
      if (size < keep) out.push(d);
      size += d.length;
    });
    child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    const t = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('error', (e) => {
      clearTimeout(t);
      resolve({ code: -1, out: Buffer.alloc(0), err: String(e?.message ?? e) });
    });
    child.on('close', (code) => {
      clearTimeout(t);
      resolve({ code: code ?? -1, out: Buffer.concat(out).subarray(0, keep), err });
    });
  });
}

let tools = null;
/** Whether ffmpeg and ffprobe run here (asked once). */
export const canConvert = () => (tools ??= Promise.all([run(FFMPEG, ['-version'], { timeout: 10_000 }), run(FFPROBE, ['-version'], { timeout: 10_000 })]).then(([a, b]) => a.code === 0 && b.code === 0));
let python = null;
/** Whether an SVGA can be converted here: ffmpeg, and Python with numpy and Pillow for tools/svga-to-fx.py (asked once). */
export const canSvga = () =>
  (python ??= Promise.all([canConvert(), run(PYTHON, ['-I', '-c', 'import numpy, PIL'], { timeout: 20_000 })]).then(([ff, py]) => ff && py.code === 0 && fs.existsSync(SVGA_TOOL)));

/** ffprobe's streams and format of `file`; a FileError when it can't read it. */
async function probe(file) {
  const r = await run(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,pix_fmt:stream_tags:format=duration', '-of', 'json', file], { timeout: 30_000 });
  let j = null;
  try {
    j = r.code === 0 ? JSON.parse(r.out.toString('utf8')) : null;
  } catch {}
  if (!j?.streams) throw new FileError('Video okunamadı: dosya bozuk ya da bu biçim desteklenmiyor');
  return j;
}

const MATTE_PX = 64;
/**
 * The bottom half of a stacked video, five frames a second shrunk to 64 × 64: the darkest grey in it (a transparent
 * part is dark: 16 in TV range) and how far its colour strays from grey (an alpha mask has none). Null when unreadable.
 */
export async function matteOf(file) {
  const plane = MATTE_PX * MATTE_PX;
  const frame = plane * 3;
  const r = await run(FFMPEG, ['-v', 'error', '-i', file, '-an', '-vf', `crop=iw:ih/2:0:ih/2,fps=5,scale=${MATTE_PX}:${MATTE_PX}:flags=area,format=yuv444p`, '-f', 'rawvideo', 'pipe:1'], {
    timeout: 120_000,
    keep: 400 * frame,
  });
  if (r.code !== 0 || r.out.length < frame) return null;
  const px = r.out;
  let ymin = 255;
  let chroma = 0;
  for (let f = 0; f + frame <= px.length; f += frame) {
    for (let i = 0; i < plane; i++) {
      if (px[f + i] < ymin) ymin = px[f + i];
      chroma = Math.max(chroma, Math.abs(px[f + plane + i] - 128), Math.abs(px[f + 2 * plane + i] - 128));
    }
  }
  return { ymin, chroma };
}
/** A mask that is grey (not a picture) but nowhere transparent: the background was never removed. */
const OPAQUE = 128;
const NOT_GREY = 16;
const EXPORT_HINT = 'Arka plan katmanını kapatıp ProRes 4444 + Alpha (.mov) ya da saydam WebM dışa aktarın';
const FULL_HINT = 'arka planıyla tam ekran oynasın istiyorsanız "Arka planlı tam ekran"ı seçin.';
const OPAQUE_TEXT = `Videonun hiçbir yeri saydam değil, odada kutu gibi görünür. ${EXPORT_HINT}; ${FULL_HINT}`;
const NO_ALPHA_TEXT = `Bu videoda saydamlık (alfa kanalı) yok, odada kutu gibi görünür. ${EXPORT_HINT}; ${FULL_HINT}`;
const SVGA_OPAQUE_TEXT = `SVGA’nın hiçbir yeri saydam değil (arka plan görseli var), odada kutu gibi görünür. Animasyonu arka plan katmanı olmadan dışa aktarın; ${FULL_HINT}`;

const temp = async (fn) => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'similar-gift-'));
  try {
    return await fn(dir);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
};
const sha12 = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
const seconds = (ms) => (ms / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 });

/**
 * A ready stacked MP4 at `url`: 1–15 s, and where ffmpeg runs here, H.264 with its bottom half a grey mask that is
 * transparent somewhere. Returns what the fx list needs: { url, bytes, ms, v }.
 */
async function checkStacked(url, { opaque = false } = {}) {
  const key = keyOf(url);
  if (!key?.startsWith('giftvideo/')) throw new HttpError(400, 'Videoyu önce yükle');
  await verifyUpload(url, 'giftvideo');
  const buf = await readStored(key, LIMITS.videoBytes);
  const ms = mp4Duration(buf);
  if (!ms) throw new HttpError(400, 'Video okunamadı: MP4 olmalı');
  if (ms < LIMITS.videoMinMs || ms > LIMITS.videoMaxMs) throw new HttpError(400, `Video ${seconds(LIMITS.videoMinMs)}–${seconds(LIMITS.videoMaxMs)} saniye olmalı (bu ${seconds(ms)} sn)`);
  if (await canConvert()) {
    await temp(async (dir) => {
      const file = path.join(dir, 'video.mp4');
      await fs.promises.writeFile(file, buf);
      let v;
      try {
        v = (await probe(file)).streams.find((s) => s.codec_type === 'video');
      } catch (e) {
        throw e instanceof FileError ? new HttpError(400, e.message) : e;
      }
      if (!v) throw new HttpError(400, 'Videoda görüntü yok');
      if (v.codec_name !== 'h264') throw new HttpError(400, `Video H.264 olmalı (bu ${v.codec_name})`);
      const ratio = v.height / v.width;
      if (!(ratio >= 1.9 && ratio <= 4.5) || v.width > 1080 || v.height % 2) {
        throw new HttpError(400, `Video yığılmış biçimde değil (${v.width} × ${v.height}): üst yarı renk, alt yarı alfa olmalı, ör. 540 × 1920`);
      }
      const m = await matteOf(file);
      if (!m) throw new HttpError(400, 'Video okunamadı');
      if (m.chroma > NOT_GREY) throw new HttpError(400, 'Alt yarı alfa maskesi değil (renkli görüntü var): video yığılmış biçimde değil');
      if (m.ymin > OPAQUE && !opaque) throw new HttpError(400, OPAQUE_TEXT);
    });
  }
  return { url, bytes: buf.length, ms, v: sha12(buf) };
}

/** A transparent source to convert: uploaded as one, and this server can convert. */
async function checkSource(url, fill) {
  const key = keyOf(url);
  if (!key?.startsWith('giftsource/')) throw new HttpError(400, 'Kaynak videoyu önce yükle');
  const svga = key.endsWith('.svga');
  if (!(await (svga ? canSvga() : canConvert()))) throw new HttpError(400, `Bu sunucu ${svga ? 'SVGA' : 'video'} çeviremiyor: hazır yığılmış MP4 yükle`);
  if (fill !== undefined && fill !== null && !(svga && LIMITS.fills.includes(fill))) throw new HttpError(400, `Boyut yalnız SVGA için: ${LIMITS.fills.map((f) => `%${f * 100}`).join(', ')}`);
  await verifyUpload(url, 'giftsource');
  return { url, fill: svga ? (fill ?? LIMITS.fill) : null };
}

/** A protobuf varint at x.buf[x.i] (x.i moves past it). */
const varintAt = (x) => {
  let n = 0;
  let s = 0;
  let c;
  do {
    c = x.buf[x.i++];
    n += (c & 0x7f) * 2 ** s;
    s += 7;
  } while (c & 0x80 && s < 64);
  return n;
};
/** fn(field, value) for each field of the protobuf message in `buf`: a varint's number, else its bytes. */
function protoFields(buf, fn) {
  const x = { buf, i: 0 };
  while (x.i < buf.length) {
    const key = varintAt(x);
    const f = Math.floor(key / 8);
    const wt = key & 7;
    if (wt === 0) fn(f, varintAt(x));
    else if (wt === 1) x.i += 8;
    else if (wt === 2) {
      const n = varintAt(x);
      fn(f, buf.subarray(x.i, x.i + n));
      x.i += n;
    } else if (wt === 5) {
      fn(f, buf.subarray(x.i, x.i + 4));
      x.i += 4;
    } else throw new Error('wire type');
    if (x.i > buf.length) throw new Error('short');
  }
}

/**
 * protoFields over the message zlib-compressed in `file`, as it inflates: never held whole (an SVGA is hundreds of MB,
 * and one synchronous inflate stopped every request for a second or more while holding about a GB). Only the fields in
 * `keep` get their bytes (each at most `keepMax`); any other length-delimited one gets null. Throws when the stream
 * isn't zlib, is cut short or inflates past `max`, or a field runs past the end.
 */
async function inflatedFields(file, { keep, keepMax, max }, fn) {
  // What is being read: 0 a field's key, 1 its varint value, 2 its length, 3 its bytes (`left` of them).
  let state = 0;
  let n = 0;
  let shift = 0;
  let field = 0;
  let wt = 0;
  let left = 0;
  let parts = null;
  let total = 0;
  const done = () => {
    if (wt !== 1) fn(field, parts ? Buffer.concat(parts) : null);
    parts = null;
    state = 0;
  };
  const take = (chunk) => {
    for (let i = 0; i < chunk.length; ) {
      if (state === 3) {
        const k = Math.min(left, chunk.length - i);
        parts?.push(chunk.subarray(i, i + k));
        i += k;
        left -= k;
        if (!left) done();
        continue;
      }
      // A varint byte by byte (one may end in the next chunk), as varintAt reads it.
      const c = chunk[i++];
      n += (c & 0x7f) * 2 ** shift;
      shift += 7;
      if (c & 0x80 && shift < 64) continue;
      const v = n;
      n = 0;
      shift = 0;
      if (state === 1) {
        fn(field, v);
        state = 0;
      } else if (state === 2) {
        left = v;
        if (keep.has(field) && left > keepMax) throw new Error('too big');
        parts = keep.has(field) ? [] : null;
        state = 3;
        if (!left) done();
      } else {
        field = Math.floor(v / 8);
        wt = v & 7;
        if (wt === 0) state = 1;
        else if (wt === 2) state = 2;
        else if (wt === 1 || wt === 5) {
          left = wt === 1 ? 8 : 4;
          parts = keep.has(field) ? [] : null;
          state = 3;
        } else throw new Error('wire type');
      }
    }
  };
  let whole = false;
  try {
    await pipeline(fs.createReadStream(file), zlib.createInflate({ chunkSize: 256 * 1024 }), async (src) => {
      for await (const chunk of src) {
        total += chunk.length;
        if (total > max) throw new Error('too big');
        take(chunk);
      }
      whole = true;
    });
  } catch (e) {
    // Bytes after the zlib stream are ignored, as inflateSync does: the inflate ends at the stream's end, and pipeline
    // then tears it down with an error (ABORT_ERR) while the file still has bytes.
    if (!whole) throw e;
  }
  if (state !== 0 || shift) throw new Error('short');
}

/**
 * The header of the SVGA in `file`, read here before the converter runs (bounded, with clear refusals): its size,
 * frame rate and frames. SVGA 2.x is a zlib-compressed protobuf (MovieEntity: 2 params, 3 images, 4 sprites), streamed
 * (inflatedFields), so the API goes on serving requests meanwhile; 1.x is a zip, its header read by the converter.
 */
export async function svgaInfo(file, { minMs = LIMITS.videoMinMs } = {}) {
  const head = Buffer.alloc(2);
  const fh = await fs.promises.open(file, 'r');
  try {
    await fh.read(head, 0, 2, 0);
  } finally {
    await fh.close();
  }
  let p = { w: 0, h: 0, fps: 0, frames: 0, images: 0, sounds: 0 };
  let sprites = 0;
  try {
    if (head.toString('latin1') === 'PK') {
      const r = await run(PYTHON, ['-I', '-X', 'utf8', SVGA_TOOL, file, '--info'], { timeout: 60_000, keep: 4096, nice: true });
      if (r.code !== 0) throw new Error('zip');
      ({ sprites, ...p } = JSON.parse(r.out.toString('utf8')));
    } else {
      // Its PNGs don't shrink, so an SVGA inflates to about its own size (350 MB at most); its params are a few bytes.
      await inflatedFields(file, { keep: new Set([2]), keepMax: 1024 * 1024, max: 512 * 1024 * 1024 }, (f, v) => {
        if (f === 2 && Buffer.isBuffer(v)) {
          protoFields(v, (pf, pv) => {
            if (pf === 1 && Buffer.isBuffer(pv)) p.w = pv.readFloatLE(0);
            if (pf === 2 && Buffer.isBuffer(pv)) p.h = pv.readFloatLE(0);
            if (pf === 3 && typeof pv === 'number') p.fps = pv;
            if (pf === 4 && typeof pv === 'number') p.frames = pv;
          });
        }
        if (f === 3) p.images++;
        if (f === 4) sprites++;
        if (f === 5) p.sounds++;
      });
    }
  } catch {
    throw new FileError('SVGA okunamadı: dosya bozuk ya da SVGA değil');
  }
  if (!(p.w >= 1 && p.w <= 4096 && p.h >= 1 && p.h <= 4096) || !(p.frames > 0) || !(p.images || sprites)) throw new FileError('SVGA okunamadı: boyutu ya da kareleri eksik');
  const fps = p.fps || 20;
  if (fps > 60) throw new FileError(`SVGA saniyede en çok 60 kare olabilir (bu ${p.fps})`);
  const ms = Math.round((p.frames / fps) * 1000);
  if (ms > LIMITS.videoMaxMs + 500) throw new FileError(`Video en çok ${seconds(LIMITS.videoMaxMs)} saniye olabilir (bu ${seconds(ms)} sn)`);
  if (ms < minMs) throw new FileError(`Video en az ${seconds(minMs)} saniye olmalı`);
  return { ...p, fps, ms };
}

/** What the converter left out of an SVGA (`undrawn`: { image, matte, path } counts) as a sentence for the panel; null when nothing. */
export function undrawnText(undrawn) {
  const parts = [
    [undrawn?.image, 'resim eksik ya da bozuk'],
    [undrawn?.matte, 'maske eksik'],
    [undrawn?.path, 'şekil okunamadı'],
  ].filter(([n]) => n > 0);
  return parts.length ? `Dosyanın bazı parçaları çizilemedi: ${parts.map(([n, what]) => `${n} ${what}`).join(', ')}. Videoyu izleyip kontrol edin.` : null;
}

/** The stacked MP4 made from the SVGA at `input` by tools/svga-to-fx.py (its own sound kept): { buf, ms, note }. */
async function convertSvga(input, dir, fill, { opaque = false } = {}) {
  // Read whole by the converter (here only streamed): never one bigger than an SVGA may be uploaded.
  const size = (await fs.promises.stat(input)).size;
  if (size > LIMITS.svgaBytes) throw new FileError(`SVGA en fazla ${mb(LIMITS.svgaBytes)} MB olabilir (bu ${mb(size)} MB)`);
  await svgaInfo(input);
  const output = path.join(dir, 'stacked.mp4');
  const r = await run(PYTHON, ['-I', '-X', 'utf8', SVGA_TOOL, input, output, '--fill', String(fill)], { timeout: 10 * 60_000, nice: true });
  if (r.code !== 0) {
    console.error('gift svga', r.code, r.err.slice(-400));
    if (/nothing visible/.test(r.err)) throw new FileError('SVGA’da görünen bir şey yok');
    throw new FileError('SVGA çevrilemedi: dosya bozuk ya da desteklenmeyen bir özellik var');
  }
  return { ...(await stackedResult(output, SVGA_OPAQUE_TEXT, { opaque })), note: undrawnText(JSON.parse(r.out.toString('utf8').trim().split('\n').at(-1)).undrawn) };
}

/**
 * A shop frame from the SVGA uploaded at `url` (tools/svga-to-webp.py): its still PNG and animated WebP, at most
 * `maxBytes`. The phones play the WebP; no SVGA player is needed. { still, motion, px, note }.
 */
export async function svgaFrame(url, maxBytes) {
  const key = keyOf(url);
  if (!key?.startsWith('giftsource/') || !key.endsWith('.svga')) throw new HttpError(400, 'SVGA dosyasını önce yükle');
  if (!(await canSvga()) || !fs.existsSync(FRAME_TOOL)) throw new HttpError(400, 'Bu sunucu SVGA çeviremiyor: hareketli WebP yükle');
  await verifyUpload(url, 'giftsource');
  return temp(async (dir) => {
    const [input, still, motion] = ['frame.svga', 'still.png', 'motion.webp'].map((f) => path.join(dir, f));
    await downloadStored(key, input, LIMITS.svgaBytes);
    try {
      await svgaInfo(input, { minMs: 100 });
    } catch (e) {
      throw e instanceof FileError ? new HttpError(400, e.message) : e;
    }
    const r = await run(PYTHON, ['-I', '-X', 'utf8', FRAME_TOOL, input, still, motion, '--max-bytes', String(maxBytes)], { timeout: 4 * 60_000, keep: 4096, nice: true });
    if (r.code !== 0) {
      console.error('frame svga', r.code, r.err.slice(-300));
      if (/nothing visible/.test(r.err)) throw new HttpError(400, 'SVGA’da görünen bir şey yok');
      if (/no transparency/.test(r.err)) throw new HttpError(400, 'SVGA’nın hiçbir yeri saydam değil: çerçevenin ortası ve çevresi saydam olmalı');
      if (/not animated/.test(r.err)) throw new HttpError(400, 'SVGA’da hareket yok: durağan çerçeve için PNG yükle');
      if (/too big/.test(r.err)) throw new HttpError(400, 'SVGA küçültünce de çok büyük kalıyor: daha kısa ya da sade bir animasyon yükle');
      throw new HttpError(400, 'SVGA çevrilemedi: dosya bozuk ya da desteklenmeyen bir özellik var');
    }
    const made = JSON.parse(r.out.toString('utf8'));
    return { still: await fs.promises.readFile(still), motion: await fs.promises.readFile(motion), px: Number(made.px), note: undrawnText(made.undrawn) };
  });
}

// --- Turning a transparent source into a stacked video (one at a time, in the background) -------------------
const ALPHA_FORMAT = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya8|ya16)/;
/** Whether ffprobe's video stream carries alpha: an alpha pixel format, or a WebM's alpha_mode tag (VP8/VP9 keep it apart). */
export const hasAlpha = (v) => ALPHA_FORMAT.test(v?.pix_fmt ?? '') || Object.entries(v?.tags ?? {}).some(([k, x]) => k.toLowerCase() === 'alpha_mode' && String(x) === '1');

/** ffmpeg's arguments: 540 × 960 visible, 20 fps, colour on top and the alpha below (app/scripts/alpha-stack.sh), AAC sound. */
export function convertArgs(input, output, codec) {
  const { width: W, height: H, fps } = LIMITS;
  // ffmpeg's own VP8/VP9 decoders drop a WebM's alpha; libvpx keeps it.
  const decoder = codec === 'vp9' ? ['-c:v', 'libvpx-vp9'] : codec === 'vp8' ? ['-c:v', 'libvpx'] : [];
  const graph = [
    // rgba after scaling and padding too: scale and pad would otherwise settle on a format without alpha.
    `[0:v]fps=${fps},scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black@0,format=rgba,split[c][a]`,
    '[c]format=rgb24[top]',
    '[a]alphaextract,format=rgb24[bottom]',
    '[top][bottom]vstack=inputs=2,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]',
  ].join(';');
  return [
    ...['-hide_banner', '-v', 'error', '-y', ...decoder, '-i', input, '-t', String(LIMITS.videoMaxMs / 1000)],
    ...['-filter_complex', graph, '-map', '[v]', '-map', '0:a:0?'],
    ...['-c:v', 'libx264', '-profile:v', 'main', '-preset', 'medium', '-crf', '23', '-g', String(fps * 2), '-pix_fmt', 'yuv420p'],
    ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'],
    ...['-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-threads', '2', output],
  ];
}

/**
 * The stacked MP4 made from the transparent video at `input` (a file here, `dir` its temp folder): { buf, ms }. A
 * FileError says what is wrong with the file itself (no transparency, too long, unreadable).
 */
export async function convertSource(input, dir, { opaque = false } = {}) {
  const p = await probe(input);
  const v = p.streams.find((s) => s.codec_type === 'video');
  if (!v) throw new FileError('Videoda görüntü yok');
  const length = Number(p.format?.duration ?? 0);
  if (length * 1000 > LIMITS.videoMaxMs + 1000) throw new FileError(`Video en çok ${seconds(LIMITS.videoMaxMs)} saniye olabilir (bu ${seconds(length * 1000)} sn)`);
  const output = path.join(dir, 'stacked.mp4');
  const r = await run(FFMPEG, convertArgs(input, output, v.codec_name), { timeout: 10 * 60_000, keep: 0, nice: true });
  if (r.code !== 0) {
    console.error('gift video ffmpeg', r.code, r.err.slice(-400));
    throw new FileError('Video çevrilemedi: kaynak okunamadı ya da bozuk');
  }
  // Without alpha it still converted (all opaque): refused, with what it would look like for the panel, unless the
  // admin asked for it to play full screen with its background.
  if (!hasAlpha(v) && !opaque) throw new FileError(NO_ALPHA_TEXT, await previewOf(output));
  return stackedResult(output, OPAQUE_TEXT, { opaque });
}

/** What came out, for the panel's preview of a refused video: null when too big to keep. */
async function previewOf(output) {
  const buf = await fs.promises.readFile(output).catch(() => null);
  return buf && buf.length <= LIMITS.videoBytes ? buf : null;
}

/**
 * A converted video, checked like an uploaded one: somewhere transparent (else `opaqueText`, with what came
 * out), small enough, long enough.
 */
async function stackedResult(output, opaqueText, { opaque = false } = {}) {
  const m = await matteOf(output);
  if (m && m.ymin > OPAQUE && !opaque) throw new FileError(opaqueText, await previewOf(output));
  const buf = await fs.promises.readFile(output);
  if (buf.length > LIMITS.videoBytes) throw new FileError(`Çevrilen video çok büyük (${mb(buf.length)} MB, en çok ${mb(LIMITS.videoBytes)} MB): daha kısa ya da sade bir kaynak dene`);
  const ms = mp4Duration(buf);
  if (ms < LIMITS.videoMinMs) throw new FileError(`Video en az ${seconds(LIMITS.videoMinMs)} saniye olmalı`);
  return { buf, ms };
}

/**
 * What the panel is told about a video that is ready: the parts of its SVGA that couldn't be drawn. Kept in job_error
 * (no job running or refused), so whatever replaces or removes the video clears it.
 */
export const videoNoteOf = (x) => (x?.video_url && !x.job_status ? (x.job_error ?? null) : null);

const audited = (c, actor, action, detail, ip = '') =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [actor, action, JSON.stringify(detail), ip]);

/**
 * Tables whose rows carry a stacked video and the job that makes one from an uploaded source, with custom_gifts'
 * columns (video_*, job_*, deleted_at, rev): the gifts here, a shop entry effect's video (shop-items.mjs adds
 * shop_items). `what` names the row in the audit and the logs.
 */
const VIDEO_TABLES = [
  { table: 'custom_gifts', rev: 'custom_gift_rev', what: 'gift', refresh: () => refreshCustomGifts() },
  { table: 'gift_openings', rev: 'custom_gift_rev', what: 'gift_opening', refresh: () => refreshCustomGifts() },
];
export function addVideoTable(t) {
  if (!VIDEO_TABLES.some((x) => x.table === t.table)) VIDEO_TABLES.push(Object.freeze({ ...t }));
}

/** One job: the source downloaded, converted, stored, and put in effect unless the row moved on meanwhile. */
async function convertJob(row, t = VIDEO_TABLES[0]) {
  const src = keyOf(row.job_source);
  try {
    if (!src) throw new FileError('Kaynak video bulunamadı, yeniden yükle');
    const out = await temp(async (dir) => {
      const input = path.join(dir, `source.${src.split('.').pop()}`);
      await downloadStored(src, input, LIMITS.sourceBytes);
      const opaque = row.job_opaque === true;
      return src.endsWith('.svga') ? convertSvga(input, dir, row.job_fill === null ? LIMITS.fill : Number(row.job_fill), { opaque }) : convertSource(input, dir, { opaque });
    });
    // Under the uploader's folder, like every stored file (media.mjs FILE_KEY).
    const key = `giftvideo/${src.split('/')[1]}/${row.id}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('base64url')}.mp4`;
    const url = await writeStored(key, out.buf, 'video/mp4');
    const done = await tx(async (c) => {
      const cur = (await c.query(`SELECT video_url, job_source, job_preview, deleted_at FROM ${t.table} WHERE id = $1 FOR UPDATE`, [row.id])).rows[0];
      if (!cur || cur.deleted_at || cur.job_source !== row.job_source) return null;
      await c.query(
        `UPDATE ${t.table} SET video_url = $2, video_bytes = $3, video_ms = $4, video_v = $5, job_status = NULL, job_source = NULL, job_error = $6, job_tries = 0,
                job_preview = NULL, rev = nextval('${t.rev}') WHERE id = $1`,
        [row.id, url, out.buf.length, out.ms, sha12(out.buf), out.note ?? null],
      );
      await audited(c, null, `${t.what}.video_ready`, { [t.what]: row.id, bytes: out.buf.length, ms: out.ms, ...(out.note ? { note: out.note } : {}) });
      return { old: cur.video_url, preview: cur.job_preview };
    });
    // Replaced, taken off or deleted while it ran: the new file goes, nothing else changes.
    if (!done) return removeFiles([url]);
    removeFiles([done.old, done.preview, row.job_source].filter(Boolean));
    await t.refresh();
    console.log(`${t.what} video ready: ${row.id}, ${out.buf.length} bytes, ${out.ms} ms`);
  } catch (e) {
    const file = e instanceof FileError;
    if (!file) console.error(`${t.what} video job`, row.id, String(e?.message ?? e).slice(0, 200));
    if (file || row.job_tries >= MAX_TRIES) {
      const error = (file ? e.message : 'Video çevrilemedi, yeniden yükle').slice(0, 300);
      let preview = null;
      if (file && e.preview && src) {
        const key = `giftvideo/${src.split('/')[1]}/${row.id}-onizleme-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('base64url')}.mp4`;
        preview = await writeStored(key, e.preview, 'video/mp4').catch((err) => (console.error(`${t.what} video preview`, String(err?.message ?? err).slice(0, 200)), null));
      }
      const r = await db.query(
        `UPDATE ${t.table} g SET job_status = 'failed', job_error = $3, job_source = NULL, job_preview = $4
           FROM (SELECT id, job_preview AS old FROM ${t.table} WHERE id = $1 FOR UPDATE) x
          WHERE g.id = x.id AND g.job_source = $2 RETURNING x.old`,
        [row.id, row.job_source, error, preview],
      );
      if (r.rowCount) {
        await audited(db, null, `${t.what}.video_failed`, { [t.what]: row.id, error, preview: !!preview });
        removeFiles([row.job_source, r.rows[0].old].filter(Boolean));
        await t.refresh();
      } else if (preview) removeFiles([preview]);
    } else {
      await db.query(`UPDATE ${t.table} SET job_at = now() + $3 * interval '30 seconds' WHERE id = $1 AND job_source = $2`, [row.id, row.job_source, row.job_tries]);
    }
  }
}

// --- Once: the videos made at the old default SVGA size, full screen (migration 074) ---------------------------
/**
 * The old default: svga-to-fx.py scaled an SVGA's visible part to 60 % of the frame's width (at most of its height)
 * and centred it, so all of it is in the middle 60 % of the frame; at Tam ekran the same part is 1 / 0.6 as big,
 * around the same centre.
 */
const OLD_FILL = 0.6;
/** The mask brighter than this (limited range, 16 is transparent) is visible: a faint glow counts. */
const SEEN = 24;

/**
 * The part of a stacked video's `W` × `H` frame that is ever visible, every frame of the clip: { x, y, w, h } in its
 * pixels (even), or null when nothing is or it can't be read. Measured at half size.
 */
export async function visibleBox(file, W, H) {
  const w = W / 2;
  const h = H / 2;
  const plane = w * h;
  // 15 s at 20 fps at half size: about 40 MB.
  const r = await run(FFMPEG, ['-v', 'error', '-i', file, '-an', '-vf', `crop=${W}:${H}:0:${H},scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', 'pipe:1'], {
    timeout: 120_000,
    keep: 96 << 20,
    nice: true,
  });
  if (r.code !== 0 || r.out.length < plane) return null;
  const px = r.out;
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let f = 0; f + plane <= px.length; f += plane) {
    for (let y = 0; y < h; y++) {
      const row = f + y * w;
      for (let x = 0; x < w; x++) {
        if (px[row + x] <= SEEN) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0 * 2, y: y0 * 2, w: (x1 - x0 + 1) * 2, h: (y1 - y0 + 1) * 2 };
}

/** The middle 60 % of a `W` × `H` frame (even pixels): where all of an SVGA made at the old default size is. */
export const oldFrame = (W, H) => {
  const [w, h] = [Math.round((W * OLD_FILL) / 2) * 2, Math.round((H * OLD_FILL) / 2) * 2];
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
};
/**
 * Whether `box` (visibleBox) is what the old default made: inside the middle 60 % of the frame (a pixel or two for
 * rounding) and reaching its edges across or down (a faint edge may stay under SEEN), so not a smaller size picked.
 */
export function oldDefaultSize(box, W, H) {
  const f = oldFrame(W, H);
  const inside = box.x >= f.x - 4 && box.y >= f.y - 4 && box.x + box.w <= f.x + f.w + 4 && box.y + box.h <= f.y + f.h + 4;
  return inside && Math.max(box.w / f.w, box.h / f.h) >= 0.92;
}

/**
 * ffmpeg's arguments to cut the middle 60 % (oldFrame) out of both halves of a stacked `W` × `H` video and scale it to
 * the whole frame: what svga-to-fx.py makes at `--fill 1` from the same SVGA, only from the smaller picture. The
 * colour and the mask are cut and scaled alike; the sound is kept as it is.
 */
export function enlargeArgs(input, output, W, H) {
  const f = oldFrame(W, H);
  const part = (y) => `crop=${f.w}:${f.h}:${f.x}:${y},scale=${W}:${H}:flags=lanczos`;
  return [
    ...['-hide_banner', '-v', 'error', '-y', '-i', input],
    ...['-filter_complex', `[0:v]split=2[t][b];[t]${part(f.y)}[c];[b]${part(H + f.y)}[a];[c][a]vstack=inputs=2,format=yuv420p[v]`],
    ...['-map', '[v]', '-map', '0:a:0?'],
    ...['-c:v', 'libx264', '-profile:v', 'main', '-preset', 'medium', '-crf', '23', '-g', String(LIMITS.fps * 2), '-pix_fmt', 'yuv420p'],
    ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'],
    ...['-c:a', 'copy', '-movflags', '+faststart', '-threads', '2', output],
  ];
}

const unmark = (id) => db.query('UPDATE custom_gifts SET video_enlarge = NULL WHERE id = $1', [id]);
/**
 * One gift whose video is marked (migration 074): when it is the old default size, made full screen from the video
 * itself (softer than the SVGA converted again at Tam ekran, which the admin can still do), swapped in, the old file
 * deleted. Any other video is left as it is. The mark always goes, whatever happens.
 */
async function enlargeJob(row) {
  const key = keyOf(row.video_url);
  const { width: W, height: H } = LIMITS;
  let url = null;
  try {
    const out = !key?.startsWith('giftvideo/')
      ? null
      : await temp(async (dir) => {
          const input = path.join(dir, 'video.mp4');
          await fs.promises.writeFile(input, await readStored(key, LIMITS.videoBytes));
          const v = (await probe(input)).streams.find((s) => s.codec_type === 'video');
          if (v?.width !== W || v?.height !== 2 * H) return null;
          const box = await visibleBox(input, W, H);
          if (!box || !oldDefaultSize(box, W, H)) return null;
          const output = path.join(dir, 'tam-ekran.mp4');
          const r = await run(FFMPEG, enlargeArgs(input, output, W, H), { timeout: 10 * 60_000, keep: 0, nice: true });
          if (r.code !== 0) throw new Error(`ffmpeg ${r.code} ${r.err.slice(-200)}`);
          const buf = await fs.promises.readFile(output);
          if (buf.length > LIMITS.videoBytes) throw new Error(`${buf.length} bytes`);
          return { buf, ms: mp4Duration(buf), box };
        });
    if (!out) return void (await unmark(row.id));
    const to = `giftvideo/${key.split('/')[1]}/${row.id}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('base64url')}.mp4`;
    url = await writeStored(to, out.buf, 'video/mp4');
    const done = await tx(async (c) => {
      const cur = (await c.query('SELECT video_url, deleted_at FROM custom_gifts WHERE id = $1 FOR UPDATE', [row.id])).rows[0];
      if (!cur || cur.deleted_at || cur.video_url !== row.video_url) return false;
      await c.query(
        `UPDATE custom_gifts SET video_url = $2, video_bytes = $3, video_ms = $4, video_v = $5, video_enlarge = NULL, rev = nextval('custom_gift_rev') WHERE id = $1`,
        [row.id, url, out.buf.length, out.ms, sha12(out.buf)],
      );
      await audited(c, null, 'gift.video_enlarged', { gift: row.id, before: row.video_url, after: url, visible: [out.box.w, out.box.h], bytes: out.buf.length });
      return true;
    });
    if (!done) {
      removeFiles([url]);
      return void (await unmark(row.id));
    }
    removeFiles([row.video_url]);
    await refreshCustomGifts();
    console.log(`gift video full screen: ${row.id}, ${out.buf.length} bytes`);
  } catch (e) {
    console.error('gift video enlarge', row.id, String(e?.message ?? e).slice(0, 200));
    if (url) removeFiles([url]);
    await unmark(row.id);
  }
}

/** The marked videos, one after another; a mark whose video was replaced or deleted since just goes. */
async function enlargeOld() {
  await db.query('UPDATE custom_gifts SET video_enlarge = NULL WHERE video_enlarge IS NOT NULL AND (video_url IS DISTINCT FROM video_enlarge OR deleted_at IS NOT NULL)');
  const seen = new Set();
  for (;;) {
    const r = await db.query(
      `SELECT id, video_url FROM custom_gifts WHERE video_enlarge IS NOT NULL AND video_enlarge = video_url AND deleted_at IS NULL AND job_status IS DISTINCT FROM 'processing' ORDER BY id LIMIT 1`,
    );
    // Each job takes its mark away; one that didn't would come again: never twice.
    if (!r.rowCount || seen.has(r.rows[0].id)) return;
    seen.add(r.rows[0].id);
    await enlargeJob(r.rows[0]);
  }
}

let working = false;
let again = false;
/** Runs the conversions waiting now, one after another (a call while it runs makes it look again afterwards). */
export function kickJobs() {
  if (working) {
    again = true;
    return;
  }
  working = true;
  void (async () => {
    try {
      do {
        again = false;
        // Every table's due jobs, one at a time (one converter on this machine).
        for (const t of VIDEO_TABLES) {
          for (;;) {
            const r = await db.query(
              `UPDATE ${t.table} SET job_tries = job_tries + 1
                WHERE id = (SELECT id FROM ${t.table} WHERE job_status = 'processing' AND deleted_at IS NULL AND job_tries < $1 AND job_at <= now() ORDER BY job_at LIMIT 1)
                RETURNING id, job_source, job_tries, job_fill, job_opaque`,
              [MAX_TRIES],
            );
            if (!r.rowCount) break;
            await convertJob(r.rows[0], t);
          }
        }
        // Once (migration 074): the videos made at the old default SVGA size, after the conversions.
        await enlargeOld();
      } while (again);
      // Cut off too often (restarts, the storage): given up on, so the panel says so.
      for (const t of VIDEO_TABLES) {
        const stuck = await db.query(
          `UPDATE ${t.table} g SET job_status = 'failed', job_error = 'Video çevrilemedi, yeniden yükle', job_source = NULL
             FROM (SELECT id, job_source FROM ${t.table} WHERE job_status = 'processing' AND job_tries >= $1 FOR UPDATE) x
            WHERE g.id = x.id RETURNING x.job_source`,
          [MAX_TRIES],
        );
        if (stuck.rowCount) removeFiles(stuck.rows.map((x) => x.job_source).filter(Boolean));
      }
    } catch (e) {
      console.error('gift video jobs', String(e?.message ?? e).slice(0, 200));
    } finally {
      working = false;
    }
  })();
}
/** Whether a conversion runs now (tests wait for it). */
export const jobsRunning = () => working;

// --- Admin routes --------------------------------------------------------------------------------------------
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
/** A gift's id in a body: an admin's ('a' and a number), with `app` one of the app's own too. */
const idOf = (v, { app = false } = {}) => {
  if (typeof v === 'string' && (ID.test(v) || (app && GIFTS.has(v)))) return v;
  throw new HttpError(400, 'Geçersiz hediye');
};
const nameOf = (v) => text(v, LIMITS.nameMin, LIMITS.nameMax, 'Ad').replace(/\s+/g, ' ');
// 0: a free gift (owners, 4 Dec 2026), sent a few a day (gifts.mjs free_gift_daily); never a bond gift or the Koruma
// Kartı, whose coins are what they hold.
const priceOf = (v, id) => {
  const n = int(v, 0, LIMITS.priceMax);
  if (n === null) throw new HttpError(400, `Fiyat 0–${fmt(LIMITS.priceMax)} jeton arasında bir tam sayı olmalı (0: ücretsiz)`);
  if (n === 0 && (BOND_GIFTS.has(id) || id === GUARD_CARD)) throw new HttpError(400, 'Bağ hediyesi ve Koruma Kartı ücretsiz olamaz');
  return n;
};
const catOf = (v) => {
  if (!CATS.includes(v)) throw new HttpError(400, 'Hediyenin kategorisini seçin');
  return v;
};
/** The Rütbe tier a gift needs: only on the Rütbe shelf (1–5); 0 elsewhere. */
const rankOf = (v, cat) => {
  if (cat !== 'rank') return 0;
  const n = int(v, 1, 5);
  if (!n) throw new HttpError(400, 'Rütbe kategorisindeki hediye için en düşük rütbe 1–5 arasında olmalı');
  return n;
};
/** The VIP level a gift needs: only on the Özel shelf (1–10); 0 elsewhere. */
const svipOf = (v, cat) => {
  if (cat !== 'privilege') return 0;
  const n = int(v, 1, LIMITS.svipMax);
  if (!n) throw new HttpError(400, `VIP kategorisindeki hediye için VIP seviyesi 1–${LIMITS.svipMax} olmalı`);
  return n;
};
const emojiOf = (v) => {
  if (v === undefined || v === null || v === '') return '🎁';
  const s = typeof v === 'string' ? v.trim() : '';
  // An emoji (or a few joined ones), shown where no picture fits: never letters, digits or markup.
  if (!s || s.length > 16 || /[\p{L}\p{N}<>&]/u.test(s)) throw new HttpError(400, 'Emoji yalnız bir emoji olmalı');
  return s;
};
/** No two gifts with one name: the app's own (as they are named now) and the admins' that aren't deleted. */
function nameFree(name, self) {
  const n = lower(name);
  const taken = allGifts().find((g) => g.id !== self && lower(g.name) === n);
  if (taken) throw new HttpError(409, taken.builtin ? `“${name}” uygulamadaki bir hediyenin adı, başka bir ad seç` : `“${name}” adında bir hediye zaten var`);
}
/** video in a body: undefined (unchanged), null (taken off), or a checked stacked video or source. */
/**
 * A gift's (or a shop entry effect's, shop-items.mjs) video in a body: undefined (unchanged), null (none), a ready
 * stacked MP4 ({ kind: 'stacked', url }) or a transparent source to convert ({ kind: 'source', url, fill?, opaque? }).
 */
export async function videoOf(v) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const url = typeof o.url === 'string' ? o.url : '';
  // opaque: plays full screen with its background (no transparency needed); an older app or panel never sends it.
  if (o.opaque !== undefined && typeof o.opaque !== 'boolean') throw new HttpError(400, 'Arka planlı tam ekran seçimi geçersiz');
  const opaque = o.opaque === true;
  if (o.kind === 'stacked') return { kind: 'stacked', ...(await checkStacked(url, { opaque })) };
  if (o.kind === 'source') return { kind: 'source', ...(await checkSource(url, o.fill)), opaque };
  throw new HttpError(400, 'Video hazır yığılmış MP4 (stacked) ya da saydam kaynak (source) olmalı');
}
/** A gift's opening video off (`c`: the save's transaction); its files, for removeFiles after the commit. */
async function dropOpening(c, id) {
  const r = (await c.query('SELECT * FROM gift_openings WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!r) return [];
  await c.query(
    `UPDATE gift_openings SET video_url = NULL, video_bytes = NULL, video_ms = NULL, video_v = NULL, video_link = NULL, job_status = NULL, job_source = NULL,
            job_error = NULL, job_tries = 0, job_fill = NULL, job_preview = NULL, updated_at = now(), rev = nextval('custom_gift_rev') WHERE id = $1`,
    [id],
  );
  return [r.video_url, r.job_source, r.job_preview];
}
/** The unique name index lost a race: the same answer as nameFree. */
async function saving(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e?.code === '23505' && e.constraint === 'custom_gifts_name') throw new HttpError(409, 'Bu adda bir hediye zaten var');
    throw e;
  }
}
/** `mark` in a body (profile-mark-rules.mjs markInput): undefined (unchanged) or the four columns to store. */
function markCols(v) {
  const m = markInput(v);
  if (m.error) throw new HttpError(400, m.error);
  return m.cols;
}
/**
 * Refuses a save that leaves the gift breaking a rule between Profil izleri and the other features. `row`: the gift's
 * row as the save's transaction just wrote it (the transaction rolls back on a refusal).
 * - A gift that cleans a mark must cost more than a gift that leaves it (profile-mark-rules.mjs markPriceProblem).
 * - A bond gift or Koruma Kartı leaves or cleans no mark: they start or feed a bond or a Koruma, and bonds.mjs
 *   bondGiftOf never applies one, so the catalog would promise what the send doesn't do.
 * - A gift that leaves or cleans a mark is never global (global-gifts.mjs): a Kaka told to every room
 *   would shame its receiver in front of everyone, and a Su would tell everyone they had been marked.
 * - Its kind is one of Hediyeler › İz türleri (mark_kinds, 105, mark-kinds.mjs): its row is held (FOR SHARE) till the
 *   save commits, so a kind deleted in the same moment waits and then sees this gift use it.
 */
async function checkMarkPrices(c, row) {
  const after = row.builtin ? appGiftOf(GIFTS.get(row.id), viewOf(row)) : customGift(viewOf(row));
  const marks = after.mark?.role === 'leave' || after.mark?.role === 'clean';
  if (marks && (BOND_GIFTS.has(row.id) || row.id === GUARD_CARD)) throw new HttpError(400, 'Bağ hediyesi ve Koruma Kartı profil izi bırakamaz ya da temizleyemez; iz kuralını boş bırakın');
  if (marks && row.global === true) throw new HttpError(400, 'Profil izi bırakan ya da temizleyen hediye global olamaz; Global seçimini ya da iz kuralını kaldırın');
  if (marks && !(await c.query('SELECT 1 FROM mark_kinds WHERE kind = $1 AND deleted_at IS NULL FOR SHARE', [after.mark.kind])).rowCount) {
    throw new HttpError(400, `"${after.mark.kind}" diye bir iz türü yok: önce Hediyeler › İz türleri'nden bu türü ekleyin`);
  }
  const problem = markPriceProblem([...allGifts().filter((g) => g.id !== row.id), after], row.id);
  if (problem) throw new HttpError(400, problem);
}
/** What the audit keeps of a row (an app's gift's: null where it is as in the app). */
const auditOf = (r) =>
  r && {
    ...(r.builtin ? { builtin: true } : {}),
    name: r.name,
    emoji: r.emoji,
    price: num(r.price),
    cat: r.cat,
    ...(r.category_id ? { category: r.category_id } : {}),
    minSvip: num(r.min_svip),
    ...(Number(r.min_rank) > 0 ? { minRank: Number(r.min_rank) } : {}),
    sort: num(r.sort),
    enabled: r.enabled,
    icon: r.icon_url,
    video: r.video_url ?? null,
    ...(r.video_off ? { videoOff: true } : {}),
    ...(r.global ? { global: true } : {}),
    ...(r.fx_layer ? { layer: r.fx_layer } : {}),
    ...(r.fx_place ? { place: r.fx_place } : {}),
    ...(r.fx_hit_ms ? { hitMs: r.fx_hit_ms } : {}),
    ...(r.soon !== null && r.soon !== undefined ? { soon: r.soon } : {}),
    ...(r.proposal !== null && r.proposal !== undefined ? { proposal: r.proposal } : {}),
    ...(r.rel_level !== null && r.rel_level !== undefined ? { relLevel: r.rel_level } : {}),
    job: r.job_status ?? null,
    iconLink: r.icon_link ?? null,
    videoLink: r.video_link ?? null,
    ...(r.mark_role ? { mark: { role: r.mark_role, kind: r.mark_kind ?? null, hours: r.mark_hours ?? null, minutes: r.mark_minutes ?? null } } : {}),
  };
/** iconLink / videoLink in a body: undefined (unchanged), null (none: the file was uploaded) or a checked link. */
const linkField = (v) => (v === undefined ? undefined : v === null || v === '' ? null : linkOf(v));

/**
 * The place before every gift in `category` (a cat, or one of the team's own) now (an admin's, or an app's whose place was set), where a new gift or one
 * moved there goes. The app's gifts nobody moved sit after the admins' anyway (APP_SORT).
 */
async function firstSort(c, category) {
  const appIds = [...GIFTS.values()].filter((g) => g.cat === category).map((g) => g.id);
  const r = await c.query(
    `SELECT coalesce(min(sort), 1) - 1 AS s FROM custom_gifts
      WHERE deleted_at IS NULL AND sort IS NOT NULL
        AND CASE WHEN $3 THEN category_id = $1 ELSE category_id IS NULL AND (cat = $1 OR (builtin AND cat IS NULL AND id = ANY($2::text[]))) END`,
    [category, appIds, OWN_CATEGORY.test(category)],
  );
  return Number(r.rows[0].s);
}
/** An app's gift's row, made the first time anything about it changes: every column null, i.e. as in the app. */
const appRows = (c, ids, actor) =>
  c.query(
    `INSERT INTO custom_gifts (id, builtin, name, emoji, price, cat, min_svip, sort, enabled, icon_url, created_by, updated_by)
     SELECT x, true, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, $2, $2 FROM unnest($1::text[]) AS x ON CONFLICT (id) DO NOTHING`,
    [ids, actor],
  );

/** What an app's gift is in the app itself: the panel shows it next to what it is now, and goes back to it. */
function originalOf(id) {
  const base = GIFTS.get(id);
  const clip = giftClip(id);
  return {
    name: base.name,
    emoji: base.emoji,
    price: base.price,
    cat: base.cat,
    minSvip: base.minSvip,
    enabled: !GIFTS_PAUSED.has(id),
    soon: GIFTS_SOON.has(id),
    proposal: id === DEFAULT_PROPOSAL_GIFT,
    relLevel: 0,
    mark: appMarkOf(id, undefined),
    icon: artUrl('gifts', id),
    video: clip ? { url: clip.url, bytes: clip.bytes, ms: clip.ms } : null,
  };
}
/**
 * Which of an app's gift's values were changed (the row's columns that aren't null), as RESET names them. Its place
 * isn't among them: ordering a shelf places every gift on it, and the panel shows the order anyway.
 */
const changedOf = (r) =>
  !r
    ? []
    : [
        ...(r.name !== null ? ['name'] : []),
        ...(r.emoji !== null ? ['emoji'] : []),
        ...(r.price !== null ? ['price'] : []),
        ...(r.cat !== null || r.min_svip !== null || r.category_id !== null ? ['cat'] : []),
        ...(r.enabled !== null ? ['enabled'] : []),
        ...(r.mark_role !== null && r.mark_role !== undefined ? ['mark'] : []),
        ...(r.icon_url !== null ? ['icon'] : []),
        ...(r.video_url !== null || r.video_off || r.job_status !== null ? ['video'] : []),
        ...(r.global ? ['global'] : []),
        ...(r.fx_layer ? ['layer'] : []),
        ...(r.fx_place || r.fx_hit_ms || snap.openings.get(r.id)?.video_url ? ['place'] : []),
        ...(r.soon !== null && r.soon !== undefined ? ['soon'] : []),
        ...(r.proposal !== null && r.proposal !== undefined ? ['proposal'] : []),
        ...(r.rel_level !== null && r.rel_level !== undefined ? ['relLevel'] : []),
      ];

/** The app's gifts that were changed → what was (calendar.mjs: the Sezonluk page). */
export const changedAppGifts = async () => new Map((await db.query('SELECT * FROM custom_gifts WHERE builtin')).rows.map((r) => [r.id, changedOf(r)]));

/** An admin's gift as the panel shows it. */
const customView = (x, sent) => ({
  id: x.id,
  builtin: false,
  name: x.name,
  emoji: x.emoji,
  price: Number(x.price),
  cat: x.cat,
  category: categoryOf({ cat: x.cat, categoryId: x.category_id }),
  minSvip: Number(x.min_svip),
  minRank: Number(x.min_rank ?? 0),
  sort: Number(x.sort),
  enabled: x.enabled,
  // Yakında (4 Dec 2026: an admin's gift too).
  soon: x.soon === true,
  // Profil izleri: { role, kind, hours } or null (a plain gift).
  mark: storedMark(x) ?? null,
  global: x.global === true,
  layer: x.fx_layer ?? 'front',
  place: x.fx_place ?? 'middle',
  hitMs: x.fx_hit_ms ?? null,
  opening: openingView(snap.openings.get(x.id)),
  proposal: x.proposal === true,
  relLevel: Number(x.rel_level ?? 0),
  icon: x.icon_url,
  // Where the icon and the video were fetched from (null: uploaded), for fetching them again.
  iconLink: x.icon_link ?? null,
  videoLink: x.video_link ?? null,
  // At this server (the fx route serves it for the preview even while the gift is taken off).
  video: x.video_url ? { url: fxUrl(x.id, x.video_v), bytes: Number(x.video_bytes), ms: Number(x.video_ms ?? 0) } : null,
  videoNote: videoNoteOf(x),
  // preview: what a refused video came out as (its background and all), for the panel to show.
  job: x.job_status ? { status: x.job_status, error: x.job_error ?? null, preview: x.job_preview ?? null } : null,
  sent: sent.get(x.id) ?? { count: 0, coins: 0 },
  createdAt: x.created_at,
  updatedAt: x.updated_at,
  updatedBy: x.updated_by ? { id: x.updated_by, name: x.updated_by_name ?? null } : null,
});
/**
 * An app's own gift as the panel shows it: as it is now (the app's picture, served here, unless one was given
 * instead; its own clip unless replaced or stopped), what it is in the app (`original`) and what was changed.
 */
function appView(id, x, sent) {
  const g = appGiftOf(GIFTS.get(id), x ? viewOf(x) : null);
  const original = originalOf(id);
  return {
    id,
    builtin: true,
    name: g.name,
    emoji: g.emoji,
    price: g.price,
    cat: g.cat,
    category: categoryOf(g),
    minSvip: g.minSvip,
    sort: g.sort,
    enabled: g.enabled,
    mark: g.mark,
    global: g.global,
    layer: g.layer ?? 'front',
    place: g.place ?? 'middle',
    hitMs: g.hitMs ?? null,
    opening: openingView(snap.openings.get(id)),
    soon: g.soon,
    proposal: g.proposal,
    relLevel: g.relLevel ?? 0,
    icon: g.icon ?? original.icon,
    iconLink: x?.icon_link ?? null,
    videoLink: x?.video_link ?? null,
    video: g.video ? { url: fxUrl(id, g.video.v), bytes: g.video.bytes, ms: g.video.ms } : g.videoOff ? null : original.video,
    videoOff: g.videoOff,
    videoNote: videoNoteOf(x),
    job: x?.job_status ? { status: x.job_status, error: x.job_error ?? null, preview: x.job_preview ?? null } : null,
    // The app's gifts have no index of their own in gift_events: the last 30 days, found by time.
    sent: sent.get(id) ?? { count: 0, coins: 0, days: 30 },
    original,
    changed: changedOf(x),
    createdAt: null,
    updatedAt: x?.updated_at ?? null,
    updatedBy: x?.updated_by ? { id: x.updated_by, name: x.updated_by_name ?? null } : null,
  };
}

/**
 * The panel's view of gifts that aren't deleted (all, or `ids`), in the shelves' order, with how often each was sent
 * (not by the test accounts, crew-rule.mjs).
 * The app's own gifts only with `app` (or when `ids` names them): an older panel lists the admins' alone.
 */
async function adminGifts(ids = null, { app = false } = {}) {
  const withApp = app || (ids ?? []).some((id) => GIFTS.has(id));
  const r = await db.query(
    `SELECT g.*, u.name AS updated_by_name FROM custom_gifts g LEFT JOIN users u ON u.id = g.updated_by
      WHERE g.deleted_at IS NULL AND ($1::text[] IS NULL OR g.id = ANY($1::text[])) AND ($2 OR NOT g.builtin)`,
    [ids, withApp],
  );
  const custom = r.rows.filter((x) => !x.builtin);
  const rows = new Map(r.rows.filter((x) => x.builtin).map((x) => [x.id, x]));
  const appIds = withApp ? [...GIFTS.keys()].filter((id) => !ids || ids.includes(id)) : [];
  const sent = new Map();
  if (custom.length) {
    const s = await db.query(`${PLAN_PER_CALL} SELECT gift_id, sum(count)::bigint AS n, sum(total)::bigint AS coins FROM gift_events WHERE gift_id LIKE 'a%' AND gift_id = ANY($1::text[]) AND ${notCrew('gift_events.sender')} GROUP BY gift_id`, [
      custom.map((x) => x.id),
    ]);
    for (const x of s.rows) sent.set(x.gift_id, { count: Number(x.n), coins: Number(x.coins) });
  }
  if (appIds.length) {
    const s = await db.query(
      `SELECT gift_id, sum(count)::bigint AS n, sum(total)::bigint AS coins FROM gift_events g WHERE created_at >= now() - interval '30 days' AND gift_id = ANY($1::text[]) AND ${notCrew('g.sender')} GROUP BY gift_id`,
      [appIds],
    );
    for (const x of s.rows) sent.set(x.gift_id, { count: Number(x.n), coins: Number(x.coins), days: 30 });
  }
  // Sezonluk: a gift linked to a calendar event says which (the panel's Sezonluk page lists it, Hediyeler doesn't).
  const placed = (v) => {
    const season = panelSeasonOf('gift', v.id);
    return season ? { ...v, season } : v;
  };
  return [...custom.map((x) => customView(x, sent)), ...appIds.map((id) => appView(id, rows.get(id), sent))].map(placed).sort((a, b) => byShelf(shelfKey(a), shelfKey(b)));
}
/** Off the shelves (Kapalı) in the caller's transaction (calendar.mjs: taken out of its season). → whether it was on. */
export async function closeGift(c, id, actor) {
  if (GIFTS.has(id)) await appRows(c, [id], actor);
  const on = (await c.query('SELECT enabled, builtin FROM custom_gifts WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
  if (!on || on.enabled === false) return false;
  await c.query("UPDATE custom_gifts SET enabled = false, updated_by = $2, updated_at = now(), rev = nextval('custom_gift_rev') WHERE id = $1", [id, actor]);
  return true;
}
/** A view as byShelf reads a gift (its category in the field a row has it in). */
const shelfKey = (v) => ({ ...v, categoryId: OWN_CATEGORY.test(v.category) ? v.category : null });
const oneGift = async (id) => (await adminGifts([id]))[0];

/** Link downloads running now, and how many may run at once (each can be as big as a source). */
let fetching = 0;
const FETCH_MAX = 2;
/** What a downloaded gift file is, from its first bytes: the type it is stored as, else null. */
export function sniff(b) {
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return 'image/png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length >= 4 && b.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp') return b.toString('latin1', 8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  if (b.length >= 8 && ['moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].includes(b.toString('latin1', 4, 8))) return 'video/quicktime';
  // SVGA 2.x is a zlib stream (a valid header: 0x78, the pair a multiple of 31); 1.x is a zip.
  if (b.length >= 2 && b[0] === 0x78 && ((b[0] << 8) | b[1]) % 31 === 0) return 'application/x-svga';
  if (b.length >= 2 && b.toString('latin1', 0, 2) === 'PK') return 'application/x-svga';
  return null;
}
const WHAT = { 'image/png': 'bir PNG resim', 'image/webp': 'bir WebP resim', 'video/mp4': 'bir MP4 video', 'video/webm': 'bir WebM video', 'video/quicktime': 'bir MOV video', 'application/x-svga': 'bir SVGA' };
const what = (type) => WHAT[type] ?? 'tanınmayan bir dosya (resim ya da video değil)';
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'application/x-svga'];
const VIDEO_END = /\.(mp4|m4v|webm|mov|svga)$/i;
const sizeOf = (length) => (length ? ` (${mb(length)} MB)` : '');
/** The sentence for a link too big for the icon: a video pasted in the icon's field is said to be one. */
const iconTooBig = ({ type, length, url }) =>
  type.startsWith('video/') || type === 'application/x-svga' || VIDEO_END.test(url.pathname)
    ? `Bu bağlantı bir video${sizeOf(length)}: ikonun değil, videonun bağlantı alanına yapıştırın`
    : `İkon en fazla ${mb(LIMITS.iconBytes)} MB olabilir${length ? ` (bu ${mb(length)} MB)` : ''}`;
const videoTooBig = ({ length }) => `Video en fazla ${mb(LIMITS.sourceBytes)} MB olabilir${length ? ` (bu ${mb(length)} MB)` : ''}`;

/** The upload kind a fetched file goes in as, for its slot: the same rules as the panel's file picker. */
async function fetchedKind(slot, type, bytes) {
  if (slot === 'icon') {
    if (type === 'image/png' || type === 'image/webp') return 'gifticon';
    if (VIDEO_TYPES.includes(type)) throw new HttpError(400, 'Bu bağlantı bir video: ikonun değil, videonun bağlantı alanına yapıştırın');
    throw new HttpError(400, `İkon PNG ya da WebP olmalı; bağlantıdaki ${what(type)}`);
  }
  if (type === 'image/png' || type === 'image/webp') throw new HttpError(400, 'Bu bağlantı bir resim: videonun değil, ikonun bağlantı alanına yapıştırın');
  if (type === 'video/mp4') {
    if (bytes > LIMITS.videoBytes) throw new HttpError(400, `Hazır MP4 en fazla ${mb(LIMITS.videoBytes)} MB olabilir (bu ${mb(bytes)} MB): saydam WebM / MOV kaynağı ya da SVGA verin`);
    return 'giftvideo';
  }
  if (type === 'video/webm' || type === 'video/quicktime' || type === 'application/x-svga') {
    const svga = type === 'application/x-svga';
    if (svga && bytes > LIMITS.svgaBytes) throw new HttpError(400, `SVGA en fazla ${mb(LIMITS.svgaBytes)} MB olabilir (bu ${mb(bytes)} MB)`);
    if (!(await (svga ? canSvga() : canConvert()))) throw new HttpError(400, `Bu sunucu ${svga ? 'SVGA' : 'video'} çeviremiyor: hazır yığılmış MP4 verin`);
    return 'giftsource';
  }
  throw new HttpError(400, `Video hazır MP4, saydam WebM / MOV ya da SVGA olmalı; bağlantıdaki ${what(type)}`);
}
const writeLimit = (a) => limit(`gifts-admin:${a.id}`, 60, 'Çok fazla deneme, biraz bekle');

/**
 * What POST /api/admin/gifts/reset can give back to one of the app's gifts; without `fields`, all but its place (an
 * ordered shelf keeps its order). Its place goes back with its shelf when it was moved to another one.
 */
const RESET = ['name', 'emoji', 'price', 'cat', 'enabled', 'sort', 'icon', 'video', 'mark', 'global', 'layer', 'place', 'soon', 'proposal', 'relLevel'];
/**
 * Katman (308): `b.layer` 'front' (over everything, as every gift before; stored as null) or 'back' (over the room's
 * background, under its mics and chat); undefined when the body doesn't say.
 */
function layerOf(b) {
  if (b.layer === undefined) return undefined;
  if (b.layer !== 'front' && b.layer !== 'back') throw new HttpError(400, 'Katman seçimi geçersiz');
  return b.layer === 'back' ? 'back' : null;
}
/**
 * Nerede oynasın (361): `b.place` 'middle' (the middle of the screen, as every gift before; stored as null) or 'seat'
 * (small over each receiver's photo on their mic); undefined when the body doesn't say.
 */
function placeOf(b) {
  if (b.place === undefined) return undefined;
  if (b.place !== 'middle' && b.place !== 'seat') throw new HttpError(400, 'Oynama yeri seçimi geçersiz');
  return b.place === 'seat' ? 'seat' : null;
}
/** Çarpma anı (361): `b.hitMs` when in the video the gift hits, 1–60000 ms; null: the app's own guess. */
function hitOf(b) {
  if (b.hitMs === undefined) return undefined;
  if (b.hitMs === null) return null;
  if (!Number.isInteger(b.hitMs) || b.hitMs < 1 || b.hitMs > 60_000) throw new HttpError(400, 'Çarpma anı geçersiz: en çok 60 saniye');
  return b.hitMs;
}
/** İlişki Hediyesi (155): `b.relLevel` 0 (none) or the Kalp Seviyesi 1–10 it needs; undefined when the body doesn't say. */
function relLevelOf(b) {
  if (b.relLevel === undefined) return undefined;
  if (!Number.isInteger(b.relLevel) || b.relLevel < 0 || b.relLevel > 10) throw new HttpError(400, 'İlişki hediyesi seviyesi 0–10 olmalı');
  return b.relLevel;
}

/**
 * İlişki teklifinde kullanılır (relationships.mjs): `b.proposal` checked for a gift that will be on shelf `cat`;
 * undefined when the body doesn't say. Only a Çift shelf gift may be a proposal's.
 */
function proposalOf(b, cat) {
  if (b.proposal === undefined) return undefined;
  if (typeof b.proposal !== 'boolean') throw new HttpError(400, 'İlişki teklifi seçimi geçersiz');
  if (b.proposal && cat !== 'couple') throw new HttpError(400, 'İlişki teklifinde yalnız Çift kategorisindeki hediyeler kullanılır');
  return b.proposal;
}
const RESET_ALL = RESET.filter((f) => f !== 'sort');

// --- Kategoriler (330; owners, 25 Dec 2026) ---------------------------------------------------------------------------
export const CATEGORY_LIMITS = Object.freeze({ nameMin: 2, nameMax: 20, own: 20, move: 300 });
/** What the app calls its own six (the panel shows it, and a renamed one goes back to it). */
export const CATEGORY_NAMES = Object.freeze({ hot: 'Popüler', couple: 'Çift', family: 'Aile ve Dost', gameplay: 'Muzip', privilege: 'VIP', rank: 'Rütbe' });
/** VIP and Rütbe stand together under the app's Ayrıcalık tab: neither has a name of its own there. */
const NAMELESS = new Set(['privilege', 'rank']);
/** Tab names of the app that aren't categories: a category of the same name would stand beside them. */
const TAB_NAMES = ['Global', 'Şanslı', 'Ayrıcalık', 'Sezonluk', 'Favoriler', 'Çantam'];
const BOND_MOVE = 'Bağ hediyesi Aile ve Dost ya da Çift kategorisinde kalır';
const LOCKED_MOVE = 'VIP ve Rütbe hediyesi kendi kategorisinde kalır; önce kilidini Düzenle’den kaldırın';
const categoryName = (c) => c.name ?? CATEGORY_NAMES[c.id];
const ownCategory = (id) => {
  if (!OWN_CATEGORY.test(id) || !categoryById(id)) throw new HttpError(404, 'Kategori bulunamadı');
  return id;
};
/**
 * Where a save puts the gift `cur` (its cat and categoryId now): undefined when the body doesn't move it, one of the
 * team's categories, or null for its cat's own. `category` names any category; an app's one also sets `b.cat`. A body
 * with a new `cat` alone (an older panel) takes the gift out of the team's category, as a move to that shelf does.
 */
function categoryIn(b, cur) {
  if (b.category === undefined) return b.cat !== undefined && b.cat !== cur.cat ? null : undefined;
  if (typeof b.category !== 'string') throw new HttpError(400, 'Kategori geçersiz');
  if (CATS.includes(b.category)) {
    b.cat = b.category;
    return b.category === categoryOf(cur) ? undefined : null;
  }
  ownCategory(b.category);
  if ((b.cat ?? cur.cat) === 'privilege' || (b.cat ?? cur.cat) === 'rank') throw new HttpError(400, LOCKED_MOVE);
  return b.category === categoryOf(cur) ? undefined : b.category;
}
/** The team's category a save in transaction `c` puts a gift in, held so its delete waits (and then sees the gift). */
async function heldCategory(c, id) {
  if (!id) return null;
  if (!(await c.query('SELECT 1 FROM gift_categories WHERE id = $1 AND deleted_at IS NULL FOR SHARE', [id])).rowCount) throw new HttpError(404, 'Kategori bulunamadı');
  return id;
}
/** The categories as the panel shows them: how many gifts stand in each (`onShelf`: how many of them are on sale). */
function categoriesView() {
  const all = allGifts();
  return snap.cats.map((c) => {
    const inIt = all.filter((g) => categoryOf(g) === c.id && !panelSeasonOf('gift', g.id));
    return {
      id: c.id,
      builtin: c.builtin,
      name: categoryName(c),
      ...(c.builtin ? { original: CATEGORY_NAMES[c.id] } : {}),
      // Its name shows nowhere in the app (Ayrıcalık), so it doesn't change.
      ...(NAMELESS.has(c.id) ? { nameless: true } : {}),
      visible: c.visible,
      gifts: inIt.length,
      onShelf: inIt.filter((g) => g.enabled).length,
    };
  });
}
function categoryNameOf(v, self) {
  const name = text(v, CATEGORY_LIMITS.nameMin, CATEGORY_LIMITS.nameMax, 'Kategori adı').replace(/\s+/g, ' ');
  const n = lower(name);
  const taken = snap.cats.some((c) => c.id !== self && (lower(categoryName(c)) === n || (c.builtin && lower(CATEGORY_NAMES[c.id]) === n)));
  if (taken) throw new HttpError(409, 'Bu adda bir kategori zaten var');
  if (TAB_NAMES.some((t) => lower(t) === n)) throw new HttpError(409, `${name} uygulamadaki başka bir sekmenin adı; başka bir ad yazın`);
  return name;
}
const categoryIdOf = (v) => {
  if (typeof v === 'string' && categoryById(v)) return v;
  throw new HttpError(404, 'Kategori bulunamadı');
};
const catAudit = (r) => r && { name: r.name, sort: Number(r.sort), visible: r.visible, deleted: !!r.deleted_at };
const savingCategory = async (fn) => {
  try {
    return await fn();
  } catch (e) {
    if (e?.code === '23505' && e.constraint === 'gift_categories_name') throw new HttpError(409, 'Bu adda bir kategori zaten var');
    throw e;
  }
};
/** Why the gift can't go to `to` in a move of many (the editor asks for the level a VIP or Rütbe gift needs); null: it can. */
function staysPut(g, to) {
  if (panelSeasonOf('gift', g.id)) return 'Sezonluk hediye';
  if (BOND_GIFTS.has(g.id)) return to === 'family' || to === 'couple' ? null : 'bağ hediyesi: Aile ve Dost ya da Çift’te kalır';
  if (g.cat === 'privilege' || g.cat === 'rank') return `${CATEGORY_NAMES[g.cat]} kilitli: Düzenle’den taşınır`;
  if (g.proposal && CATS.includes(to) && to !== 'couple') return 'İlişki teklifinde kullanılıyor: Çift’te kalır';
  return null;
}

/**
 * POST /api/admin/gifts/update for one of the app's own gifts: the same fields and checks as an admin's gift. A value
 * equal to the app's is kept as null (so a later app change to it shows), icon: null gives it the app's picture back,
 * video: null stops its video (its own clip too), a new video replaces its own clip (a source: the clip in effect
 * plays until it is converted). An older app goes on showing the app's name, picture and price (checkShownPrice).
 */
async function updateApp(req, a, id, b) {
  const base = GIFTS.get(id);
  const cur = builtinGift(id);
  const next = {};
  const stand = categoryIn(b, cur);
  // An icon made smaller on save (checkIcon): the upload it replaced goes once the gift is saved.
  let iconUpload = null;
  if (b.name !== undefined) {
    const name = nameOf(b.name);
    nameFree(name, id);
    next.name = name === base.name ? null : name;
  }
  if (b.price !== undefined) {
    const price = priceOf(b.price, id);
    next.price = price === base.price ? null : price;
  }
  let cat = cur.cat;
  if (b.cat !== undefined) {
    cat = catOf(b.cat);
    // The Rütbe shelf is for the admins' own gifts: an older app shows the app's gifts by their compiled shelf.
    if (cat === 'rank') throw new HttpError(400, 'Uygulamanın kendi hediyeleri Rütbe kategorisine konmaz; Rütbe hediyesini yeni hediye olarak ekle');
    next.cat = cat === base.cat ? null : cat;
  }
  if (b.minRank !== undefined && b.minRank !== 0) throw new HttpError(400, 'Uygulamanın kendi hediyelerinde rütbe sınırı olmaz');
  if (b.minSvip !== undefined || b.cat !== undefined) {
    const was = cur.cat === 'privilege' ? cur.minSvip : base.cat === 'privilege' ? base.minSvip : 1;
    const svip = svipOf(b.minSvip ?? (cat === 'privilege' ? was : 0), cat);
    next.minSvip = svip === base.minSvip ? null : svip;
  }
  if (b.emoji !== undefined) {
    const emoji = b.emoji === null || b.emoji === '' ? base.emoji : emojiOf(b.emoji);
    next.emoji = emoji === base.emoji ? null : emoji;
  }
  if (b.enabled !== undefined) {
    if (typeof b.enabled !== 'boolean') throw new HttpError(400, 'Açık/kapalı geçersiz');
    next.enabled = b.enabled === !GIFTS_PAUSED.has(id) ? null : b.enabled;
  }
  // Yakında: on the shelf greyed, not sent (giftSoon); the app's own value again is kept as "as in the app".
  if (b.soon !== undefined) {
    if (typeof b.soon !== 'boolean') throw new HttpError(400, 'Yakında seçimi geçersiz');
    next.soon = b.soon === GIFTS_SOON.has(id) ? null : b.soon;
  }
  // İlişki teklifinde kullanılır: the app's own value again (only bag-cift's is on) is kept as "as in the app".
  const proposal = proposalOf(b, cat);
  if (proposal !== undefined) next.proposal = proposal === (id === DEFAULT_PROPOSAL_GIFT) ? null : proposal;
  // İlişki Hediyesi: 0 is the app's own (none), kept as "as in the app".
  const relLevel = relLevelOf(b);
  if (relLevel !== undefined) next.relLevel = relLevel === 0 ? null : relLevel;
  // Profil izleri: the app's own rule again is kept as "as in the app" (null columns).
  const mark = markCols(b.mark);
  if (mark !== undefined) next.mark = JSON.stringify(storedMark(mark) ?? null) === JSON.stringify(appMarkOf(id, undefined)) ? { mark_role: null, mark_kind: null, mark_hours: null, mark_minutes: null } : mark;
  // Global hediye (global-gifts.mjs): checked with the price it will have.
  const global = globalSave(b, { id, price: next.price === undefined ? cur.price : (next.price ?? base.price), was: cur.global });
  if (global !== undefined) next.global = global;
  const layer = layerOf(b);
  if (layer !== undefined) next.layer = layer;
  const place = placeOf(b);
  if (place !== undefined) next.place = place;
  const hitMs = hitOf(b);
  if (hitMs !== undefined) next.hitMs = hitMs;
  // The app's picture as the panel shows it, or null: back to it. Another address: a new icon.
  if (b.icon !== undefined) {
    if (b.icon === null || b.icon === artUrl('gifts', id)) {
      if (cur.icon) next.icon = null;
    } else if (b.icon !== cur.icon) {
      if (typeof b.icon !== 'string' || !b.icon) throw new HttpError(400, 'İkonu önce yükle');
      ({ url: next.icon, upload: iconUpload } = await checkIcon(b.icon));
    }
  }
  const video = await videoOf(b.video);
  const iconLink = linkField(b.iconLink);
  const videoLink = linkField(b.videoLink);
  if (next.icon !== undefined) next.iconLink = next.icon === null ? null : (iconLink ?? null);
  else if (iconLink !== undefined && cur.icon) next.iconLink = iconLink;
  if (video !== undefined) next.videoLink = video === null ? null : (videoLink ?? null);
  else if (videoLink !== undefined && cur.video) next.videoLink = videoLink;
  if (!Object.keys(next).length && video === undefined && stand === undefined) throw new HttpError(400, 'Değişiklik yok');
  const drop = [];
  await saving(() =>
    tx(async (c) => {
      await appRows(c, [id], a.id);
      const r = (await c.query('SELECT * FROM custom_gifts WHERE id = $1 AND builtin FOR UPDATE', [id])).rows[0];
      if (!r) throw new HttpError(404, 'Hediye bulunamadı');
      const vals = [id];
      const sets = [];
      const set = (col, v) => {
        vals.push(v);
        sets.push(`${col} = $${vals.length}`);
      };
      if (next.name !== undefined) set('name', next.name);
      if (next.price !== undefined) set('price', next.price);
      if (next.emoji !== undefined) set('emoji', next.emoji);
      if (next.enabled !== undefined) set('enabled', next.enabled);
      if (next.minSvip !== undefined) set('min_svip', next.minSvip);
      if (next.mark !== undefined) for (const [col, v] of Object.entries(next.mark)) set(col, v);
      if (next.global !== undefined) set('global', next.global);
      if (next.layer !== undefined) set('fx_layer', next.layer);
      if (next.place !== undefined) set('fx_place', next.place);
      if (next.hitMs !== undefined) set('fx_hit_ms', next.hitMs);
      if (next.soon !== undefined) set('soon', next.soon);
      if (next.proposal !== undefined) set('proposal', next.proposal);
      if (next.relLevel !== undefined) set('rel_level', next.relLevel);
      if (next.cat !== undefined) set('cat', next.cat);
      // Moved to another category: first there, as an admin's gift is.
      if (stand !== undefined) {
        set('category_id', await heldCategory(c, stand));
        const to = stand ?? cat;
        if (to !== categoryOf(cur)) set('sort', await firstSort(c, to));
      }
      if (next.icon !== undefined) {
        set('icon_url', next.icon);
        drop.push(r.icon_url);
      }
      if (next.iconLink !== undefined) set('icon_link', next.iconLink);
      if (next.videoLink !== undefined) set('video_link', next.videoLink);
      if (video === null || video?.kind === 'stacked') {
        set('video_url', video?.url ?? null);
        set('video_bytes', video?.bytes ?? null);
        set('video_ms', video?.ms ?? null);
        set('video_v', video?.v ?? null);
        set('video_off', video === null);
        sets.push('job_status = NULL', 'job_source = NULL', 'job_error = NULL', 'job_tries = 0', 'job_preview = NULL');
        drop.push(r.video_url, r.job_source, r.job_preview);
      } else if (video?.kind === 'source') {
        set('job_source', video.url);
        set('job_fill', video.fill);
        set('job_opaque', video.opaque);
        sets.push('video_off = false', "job_status = 'processing'", 'job_error = NULL', 'job_tries = 0', 'job_at = now()', 'job_preview = NULL');
        drop.push(r.job_source, r.job_preview);
      }
      set('updated_by', a.id);
      sets.push('updated_at = now()', "rev = nextval('custom_gift_rev')");
      const after = await c.query(`UPDATE custom_gifts SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals);
      await checkMarkPrices(c, after.rows[0]);
      await audited(c, a.id, 'gift.update', { gift: id, before: auditOf(r), after: auditOf(after.rows[0]), ...panelDetail(a) }, clientIp(req));
    }),
  );
  removeFiles([...drop, iconUpload].filter(Boolean));
  await refreshCustomGifts();
  if (video?.kind === 'source') kickJobs();
  return { gift: await oneGift(id) };
}

/**
 * Kategoriler (330): the gift sheet's categories. A new one, a name, on or off in the app, the order, taking one of the
 * team's away (its gifts go back to their cat's), and moving gifts, one or many. Each answers the gifts and the
 * categories as they are after it.
 */
const categoriesNow = async () => ({ gifts: await adminGifts(null, { app: true }), categories: categoriesView() });
const categoryRoutes = {
  /** A new category, last before the app's VIP and Rütbe; in sight unless visible is false. It shows once a gift is in it. */
  async 'POST /api/admin/gifts/categories'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 2048);
    const name = categoryNameOf(b.name, null);
    if (b.visible !== undefined && typeof b.visible !== 'boolean') throw new HttpError(400, 'Uygulamada görünsün seçimi geçersiz');
    const id = await savingCategory(() =>
      tx(async (c) => {
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['gift_categories']);
        const rows = (await c.query('SELECT id, sort FROM gift_categories WHERE deleted_at IS NULL ORDER BY sort, id')).rows;
        if (rows.filter((x) => OWN_CATEGORY.test(x.id)).length >= CATEGORY_LIMITS.own) throw new HttpError(400, `En fazla ${CATEGORY_LIMITS.own} kategori eklenebilir`);
        const id = `k${(await c.query("SELECT nextval('gift_category_ids') AS n")).rows[0].n}`;
        // Before Ayrıcalık (VIP and Rütbe) when they stand last, as the app had them; else at the end.
        const order = rows.map((x) => x.id);
        const tail = order.slice(-2).every((x) => NAMELESS.has(x)) ? 2 : 0;
        order.splice(order.length - tail, 0, id);
        const r = await c.query('INSERT INTO gift_categories (id, name, sort, visible, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $5) RETURNING *', [id, name, order.indexOf(id), b.visible !== false, a.id]);
        await placeCategories(c, order, a.id);
        await audited(c, a.id, 'gift.category_create', { category: id, before: null, after: catAudit(r.rows[0]), ...panelDetail(a) }, clientIp(req));
        return id;
      }),
    );
    await refreshCustomGifts();
    return { id, ...(await categoriesNow()) };
  },

  /** `name` (null or the app's own on one of the app's: back to it) and `visible` (off: no phone shows its gifts). */
  async 'POST /api/admin/gifts/categories/update'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 2048);
    const id = categoryIdOf(b.id);
    const cur = categoryById(id);
    const cols = {};
    if (b.name !== undefined) {
      if (NAMELESS.has(id)) throw new HttpError(400, 'VIP ve Rütbe uygulamada Ayrıcalık sekmesinde birlikte durur; adları değişmez');
      const back = cur.builtin && (b.name === null || b.name === '' || (typeof b.name === 'string' && b.name.trim() === CATEGORY_NAMES[id]));
      cols.name = back ? null : categoryNameOf(b.name, id);
    }
    if (b.visible !== undefined) {
      if (typeof b.visible !== 'boolean') throw new HttpError(400, 'Uygulamada görünsün seçimi geçersiz');
      if (id === 'hot' && !b.visible) throw new HttpError(400, 'Hediye sayfası Popüler ile açılır; Popüler gizlenmez');
      cols.visible = b.visible;
    }
    if (!Object.keys(cols).length) throw new HttpError(400, 'Değişiklik yok');
    await savingCategory(() =>
      tx(async (c) => {
        const before = (await c.query('SELECT * FROM gift_categories WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
        if (!before) throw new HttpError(404, 'Kategori bulunamadı');
        const after = (
          await c.query("UPDATE gift_categories SET name = $2, visible = $3, updated_by = $4, updated_at = now(), rev = nextval('custom_gift_rev') WHERE id = $1 RETURNING *", [
            id,
            cols.name === undefined ? before.name : cols.name,
            cols.visible ?? before.visible,
            a.id,
          ])
        ).rows[0];
        await audited(c, a.id, 'gift.category_update', { category: id, before: catAudit(before), after: catAudit(after), ...panelDetail(a) }, clientIp(req));
      }),
    );
    await refreshCustomGifts();
    return categoriesNow();
  },

  /** The categories' order: every one of them, once. */
  async 'POST /api/admin/gifts/categories/order'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 4096);
    const ids = Array.isArray(b.ids) ? b.ids : [];
    await tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['gift_categories']);
      const before = (await c.query('SELECT id FROM gift_categories WHERE deleted_at IS NULL ORDER BY sort, id')).rows.map((x) => x.id);
      if (new Set(ids).size !== ids.length || ids.length !== before.length || !before.every((id) => ids.includes(id))) throw new HttpError(409, 'Kategoriler bu arada değişti; sayfayı yenileyip yeniden sıralayın');
      await placeCategories(c, ids, a.id);
      await audited(c, a.id, 'gift.category_order', { before, after: ids, ...panelDetail(a) }, clientIp(req));
    });
    await refreshCustomGifts();
    return categoriesNow();
  },

  /** One of the team's: its gifts go back to their cat's category; nothing else about them changes. */
  async 'POST /api/admin/gifts/categories/delete'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 1024);
    const id = categoryIdOf(b.id);
    if (!OWN_CATEGORY.test(id)) throw new HttpError(400, 'Uygulamanın kendi kategorisi silinmez; görünmesin isterseniz gizleyin');
    const moved = await tx(async (c) => {
      const before = (await c.query('SELECT * FROM gift_categories WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
      if (!before) throw new HttpError(404, 'Kategori bulunamadı');
      const g = await c.query("UPDATE custom_gifts SET category_id = NULL, updated_by = $2, updated_at = now(), rev = nextval('custom_gift_rev') WHERE category_id = $1 RETURNING id, deleted_at", [id, a.id]);
      const gifts = g.rows.filter((x) => !x.deleted_at).map((x) => x.id);
      await c.query("UPDATE gift_categories SET deleted_at = now(), updated_by = $2, updated_at = now(), rev = nextval('custom_gift_rev') WHERE id = $1", [id, a.id]);
      await audited(c, a.id, 'gift.category_delete', { category: id, before: catAudit(before), after: null, gifts, ...panelDetail(a) }, clientIp(req));
      return gifts.length;
    });
    await refreshCustomGifts();
    return { deleted: true, moved, ...(await categoriesNow()) };
  },

  /**
   * Gifts (one or many) to a category, first there in the order they stood. What can't go stays, each with why
   * (`stayed`); a gift already there counts as neither.
   */
  async 'POST /api/admin/gifts/move'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 16_384);
    if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > CATEGORY_LIMITS.move) throw new HttpError(400, 'Taşınacak hediyeleri seçin');
    const asked = new Set(b.ids.map((v) => idOf(v, { app: true })));
    const to = categoryIdOf(b.category);
    if (NAMELESS.has(to)) throw new HttpError(400, `${CATEGORY_NAMES[to]} kategorisi seviye ister: hediyeyi Düzenle’den taşıyın`);
    const own = OWN_CATEGORY.test(to);
    const picked = allGifts().filter((g) => asked.has(g.id));
    if (picked.length !== asked.size) throw new HttpError(404, 'Hediye bulunamadı');
    const stayed = [];
    const moving = [];
    for (const g of picked) {
      const why = staysPut(g, to);
      if (why) stayed.push({ id: g.id, name: g.name, why });
      else if (categoryOf(g) !== to) moving.push(g);
    }
    if (moving.length) {
      await tx(async (c) => {
        await heldCategory(c, own ? to : null);
        const app = moving.filter((g) => g.builtin).map((g) => g.id);
        if (app.length) await appRows(c, app, a.id);
        const first = await firstSort(c, to);
        for (const [i, g] of moving.entries()) {
          // On one of the app's categories the gift takes its rules' home too; an app's gift back on its own: as in the app.
          const cat = own ? undefined : g.builtin && GIFTS.get(g.id).cat === to ? null : to;
          const r = await c.query(
            `UPDATE custom_gifts SET category_id = $2, sort = $3, updated_by = $4, updated_at = now(), rev = nextval('custom_gift_rev')${cat === undefined ? '' : ', cat = $5'}
              WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
            [g.id, own ? to : null, first - moving.length + 1 + i, a.id, ...(cat === undefined ? [] : [cat])],
          );
          if (!r.rowCount) throw new HttpError(404, 'Hediye bulunamadı');
        }
        await audited(c, a.id, 'gift.move', { to, from: Object.fromEntries(moving.map((g) => [g.id, categoryOf(g)])), ...panelDetail(a) }, clientIp(req));
      });
      await refreshCustomGifts();
    }
    return { moved: moving.length, stayed, ...(await categoriesNow()) };
  },
};
/** Each category's place is its index in `ids`. */
const placeCategories = (c, ids, actor) =>
  c.query(
    `UPDATE gift_categories g SET sort = x.n - 1, rev = nextval('custom_gift_rev'), updated_by = $2, updated_at = now()
       FROM unnest($1::text[]) WITH ORDINALITY AS x(id, n) WHERE g.id = x.id AND g.sort IS DISTINCT FROM x.n - 1`,
    [ids, actor],
  );

export const customGiftRoutes = {
  ...categoryRoutes,

  /** ?builtin=1: the app's own gifts too, each with its values in the app (`original`) and what was changed. */
  async 'GET /api/admin/gifts'(req, url) {
    await admin(req);
    const app = url?.searchParams.get('builtin') === '1';
    return {
      gifts: await adminGifts(null, { app }),
      // The gift sheet's categories (330), in their order.
      categories: categoriesView(),
      limits: LIMITS,
      convert: await canConvert(),
      svga: await canSvga(),
      storage: storageOn(),
      globalMinPrice: globalMinPrice(),
      // The Rütbe shelf's tiers by the names Seviye ayarları give them.
      rankTiers: [1, 2, 3, 4, 5].map((level) => ({ level, name: nobleTierOf(level)?.name ?? `Rütbe ${level}` })),
    };
  },

  /** A new gift, first on its shelf; on the shelves at once unless enabled is false. */
  async 'POST /api/admin/gifts'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 8192);
    const name = nameOf(b.name);
    const price = priceOf(b.price);
    // In one of the team's categories: on Popüler's rules unless `cat` says another's (an older app shows it there).
    const stand = b.category === undefined ? null : OWN_CATEGORY.test(b.category) ? ownCategory(b.category) : null;
    const cat = catOf(b.cat ?? (stand ? 'hot' : b.category));
    if (stand && (cat === 'privilege' || cat === 'rank')) throw new HttpError(400, LOCKED_MOVE);
    const minSvip = svipOf(b.minSvip, cat);
    const minRank = rankOf(b.minRank, cat);
    const emoji = emojiOf(b.emoji);
    if (b.enabled !== undefined && typeof b.enabled !== 'boolean') throw new HttpError(400, 'Açık/kapalı geçersiz');
    const mark = markCols(b.mark ?? null);
    const global = globalSave(b, { price }) ?? null;
    const layer = layerOf(b) ?? null;
    const place = placeOf(b) ?? null;
    const hitMs = hitOf(b) ?? null;
    const proposal = proposalOf(b, cat) ?? null;
    const relLevel = relLevelOf(b) ?? 0;
    // Made for a season (`season`: { id, year? }, Sezonluk › Ürün ekle): linked in the same transaction, closed unless said.
    const season = b.season ?? null;
    nameFree(name, null);
    if (typeof b.icon !== 'string' || !b.icon) throw new HttpError(400, 'İkonu önce yükle');
    const icon = await checkIcon(b.icon);
    const video = await videoOf(b.video ?? null);
    const stacked = video?.kind === 'stacked' ? video : null;
    const iconLink = linkField(b.iconLink) ?? null;
    const videoLink = video ? (linkField(b.videoLink) ?? null) : null;
    const id = await saving(() =>
      tx(async (c) => {
        const id = `a${(await c.query("SELECT nextval('custom_gift_ids') AS n")).rows[0].n}`;
        const categoryId = await heldCategory(c, stand);
        const first = await firstSort(c, categoryId ?? cat);
        const r = await c.query(
          `INSERT INTO custom_gifts (id, name, emoji, price, cat, min_svip, sort, enabled, icon_url, video_url, video_bytes, video_ms, video_v, job_status, job_source, job_fill,
                                     created_by, updated_by, icon_link, video_link, job_opaque, mark_role, mark_kind, mark_hours, mark_minutes, global, min_rank, proposal, rel_level, fx_layer, category_id, fx_place, fx_hit_ms)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32) RETURNING *`,
          [id, name, emoji, price, cat, minSvip, first, season ? b.enabled === true : b.enabled !== false, icon.url, stacked?.url ?? null, stacked?.bytes ?? null, stacked?.ms ?? null, stacked?.v ?? null,
            video?.kind === 'source' ? 'processing' : null, video?.kind === 'source' ? video.url : null, video?.kind === 'source' ? video.fill : null, a.id, iconLink, videoLink,
            video?.kind === 'source' && video.opaque, mark.mark_role === 'none' ? null : mark.mark_role, mark.mark_kind, mark.mark_hours, mark.mark_minutes, global, minRank, proposal, relLevel, layer, categoryId, place, hitMs],
        );
        await checkMarkPrices(c, r.rows[0]);
        await audited(c, a.id, 'gift.create', { gift: id, before: null, after: auditOf(r.rows[0]), ...panelDetail(a) }, clientIp(req));
        if (season) await linkNew(c, req, a, season, 'gift', id);
        return id;
      }),
    );
    if (icon.upload) removeFiles([icon.upload]);
    // The season first: this process never lists the new gift outside it.
    if (season) await refreshCalendar();
    await refreshCustomGifts();
    if (video?.kind === 'source') kickJobs();
    return { gift: await oneGift(id) };
  },

  /**
   * Changes what the body names; a new icon or video replaces the old file, which is then deleted. One of the app's
   * own gifts too (updateApp).
   */
  async 'POST /api/admin/gifts/update'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 8192);
    const id = idOf(b.id, { app: true });
    // A bond gift stays on its shelf. Its price may change: bonds.mjs charges it (an older app, which shows the app's
    // price, is asked to update while it differs); a pending request keeps the coins it holds.
    if (BOND_GIFTS.has(id) && [b.cat, b.category].some((v) => v !== undefined && v !== 'family' && v !== 'couple')) throw new HttpError(400, BOND_MOVE);
    // Yakında: an admin's gift too (owners, 4 Dec 2026): greyed on its shelf for a newer app, left out for an older one,
    // and not sent (giftOf) until it is taken off Yakında.
    if (b.soon !== undefined && typeof b.soon !== 'boolean') throw new HttpError(400, 'Yakında seçimi geçersiz');
    if (GIFTS.has(id)) return updateApp(req, a, id, b);
    const cur = snap.rows.get(id);
    if (!cur || cur.deleted) throw new HttpError(404, 'Hediye bulunamadı');
    const next = {};
    const stand = categoryIn(b, cur);
    if (b.name !== undefined) {
      next.name = nameOf(b.name);
      nameFree(next.name, id);
    }
    if (b.price !== undefined) next.price = priceOf(b.price, id);
    if (b.cat !== undefined) next.cat = catOf(b.cat);
    const cat = next.cat ?? cur.cat;
    if (b.minSvip !== undefined || b.cat !== undefined) next.minSvip = svipOf(b.minSvip ?? (cat === 'privilege' ? cur.minSvip || 1 : 0), cat);
    if (b.minRank !== undefined || b.cat !== undefined) next.minRank = rankOf(b.minRank ?? (cat === 'rank' ? cur.minRank || 1 : 0), cat);
    if (b.emoji !== undefined) next.emoji = emojiOf(b.emoji);
    if (b.enabled !== undefined) {
      if (typeof b.enabled !== 'boolean') throw new HttpError(400, 'Açık/kapalı geçersiz');
      next.enabled = b.enabled;
    }
    if (b.soon !== undefined) next.soon = b.soon;
    const mark = markCols(b.mark);
    if (mark !== undefined) next.mark = { ...mark, mark_role: mark.mark_role === 'none' ? null : mark.mark_role };
    const global = globalSave(b, { id, price: next.price ?? cur.price, was: cur.global });
    if (global !== undefined) next.global = global;
    const layer = layerOf(b);
    if (layer !== undefined) next.layer = layer;
    const place = placeOf(b);
    if (place !== undefined) next.place = place;
    const hitMs = hitOf(b);
    if (hitMs !== undefined) next.hitMs = hitMs;
    const proposal = proposalOf(b, cat);
    if (proposal !== undefined) next.proposal = proposal;
    const relLevel = relLevelOf(b);
    if (relLevel !== undefined) next.relLevel = relLevel;
    let iconUpload = null;
    if (b.icon !== undefined && b.icon !== cur.icon) {
      if (typeof b.icon !== 'string' || !b.icon) throw new HttpError(400, 'İkonu önce yükle');
      ({ url: next.icon, upload: iconUpload } = await checkIcon(b.icon));
    }
    const video = await videoOf(b.video);
    // A new icon or video takes the link it came with (none: it was uploaded); a link may also change alone.
    const iconLink = linkField(b.iconLink);
    const videoLink = linkField(b.videoLink);
    if (next.icon !== undefined) next.iconLink = iconLink ?? null;
    else if (iconLink !== undefined) next.iconLink = iconLink;
    if (video !== undefined) next.videoLink = video === null ? null : (videoLink ?? null);
    else if (videoLink !== undefined) next.videoLink = videoLink;
    if (!Object.keys(next).length && video === undefined && stand === undefined) throw new HttpError(400, 'Değişiklik yok');
    const drop = [];
    await saving(() =>
      tx(async (c) => {
        const r = (await c.query('SELECT * FROM custom_gifts WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
        if (!r) throw new HttpError(404, 'Hediye bulunamadı');
        const vals = [id];
        const sets = [];
        const set = (col, v) => {
          vals.push(v);
          sets.push(`${col} = $${vals.length}`);
        };
        if (next.name !== undefined) set('name', next.name);
        if (next.price !== undefined) set('price', next.price);
        if (next.minSvip !== undefined) set('min_svip', next.minSvip);
        if (next.minRank !== undefined) set('min_rank', next.minRank);
        if (next.emoji !== undefined) set('emoji', next.emoji);
        if (next.enabled !== undefined) set('enabled', next.enabled);
        if (next.mark !== undefined) for (const [col, v] of Object.entries(next.mark)) set(col, v);
        if (next.global !== undefined) set('global', next.global);
        if (next.layer !== undefined) set('fx_layer', next.layer);
        if (next.place !== undefined) set('fx_place', next.place);
        if (next.hitMs !== undefined) set('fx_hit_ms', next.hitMs);
        if (next.soon !== undefined) set('soon', next.soon);
        if (next.proposal !== undefined) set('proposal', next.proposal);
        if (next.relLevel !== undefined) set('rel_level', next.relLevel);
        if (next.cat !== undefined && next.cat !== r.cat) set('cat', next.cat);
        // A gift moved to another category goes first there.
        if (stand !== undefined) {
          set('category_id', await heldCategory(c, stand));
          const to = stand ?? cat;
          if (to !== categoryOf(cur)) set('sort', await firstSort(c, to));
        }
        if (next.icon !== undefined) {
          set('icon_url', next.icon);
          drop.push(r.icon_url);
        }
        if (next.iconLink !== undefined) set('icon_link', next.iconLink);
        if (next.videoLink !== undefined) set('video_link', next.videoLink);
        if (video === null || video?.kind === 'stacked') {
          set('video_url', video?.url ?? null);
          set('video_bytes', video?.bytes ?? null);
          set('video_ms', video?.ms ?? null);
          set('video_v', video?.v ?? null);
          sets.push('job_status = NULL', 'job_source = NULL', 'job_error = NULL', 'job_tries = 0', 'job_preview = NULL');
          drop.push(r.video_url, r.job_source, r.job_preview);
        } else if (video?.kind === 'source') {
          set('job_source', video.url);
          set('job_fill', video.fill);
          set('job_opaque', video.opaque);
          sets.push("job_status = 'processing'", 'job_error = NULL', 'job_tries = 0', 'job_at = now()', 'job_preview = NULL');
          drop.push(r.job_source, r.job_preview);
        }
        set('updated_by', a.id);
        sets.push('updated_at = now()', "rev = nextval('custom_gift_rev')");
        const after = await c.query(`UPDATE custom_gifts SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals);
        await checkMarkPrices(c, after.rows[0]);
        await audited(c, a.id, 'gift.update', { gift: id, before: auditOf(r), after: auditOf(after.rows[0]), ...panelDetail(a) }, clientIp(req));
      }),
    );
    // A file the gift still holds (the same one sent again) is kept by media.mjs; an icon made smaller replaced its upload.
    removeFiles([...drop, iconUpload].filter(Boolean));
    await refreshCustomGifts();
    if (video?.kind === 'source') kickJobs();
    return { gift: await oneGift(id) };
  },

  /**
   * A gift's file from a link the admin pasted ("ya da bağlantı yapıştır"): downloaded once here (link-fetch.mjs:
   * public addresses only, the slot's size limit, a time limit), what it is read from its first bytes, and put in
   * the storage as if it had been uploaded; the save then checks and converts it like any upload, and phones get it
   * from this server, never from the link. slot 'icon': a PNG or WebP; 'video': a ready MP4, a WebM or MOV source
   * or an SVGA. Each try (a refusal too) is an audit_events row with the link.
   */
  async 'POST /api/admin/gifts/fetch'(req) {
    const a = await admin(req);
    limit(`gift-fetch:${a.id}`, 10, 'Çok fazla bağlantı denemesi, biraz bekle');
    const b = await readJson(req, 4096);
    const pasted = typeof b.url === 'string' ? b.url.trim().slice(0, 2000) : null;
    const slot = b.slot === 'icon' || b.slot === 'video' ? b.slot : null;
    const note = (detail) => audited(db, a.id, 'gift.fetch', { slot, link: pasted, ...detail, ...panelDetail(a) }, clientIp(req)).catch(() => {});
    let counted = false;
    try {
      if (!slot) throw new HttpError(400, 'Bağlantı ikon ya da video için olmalı');
      const link = linkOf(b.url);
      if (!storageOn()) throw new HttpError(503, 'Dosya deposu ayarlı değil: bağlantıdan da yüklenemez');
      if (fetching >= FETCH_MAX) throw new HttpError(429, 'Şu an başka bağlantılar indiriliyor, biraz sonra tekrar dene');
      fetching++;
      counted = true;
      const out = await temp(async (dir) => {
        const file = path.join(dir, 'file');
        const got = await download(link, file, slot === 'icon' ? { max: LIMITS.iconBytes, ms: 60_000, tooBig: iconTooBig } : { max: LIMITS.sourceBytes, ms: 600_000, tooBig: videoTooBig });
        const type = sniff(got.head);
        const kind = await fetchedKind(slot, type, got.bytes);
        return { url: await storeFile(kind, a.id, file, type), kind, type, bytes: got.bytes, at: got.url };
      });
      await note({ kind: out.kind, type: out.type, bytes: out.bytes, file: keyOf(out.url), ...(out.at !== link ? { redirectedTo: out.at.slice(0, 2000) } : {}) });
      return {
        url: out.url,
        link,
        kind: out.kind,
        type: out.type,
        bytes: out.bytes,
        video: out.kind === 'giftvideo' ? 'stacked' : out.kind === 'giftsource' ? 'source' : null,
        svga: out.type === 'application/x-svga',
      };
    } catch (e) {
      await note({ refused: String(e?.message ?? e).slice(0, 300) });
      throw e;
    } finally {
      if (counted) fetching--;
    }
  },

  /**
   * Açılış videosu: plays once over the whole screen, then the gift's own video over its receivers (place 'seat'; kept but
   * not played while the gift plays in the middle). Checked and converted as a gift's video; null takes it off.
   */
  async 'POST /api/admin/gifts/opening'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 4096);
    const id = idOf(b.id, { app: true });
    const video = await videoOf(b.video);
    if (video === undefined) throw new HttpError(400, 'Açılış videosu yok');
    const link = linkField(b.videoLink) ?? null;
    const drop = [];
    await tx(async (c) => {
      // An app's own gift has a row only once it was changed.
      const g = (await c.query('SELECT 1 FROM custom_gifts WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rowCount;
      if (!g && !GIFTS.has(id)) throw new HttpError(404, 'Hediye bulunamadı');
      await c.query('INSERT INTO gift_openings (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [id]);
      const r = (await c.query('SELECT * FROM gift_openings WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (video?.kind === 'source') {
        // The video in use plays on until the new one is ready.
        await c.query(
          `UPDATE gift_openings SET job_source = $2, job_fill = $3, job_opaque = $4, video_link = $5, job_status = 'processing', job_error = NULL, job_tries = 0,
                  job_at = now(), job_preview = NULL, updated_at = now(), rev = nextval('custom_gift_rev') WHERE id = $1`,
          [id, video.url, video.fill, video.opaque, link],
        );
        drop.push(r.job_source, r.job_preview);
      } else {
        drop.push(...(await dropOpening(c, id)));
        if (video) await c.query('UPDATE gift_openings SET video_url = $2, video_bytes = $3, video_ms = $4, video_v = $5, video_link = $6 WHERE id = $1', [id, video.url, video.bytes, video.ms, video.v, link]);
      }
      await audited(c, a.id, 'gift.opening', { gift: id, before: r.video_url ?? null, after: video?.url ?? null, ...(video ? { kind: video.kind } : {}), ...(link ? { link } : {}), ...panelDetail(a) }, clientIp(req));
    });
    removeFiles(drop.filter((u) => u && u !== video?.url));
    await refreshCustomGifts();
    if (video?.kind === 'source') kickJobs();
    return { gift: await oneGift(id) };
  },

  /**
   * An app's own gift back to the app's values: `fields` of RESET (cat with its VIP level, and its place when it was
   * on another shelf), or all of them but its place. Its replaced files go. Nothing to do for one never changed.
   */
  async 'POST /api/admin/gifts/reset'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 2048);
    if (typeof b.id === 'string' && ID.test(b.id)) throw new HttpError(400, 'Yalnız uygulamanın kendi hediyeleri orijinaline döner');
    const id = idOf(b.id, { app: true });
    let fields = RESET_ALL;
    if (b.fields !== undefined) {
      if (!Array.isArray(b.fields) || !b.fields.length || !b.fields.every((f) => RESET.includes(f))) throw new HttpError(400, `Geri alınabilenler: ${RESET.join(', ')}`);
      fields = [...new Set(b.fields)];
    }
    // The app's name may have been given to another gift meanwhile.
    if (fields.includes('name')) nameFree(GIFTS.get(id).name, id);
    const drop = [];
    await saving(() =>
      tx(async (c) => {
        const r = (await c.query('SELECT * FROM custom_gifts WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (fields.includes('place')) drop.push(...(await dropOpening(c, id)));
        if (!r) return;
        const sets = [];
        if (fields.includes('name')) sets.push('name = NULL');
        if (fields.includes('emoji')) sets.push('emoji = NULL');
        if (fields.includes('price')) sets.push('price = NULL');
        if (fields.includes('cat')) sets.push('cat = NULL', 'min_svip = NULL', 'category_id = NULL');
        if (fields.includes('enabled')) sets.push('enabled = NULL');
        if (fields.includes('mark')) sets.push('mark_role = NULL', 'mark_kind = NULL', 'mark_hours = NULL', 'mark_minutes = NULL');
        if (fields.includes('global')) sets.push('global = NULL');
        if (fields.includes('layer')) sets.push('fx_layer = NULL');
        if (fields.includes('place')) sets.push('fx_place = NULL', 'fx_hit_ms = NULL');
        if (fields.includes('soon')) sets.push('soon = NULL');
        if (fields.includes('proposal')) sets.push('proposal = NULL');
        if (fields.includes('relLevel')) sets.push('rel_level = NULL');
        // Moved to another shelf: its place there means nothing on its own one.
        if (fields.includes('sort') || (fields.includes('cat') && (r.cat !== null || r.category_id !== null))) sets.push('sort = NULL');
        if (fields.includes('icon')) {
          sets.push('icon_url = NULL', 'icon_link = NULL');
          drop.push(r.icon_url);
        }
        if (fields.includes('video')) {
          sets.push('video_url = NULL', 'video_bytes = NULL', 'video_ms = NULL', 'video_v = NULL', 'video_link = NULL', 'video_off = false');
          sets.push('job_status = NULL', 'job_source = NULL', 'job_error = NULL', 'job_tries = 0', 'job_fill = NULL', 'job_preview = NULL');
          drop.push(r.video_url, r.job_source, r.job_preview);
        }
        sets.push('updated_by = $2', 'updated_at = now()', "rev = nextval('custom_gift_rev')");
        const after = await c.query(`UPDATE custom_gifts SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [id, a.id]);
        await checkMarkPrices(c, after.rows[0]);
        await audited(c, a.id, 'gift.reset', { gift: id, fields, before: auditOf(r), after: auditOf(after.rows[0]), ...panelDetail(a) }, clientIp(req));
      }),
    );
    removeFiles(drop.filter(Boolean));
    await refreshCustomGifts();
    return { gift: await oneGift(id) };
  },

  /** Off the shelves and the panel for good; the row stays for the history, its files go. An admin's gift only. */
  async 'POST /api/admin/gifts/delete'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 1024);
    if (typeof b.id === 'string' && GIFTS.has(b.id)) throw new HttpError(400, 'Uygulamanın kendi hediyesi silinemez: raftan kaldırabilir ya da orijinaline döndürebilirsin');
    const id = idOf(b.id);
    let opening = [];
    const r = await tx(async (c) => {
      const r = (await c.query('SELECT * FROM custom_gifts WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
      if (!r) throw new HttpError(404, 'Hediye bulunamadı');
      opening = await dropOpening(c, id);
      await c.query(
        "UPDATE custom_gifts SET deleted_at = now(), enabled = false, job_status = NULL, job_source = NULL, job_error = NULL, job_preview = NULL, updated_by = $2, updated_at = now(), rev = nextval('custom_gift_rev') WHERE id = $1",
        [id, a.id],
      );
      await unlinkDeleted(c, 'gift', id);
      await audited(c, a.id, 'gift.delete', { gift: id, before: auditOf(r), after: null, ...panelDetail(a) }, clientIp(req));
      return r;
    });
    removeFiles([r.icon_url, r.video_url, r.job_source, r.job_preview, ...opening].filter(Boolean));
    await refreshCustomGifts();
    await refreshCalendar();
    return { deleted: true };
  },

  /** The order of a shelf: each id's place is its index in `ids` (lower first); the app's own gifts among them too. */
  async 'POST /api/admin/gifts/order'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 16_384);
    if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > 500) throw new HttpError(400, 'Sıra listesi geçersiz');
    const ids = b.ids.map((v) => idOf(v, { app: true }));
    if (new Set(ids).size !== ids.length) throw new HttpError(400, 'Bir hediye sırada iki kez olamaz');
    const custom = ids.filter((id) => !GIFTS.has(id));
    const app = ids.filter((id) => GIFTS.has(id));
    // The order before, as the shelves show it now.
    const before = allGifts()
      .filter((g) => ids.includes(g.id))
      .map((g) => g.id);
    await tx(async (c) => {
      const r = await c.query('SELECT id FROM custom_gifts WHERE id = ANY($1::text[]) AND deleted_at IS NULL AND NOT builtin FOR UPDATE', [custom]);
      if (r.rowCount !== custom.length) throw new HttpError(404, 'Hediye bulunamadı');
      if (app.length) await appRows(c, app, a.id);
      await c.query(
        `UPDATE custom_gifts g SET sort = x.n - 1, rev = nextval('custom_gift_rev'), updated_by = $2, updated_at = now()
           FROM unnest($1::text[]) WITH ORDINALITY AS x(id, n) WHERE g.id = x.id AND g.sort IS DISTINCT FROM x.n - 1`,
        [ids, a.id],
      );
      await audited(c, a.id, 'gift.order', { before, after: ids, ...panelDetail(a) }, clientIp(req));
    });
    await refreshCustomGifts();
    return { gifts: await adminGifts(null, { app: app.length > 0 }) };
  },
};
