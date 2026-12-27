// The emoji panel's tabs and its memory on this phone (components/EmojiPanel, in rooms and chats).
//
//  - Tabs, under three headings in this order (owners, 4 Dec 2026: Favoriler, Sabit, VIP, Sahne, Penguen, Emoji):
//    Favoriler; Sabit, with Sahne (a room's), Penguen, any free pack added later, and Emoji (the Duygular faces, then
//    Müzik and, in a room, Hamle); VIP: every other pack sold in the shop or opened by VIP, "Yakında" for now (a pack
//    someone already has stays theirs). Hareketli is gone from the panel. Temel is retired (data/catalog).
//  - The tab it was last on: the panel opens there again (one a panel doesn't have, a chat's Hareketli say, opens Emoji).
//  - How often each item was picked: Favoriler shows the most used first (equal counts: the latest first).
//
// Kept on this phone for every room and chat, like the room chat's size (lib/room-chat-size); never sent anywhere.
// The packs are the ones the panel is given (lib/live/emoji-live livePacks: as Yönetim › Emojiler has them now), the
// app's own when none.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { STICKER_PACKS, type StickerPack } from '@/data/catalog';

const KEY = 'similarclub:emojiPanel:v1';
/** How many picked items are remembered (past that, the least used and then the oldest are forgotten). */
export const USE_KEEP = 120;
/** How many Favoriler shows (eight rows of five). */
export const FAV_MAX = 40;
/**
 * The latest picks that are always in Favoriler (and never forgotten), however few times they were used: without them
 * a new favourite never got in once FAV_MAX items had been used twice (owners, 21 Dec 2026: "sık kullanılan emojilerin
 * hepsi favorilere düşmüyor").
 */
export const FAV_RECENT = 10;

export type PanelKind = 'sabit' | 'fav' | 'vip';
export type PanelTab = { id: string; kind: PanelKind; pack?: StickerPack };

/** The packs drawn inside the Emoji tab, in this order (Hamle only in a room: its picks act on the mics). */
export const EMOJI_TAB_PACKS = ['duygu', 'muzik', 'hamle'] as const;
const inEmojiTab = (id: string) => (EMOJI_TAB_PACKS as readonly string[]).includes(id);
/** A pack that is bought in the shop or opened by VIP. */
export const isVipPack = (p: StickerPack) => p.price > 0 || !!p.minVip;

/**
 * Stickers the Emoji tab leaves out so each pack fills its rows of five (owners, 26 Nov 2026: "müzik kısmında boşluk
 * var"; 27 Dec 2026: the faces too, 52 of them since Gül and Midem bulandı). The two faces are the ones another says as
 * well (Midem bulandı, Sırıttım). They stay in the catalog: one sent by an older app still shows in chats, and one in
 * somebody's Favoriler stays there.
 */
export const EMOJI_TAB_HIDDEN: ReadonlySet<string> = new Set(['muzik-saksafon', 'muzik-keman', 'duygu-igrenc', 'duygu-neseli']);
/** Animations whose first frame says nothing (empty, or Muzip's face turned away): where in them (0–1) the panel's still is taken. */
export const STILL_AT: Readonly<Record<string, number>> = { 'duygu-muzip': 0.5, 'muzik-eller-havaya': 0.5 };
/** The packs of the Emoji tab this panel shows (one taken off, or with no sticker left, isn't). */
export const emojiTabPacks = (room: boolean, packs: readonly StickerPack[] = STICKER_PACKS) =>
  EMOJI_TAB_PACKS.map((id) => packs.find((p) => p.id === id))
    .filter((p): p is StickerPack => !!p && !p.retired && p.stickers.length > 0 && (!p.roomOnly || room))
    .map((p) => (p.stickers.some((x) => EMOJI_TAB_HIDDEN.has(x.id)) ? { ...p, stickers: p.stickers.filter((x) => !EMOJI_TAB_HIDDEN.has(x.id)) } : p));

/** VIP's packs are "Yakında" (owners, 25 Nov 2026): shown, not sold or opened; one someone already has stays theirs. */
export const VIP_SOON = true;
/** With a server its own word decides (Yönetim › Emojiler opens one pack); without one all of VIP's are. */
export const packSoon = (p: StickerPack, kind: PanelKind, live: boolean) => (live || p.stage ? !!p.soon : VIP_SOON && kind === 'vip');
/** The panel's tabs: Favoriler, Sabit, VIP. `room`: a room's panel (Hamle); a chat's has none. */
export function panelTabs(room: boolean, packs: readonly StickerPack[] = STICKER_PACKS): PanelTab[] {
  const shown = packs.filter((p) => !p.retired && p.stickers.length > 0 && (!p.roomOnly || room) && !inEmojiTab(p.id));
  // A Sahne pack stays by the Emoji tab even when it is sold: it isn't one of VIP's "Yakında" packs.
  // Nor is Penguen, which is open.
  const vip = (p: StickerPack) => isVipPack(p) && !p.stage && p.id !== 'penguen';
  const order = (p: StickerPack) => (p.stage ? 0 : p.id === 'penguen' ? 1 : 2);
  return [
    { id: 'fav', kind: 'fav' },
    // A free pack added later gets a tab of its own here.
    ...shown.filter((p) => !vip(p)).sort((a, b) => order(a) - order(b)).map((pack) => ({ id: pack.id, kind: 'sabit' as const, pack })),
    { id: 'emoji', kind: 'sabit' },
    ...shown.filter(vip).map((pack) => ({ id: pack.id, kind: 'vip' as const, pack })),
  ];
}

/** The tab to open: the saved one when this panel has it, else Emoji. */
export const openTab = (saved: string | null | undefined, tabs: readonly PanelTab[]) => tabs.find((t) => t.id === saved) ?? tabs.find((t) => t.id === 'emoji') ?? tabs[0];

// --- Favoriler ------------------------------------------------------------------------------------------
/** Picks by item: how many, and when the last one was (ms). A sticker is its token (lib/stickers), Hareketli animKey. */
export type Use = Record<string, { n: number; at: number }>;

/** A Hareketli item's key in the memory. */
export const animKey = (animationId: string) => `anim:${animationId}`;
/** The animation id of a Hareketli key; null for a sticker. */
export const animIdOf = (key: string) => (key.startsWith('anim:') ? key.slice(5) : null);

type Row = [string, { n: number; at: number }];
const byUse = ([, a]: Row, [, b]: Row) => b.n - a.n || b.at - a.at;

const byLatest = ([, a]: Row, [, b]: Row) => b.at - a.at;

/** `use` without its least used entries past USE_KEEP; `keep` (the item just picked) and the FAV_RECENT latest stay. */
function trim(use: Use, keep?: string): Use {
  const rows = Object.entries(use);
  if (rows.length <= USE_KEEP) return use;
  const kept = new Set<string>(keep && use[keep] ? [keep] : []);
  for (const [k] of [...rows].sort(byLatest)) {
    if (kept.size >= FAV_RECENT) break;
    kept.add(k);
  }
  for (const [k] of [...rows].sort(byUse)) {
    if (kept.size >= USE_KEEP) break;
    kept.add(k);
  }
  return Object.fromEntries(rows.filter(([k]) => kept.has(k)));
}

/** One more pick of `key` at `now`. A new item always gets in; the least used of the others goes when it is full. */
export function bumpUse(use: Use, key: string, now: number): Use {
  return trim({ ...use, [key]: { n: (use[key]?.n ?? 0) + 1, at: now } }, key);
}

/**
 * Favoriler: the most used first, equal counts the latest first; the FAV_RECENT latest picks are always among them
 * (a new one isn't pushed out by those used more); then `recents` (the store's recently used list, from before the
 * counts) not counted yet, while there is room. Only what `ok` says this panel can still send (a pack whose VIP ended,
 * a room's Hamle in a chat, a retired sticker, a Rütbe emoji no longer open are left out).
 */
export function favourites(use: Use, recents: readonly string[], ok: (key: string) => boolean, max = FAV_MAX): string[] {
  const rows = (Object.entries(use) as Row[]).filter(([k]) => ok(k));
  const shown = new Set<string>();
  for (const [k] of [...rows].sort(byLatest)) {
    if (shown.size >= Math.min(FAV_RECENT, max)) break;
    shown.add(k);
  }
  for (const [k] of [...rows].sort(byUse)) {
    if (shown.size >= max) break;
    shown.add(k);
  }
  const keys = rows.filter(([k]) => shown.has(k)).sort(byUse).map(([k]) => k);
  for (const r of recents) if (keys.length < max && !keys.includes(r) && ok(r)) keys.push(r);
  return keys;
}

// --- On the phone ---------------------------------------------------------------------------------------
type Saved = { tab: string | null; use: Use };
const okKey = (k: string) => k.length > 0 && k.length <= 64 && k !== '__proto__';
const okCount = (v: unknown): v is { n: number; at: number } => {
  if (!v || typeof v !== 'object') return false;
  const { n, at } = v as Record<string, unknown>;
  return Number.isSafeInteger(n) && (n as number) > 0 && typeof at === 'number' && Number.isFinite(at) && at >= 0;
};

/** What was saved, checked: anything that doesn't look right (an older or broken save) is dropped, not trusted. */
export function readSaved(raw: string | null): Saved {
  let m: Record<string, unknown> = {};
  try {
    const v: unknown = JSON.parse(raw ?? '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) m = v as Record<string, unknown>;
  } catch {}
  const tab = typeof m.tab === 'string' && m.tab.length <= 40 ? m.tab : null;
  const use: Use = {};
  if (m.use && typeof m.use === 'object' && !Array.isArray(m.use)) {
    for (const [k, v] of Object.entries(m.use)) if (okKey(k) && okCount(v)) use[k] = { n: v.n, at: v.at };
  }
  return { tab, use: trim(use) };
}

/** Picks made before the saved memory was read (the first seconds after start) are added to it, not lost. */
function merge(saved: Saved, early: Saved): Saved {
  const use = { ...saved.use };
  for (const [k, v] of Object.entries(early.use)) use[k] = { n: (use[k]?.n ?? 0) + v.n, at: Math.max(use[k]?.at ?? 0, v.at) };
  return { tab: early.tab ?? saved.tab, use: trim(use) };
}

let memory: Saved = { tab: null, use: {} };
let loaded = false;
const save = () => {
  if (loaded) AsyncStorage.setItem(KEY, JSON.stringify(memory)).catch(() => {});
};
/** Read once at start; the panel opens long after. */
export const ready = AsyncStorage.getItem(KEY)
  .then((raw) => {
    const early = memory;
    memory = merge(readSaved(raw), early);
    loaded = true;
    if (early.tab || Object.keys(early.use).length) save();
  })
  .catch(() => {
    loaded = true;
  });

/** The tab the panel was last on (null: never opened). */
export const lastTab = () => memory.tab;
export function setLastTab(tab: string) {
  if (memory.tab === tab) return;
  memory = { ...memory, tab };
  save();
}

/** The counts as they are now (the panel reads them when it opens, so Favoriler doesn't move under a finger). */
export const pickCounts = () => memory.use;
/** A pick from the panel: counted for Favoriler. */
export function notePick(key: string, now = Date.now()) {
  memory = { ...memory, use: bumpUse(memory.use, key, now) };
  save();
}
