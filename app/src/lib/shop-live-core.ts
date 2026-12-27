// Yönetim › Mağaza on the phone (server/api/shop-items.mjs, GET /api/catalog?shop=1 `shop`): the shop's frames, entry
// effects, chat bubbles and voice waves as the panel has them, read without trusting them. Pure (no React, no
// storage), so the tests run it.
//
// The app's own (data/catalog COSMETICS) keep their art and animation; the server says their name, price, days, VIP
// level, whether they are on the shelf and their order. The admins' own come only from here: a frame's picture (`art`:
// its address and the empty centre's radius as a share of its width, and how far it is really drawn round it once the
// server measured it: FrameReach); an entry effect's video (in the catalog's `fx`
// as entry <its id>) with its name plate (`plate`): where, how wide and how big the entering person's name is written
// over the clip, as shares of its 540 × 960 frame, how it looks and when it shows, and its icon in the shop (`icon`);
// a chat bubble's look (two colours, the text's colour, and a picture
// stretched with its corners kept: nineSlice); a voice wave's look (a style components/room/voice-wave draws, its
// colours, and for the sparkle style a picture for its sparks). Anything malformed is left out (a bubble's picture
// alone: its colours stay); no list at all (an older server, demo) is the compiled shop. The rooms' seat colors come in
// the same list (kind seat: a name, a price for some days, a colour; data/seat-colors) and are kept apart, as a room's
// owner buys one for the room, not a person for themselves.
import type { Cosmetic, CosmeticKind } from '@/data/catalog';
import type { SeatColor } from '@/data/seat-colors';
import { shown } from '@/lib/i18n';
import { parseSeason, type Season } from '@/lib/season-core';

/** How the name comes in and goes (server/api/shop-items.mjs PLATE_ANIMS): at once, fading, growing, rising. */
export const PLATE_ANIMS = ['none', 'fade', 'zoom', 'rise'] as const;
export type PlateAnim = (typeof PLATE_ANIMS)[number];
/** A colour round the letters and how far it reaches (a share of the letters' size). */
export type PlatePaint = { color: string; size: number };
/**
 * Where the entering person's name goes on an entry effect's clip (shares of its 540 × 960 frame) and how it looks:
 * written or not (`show`), capitals, the room between letters (a share of their size), a shadow or glow and an
 * outline round them, a rounded band behind the name, the seconds of the clip it shows between (`to` 0: until the
 * clip ends) and how it comes in and goes.
 */
export type Plate = {
  x: number;
  y: number;
  w: number;
  size: number;
  color: string;
  bold: boolean;
  show: boolean;
  upper: boolean;
  spacing: number;
  shadow: PlatePaint | null;
  outline: PlatePaint | null;
  back: { color: string; alpha: number } | null;
  from: number;
  to: number;
  anim: PlateAnim;
};
/** The soft dark shadow a plate has unless the panel set another or none (also a plate from an older server). */
export const PLATE_SHADOW: PlatePaint = { color: '#000000', size: 0.1 };
/** What a plate the server sent without its look and timing (an older server, an older plate) is read with. */
export const PLATE_LOOK = { show: true, upper: false, spacing: 0, shadow: PLATE_SHADOW, outline: null, back: null, from: 0, to: 0, anim: 'none' } as const satisfies Partial<Plate>;
/** A chat bubble's picture: its size and how far in (its px) from each edge the corners go, kept as they are. */
export type BubbleArt = {
  url: string;
  w: number;
  h: number;
  t: number;
  r: number;
  b: number;
  l: number;
  /** The app's own picture instead of an address (an event theme's, components/events/event-dress-art). */
  src?: number;
  /** The words' room when it isn't the corners' (px): in from each side, and added to the corners' above and below. */
  pad?: { x: number; y: number };
};
/** An admin's chat bubble: two colours (left to right), the text's colour, and a picture if it has one. */
export type BubbleLook = { colors: readonly [string, string]; text: string; art?: BubbleArt };
/**
 * The styles components/room/voice-wave draws (on a phone with Skia, components/room/wave-skia). The last nine came with
 * the 18 new waves (owners, 28 Nov 2026: an equaliser's bars, star dust, comets, a heartbeat, two orbits, a sound wave's
 * line, fire, an aurora, electricity); an app from before them reads none of those styles, so it leaves such a wave out
 * of its shop and draws the plain ring for whoever wears one.
 */
export const WAVE_STYLES = ['ring', 'double', 'spin', 'ripple', 'sparkle', 'bars', 'dots', 'comet', 'pulse', 'orbit', 'flow', 'flame', 'aurora', 'electric', 'anim'] as const;
export type WaveStyle = (typeof WAVE_STYLES)[number];
/** How many colours each wave style takes (server/api/shop-items.mjs WAVE_STYLES). */
const WAVE_COLORS: Record<WaveStyle, readonly [number, number]> = {
  ring: [1, 1],
  double: [2, 2],
  spin: [2, 4],
  ripple: [1, 1],
  sparkle: [2, 2],
  bars: [1, 4],
  dots: [1, 2],
  comet: [2, 2],
  pulse: [2, 2],
  orbit: [2, 2],
  flow: [1, 4],
  flame: [2, 2],
  aurora: [2, 4],
  electric: [1, 2],
  anim: [1, 1],
};
/** Hareketli halka's turns a minute (server/api/shop-items.mjs WAVE_SPIN): within these, else the start. */
export const WAVE_SPIN = { min: -30, max: 30, start: 4 } as const;
/**
 * An admin's voice wave: a style the app draws, its colours, and for the sparkle style a picture for its sparks. Hareketli
 * halka (`anim`, owners 13 Dec 2026): its picture is an animated WebP of the ring the app turns `spin` times a minute;
 * its colour is the plain ring's.
 */
export type WaveLook = { style: WaveStyle; colors: readonly string[]; art?: { url: string; /** The app's own picture instead of an address. */ src?: number }; spin?: number };
/**
 * How far an admin's frame is really drawn from the hole's centre, as shares of the picture's side (server/api/
 * shop-items.mjs reachOf, measured over the still picture and every frame of the moving one): across (the further of
 * left and right), up and down. Each is at least the photo's radius and at most the way to the picture's edge on that
 * side. None (not measured yet, an older server): the whole square is drawn, as before.
 */
export type FrameReach = { x: number; top: number; bottom: number };
/** The kinds the shop's list covers; the others stay the app's own. Rides: the app's own only (a newer server's). */
export const SHOP_LIST_KINDS = ['frame', 'entry', 'bubble', 'wave', 'ride', 'specialId'] as const;
type ListKind = (typeof SHOP_LIST_KINDS)[number];
export type ShopItem = {
  sku: string;
  kind: ListKind;
  name: string;
  price: number;
  days: number | null;
  /** Its other durations, each priced (Güncelleme 8); absent: only `days`. */
  plans?: { days: number; price: number }[];
  minVip: number;
  builtin: boolean;
  off: boolean;
  soon?: boolean;
  /** Mağaza hediyesi: the panel kept it out of gifts, or its kind is never given (server `noGift`). */
  noGift?: boolean;
  /** Sezonluk: the calendar event it is linked to (lib/season-core). */
  season?: Season;
  /**
   * An admin's frame: its still picture, the hole (its radius; `at`: its centre when it isn't the picture's middle, as
   * shares of the picture), the animated WebP the app plays when it has one, and how far its drawn part reaches from
   * the hole's centre once the server measured it (`reach`: FrameReach).
   */
  art?: { url: string; hole: number; at?: { x: number; y: number }; motion?: { url: string }; reach?: FrameReach };
  video?: boolean;
  plate?: Plate | null;
  /** An admin's entry effect's picture in the shop. */
  icon?: { url: string };
  /**
   * An admin's bubble's or wave's look, in the server's own shape: the phone keeps the list it read (lib/live/
   * catalog-live) and reads its copy again with parseLiveShop, so every field keeps its name and form.
   */
  look?: BubbleLook | WaveLook;
};
/** `seats`: the rooms' seat colors (kind seat), apart from what a person buys; none from an older server. */
export type LiveShop = { items: ShopItem[]; seats: SeatColor[] };

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const SKU = /^[a-z][a-z0-9-]{1,31}$/;
/** A stored file of this server (media.mjs), as the catalog gives an admin's frame picture. */
const ART_URL = /^https?:\/\/[^\s"'<>\\]{1,600}$/;
const share = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

const HEX = /^#[0-9A-Fa-f]{6}$/;
const hex = (v: unknown) => (typeof v === 'string' && HEX.test(v) ? v.toUpperCase() : null);

/** A colour and an amount of it (`size` or `alpha`) the server sent; null when either is malformed. */
function paintOf<K extends 'size' | 'alpha'>(raw: unknown, amount: K, min: number, max: number) {
  const r = obj(raw);
  const color = hex(r.color);
  const n = share(r[amount], min, max);
  return color && n !== null ? ({ color, [amount]: n } as { color: string } & Record<K, number>) : null;
}

/**
 * A frame's `reach` the server sent, read against its hole (radius `hole`, centre `at`, shares of the picture): null
 * when any of the three is missing, not a number, less than the photo's radius or past the picture's edge on its side
 * (a thousandth either way for rounding). The frame is then drawn as before, the whole square.
 */
export function parseFrameReach(raw: unknown, hole: number, at: { x: number; y: number }): FrameReach | null {
  const r = obj(raw);
  const x = share(r.x, hole - 0.001, Math.max(at.x, 1 - at.x) + 0.001);
  const top = share(r.top, hole - 0.001, at.y + 0.001);
  const bottom = share(r.bottom, hole - 0.001, 1 - at.y + 0.001);
  return x !== null && top !== null && bottom !== null ? { x, top, bottom } : null;
}

/**
 * A name plate the server sent; null when its place, size or colour is missing or malformed (the usual banner is shown
 * instead). Its look and timing are read field by field: one missing or malformed is the usual (PLATE_LOOK).
 */
export function parsePlate(raw: unknown): Plate | null {
  const r = obj(raw);
  const x = share(r.x, 0, 1);
  const y = share(r.y, 0, 1);
  const w = share(r.w, 0.1, 1);
  const size = share(r.size, 0.015, 0.08);
  const color = typeof r.color === 'string' && HEX.test(r.color) ? r.color : null;
  if (x === null || y === null || w === null || size === null || !color) return null;
  const from = share(r.from, 0, 20) ?? 0;
  const to = share(r.to, 0, 20) ?? 0;
  return {
    x,
    y,
    w,
    size,
    color,
    bold: r.bold !== false,
    show: r.show !== false,
    upper: r.upper === true,
    spacing: share(r.spacing, 0, 0.4) ?? 0,
    shadow: r.shadow === null ? null : (paintOf(r.shadow, 'size', 0.02, 0.6) ?? PLATE_SHADOW),
    outline: paintOf(r.outline, 'size', 0.02, 0.15),
    back: paintOf(r.back, 'alpha', 0.1, 1),
    from,
    to: to > from ? to : 0,
    anim: (PLATE_ANIMS as readonly unknown[]).includes(r.anim) ? (r.anim as PlateAnim) : 'none',
  };
}

/** The name in capitals the Turkish way (i → İ, ı → I), whatever the phone's language. */
export const trUpper = (s: string) => s.replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase();
/** The name as the plate writes it. */
export const plateText = (plate: Plate, name: string) => (plate.upper ? trUpper(name) : name);
const whole = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : null);

/** A bubble's look the server sent; null when its colours are malformed. A malformed picture alone is dropped. */
export function parseBubbleLook(raw: unknown): BubbleLook | null {
  const r = obj(raw);
  const colors = Array.isArray(r.colors) && r.colors.length === 2 ? r.colors.map(hex) : null;
  const text = hex(r.text);
  if (!colors || !colors[0] || !colors[1] || !text) return null;
  const a = obj(r.art);
  const w = whole(a.w, 3, 4096);
  const h = whole(a.h, 3, 4096);
  let art: BubbleArt | undefined;
  if (typeof a.url === 'string' && ART_URL.test(a.url) && w && h) {
    const t = whole(a.t, 1, h);
    const rr = whole(a.r, 1, w);
    const b = whole(a.b, 1, h);
    const l = whole(a.l, 1, w);
    // Something must be left in the middle to stretch.
    if (t && rr && b && l && l + rr < w && t + b < h) art = { url: a.url, w, h, t, r: rr, b, l };
  }
  return { colors: [colors[0], colors[1]], text, ...(art ? { art } : {}) };
}

/** A wave's look the server sent; null when its style or colours are malformed. */
export function parseWaveLook(raw: unknown): WaveLook | null {
  const r = obj(raw);
  const style = (WAVE_STYLES as readonly unknown[]).includes(r.style) ? (r.style as WaveStyle) : null;
  if (!style) return null;
  const [lo, hi] = WAVE_COLORS[style];
  const colors = Array.isArray(r.colors) && r.colors.length >= lo && r.colors.length <= hi ? r.colors.map(hex) : null;
  if (!colors || colors.some((c) => !c)) return null;
  const a = obj(r.art);
  const art = (style === 'sparkle' || style === 'anim') && typeof a.url === 'string' && ART_URL.test(a.url) ? { url: a.url } : undefined;
  if (style !== 'anim') return { style, colors: colors as string[], ...(art ? { art } : {}) };
  // A moving ring without its picture is no wave this app can draw.
  if (!art) return null;
  const spin = typeof r.spin === 'number' && Number.isFinite(r.spin) && r.spin >= WAVE_SPIN.min && r.spin <= WAVE_SPIN.max ? r.spin : WAVE_SPIN.start;
  return { style, colors: colors as string[], art, spin };
}

/**
 * A seat color as the server sends it (kind seat: `sku`, its look's color, `default`) or as the phone keeps it
 * (data/seat-colors SeatColor: `id`, `color`, `isDefault`); null when malformed. The default is free; another may be
 * too (price 0, Yönetim › Mağaza since 4 Dec 2026: this app asks for it with shopfree=1, catalog-live).
 */
function seatOf(raw: unknown): SeatColor | null {
  const r = obj(raw);
  const id = r.sku ?? r.id;
  const name = typeof r.name === 'string' && r.name.trim() && r.name.length <= 24 ? r.name.trim() : null;
  const isDefault = r.default === true || r.isDefault === true;
  const price = typeof r.price === 'number' && Number.isSafeInteger(r.price) && (isDefault ? r.price === 0 : r.price >= 0) ? r.price : null;
  const days = r.days === null ? null : typeof r.days === 'number' && Number.isSafeInteger(r.days) && r.days >= 1 && r.days <= 365 ? r.days : undefined;
  const color = hex(obj(r.look).color ?? r.color);
  if (typeof id !== 'string' || !SKU.test(id) || !name || price === null || days === undefined || !color) return null;
  return { id, name, price, days, color, ...(r.off === true ? { off: true as const } : {}), ...(isDefault ? { isDefault: true as const } : {}) };
}

/** GET /api/catalog `shop` (shop=1); null when there is none (an older server). Malformed items are left out. */
/** An item's other durations from the catalog: at most 3, 1–365 days, none twice nor its main term's, priced (0: free); by days. */
export function parsePlans(raw: unknown[], main: number): { days: number; price: number }[] {
  const seen = new Set([main]);
  const out: { days: number; price: number }[] = [];
  for (const p of raw.slice(0, 3)) {
    const x = obj(p);
    const d = typeof x.days === 'number' && Number.isSafeInteger(x.days) && x.days >= 1 && x.days <= 365 ? x.days : null;
    const pr = typeof x.price === 'number' && Number.isSafeInteger(x.price) && x.price >= 0 ? x.price : null;
    if (d === null || pr === null || seen.has(d)) continue;
    seen.add(d);
    out.push({ days: d, price: pr });
  }
  return out.sort((a, b) => a.days - b.days);
}
export function parseLiveShop(raw: unknown): LiveShop | null {
  const list = obj(raw).items;
  if (!Array.isArray(list)) return null;
  const seen = new Set<string>();
  const items: ShopItem[] = [];
  const seats: SeatColor[] = [];
  const addSeat = (x: unknown) => {
    const s = seatOf(x);
    if (!s || seats.some((o) => o.id === s.id) || (s.isDefault && seats.some((o) => o.isDefault)) || seats.length >= 100) return;
    seats.push(s);
  };
  for (const x of list.slice(0, 5000)) {
    const r = obj(x);
    if (r.kind === 'seat') {
      addSeat(r);
      continue;
    }
    const kind = (SHOP_LIST_KINDS as readonly unknown[]).includes(r.kind) ? (r.kind as ListKind) : null;
    // The panel's names are at most 24 letters; the birthday items' own ("Doğum Günü Çerçevesi · Kadın") are longer.
    const name = typeof r.name === 'string' && r.name.trim() && r.name.length <= 40 ? r.name.trim() : null;
    // 0: free (Yönetim › Mağaza since 4 Dec 2026; the server sends it to an app that asks with shopfree=1, catalog-live).
    const price = typeof r.price === 'number' && Number.isSafeInteger(r.price) && r.price >= 0 ? r.price : null;
    const days = r.days === null ? null : typeof r.days === 'number' && Number.isSafeInteger(r.days) && r.days >= 1 && r.days <= 365 ? r.days : undefined;
    const minVip = typeof r.minVip === 'number' && Number.isSafeInteger(r.minVip) && r.minVip >= 0 && r.minVip <= 15 ? r.minVip : null;
    if (typeof r.sku !== 'string' || !SKU.test(r.sku) || seen.has(r.sku) || !kind || !name || price === null || days === undefined || minVip === null) continue;
    const a = obj(r.art);
    const m = obj(a.motion);
    const motion = typeof m.url === 'string' && ART_URL.test(m.url) ? { motion: { url: m.url } } : {};
    const hole = share(a.hole, 0.1, 0.45);
    // The hole's centre, when the server says it isn't the middle; one that would put the photo past the picture's
    // edge is left out (the photo is centred, as an older app does).
    const c = obj(a.at);
    const cx = share(c.x, 0.3, 0.7);
    const cy = share(c.y, 0.3, 0.7);
    const at = hole !== null && cx !== null && cy !== null && [cx, cy].every((n) => n - hole >= -0.001 && n + hole <= 1.001) ? { at: { x: cx, y: cy } } : {};
    // How far it is drawn, read against the hole as this phone places it; one measured round a centre left out above
    // can't be trusted, so it goes too (drawn as before).
    const reached = hole !== null && (a.at === undefined || at.at) ? parseFrameReach(a.reach, hole, at.at ?? { x: 0.5, y: 0.5 }) : null;
    const reach = reached ? { reach: reached } : {};
    const art = kind === 'frame' && typeof a.url === 'string' && ART_URL.test(a.url) && hole !== null ? { url: a.url, hole, ...at, ...motion, ...reach } : undefined;
    const builtin = r.builtin === true;
    // The app's own too (shoplooks=1): a look the panel gave it, drawn in place of the app's.
    const bubble = kind === 'bubble' ? parseBubbleLook(r.look) : null;
    const wave = kind === 'wave' ? parseWaveLook(r.look) : null;
    const i = obj(r.icon);
    const icon = (kind === 'entry' || (builtin && kind === 'specialId')) && typeof i.url === 'string' && ART_URL.test(i.url) ? { url: i.url } : undefined;
    // An admin's frame needs its picture, an admin's entry effect its video, an admin's bubble or wave its look:
    // without, there is nothing to draw.
    if (!builtin && kind === 'frame' && !art) continue;
    if (!builtin && kind === 'entry' && r.video !== true) continue;
    if (!builtin && kind === 'bubble' && !bubble) continue;
    if (!builtin && kind === 'wave' && !wave) continue;
    // A ride is always the app's own (the app draws it).
    if (!builtin && (kind === 'ride' || kind === 'specialId')) continue;
    seen.add(r.sku);
    // Its other durations (Güncelleme 8): a malformed one is left out (the main term still sells).
    const plans = days !== null && Array.isArray(r.plans) ? parsePlans(r.plans, days) : [];
    items.push({
      sku: r.sku,
      kind,
      name,
      price,
      days,
      ...(plans.length ? { plans } : {}),
      minVip,
      builtin,
      off: r.off === true,
      // "Yakında": on the shelf with the tag, not sold (Yönetim › Mağaza).
      ...(r.soon === true ? { soon: true } : {}),
      ...(r.noGift === true ? { noGift: true } : {}),
      ...(parseSeason(r.season) ? { season: parseSeason(r.season)! } : {}),
      ...(art ? { art } : {}),
      ...(kind === 'entry' && r.video === true ? { video: true, plate: parsePlate(r.plate) } : {}),
      // An added entry effect always has its video; one of the app's may have only its card picture changed, as Özel ID.
      ...(icon ? { icon } : {}),
      ...(bubble ? { look: bubble } : {}),
      ...(wave ? { look: wave } : {}),
    });
  }
  // The phone's copy keeps them apart from a person's items.
  const kept = obj(raw).seats;
  if (Array.isArray(kept)) kept.slice(0, 100).forEach(addSeat);
  return { items, seats };
}

const OWN_EMOJI: Record<ListKind, string> = { frame: '🖼️', entry: '✨', bubble: '💬', wave: '🔊', ride: '🛵', specialId: '🔢' };
/** What the server gives an item to be drawn with; nothing for one of the app's own drawn as the app has it. */
function remoteOf(x: ShopItem): Pick<Cosmetic, 'remote'> {
  const remote = {
    ...(x.art ? { art: x.art } : {}),
    ...(x.video ? { video: true as const, plate: x.plate ?? null } : {}),
    ...(x.icon ? { icon: x.icon } : {}),
    ...(x.look && x.kind === 'bubble' ? { bubble: x.look as BubbleLook } : {}),
    ...(x.look && x.kind === 'wave' ? { wave: x.look as WaveLook } : {}),
  };
  return !x.builtin || Object.keys(remote).length ? { remote } : {};
}
/**
 * The shop's frames, entry effects, bubbles and waves as the server has them, as the app's Cosmetics: the app's own
 * with the server's name, price, days, VIP level and shelf (their art stays, unless the panel gave them another: then
 * `remote`, as the admins' own), the admins' own with `remote` (their picture, their clip and plate, or their look). `retired` is "not on the shelf". The other kinds stay the compiled
 * ones; an app's item the server no longer lists stays as compiled, after the listed ones.
 */
export function mergeShop(compiled: readonly Cosmetic[], shop: LiveShop | null): Cosmetic[] {
  if (!shop) return [...compiled];
  const byId = new Map(compiled.map((c) => [c.id, c]));
  const listed = new Set(shop.items.map((x) => x.sku));
  const out: Cosmetic[] = [];
  for (const kind of SHOP_LIST_KINDS) {
    for (const x of shop.items.filter((i) => i.kind === kind)) {
      const base = byId.get(x.sku);
      if (x.builtin && base?.kind === kind) {
        const { retired: _was, soon: _soon, ...rest } = base;
        out.push({ ...rest, name: shown(x.name), price: x.price, days: x.days, ...(x.plans ? { plans: x.plans } : {}), ...(x.minVip ? { minVip: x.minVip } : { minVip: undefined }), ...(x.off ? { retired: true as const } : {}), ...(x.soon ? { soon: true as const } : {}), ...(x.noGift ? { noGift: true as const } : {}), ...(x.season ? { season: x.season } : {}), ...remoteOf(x) });
      } else if (!x.builtin && !byId.has(x.sku)) {
        out.push({
          id: x.sku,
          kind,
          name: x.name,
          emoji: OWN_EMOJI[kind],
          price: x.price,
          days: x.days,
          ...(x.plans ? { plans: x.plans } : {}),
          ...(x.minVip ? { minVip: x.minVip } : {}),
          ...(x.off ? { retired: true as const } : {}),
          ...(x.soon ? { soon: true as const } : {}),
          ...(x.noGift ? { noGift: true as const } : {}),
          ...(x.season ? { season: x.season } : {}),
          ...remoteOf(x),
        });
      }
    }
    for (const c of compiled) if (c.kind === kind && !listed.has(c.id)) out.push(c);
  }
  for (const c of compiled) if (!(SHOP_LIST_KINDS as readonly CosmeticKind[]).includes(c.kind)) out.push(c);
  return out;
}

/**
 * A bubble's picture drawn round a message at `k` points per pixel of it (made at 3×: k = 1/3): its four corners as they
 * are, its edges stretched one way, its middle both, without measuring the message. Each of the nine pieces is a box
 * with its place in the bubble (fixed for the corners' sides, between them for the rest) and the whole picture inside
 * it, sized and moved by shares of the box so that just that piece shows, stretched to the box. `pad` keeps the
 * message inside the middle.
 */
export function nineSlice(a: BubbleArt, k: number) {
  const T = a.t * k;
  const R = a.r * k;
  const B = a.b * k;
  const L = a.l * k;
  const cols = [
    { from: 0, to: a.l, box: { left: 0, width: L } },
    { from: a.l, to: a.w - a.r, box: { left: L, right: R } },
    { from: a.w - a.r, to: a.w, box: { right: 0, width: R } },
  ];
  const rows = [
    { from: 0, to: a.t, box: { top: 0, height: T } },
    { from: a.t, to: a.h - a.b, box: { top: T, bottom: B } },
    { from: a.h - a.b, to: a.h, box: { bottom: 0, height: B } },
  ];
  const pct = (x: number) => `${Math.round(x * 1e6) / 1e4}%` as const;
  const pieces = rows.flatMap((row) =>
    cols.map((col) => {
      const sw = col.to - col.from;
      const sh = row.to - row.from;
      return {
        box: { position: 'absolute' as const, overflow: 'hidden' as const, ...col.box, ...row.box },
        image: { position: 'absolute' as const, width: pct(a.w / sw), height: pct(a.h / sh), left: pct(-col.from / sw), top: pct(-row.from / sh) },
      };
    }),
  );
  const pad = a.pad ? { paddingTop: T + a.pad.y, paddingRight: a.pad.x, paddingBottom: B + a.pad.y, paddingLeft: a.pad.x } : { paddingTop: T, paddingRight: R, paddingBottom: B, paddingLeft: L };
  return { pad, min: { minWidth: L + R + 1, minHeight: T + B + 1 }, pieces };
}

/**
 * Where the name goes on screen over a clip drawn aspect-fit in a `W` × `H` view (components/fx/video-fx, the native
 * player): the plate's centre, its widest width and the letters' size, made smaller for a long name so it stays on one
 * line inside the plate (about 0.6 of the size per letter, more in capitals and with room between them: an estimate
 * the phone's own fit refines).
 */
export function plateLayout(plate: Plate, name: string, W: number, H: number) {
  const scale = Math.min(W / 540, H / 960);
  const vw = 540 * scale;
  const vh = 960 * scale;
  const left = (W - vw) / 2;
  const top = (H - vh) / 2;
  const width = plate.w * vw;
  const size = plate.size * vh;
  const letters = Math.max(1, [...name].length);
  const per = (plate.bold ? 0.62 : 0.56) + (plate.upper ? 0.1 : 0) + plate.spacing;
  const fontSize = Math.max(8, Math.min(size, width / (letters * per)));
  return { cx: left + plate.x * vw, cy: top + plate.y * vh, width, fontSize };
}
