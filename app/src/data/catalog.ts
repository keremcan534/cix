// Catalogs for the prototype: cosmetics, emoji and sticker packs, room levels, music, support.
import { raw } from '@/lib/i18n';
import type { BubbleLook, Plate, WaveLook } from '@/lib/shop-live-core';
import type { Season } from '@/lib/season-core';
import { djsAt, micsAt, roomLevelValues } from '@/data/room-level-values';

// --- Cosmetics store ---------------------------------------------------------
export type CosmeticKind = 'frame' | 'entry' | 'ride' | 'bubble' | 'specialId' | 'wave';
export type Cosmetic = {
  id: string;
  kind: CosmeticKind;
  name: string;
  emoji: string;
  price: number;
  days: number | null; // null = permanent
  /** Its other durations, each with its own price (Yönetim › Mağaza, Güncelleme 8); none: only `days`. */
  plans?: readonly { days: number; price: number }[];
  color?: readonly [string, string];
  minVip?: number;
  /** Code-drawn animation (components/fx): frame styles and entry styles. */
  fx?:
    | 'pulse' | 'orbit' | 'aurora' | 'flame' | 'crown' | 'sparkle' | 'thunder' | 'dragon' | 'comet'
    // Video entries (components/fx/entry EntryFx): their clip is the gift's (server/api/fx.mjs FX_VIDEOS.entry).
    | 'roket' | 'ayicik' | 'panda' | 'tac' | 'tekboynuz' | 'anka' | 'gemi' | 'saray' | 'otomobil' | 'aslan';
  /**
   * Gone (the owner, 14 Nov: entry effects with no animation of their own, only the drawn banner). Not in the shop,
   * not on the Vitrin, and not played even when someone still has it on (lib/room-entrance entryPlanOf, the room's
   * own entry); the server refuses a purchase (server/api/catalog.mjs SHOP_PAUSED, the same list).
   */
  retired?: true;
  /** "Yakında" (owners, 25 Nov 2026): on the shelf with the tag, not sold (the server's Mağaza › Yakında). */
  soon?: true;
  /** Only given, never sold (Doğum günü, server/api/birthday-rules.mjs): not on the Mağaza's shelf. */
  gift?: true;
  /** Mağaza hediyesi: can't be bought for someone else (the panel's Hediye edilebilir off; lib/shop-gift-core canGift). */
  noGift?: true;
  /** Sezonluk (lib/season-core): linked to a calendar event; Mağaza shows it in its Sezonluk tab, not in its kind's. */
  season?: Season;
  /**
   * An item the team added in Yönetim › Mağaza (lib/shop-live-core): its frame picture (`art`, the empty centre's
   * radius as a share of its width), its entry clip (`video`: in the catalog's fx as entry <id>) and the name plate
   * the entering person's name is written on, its chat bubble's look (`bubble`) or its voice wave's (`wave`).
   */
  remote?: {
    /**
     * A frame's still picture and hole (`at`: its centre when it isn't the middle), its animated WebP (`motion`), and
     * how far it is really drawn from the hole's centre (`reach`, shares of the picture's side: lib/shop-live-core
     * FrameReach; none: the whole square, as before).
     */
    art?: { url: string; hole: number; at?: { x: number; y: number }; motion?: { url: string }; reach?: { x: number; top: number; bottom: number } };
    video?: true;
    plate?: Plate | null;
    /** An entry effect's picture in the shop, above its banner. */
    icon?: { url: string };
    bubble?: BubbleLook;
    wave?: WaveLook;
  };
};

export const COSMETIC_KINDS: { kind: CosmeticKind; label: string; emoji: string }[] = [
  { kind: 'frame', label: 'Çerçeve', emoji: '🖼️' },
  { kind: 'entry', label: 'Giriş efekti', emoji: '✨' },
  { kind: 'bubble', label: 'Sohbet balonu', emoji: '💬' },
  { kind: 'specialId', label: 'Özel ID', emoji: '🔢' },
  { kind: 'wave', label: 'Ses dalgası', emoji: '🔊' },
];

export const COSMETICS: Cosmetic[] = [
  { id: 'fr-neon', kind: 'frame', name: 'Ses Halkası', emoji: '🔊', price: 150, days: 7, color: ['#13D9DF', '#076A70'], fx: 'pulse' },
  { id: 'fr-ocean', kind: 'frame', name: 'Yörünge', emoji: '🪐', price: 300, days: 30, color: ['#38BDF8', '#A78BFA'], fx: 'orbit' },
  { id: 'fr-aurora', kind: 'frame', name: 'Aurora', emoji: '🌌', price: 600, days: 30, color: ['#13D9DF', '#FF6576'], fx: 'aurora' },
  { id: 'fr-fire', kind: 'frame', name: 'Ateş', emoji: '🔥', price: 900, days: 30, color: ['#EF4444', '#F59E0B'], fx: 'flame' },
  { id: 'fr-gold', kind: 'frame', name: 'Altın Taç', emoji: '👑', price: 2_500, days: null, color: ['#F6BD60', '#B7832E'], minVip: 4, fx: 'crown' },
  // Illustrated frames (components/fx/frame-art.tsx); the last two are a matching couple pair.
  { id: 'fr-silver', kind: 'frame', name: 'Gümüş Kristal', emoji: '💠', price: 800, days: 30, color: ['#CBD5E1', '#64748B'] },
  { id: 'fr-frost', kind: 'frame', name: 'Buz Kristali', emoji: '❄️', price: 1_200, days: 30, color: ['#7DD3FC', '#0EA5E9'] },
  { id: 'fr-rose', kind: 'frame', name: 'Gül Kalpler', emoji: '💗', price: 1_200, days: 30, color: ['#FF6576', '#C93C4F'] },
  { id: 'fr-laurel', kind: 'frame', name: 'Altın Defne', emoji: '🌿', price: 2_000, days: 30, color: ['#F6BD60', '#B7832E'] },
  { id: 'fr-crown-silver', kind: 'frame', name: 'Gümüş Taç', emoji: '👑', price: 4_000, days: 30, color: ['#E2E8F0', '#13D9DF'], minVip: 2 },
  { id: 'fr-crown-gold', kind: 'frame', name: 'Kraliyet Kanatları', emoji: '🪽', price: 9_000, days: null, color: ['#F6BD60', '#13D9DF'], minVip: 4 },
  { id: 'fr-wing-rose', kind: 'frame', name: 'Aşk Kanatları', emoji: '💖', price: 3_000, days: 30, color: ['#FF5FA2', '#F6BD60'] },
  { id: 'fr-wing-coral', kind: 'frame', name: 'Melek Kalp · Pembe', emoji: '💞', price: 3_000, days: 30, color: ['#FF6576', '#F6BD60'] },
  { id: 'fr-wing-sky', kind: 'frame', name: 'Melek Kalp · Turkuaz', emoji: '💙', price: 3_000, days: 30, color: ['#13D9DF', '#F6BD60'] },
  { id: 'en-sparkle', kind: 'entry', name: 'Işıltı', emoji: '✨', price: 200, days: 7, color: ['#0B3B4A', '#087A80'], fx: 'sparkle', retired: true },
  { id: 'en-thunder', kind: 'entry', name: 'Şimşek', emoji: '⚡', price: 600, days: 30, color: ['#172554', '#1D4ED8'], fx: 'thunder', retired: true },
  { id: 'en-comet', kind: 'entry', name: 'Kuyruklu Yıldız', emoji: '☄️', price: 1_200, days: 30, color: ['#080F1E', '#12304A'], fx: 'comet', retired: true },
  { id: 'en-dragon', kind: 'entry', name: 'Ejderha', emoji: '🐉', price: 3_000, days: 30, color: ['#450A0A', '#B91C1C'], minVip: 7, fx: 'dragon' },
  // The gift clips as entries (14 Nov), taken out again the same day: entries are not to be the gifts.
  { id: 'en-roket', kind: 'entry', name: 'Roket', emoji: '🚀', price: 2_000, days: 30, color: ['#0B1E3A', '#1D4ED8'], fx: 'roket', retired: true },
  { id: 'en-ayicik', kind: 'entry', name: 'Tatlı Ayıcık', emoji: '🧸', price: 2_500, days: 30, color: ['#4A2414', '#A0522D'], fx: 'ayicik', retired: true },
  { id: 'en-panda', kind: 'entry', name: 'Sevimli Panda', emoji: '🐼', price: 3_000, days: 30, color: ['#111827', '#374151'], fx: 'panda', retired: true },
  { id: 'en-tac', kind: 'entry', name: 'Kraliyet Tacı', emoji: '👑', price: 4_000, days: 30, color: ['#3B2A12', '#8A5A1C'], fx: 'tac', retired: true },
  { id: 'en-tekboynuz', kind: 'entry', name: 'Efsanevi Tek Boynuz', emoji: '🦄', price: 4_000, days: 30, color: ['#2E1065', '#7C3AED'], fx: 'tekboynuz', retired: true },
  { id: 'en-anka', kind: 'entry', name: 'Anka Kuşu', emoji: '🔥', price: 5_000, days: 30, color: ['#450A0A', '#C2410C'], fx: 'anka', retired: true },
  { id: 'en-gemi', kind: 'entry', name: 'Altın Gemi', emoji: '⛵', price: 6_000, days: 30, color: ['#0C2340', '#8A5A1C'], fx: 'gemi', retired: true },
  { id: 'en-saray', kind: 'entry', name: 'Kristal Saray', emoji: '🏰', price: 7_000, days: 30, color: ['#1E1B4B', '#6D28D9'], fx: 'saray', retired: true },
  { id: 'en-otomobil', kind: 'entry', name: 'Altın Süper Otomobil', emoji: '🏎️', price: 8_000, days: 30, color: ['#1C1408', '#8A5A1C'], fx: 'otomobil', retired: true },
  { id: 'en-aslan', kind: 'entry', name: 'Altın Aslan', emoji: '🦁', price: 10_000, days: 30, color: ['#3B2A12', '#B45309'], fx: 'aslan', retired: true },
  { id: 'rd-scooter', kind: 'ride', name: 'Scooter', emoji: '🛵', price: 250, days: 7 },
  { id: 'rd-sport', kind: 'ride', name: 'Spor Araba', emoji: '🏎️', price: 1_200, days: 30 },
  { id: 'rd-jet', kind: 'ride', name: 'Özel Jet', emoji: '🛩️', price: 5_000, days: 30, minVip: 9 },
  { id: 'bb-candy', kind: 'bubble', name: 'Şeker', emoji: '🍬', price: 120, days: 7, color: ['#F472B6', '#FB7185'] },
  { id: 'bb-galaxy', kind: 'bubble', name: 'Galaksi', emoji: '🌌', price: 450, days: 30, color: ['#312E81', '#7C3AED'] },
  { id: 'bb-gold', kind: 'bubble', name: 'Altın', emoji: '🏆', price: 1_500, days: null, color: ['#B45309', '#F59E0B'], minVip: 5 },
  // The dressed ones (owners, 3 Dec 2026; data/bubbles): an app without them leaves them out of its shop.
  { id: 'bb-kiraz', kind: 'bubble', name: 'Kiraz Çiçeği', emoji: '🌸', price: 400, days: 30, color: ['#A33A6B', '#7A2450'] },
  { id: 'bb-nota', kind: 'bubble', name: 'Melodi', emoji: '🎵', price: 400, days: 30, color: ['#0B6B73', '#0A4A66'] },
  { id: 'bb-okyanus', kind: 'bubble', name: 'Okyanus', emoji: '🌊', price: 400, days: 30, color: ['#0B5C8F', '#083A6B'] },
  { id: 'bb-kedi', kind: 'bubble', name: 'Minik Kedi', emoji: '🐱', price: 500, days: 30, color: ['#9A4A12', '#6E2F0B'] },
  { id: 'bb-panda', kind: 'bubble', name: 'Panda', emoji: '🐼', price: 500, days: 30, color: ['#37474F', '#1E2A30'] },
  { id: 'bb-ayicik', kind: 'bubble', name: 'Ayıcık', emoji: '🧸', price: 500, days: 30, color: ['#7A4522', '#4F2A14'] },
  { id: 'bb-gul', kind: 'bubble', name: 'Gül Bahçesi', emoji: '🌹', price: 700, days: 30, color: ['#A3163F', '#6B0B2B'] },
  { id: 'bb-kelebek', kind: 'bubble', name: 'Kelebek', emoji: '🦋', price: 700, days: 30, color: ['#4B3AA8', '#2E2475'] },
  { id: 'bb-ay', kind: 'bubble', name: 'Ay Işığı', emoji: '🌙', price: 700, days: 30, color: ['#24345F', '#141F3F'] },
  { id: 'bb-buz', kind: 'bubble', name: 'Kar Tanesi', emoji: '❄️', price: 700, days: 30, color: ['#1C6E96', '#114466'] },
  { id: 'bb-lotus', kind: 'bubble', name: 'Lotus', emoji: '🪷', price: 700, days: 30, color: ['#A12C74', '#5E1C55'] },
  { id: 'bb-fiyonk', kind: 'bubble', name: 'İnci Fiyonk', emoji: '🎀', price: 700, days: 30, color: ['#7C5A6B', '#523845'] },
  { id: 'bb-alev', kind: 'bubble', name: 'Kor Alev', emoji: '🔥', price: 1_000, days: 30, color: ['#A8330B', '#6E1807'] },
  { id: 'bb-gezegen', kind: 'bubble', name: 'Gezegen', emoji: '🪐', price: 1_000, days: 30, color: ['#3B2E7E', '#1D1650'] },
  { id: 'bb-simsek', kind: 'bubble', name: 'Neon Şimşek', emoji: '⚡', price: 1_000, days: 30, color: ['#243A8F', '#3A1D78'] },
  { id: 'bb-tavus', kind: 'bubble', name: 'Tavus Kuşu', emoji: '🦚', price: 1_500, days: 30, color: ['#0B6157', '#0C3F63'] },
  { id: 'bb-melek', kind: 'bubble', name: 'Melek Kanadı', emoji: '🪽', price: 1_500, days: 30, color: ['#6B5A38', '#43371F'] },
  { id: 'bb-elmas', kind: 'bubble', name: 'Elmas', emoji: '💎', price: 2_000, days: 30, color: ['#0F5A9C', '#0B3570'] },
  { id: 'bb-anka', kind: 'bubble', name: 'Anka', emoji: '🐦‍🔥', price: 2_500, days: 30, color: ['#A34708', '#6B1F0A'] },
  { id: 'bb-aslan', kind: 'bubble', name: 'Aslan Yürekli', emoji: '🦁', price: 3_000, days: 30, color: ['#80560F', '#4F3206'] },
  // Doğum günü (owners, 6 Dec 2026): given on the birthday for that day (server/api/birthday.mjs), never sold.
  { id: 'fr-dogum-kadin', kind: 'frame', name: 'Doğum Günü Çerçevesi · Kadın', emoji: '🎂', price: 0, days: 1, color: ['#FF8FC0', '#C084FC'], gift: true },
  { id: 'fr-dogum-erkek', kind: 'frame', name: 'Doğum Günü Çerçevesi · Erkek', emoji: '🎁', price: 0, days: 1, color: ['#1E3A8A', '#F6BD60'], gift: true },
  { id: 'bb-dogum-kadin', kind: 'bubble', name: 'Doğum Günü Balonu · Kadın', emoji: '🎂', price: 0, days: 1, color: ['#B83B7E', '#7E2A8C'], gift: true },
  { id: 'bb-dogum-erkek', kind: 'bubble', name: 'Doğum Günü Balonu · Erkek', emoji: '🎁', price: 0, days: 1, color: ['#1E3A8A', '#0F2557'], gift: true },
  { id: 'id-777', kind: 'specialId', name: 'ID 777', emoji: '🔢', price: 8_000, days: null, soon: true },
  { id: 'id-2026', kind: 'specialId', name: 'ID 2026', emoji: '🔢', price: 3_000, days: null, soon: true },
  { id: 'id-1001', kind: 'specialId', name: 'ID 1001', emoji: '🔢', price: 2_000, days: null, soon: true },
  // Takma isim (owners, 25 Nov 2026): paid, "Yakında" like the Özel IDs.
  { id: 'nick-name', kind: 'specialId', name: 'Takma isim oluştur', emoji: '🏷️', price: 5_000, days: null, soon: true },
  // Ses dalgası: the ring around my seat while I talk (components/room/voice-wave.tsx draws them). Kept for good.
  { id: 'wv-sparkle', kind: 'wave', name: 'Parıltı', emoji: '✨', price: 1_500, days: null, color: ['#FFFFFF', '#3D9BFF'] },
  { id: 'wv-flame', kind: 'wave', name: 'Alev', emoji: '🔥', price: 2_500, days: null, color: ['#FF8A3D', '#FF3B30'] },
  { id: 'wv-rainbow', kind: 'wave', name: 'Gökkuşağı', emoji: '🌈', price: 3_500, days: null, color: ['#FFD60A', '#34C759'] },
  { id: 'wv-gold', kind: 'wave', name: 'Altın Halka', emoji: '💫', price: 5_000, days: null, color: ['#F6BD60', '#B7832E'] },
];
/**
 * The shop as the server has it now (Yönetim › Mağaza, lib/live/catalog-live sets it from the catalog's `shop`): its
 * frames and entry effects with their names, prices and days, and the ones the team added. Null: the compiled shop.
 */
let live: { list: Cosmetic[]; byId: Map<string, Cosmetic> } | null = null;
export function setLiveCosmetics(list: Cosmetic[] | null) {
  live = list ? { list, byId: new Map(list.map((c) => [c.id, c])) } : null;
}
/** Every shop item as it is now (the server's when it said, else compiled), in the shop's order. */
export const shopCosmetics = (): readonly Cosmetic[] => live?.list ?? COSMETICS;
export const cosmeticById = (id?: string | null) => (id ? (live?.byId.get(id) ?? COSMETICS.find((c) => c.id === id)) : undefined);

// --- Emoji & sticker market --------------------------------------------------
// Standard Unicode emoji are free for everyone; only custom-drawn stickers (assets/reactions,
// components/ReactionArt) are sold. A sticker travels in a message as a token (lib/stickers), never
// as a Unicode emoji, so typing 🦊 does not draw the paid fox sticker.

const list = (emojis: string) => emojis.split(' ');
/**
 * Free standard Unicode emoji, grouped. The emoji panel no longer has a tab of them (the phone's keyboard offers them):
 * a room still shows one over a seat when an older app sends it (components/room/live-room).
 */
export const STANDARD_EMOJI: { id: string; name: string; emojis: string[] }[] = [
  {
    id: 'faces',
    name: 'Yüzler',
    emojis: list('😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 🫠 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🫢 🤫 🤔 🫡 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 🫤 😟 🙁 😮 😯 😲 😳 🥺 🥹 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 🤡 👹 👺 👻 👽 🤖 💩 ☺️ 🫣 😵‍💫 🤧 🫯'),
  },
  {
    id: 'hands',
    name: 'Eller',
    emojis: list('👋 🤚 🖐️ ✋ 🖖 🫱 🫲 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 🫵 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 🫶 👐 🤲 🤝 🙏 ✍️ 💅 🤳 💪 🦵 🦶 🤦'),
  },
  {
    id: 'hearts',
    name: 'Kalpler',
    emojis: list('❤️ 🧡 💛 💚 💙 🩵 💜 🤎 🖤 🩶 🤍 🩷 ❤️‍🔥 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 💋 🌹 💐'),
  },
  {
    id: 'nature',
    name: 'Hayvanlar',
    emojis: list('🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐢 🐍 🦖 🐙 🦑 🦀 🐬 🐳 🦈 🐊 🦓 🦒 🐘 🐪 🐿️ 🌵 🌲 🌴 🌱 🍀 🍁 🌸 🌻 🌈 ⭐ 🌙 ☀️ ⛅ 🌧️ ❄️ 🔥 💧 🌊'),
  },
  {
    id: 'food',
    name: 'Yiyecek',
    emojis: list('🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🌽 🥕 🥐 🍞 🧀 🥚 🍳 🥞 🍔 🍟 🍕 🌭 🥪 🌮 🌯 🥙 🍝 🍜 🍣 🍤 🍦 🍩 🍪 🎂 🍰 🧁 🍫 🍬 🍭 ☕ 🍵 🧃 🥤 🧋 🍺 🍷 🥂 🍾'),
  },
  {
    id: 'activity',
    name: 'Etkinlik',
    emojis: list('⚽ 🏀 🏈 ⚾ 🎾 🏐 🎱 🏓 🥊 🎮 🕹️ 🎲 🧩 ♟️ 🎯 🎳 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🎻 🪇 💃 🎬 🎨 🎭 🎉 🎊 🎈 🎁 🧿 🎆 🎇 ✨ 🏆 🥇 🥈 🥉 🏅 🎖️'),
  },
  {
    id: 'objects',
    name: 'Nesneler',
    emojis: list('📱 💻 ⌚ 📷 🎥 📺 📻 ⏰ 💡 🔦 💸 💵 💰 💎 👑 💍 🔑 🔒 🔓 🛒 🎒 👓 🕶️ 👗 👠 🧢 📚 ✏️ 📌 📎 ✂️ 🚗 🏎️ 🛵 ✈️ 🚀 🛸 🏠 🏝️ 🗽 🇹🇷'),
  },
  {
    id: 'symbols',
    name: 'Semboller',
    emojis: list('⚜️ 💠 🪩 💯 ✅ ❌ ❓ ❗ ‼️ ⁉️ ⚠️ 🚫 💤 💢 💥 💫 💦 💨 🕳️ 💬 💭 🗯️ 🔔 🔕 🎵 🎶 ➕ ➖ ✖️ ➗ ♾️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🆗 🆒 🆕 🆓 🔝'),
  },
];

/** A custom-drawn sticker; `emoji` is the closest Unicode emoji, used only as a text fallback. */
export type Sticker = { id: string; name: string; emoji: string };
/** A sticker pack. Pack ids are the ids users bought before (the store keeps them as `emojiPacks`). */
export type StickerPack = {
  id: string;
  name: string;
  stickers: Sticker[];
  price: number;
  minVip?: number;
  animated?: boolean;
  /** Only in a room's emoji panel (Hamle: its picks act on the mics), never in a chat's panel or the shop. */
  roomOnly?: boolean;
  /** Sahne: sent only by someone on a mic, plays once over their photo; may be sold (its tab in the room's panel). */
  stage?: boolean;
  /** No longer offered (neither the emoji panel nor the shop shows it); kept so stickers already sent still draw. */
  retired?: boolean;
  /** "Yakında" (owners, 25 Nov 2026): on Çarşı's shelf with the tag, not sold; the server's Yönetim › Emojiler says. */
  soon?: boolean;
};
const st = (id: string, name: string, emoji: string): Sticker => ({ id, name, emoji });
export const STICKER_PACKS: StickerPack[] = [
  {
    // Taken out of the emoji panel (Güncelleme 4): the Emoji tab's animated faces say the same. Free, so nobody loses
    // a purchase; old messages and seat reactions with these stickers still draw.
    id: 'basic',
    name: 'Temel',
    price: 0,
    retired: true,
    stickers: [
      st('temel-gulumseme', 'Gülümseme', '😀'),
      st('temel-kahkaha', 'Kahkaha', '😂'),
      st('temel-asik', 'Aşık', '😍'),
      st('temel-duygulandim', 'Duygulandım', '🥹'),
      st('temel-mutlu', 'Mutlu', '😊'),
      st('temel-uzgun', 'Üzgün', '😢'),
      st('temel-kizgin', 'Kızgın', '😡'),
      st('temel-begendim', 'Beğendim', '👍'),
      st('temel-tesekkurler', 'Teşekkürler', '🙏'),
      st('temel-selam', 'Selam', '👋'),
      st('temel-dusunuyorum', 'Düşünüyorum', '🤔'),
      st('temel-uykulu', 'Uykulu', '😴'),
      st('oda-alkis', 'Alkış', '👏'),
      st('oda-saskin', 'Şaşkın', '😮'),
    ],
  },
  {
    // Animated faces (Google's Animated Noto Emoji, CC BY 4.0: data/art-licenses), free for everyone: the emoji
    // panel's first tab, named "Emoji" there (lib/emoji-panel), with Müzik and Hamle under them. On a mic a pick covers
    // the photo and plays (components/room/parts SeatReaction); in a chat it is a sticker that plays once.
    id: 'duygu',
    name: 'Duygular',
    price: 0,
    stickers: [
      st('duygu-kahkaha', 'Gülmekten öldüm', '😂'),
      st('duygu-yerlere-yattim', 'Yerlere yattım', '🤣'),
      st('duygu-sirit', 'Sırıttım', '😁'),
      st('duygu-asik', 'Vuruldum', '😍'),
      st('duygu-opucuk', 'Öpücük at', '😘'),
      st('duygu-sevgi', 'Sevgi dolu', '🥰'),
      st('duygu-kalbim', 'Kalbim', '❤️'),
      st('duygu-yanan-kalp', 'Yanıyorum', '❤️‍🔥'),
      st('duygu-havali', 'Havalı', '😎'),
      st('duygu-goz-kirp', 'Göz kırp', '😉'),
      st('duygu-sarildim', 'Sarıl bana', '🤗'),
      st('duygu-yalvaris', 'Lütfeeen', '🥺'),
      st('duygu-duygulandim', 'Duygulandım', '🥹'),
      st('duygu-hungur', 'Hüngür hüngür', '😭'),
      st('duygu-uyudum', 'Uyuyakaldım', '😴'),
      st('duygu-of-ya', 'Of ya', '🙄'),
      st('duygu-olamaz', 'Olamaz', '😱'),
      st('duygu-dusunceli', 'Hmm', '🤔'),
      st('duygu-afalladim', 'Afalladım', '😲'),
      st('duygu-beyin-yakti', 'Beynim yandı', '🤯'),
      st('duygu-parti', 'Parti', '🥳'),
      st('duygu-alkis', 'Alkış', '👏'),
      st('duygu-super', 'Süper', '👍'),
      st('duygu-alev', 'Alev alev', '🔥'),
      st('duygu-sinirli', 'Sinirlendim', '😡'),
      st('duygu-sus', 'Şşş', '🤫'),
      st('duygu-yildiz-goz', 'Hayran kaldım', '🤩'),
      st('duygu-eriyorum', 'Eriyorum', '🫠'),
      st('duygu-selam-dur', 'Baş üstüne', '🫡'),
      st('duygu-deli-dolu', 'Deli dolu', '🤪'),
      st('duygu-kikirdama', 'Kıkır kıkır', '🤭'),
      st('duygu-yuz-numara', 'Tam puan', '💯'),
      // Added 25 Nov 2026: owners picked them from the Animated Noto Emoji set.
      st('duygu-neseli', 'Neşeli', '😄'),
      st('duygu-tatli', 'Tatlı tatlı', '☺️'),
      st('duygu-agzim-sulandi', 'Ağzım sulandı', '🤤'),
      st('duygu-muzip', 'Muzip', '😜'),
      st('duygu-esniyorum', 'Esniyorum', '🥱'),
      st('duygu-goz-ucuyla', 'Göz ucuyla', '🫣'),
      st('duygu-basim-dondu', 'Başım döndü', '😵‍💫'),
      st('duygu-dondum', 'Dondum', '🥶'),
      st('duygu-igrenc', 'İğrenç', '🤮'),
      st('duygu-hapsu', 'Hapşu', '🤧'),
      st('duygu-hastayim', 'Hastayım', '🤒'),
      st('duygu-kaka', 'Kaka', '💩'),
      st('duygu-seytan', 'Şeytan', '😈'),
      st('duygu-hayalet', 'Hayalet', '👻'),
      st('duygu-duymadim', 'Duymadım', '🙉'),
      st('duygu-soylemem', 'Söylemem', '🙊'),
      st('duygu-kavga', 'Kavga', '🫯'),
      st('duygu-dudak', 'Dudak izi', '💋'),
      // Our own, not Noto (21 Dec 2026): the shy rose and the one sick of something.
      st('duygu-gul', 'Gül', '🌹'),
      st('duygu-gokkusagi', 'Midem bulandı', '🌈'),
    ],
  },
  {
    // Dance and music, for when the room's music plays: the same animated set as Duygular, free for everyone; in the
    // emoji panel's Emoji tab.
    id: 'muzik',
    name: 'Müzik',
    price: 0,
    stickers: [
      st('muzik-dans', 'Dans', '💃'),
      st('muzik-disko', 'Disko topu', '🪩'),
      st('muzik-eller-havaya', 'Eller havaya', '🙌'),
      st('muzik-rock', 'Rock', '🤘'),
      st('muzik-notalar', 'Notalar', '🎶'),
      st('muzik-konfeti', 'Konfeti', '🎉'),
      st('muzik-davul', 'Davul', '🥁'),
      st('muzik-gitar', 'Gitar', '🎸'),
      st('muzik-marakas', 'Marakas', '🪇'),
      st('muzik-trompet', 'Trompet', '🎺'),
      st('muzik-saksafon', 'Saksafon', '🎷'),
      st('muzik-keman', 'Keman', '🎻'),
    ],
  },
  {
    // Hamle (lib/room-moves): each pick does something on the mics. A kiss or a punch flies to the mic on my left
    // or right; the dice and Taş Kağıt Makas show a result the whole room sees. Room only, free for everyone; in the
    // emoji panel's Emoji tab.
    id: 'hamle',
    name: 'Hamle',
    price: 0,
    roomOnly: true,
    stickers: [
      st('hamle-opucuk-sol', 'Sola öpücük', '😘'),
      st('hamle-opucuk-sag', 'Sağa öpücük', '😘'),
      st('hamle-yumruk-sol', 'Sola yumruk', '🤛'),
      st('hamle-yumruk-sag', 'Sağa yumruk', '🤜'),
      st('hamle-tukur-sol', 'Sola tükür', '💦'),
      st('hamle-tukur-sag', 'Sağa tükür', '💦'),
      st('hamle-tekme-sol', 'Sola tekme', '🦶'),
      st('hamle-tekme-sag', 'Sağa tekme', '🦶'),
      st('hamle-nazar-sol', 'Sola nazar', '🧿'),
      st('hamle-nazar-sag', 'Sağa nazar', '🧿'),
      st('hamle-zar', 'Zar at', '🎲'),
      st('hamle-tkm', 'Taş Kağıt Makas', '✊'),
    ],
  },
  {
    id: 'fun',
    name: 'Eğlence',
    price: 50,
    // "Yerlere Yattım" is left out until it is redrawn: its file is the same picture as Temel's Kahkaha.
    stickers: [
      st('eglence-cilgin', 'Çılgın', '🤪'),
      st('eglence-havali', 'Havalı', '😎'),
      st('eglence-parti', 'Parti', '🥳'),
      st('eglence-palyaco', 'Palyaço', '🤡'),
      st('eglence-hayalet', 'Hayalet', '👻'),
      st('eglence-ters-gulus', 'Ters Gülüş', '🙃'),
      st('eglence-beynim-yandi', 'Beynim Yandı', '🤯'),
    ],
  },
  {
    id: 'love',
    name: 'Aşk',
    price: 80,
    stickers: [
      st('ask-kalp', 'Kalp', '❤️'),
      st('ask-iki-kalp', 'İki Kalp', '💕'),
      st('ask-opucuk', 'Öpücük', '💋'),
      st('ask-kalp-eller', 'Kalp Eller', '🫶'),
      st('ask-oklu-kalp', 'Oklu Kalp', '💘'),
      st('ask-opucuk-at', 'Öpücük At', '😘'),
      st('ask-gul', 'Gül', '🌹'),
      st('ask-donen-kalpler', 'Dönen Kalpler', '💞'),
    ],
  },
  {
    id: 'animals',
    name: 'Hayvanlar',
    price: 60,
    stickers: [
      st('hayvanlar-kopek', 'Köpek', '🐶'),
      st('hayvanlar-kedi', 'Kedi', '🐱'),
      st('hayvanlar-tilki', 'Tilki', '🦊'),
      st('hayvanlar-panda', 'Panda', '🐼'),
      st('hayvanlar-kurbaga', 'Kurbağa', '🐸'),
      st('hayvanlar-tek-boynuzlu-at', 'Tek Boynuzlu At', '🦄'),
      st('hayvanlar-penguen', 'Penguen', '🐧'),
      st('hayvanlar-ari', 'Arı', '🐝'),
    ],
  },
  {
    id: 'vip',
    name: 'VIP',
    price: 0,
    minVip: 5,
    // "Kristal" is left out until it is redrawn: its file is the same picture as "Elmas". The VIP emojis of
    // docs/GORSEL_URETIM_LISTESI.md §21 (Taçlı Kalp … Uykulu Hilal) came after the first seven.
    stickers: [
      st('vip-tac', 'Taç', '👑'),
      st('vip-elmas', 'Elmas', '💎'),
      st('vip-ates', 'Ateş', '🔥'),
      st('vip-isilti', 'Işıltı', '✨'),
      st('vip-kupa', 'Kupa', '🏆'),
      st('vip-aslan', 'Aslan', '🦁'),
      st('vip-zambak-armasi', 'Zambak Arması', '⚜️'),
      st('vip-tacli-kalp', 'Taçlı Kalp', '💖'),
      st('vip-altin-mikrofon', 'Altın Mikrofon', '🎤'),
      st('vip-kristal-gul', 'Kristal Gül', '🌹'),
      st('vip-altin-alkis', 'Altın Alkış', '👏'),
      st('vip-alevli-elmas', 'Alevli Elmas', '💎'),
      st('vip-saygi-selami', 'Saygı Selamı', '🫡'),
      st('vip-monoklu-goz-kirpma', 'Monoklu Göz Kırpma', '🧐'),
      st('vip-uykulu-hilal', 'Uykulu Hilal', '🌙'),
    ],
  },
  {
    id: 'anim',
    name: 'Animasyonlu',
    price: 150,
    animated: true,
    stickers: [
      st('animasyonlu-havai-fisek', 'Havai Fişek', '🎆'),
      st('animasyonlu-maytap', 'Maytap', '🎇'),
      st('animasyonlu-gokkusagi', 'Gökkuşağı', '🌈'),
      st('animasyonlu-patlama', 'Patlama', '💥'),
      st('animasyonlu-konfeti', 'Konfeti', '🎉'),
      st('animasyonlu-disko-topu', 'Disko Topu', '🪩'),
    ],
  },
  // The app's own sticker packs (docs/CIKARTMA_URETIM_LISTESI.md §1–5): moments standard emoji don't have. Sold in
  // the shop like the packs above (server/api/catalog.mjs 'pack-<id>').
  {
    id: 'voice',
    name: 'Ses Odası',
    price: 80,
    stickers: [
      st('oda-mikrofonda', 'Mikrofonda', '🎤'),
      st('oda-soz-istiyorum', 'Söz İstiyorum', '✋'),
      st('oda-sessizdeyim', 'Sessizdeyim', '🤐'),
      st('oda-kulakligi-taktim', 'Dinliyorum', '🎧'),
      st('oda-alkis-yagmuru', 'Alkış Yağmuru', '👏'),
      st('oda-pk-hazir', 'PK Hazır', '🥊'),
      st('oda-dj', 'DJ', '🎶'),
      st('oda-sahne-senin', 'Sahne Senin', '🫵'),
    ],
  },
  {
    id: 'tea',
    name: 'Çay Ocağı',
    price: 60,
    stickers: [
      st('cay-cay-ister-misin', 'Çay İster misin', '🍵'),
      st('cay-simit', 'Simit', '🍩'),
      st('cay-turk-kahvesi', 'Kahve Falı', '☕'),
      st('cay-nazar', 'Nazar Değmesin', '🔵'),
      st('cay-lokum', 'Lokum', '🍬'),
      st('cay-afiyet-olsun', 'Afiyet Olsun', '😋'),
      st('cay-kolay-gelsin', 'Kolay Gelsin', '💪'),
      st('cay-gecmis-olsun', 'Geçmiş Olsun', '💐'),
    ],
  },
  {
    id: 'feels',
    name: 'Duygular+',
    price: 50,
    stickers: [
      st('duygu-utandim', 'Utandım', '🙈'),
      st('duygu-kiskandim', 'Kıskandım', '😒'),
      st('duygu-eridim', 'Eridim', '🫠'),
      st('duygu-sinirden-buhar', 'Buhar Oldum', '😤'),
      st('duygu-sevincten-agliyorum', 'Sevinçten Ağlıyorum', '🥹'),
      st('duygu-kalbim-kirildi', 'Kalbim Kırıldı', '💔'),
      st('duygu-sabah-kahvesi', 'Kahvesiz Olmaz', '☕'),
      st('duygu-kafam-karisik', 'Kafam Karışık', '😵'),
    ],
  },
  {
    id: 'party',
    name: 'Kutlama',
    price: 80,
    stickers: [
      st('kutlama-dogum-gunu', 'Doğum Günü', '🎂'),
      st('kutlama-tebrikler', 'Tebrikler', '🎉'),
      st('kutlama-sampanya', 'Şerefe', '🥂'),
      st('kutlama-hediye-acti', 'Hediye Geldi', '🎁'),
      st('kutlama-yildiz', 'Yıldızsın', '⭐'),
      st('kutlama-madalya', 'Birinci', '🥇'),
      st('kutlama-dans', 'Dans', '💃'),
      st('kutlama-havai-fisek', 'Kutlu Olsun', '🎆'),
    ],
  },
  {
    // The mascot in animal costumes (Hayvanlar above is the animals themselves).
    id: 'costume',
    name: 'Maskot Hayvanlar',
    price: 100,
    stickers: [
      st('kostum-kedi', 'Kedi Kostümü', '🐱'),
      st('kostum-ayi', 'Ayıcık', '🐻'),
      st('kostum-tavsan', 'Tavşan', '🐰'),
      st('kostum-dinozor', 'Dinozor', '🦖'),
      st('kostum-ari', 'Arı', '🐝'),
      st('kostum-penguen', 'Penguen', '🐧'),
      st('kostum-tilki', 'Tilki', '🦊'),
      st('kostum-aslan', 'Aslan', '🦁'),
    ],
  },
  {
    // The penguin mascot, animated (the designer's 24 animations, 14 Nov). Each sticker moves from a sheet of frames
    // (components/sprite-sticker), on every phone and on the web.
    id: 'penguen',
    name: 'Penguen',
    price: 150,
    animated: true,
    stickers: [
      st('penguen-kahkaha', 'Kahkaha', '😂'),
      st('penguen-yerlere-yatarak-gulme', 'Yerlere Yatarak Gülme', '🤣'),
      st('penguen-aglama', 'Ağlama', '😢'),
      st('penguen-hickirarak-aglama', 'Hıçkırarak Ağlama', '😭'),
      st('penguen-kizgin', 'Kızgın', '😡'),
      st('penguen-asik', 'Aşık', '😍'),
      st('penguen-opucuk', 'Öpücük', '😘'),
      st('penguen-masum-bakis', 'Masum Bakış', '🥺'),
      st('penguen-saskin', 'Şaşkın', '😮'),
      st('penguen-utanma', 'Utanma', '😳'),
      st('penguen-uyku', 'Uyku', '😴'),
      st('penguen-goz-devirme', 'Göz Devirme', '🙄'),
      st('penguen-dans', 'Dans', '💃'),
      st('penguen-alkis', 'Alkış', '👏'),
      st('penguen-kalp', 'Kalp', '❤️'),
      st('penguen-sevgi', 'Sevgi', '🥰'),
      st('penguen-onay', 'Onay', '👍'),
      st('penguen-begenmeme', 'Beğenmeme', '👎'),
      st('penguen-selam', 'Selam', '👋'),
      st('penguen-sessiz-ol', 'Sessiz Ol', '🤫'),
      st('penguen-sarki-soyle', 'Şarkı Söyle', '🎤'),
      st('penguen-kutlama', 'Kutlama', '🎉'),
      st('penguen-sarilma', 'Sarılma', '🤗'),
      st('penguen-cosku', 'Coşku', '🤩'),
    ],
  },
  {
    // Sahne (owners, 2 Dec 2026): the owners' own animations, free, sent only by someone on a mic; each plays once over
    // the sender's photo (lib/stage-emoji). Room only, in a tab of its own.
    id: 'sahne',
    name: 'Sahne',
    price: 0,
    roomOnly: true,
    stage: true,
    stickers: [
      st('sahne-dj-panda', 'DJ Panda', '🐼'),
      st('sahne-zip-zip-tavsan', 'Zıp Zıp Tavşan', '🐰'),
      st('sahne-disco-kedi', 'Disco Kedi', '🐱'),
      st('sahne-civciv-shuffle', 'Civciv Shuffle', '🐤'),
      st('sahne-minik-ejderha', 'Minik Ejderha', '🦖'),
      st('sahne-dansci-ayicik', 'Dansçı Ayıcık', '🐻'),
      st('sahne-dj-ahtapot', 'DJ Ahtapot', '🐙'),
      st('sahne-disco-penguen', 'Disco Penguen', '🐧'),
      st('sahne-uykucu-koala', 'Uykucu Koala', '🐨'),
      st('sahne-sarkici-kurbaga', 'Şarkıcı Kurbağa', '🐸'),
      st('sahne-amigo-civciv', 'Amigo Civciv', '🐤'),
      st('sahne-mini-aslan', 'Mini Aslan', '🦁'),
      st('sahne-uzay-diskosu', 'Uzay Diskosu', '🚀'),
      st('sahne-parti-baslasin', 'Parti Başlasın', '🎉'),
      st('sahne-cak-beslik', 'Çak Beşlik', '🙌'),
      st('sahne-ritim-dueti', 'Ritim Düeti', '🎶'),
      st('sahne-bir-cay', 'Bir Çayımı İç', '☕'),
      st('sahne-barisalim-mi', 'Barışalım mı', '🌹'),
      st('sahne-kahkaha', 'Kahkaha Bulaşıcıdır', '🤣'),
      st('sahne-roman-havasi', 'Roman Havası', '🎻'),
      st('sahne-halay', 'Halay', '💃'),
      st('sahne-ankara-misket', 'Ankara Misketi', '🎉'),
      st('sahne-zeybek', 'Zeybek', '🦅'),
      st('sahne-horon', 'Horon', '🌊'),
      st('sahne-kolbasti', 'Kolbastı', '🎉'),
      st('sahne-halay-cek', 'Halay Çek (eşli)', '🤝'),
      st('sahne-horon-cek', 'Horon Çek (eşli)', '🤝'),
      st('sahne-surpriz-kutusu', 'Sürpriz Kutusu', '🎁'),
    ],
  },
];
export const ALL_STICKERS: Sticker[] = STICKER_PACKS.flatMap((p) => p.stickers);
export const stickerById = (id: string) => ALL_STICKERS.find((s) => s.id === id);
export const packOfSticker = (id: string) => STICKER_PACKS.find((p) => p.stickers.some((s) => s.id === id));
/** Packs every user has without buying (free and not VIP-gated). */
export const FREE_PACK_IDS = STICKER_PACKS.filter((p) => !p.price && !p.minVip).map((p) => p.id);

// --- Rooms: levels 1–15 ------------------------------------------------------
export const STANDARD_MICS = 10;
export const AGENCY_MICS = 15;
export const ROOM_XP_THRESHOLDS = [0, 5_000, 10_000, 25_000, 62_500, 187_500, 562_500, 1_687_500, 5_062_500, 17_718_750, 62_015_625, 217_054_688, 759_691_406, 2_658_919_922, 9_306_219_727];
// Per-level limits and rewards (update doc §1.1–1.2). `staff`: everyone who runs the room, the owner and at most
// SUPER_ADMIN_CAP Süper Yönetici included (owners, 15 Dec 2026; server/api/room-rules.mjs ROOM_STAFF_CAPS).
export const ROOM_LIMITS: { rooms: number; members: number; staff: number; djs: number }[] = [
  { rooms: 50, members: 50, staff: 3, djs: 3 },
  { rooms: 100, members: 100, staff: 4, djs: 3 },
  { rooms: 200, members: 200, staff: 5, djs: 3 },
  { rooms: 200, members: 300, staff: 6, djs: 3 },
  { rooms: 200, members: 500, staff: 7, djs: 3 },
  { rooms: 400, members: 600, staff: 8, djs: 4 },
  { rooms: 600, members: 800, staff: 9, djs: 5 },
  { rooms: 1_000, members: 1_200, staff: 10, djs: 7 },
  { rooms: 1_000, members: 1_350, staff: 11, djs: 8 },
  { rooms: 1_000, members: 1_500, staff: 12, djs: 9 },
  { rooms: 1_250, members: 1_750, staff: 13, djs: 10 },
  { rooms: 1_500, members: 2_000, staff: 14, djs: 12 },
  { rooms: 1_750, members: 2_500, staff: 15, djs: 14 },
  { rooms: 2_000, members: 3_000, staff: 16, djs: 16 },
  { rooms: 2_500, members: 5_000, staff: 20, djs: 18 },
];
export const memberLimit = (level: number) => ROOM_LIMITS[level - 1].members;
export const ROOM_LEVEL_ICONS = ['🥉', '🥉', '🥈', '🥈', '🥇', '🥇', '🏅', '🏅', '🎖️', '💜', '💜', '💎', '💎', '👑', '🔱'];

export type RoomType = 'free' | 'stage' | 'qa' | 'music' | 'event' | 'private';
export const ROOM_TYPES: { id: RoomType; name: string; emoji: string; desc: string }[] = [
  { id: 'free', name: 'Serbest sohbet', emoji: '💬', desc: 'Yetkili kullanıcılar mikrofon alabilir' },
  { id: 'stage', name: 'Sahne', emoji: '🎭', desc: 'Konuşmacı/dinleyici ayrımı, konuşma isteği gerekir' },
  { id: 'qa', name: 'Soru-cevap', emoji: '❓', desc: 'Dinleyiciler soru gönderir, moderatör seçer' },
  { id: 'music', name: 'Müzik odası', emoji: '🎵', desc: 'Müzik kontrolü, istek kuyruğu, ses araçları' },
  { id: 'event', name: 'Etkinlik odası', emoji: '📅', desc: 'Başlangıç saati, açıklama, katılım ve hatırlatma' },
  { id: 'private', name: 'Özel oda', emoji: '🔒', desc: 'Şifre/davet veya onaylı listeyle giriş' },
];
export const roomTypeInfo = (t: RoomType) => ROOM_TYPES.find((x) => x.id === t)!;

export const roomLevel = (xp: number) => {
  let lvl = 1;
  ROOM_XP_THRESHOLDS.forEach((t, i) => xp >= t && (lvl = i + 1));
  return lvl;
};
/** Mic seats (including the host seat). Absolute max 15. */
export const micCapacity = (agencyRoom: boolean, level: number) =>
  agencyRoom ? (roomLevelValues().agencyMics ?? AGENCY_MICS) : (micsAt(level) ?? Math.min(15, STANDARD_MICS + (level >= 8 ? 2 : 0) + (level >= 15 ? 3 : 0)));
/** Süper Yönetici a room may have, inside its staff, until the server says each level's (server/api/room-rules.mjs superCap). */
export const SUPER_ADMIN_CAP = 1;
/** Everyone who may run a room of `level`, the owner counted (Lv.1 3 … Lv.15 20). */
export const staffCapacity = (level: number) => ROOM_LIMITS[Math.min(Math.max(level, 1), ROOM_LIMITS.length) - 1].staff;
/** Admins (Yönetici and Süper Yönetici, the owner is not one) a room of `level` may have. */
export const adminCapacity = (level: number) => staffCapacity(level) - 1;
/** "Lv.1 odada en fazla 3 yetkili olabilir: sen, 1 Süper Yönetici ve 1 Yönetici" (as the server's refusal says it). */
export const staffCapText = (level: number, staff = staffCapacity(level), supers = SUPER_ADMIN_CAP) =>
  `Lv.${level} odada en fazla ${staff} yetkili olabilir: sen, ${supers} Süper Yönetici ve ${Math.max(0, staff - 1 - supers)} Yönetici`;
/** DJs (only the room's music, nothing else): 3, rising at the admins' rate (server/api/music.mjs DJ_LIMITS). */
export const djCapacity = (level: number) => djsAt(level) ?? ROOM_LIMITS[level - 1].djs;
// Room settings gates ("Oda Ayarları").
export const ROOM_THEMES = [
  { id: 'chat', name: 'Sohbet', emoji: '💬' },
  { id: 'pk', name: 'PK', emoji: '🥊' },
  { id: 'music', name: 'Müzik', emoji: '🎵' },
  { id: 'party', name: 'Parti', emoji: '🎉' },
  { id: 'friends', name: 'Arkadaşlık', emoji: '💜' },
] as const;
export type RoomTheme = (typeof ROOM_THEMES)[number]['id'];
export const roomThemeInfo = (t: RoomTheme) => ROOM_THEMES.find((x) => x.id === t) ?? ROOM_THEMES[0];
/** Oda şifresi, as compiled; or any VIP (soyluluk) level. The panel's: data/room-level-values rightLevel('lock'). */
export const LOCK_MIN_LEVEL = 4;
export const MIC_PERMISSION_MIN_LEVEL = 4;
export const BOSS_SEAT_MIN_LEVEL = 3;
/** Boss seat goes to the session's top gifter once they pass this many coins. */
export const BOSS_SEAT_MIN_COINS = 1_000;
export const MIC_COUNT_OPTIONS = [5, 8, 10, 12, 15];
/**
 * The room number an older server's rooms show as "ID": a hash of the room's own id, so not unique and new every time
 * its owner opens it again. The server now gives a room's ID itself (its owner's own number): roomIdText.
 */
export const roomCode = (id: string) => String(10_000_000 + ([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9_000_000, 7)));
/** A room's ID as people see it: the server's (its owner's own number, lib/live roomOf `code`), else roomCode. */
export const roomIdText = (r: { id: string; code?: string }) => (r.code && /^\d{8}$/.test(r.code) ? r.code : roomCode(r.id));

// Oda Süslemesi › Ücretsiz: the backgrounds drawn behind a room's stage, each opened by the room's level (the server
// checks it: server/api/catalog.mjs ROOM_COVERS). The pictures are the app's own sea scenes
// (components/room/stage-backdrop ROOM_BG_ART); `seed` is only the card picture older apps chose with the same id.
export const ROOM_BACKGROUNDS = [
  { id: 'bg1', name: 'Gün Batımı', seed: 'night', minLevel: 1 },
  { id: 'bg2', name: 'Gece Işığı', seed: 'neon', minLevel: 2 },
  { id: 'bg3', name: 'Derin Mavi', seed: 'sea', minLevel: 4 },
  { id: 'bg4', name: 'Turkuaz', seed: 'galaxy', minLevel: 7 },
];
/** The card picture an older app chose for a server room ('' for none or an unknown id): the lists fall back to it
 *  while the room has no uploaded cover (Oda Kapağı). */
export function roomCoverUrl(id: string | null | undefined) {
  const b = ROOM_BACKGROUNDS.find((x) => x.id === id);
  return b ? `https://picsum.photos/seed/${b.seed}/600/400` : '';
}
// Oda Süslemesi › Ücretli: backgrounds bought for a term, in step with the server (server/api/catalog.mjs ROOM_BGS;
// tests/server-catalog.test.ts). Each can be bought once its picture is in the app (stage-backdrop ROOM_BG_ART) and
// the server has it on sale; until then the shelf shows it as "yakında" (docs/GORSEL_URETIM_LISTESI.md §14).
export const ROOM_BG_PAID = [
  { id: 'rb-yildiz', name: 'Yıldızlı Gece', price: 600, days: 30 },
  { id: 'rb-neon', name: 'Neon Sokak', price: 900, days: 30 },
  { id: 'rb-konser', name: 'Konser Sahnesi', price: 900, days: 30 },
  { id: 'rb-teras', name: 'Teras Partisi', price: 1_200, days: 30 },
  { id: 'rb-galaksi', name: 'Galaksi', price: 1_200, days: 30 },
  { id: 'rb-salon', name: 'Altın Salon', price: 2_000, days: 30 },
];
/** Oda Süslemesi › Özel in the demo (a server room takes the live price and days from the server). */
export const ROOM_BG_CUSTOM = { price: 5_000, days: 30, changesPerDay: 10 };
/** The sizes a room picture is cut to before it is uploaded: the stage's portrait shape, the lists' square. */
export const ROOM_BG_SIZE = { width: 1080, height: 1920 };
export const ROOM_COVER_SIZE = { width: 800, height: 800 };
/** What a room draws behind its stage: a free or paid background by id (null: the theme's stage) or a picture.
 *  `until`: when a paid or own picture's term ends; only the room's settings get it, not everyone who reads the room. */
export type RoomBackground = { kind: 'free' | 'paid' | 'custom'; id: string | null; url: string | null; until?: string | null };

// --- Room music (licensed in-app catalog; mock) -------------------------------
export type Track = { id: string; title: string; artist: string; seconds: number };
export const MUSIC_CATALOG: Track[] = [
  { id: 'm1', title: 'Gece Mavisi', artist: 'Lisanslı Kütüphane', seconds: 184 },
  { id: 'm2', title: 'Gece Yolu', artist: 'Lisanslı Kütüphane', seconds: 201 },
  { id: 'm3', title: 'Lo-fi Çalışma', artist: 'Lisanslı Kütüphane', seconds: 240 },
  { id: 'm4', title: 'Parti Başlasın', artist: 'Lisanslı Kütüphane', seconds: 172 },
  { id: 'm5', title: 'Akustik Akşam', artist: 'Lisanslı Kütüphane', seconds: 215 },
  { id: 'm6', title: 'Dans Pisti', artist: 'Lisanslı Kütüphane', seconds: 198 },
];

// --- Support -----------------------------------------------------------------
export const TICKET_CATEGORIES = raw(['Teknik', 'Üyelik', 'Kazanç', 'Ödeme', 'Güvenlik', 'Ajans', 'Şikâyet', 'İtiraz', 'Moderasyon kararı', 'Hesap kısıtlaması', 'Ajans transferi', 'Oyun sonucu'] as const);
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export const FAQ = [
  { q: 'Jeton nasıl yüklenir?', a: 'Ben > Yükleme ekranından bir paket seçip ödeme yapabilirsin. Başarısız ödemeler bakiyeye yansımaz.' },
  { q: 'Elmasları nasıl çekerim?', a: 'Ben > Gelir > Para Çek. En az 10.000 elmas (10 USD) gerekir; ödeme yapılınca haber veririz.' },
  { q: 'Ajanstan nasıl ayrılırım?', a: 'Ajans, transferle değişir. Ajans ekranını görmüyorsan "Ajans transferi" kategorisinde bir talep aç; itiraz hakkın her zaman vardır.' },
  { q: 'Bir kullanıcıyı nasıl şikâyet ederim?', a: 'Profilinde ••• > Şikâyet et ve bir neden seç. Kimliğin karşı tarafla paylaşılmaz.' },
  { q: 'Hesabımı nasıl silerim?', a: 'Ayarlar > Hesabı sil. İki kez onay istenir; hesabın hemen kapanır ve 7 gün sonra kalıcı olarak silinir. Bu 7 gün içinde aynı hesapla giriş yaparsan geri alabilirsin. Yasal kayıtlar saklama süresi boyunca tutulur.' },
];

// --- Fan clubs ------------------------------------------------------------------------
// Points come from free actions too (follow, joining, staying, tasks); gifts are optional.
export const FAN_LEVELS = [
  { min: 0, name: 'Yeni hayran', reward: 'Kulüp rozeti' },
  { min: 20, name: 'Destekçi', reward: 'Profil rozeti' },
  { min: 60, name: 'Sadık hayran', reward: 'Özel kulüp emojileri' },
  { min: 150, name: 'Süper hayran', reward: 'Odaya girişte kulüp efekti' },
  { min: 300, name: 'Kulüp yıldızı', reward: 'Özel çerçeve ve kulüp görevleri' },
  { min: 600, name: 'Efsane hayran', reward: 'Yayıncının izniyle özel sohbet/etkinlik erişimi' },
];
export const fanLevel = (points: number) => {
  let i = 0;
  FAN_LEVELS.forEach((l, j) => points >= l.min && (i = j));
  return { index: i, current: FAN_LEVELS[i], next: FAN_LEVELS[i + 1] };
};

