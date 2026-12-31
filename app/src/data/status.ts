// Status systems: VIP 1–10 (SVIP, recharge experience), VIP subscription (Abonelik), Rütbe (noble, monthly title).
import type { ArtName } from '@/components/Art';

// --- VIP 1–10 (SVIP): 1 loaded coin = 1 experience point (store, Coins Bank, management load; owners 24 Nov 2026).
// keep: the month's keep amount (server/api/catalog.mjs VIP_KEEP; owners' table, 4 Dec 2026).
export const SVIP_LEVELS = [
  { level: 1, xp: 25_000, keep: 15_000, rights: 2, colors: ['#134E4A', '#0F172A'] as [string, string], emoji: '💠', art: 'svip-01' as ArtName },
  { level: 2, xp: 62_500, keep: 37_500, rights: 3, colors: ['#14532D', '#052E16'] as [string, string], emoji: '🟢', art: 'svip-02' as ArtName },
  { level: 3, xp: 125_000, keep: 68_750, rights: 4, colors: ['#065F46', '#022C22'] as [string, string], emoji: '🔷', art: 'svip-03' as ArtName },
  { level: 4, xp: 200_000, keep: 100_000, rights: 6, colors: ['#1E3A8A', '#0B1437'] as [string, string], emoji: '🔹', art: 'svip-04' as ArtName },
  { level: 5, xp: 375_000, keep: 168_750, rights: 7, colors: ['#78350F', '#1C0F05'] as [string, string], emoji: '🏵️', art: 'svip-05' as ArtName },
  { level: 6, xp: 750_000, keep: 300_000, rights: 8, colors: ['#7F1D1D', '#1F0707'] as [string, string], emoji: '🎖️', art: 'svip-06' as ArtName },
  { level: 7, xp: 2_000_000, keep: 700_000, rights: 10, colors: ['#4C1D95', '#140A2E'] as [string, string], emoji: '🔮', art: 'svip-07' as ArtName },
  { level: 8, xp: 5_000_000, keep: 1_500_000, rights: 11, colors: ['#3F3F46', '#09090B'] as [string, string], emoji: '⚜️', art: 'svip-08' as ArtName },
  { level: 9, xp: 10_500_000, keep: 2_625_000, rights: 12, colors: ['#9F1239', '#2A0510'] as [string, string], emoji: '👑', art: 'svip-09' as ArtName },
  { level: 10, xp: 20_000_000, keep: 4_000_000, rights: 14, colors: ['#BE185D', '#312E81'] as [string, string], emoji: '🌈', art: 'svip-10' as ArtName },
];
export const svipLevelOf = (xp: number) => SVIP_LEVELS.filter((l) => xp >= l.xp).length;
export type RightGroup = 'Görünüm' | 'Odada' | 'Sosyal' | 'Destek';
/** Ordered so that VIP n has the first `rights` entries (entry notice from VIP 1, gifts from VIP 2). */
export const SVIP_RIGHTS: { name: string; emoji: string; group: RightGroup; art?: ArtName; soon?: boolean }[] = [
  { name: 'Özel giriş duyurusu', emoji: '✨', group: 'Odada', art: 'ayricalik-giris-ekrani-kayan-yazi', soon: true },
  { name: 'VIP rozeti', emoji: '🎖️', group: 'Görünüm', art: 'ayricalik-svip-rozeti' },
  { name: 'Üyelere özel hediyeler', emoji: '🎁', group: 'Odada', art: 'ayricalik-svip-e-ozel-hediye' },
  { name: 'Renkli sohbet balonu', emoji: '🎨', group: 'Görünüm', art: 'ayricalik-genel-sohbet-balonu', soon: true },
  { name: 'Profil çerçevesi', emoji: '🖼️', group: 'Görünüm', art: 'ayricalik-profil-cercevesi' },
  { name: 'Puanla alışveriş', emoji: '🏪', group: 'Destek', art: 'ayricalik-puan-takas-magazasi', soon: true },
  { name: 'Profil kartı çerçevesi', emoji: '🪪', group: 'Görünüm', art: 'ayricalik-bilgi-karti-cercevesi', soon: true },
  { name: 'Hediye serisi efekti', emoji: '🔥', group: 'Odada', art: 'ayricalik-hediye-combo-skin', soon: true },
  { name: 'Kendi unvanını yaz', emoji: '✏️', group: 'Görünüm', art: 'ayricalik-diy-unvani', soon: true },
  { name: 'Sessiz ziyaret', emoji: '🥷', group: 'Sosyal', art: 'ayricalik-gizli-ziyaret' },
  { name: 'Dolu odaya girebilme', emoji: '🚪', group: 'Odada', art: 'ayricalik-tam-dolu-odalar', soon: true },
  { name: 'Mesaj çevirisi', emoji: '🔤', group: 'Sosyal', art: 'ayricalik-metin-cevirisi', soon: true },
  { name: 'Yüklemede indirim', emoji: '💸', group: 'Destek', art: 'ayricalik-yukleme-indirimi', soon: true },
  { name: 'Öncelikli destek', emoji: '🎧', group: 'Destek', art: 'ayricalik-ozel-musteri-temsilcisi', soon: true },
];

// --- Rütbe (noble): bought with coins for 30 days -------------------------------------
// Rütbe (21 Nov 2026, the owners' sample screens): five tiers bought with coins for a term (7, 30 or 90 days); the
// same tier again adds its days (at most 365 ahead), a higher one runs beside a lower one. `price` is the 30-day term
// (the one older apps buy, server/api/catalog.mjs), NOBLE_PLANS the other packages until Seviye ayarları say.
export const NOBLE_TIERS = [
  { tier: 1, name: 'Şövalye', emoji: '🛡️', art: 'asil-1-sovalye' as ArtName, price: 15_000, rights: 9, colors: ['#94A3B8', '#334155'] as [string, string] },
  { tier: 2, name: 'Vikont', emoji: '🗡️', art: 'asil-2-vikont' as ArtName, price: 60_000, rights: 15, colors: ['#2DD4BF', '#0F766E'] as [string, string] },
  { tier: 3, name: 'Kont', emoji: '⚔️', art: 'asil-3-kont' as ArtName, price: 150_000, rights: 19, colors: ['#60A5FA', '#1D4ED8'] as [string, string] },
  { tier: 4, name: 'Markiz', emoji: '🏹', art: 'asil-4-markiz' as ArtName, price: 400_000, rights: 24, colors: ['#F472B6', '#BE123C'] as [string, string] },
  { tier: 5, name: 'Dük', emoji: '🦁', art: 'asil-5-duk' as ArtName, price: 1_000_000, rights: 31, colors: ['#FCD34D', '#B45309'] as [string, string] },
];
export const NOBLE_DAYS = 30;
/** A round price in coins (server/api/levels.mjs roundPrice). */
const roundPrice = (n: number) => {
  const step = n >= 100_000 ? 1000 : 100;
  return Math.max(step, Math.round(n / step) * step);
};
/**
 * A tier's packages besides its 30-day term (server/api/levels.mjs nobleDefaultPlans): a week at its share plus about
 * 10%, three months about 14% off the week's rate.
 */
export const nobleDefaultPlans = (price: number, days = NOBLE_DAYS): { days: number; price: number }[] =>
  days === 30
    ? [
        { days: 7, price: roundPrice((price * 7) / 30 / 0.91) },
        { days: 90, price: roundPrice(price * 3 * 0.95) },
      ]
    : [];
/**
 * Every Rütbe right, in the page's order, so that tier n has the first NOBLE_TIERS[n].rights of them. `perk`: the
 * server's key for one the app really gives (Seviye ayarları may move or close it); the others are `soon`: the page
 * shows them faded with "Yakında" and doesn't count them (owners' decision, 21 Nov 2026).
 */
export const NOBLE_RIGHTS: { name: string; emoji: string; art?: ArtName; perk?: string; soon?: boolean; engine?: string; from?: number }[] = [
  { name: 'Jeton hediye et', emoji: '💗', art: 'ayricalik-jeton-hediye-et', soon: true },
  // Rütbe ayrıcalık motoru (Faz 2, 29 Nov 2026): `engine` is the server's right (server/api/rank-catalog.mjs); its
  // tier and "Yakında" come from GET /api/ranks/privilege-matrix when the server answers, `from` without it.
  { name: 'Rütbeliler listesi', emoji: '👑', art: 'ayricalik-vip-listesi', engine: 'RANK_MEMBER_LIST', from: 1 },
  // In the place of "Binekler" (owners, 23 Dec 2026: "rütbelerde olan binekleri Giriş Efekti olarak değiştir"): the tier's
  // own entrance (components/fx/entry rutbeN), listed until then as "Giriş ekranı"; one thing, one name.
  { name: 'Giriş efekti', emoji: '✨', art: 'ayricalik-giris-efekti', perk: 'entry_greeting' },
  { name: 'Rütbe nişanı', emoji: '🏅', art: 'ayricalik-asil-madalyasi', perk: 'badge' },
  { name: 'Rütbe etiketi', emoji: '🔖', art: 'ayricalik-asil-etiketi', soon: true },
  // Kademe çerçevesi: each tier's own (data/frame-art fr-rutbe-N), or the one staff link (server RANK_AVATAR_FRAME).
  { name: 'Profil çerçevesi', emoji: '🖼️', art: 'ayricalik-profil-cercevesi', perk: 'frame', engine: 'RANK_AVATAR_FRAME', from: 1 },
  { name: 'Oda kilitleme', emoji: '🔒', art: 'ayricalik-oda-kilitleme', perk: 'room_password' },
  { name: 'Seviyeleri gizle', emoji: '🙈', art: 'ayricalik-gizemli-kisi-kimligi', perk: 'hide_levels' },
  // The tier's own ring on the seat (server RANK_MIC_EFFECT, components/room/voice-wave mf-rutbe-N): open since Faz 3,
  // so no "Yakında" (owners, 18 Dec 2026).
  { name: 'Odada rütbe koltuğu', emoji: '🛋️', art: 'ayricalik-asil-koltugu', engine: 'RANK_MIC_EFFECT', from: 1 },
  { name: 'Özel arka plan', emoji: '🏞️', art: 'ayricalik-ozel-arka-plan', soon: true },
  // Rütbe Hediyeleri: lit by the server once the team has put a gift on the Rütbe shelf (until then "Yakında").
  { name: 'Özel hediyeler', emoji: '🎁', art: 'ayricalik-ozel-hediyeler', soon: true, engine: 'RANK_EXCLUSIVE_GIFT', from: 1 },
  // Faz 4: the tier's bubble in Mesajlar (components/chat-thread; lib/rank-theme), from the server's matrix.
  { name: 'Sohbet balonu', emoji: '💬', art: 'ayricalik-sohbet-balonu', engine: 'RANK_CHAT_BUBBLE', from: 2 },
  { name: 'Özel profil kartı', emoji: '🪪', art: 'ayricalik-profil-kart-cercevesi', engine: 'RANK_PROFILE_CARD', from: 1 },
  { name: 'Oda kartı', emoji: '🖼️', art: 'ayricalik-bilgi-karti-cercevesi', soon: true },
  { name: 'Oda kenarlığı', emoji: '🔲', art: 'ayricalik-oda-profil-arka-plani', soon: true },
  // Rütbe Emojileri: the emoji panel's Rütbe tab (server/api/rank-emoji.mjs); the server says which tier opens how many.
  { name: 'Özel emoji paketleri', emoji: '😊', engine: 'RANK_PREMIUM_EMOJI', from: 1 },
  { name: 'Hareketli oda kapağı', emoji: '✨', art: 'ayricalik-ozel-oda-kapagi', soon: true },
  { name: 'Renkli kullanıcı adı', emoji: '🌈', art: 'ayricalik-diy-unvani', engine: 'RANK_USERNAME_STYLE', from: 1 },
  { name: 'Sessiz ziyaret', emoji: '🥷', art: 'ayricalik-gizli-ziyaret', perk: 'silent_visit' },
  { name: 'Dolu odaya girme', emoji: '🚪', art: 'ayricalik-tam-dolu-odalar', soon: true },
  // Gizlilik (owners, 26 Nov 2026; lib/privacy-perks): the tier each opens at comes from Seviye ayarları.
  { name: 'Çevrimiçi gizlilik', emoji: '🫥', perk: 'privacy_online' },
  { name: 'Ülke dolaşımı', emoji: '🌍', art: 'ulke-tum-ulkeler', soon: true },
  { name: 'Sıralamada gizemli kimlik', emoji: '🕵️', art: 'ayricalik-gizemli-kisi-kimligi', soon: true },
  { name: 'Gizli oda girişi', emoji: '👻', art: 'ayricalik-gizli-oda-girisi', soon: true },
  { name: 'Yayın engelleme', emoji: '🔇', soon: true },
  { name: 'Aile gizliliği', emoji: '🎭', art: 'ayricalik-klan-gizliligi', soon: true },
  { name: 'Metin çevirisi', emoji: '🔤', art: 'ayricalik-metin-cevirisi', soon: true },
  { name: 'Bulunduğum odayı gizle', emoji: '🚪', art: 'ayricalik-gizli-oda-girisi', perk: 'privacy_room' },
  { name: 'Duyurularda adımı gizle', emoji: '📢', art: 'ayricalik-platform-duyurusu', perk: 'privacy_global' },
  { name: 'Profilime iz bırakılmasın', emoji: '🛡️', perk: 'privacy_marks' },
  { name: 'Profilimi gizle', emoji: '🎭', art: 'ayricalik-klan-gizliligi', perk: 'privacy_profile' },
];
export const nobleInfo = (tier: number) => NOBLE_TIERS.find((t) => t.tier === tier);

// --- What the screens list (güncelleme 6, owner's call): only the rights the real app gives today --------------
// A right marked `soon` isn't built yet (or only shows on its owner's phone): the VIP and Rütbe pages leave it out
// until it is, instead of selling it. The lists above keep their order, which the gates (hasNobleRight) read.
/** A right as a page shows it: the level (VIP) or tier (Rütbe) it opens at. */
export type ShownRight = { name: string; emoji: string; art?: ArtName; level: number };
/** Rights the server already gives from VIP 1 that the list above never named. */
const SVIP_MORE: ShownRight[] = [
  { name: 'Seviyeleri gizle', emoji: '🙈', art: 'ayricalik-gizemli-kisi-kimligi', level: 1 },
  { name: 'Oda şifresi', emoji: '🔑', art: 'ayricalik-oda-kilitleme', level: 1 },
  { name: 'VIP mağaza eşyaları', emoji: '🛍️', art: 'ayricalik-puan-takas-magazasi', level: 1 },
];
/** Where the real app gives a right earlier than its place in the list says (the VIP ring: from VIP 1). */
const SVIP_FROM: Record<string, number> = { 'Profil çerçevesi': 1 };
/** VIP 1–10 rights to show, by the level they open at. */
export const SVIP_SHOWN: ShownRight[] = [
  ...SVIP_RIGHTS.map((r, i) => ({ name: r.name, emoji: r.emoji, art: r.art, level: SVIP_FROM[r.name] ?? SVIP_LEVELS.find((l) => l.rights > i)?.level ?? 99, soon: r.soon })).filter((r) => !r.soon),
  ...SVIP_MORE,
]
  .map(({ name, emoji, art, level }) => ({ name, emoji, art, level }))
  .sort((a, b) => a.level - b.level);
/** A Rütbe right as its page shows it: the tier it opens at, and `soon` for one not built yet. */
export type NobleRight = ShownRight & { perk?: string; soon?: boolean; engine?: string };
/** Every Rütbe right by its place in the list (tier n: the first NOBLE_TIERS[n].rights). */
export const NOBLE_SHOWN: NobleRight[] = NOBLE_RIGHTS.map((r, i) => ({
  name: r.name,
  emoji: r.emoji,
  ...(r.art ? { art: r.art } : {}),
  level: r.from ?? NOBLE_TIERS.find((t) => t.rights > i)?.tier ?? NOBLE_TIERS.length,
  ...(r.perk ? { perk: r.perk } : {}),
  ...(r.engine ? { engine: r.engine } : {}),
  ...(r.soon ? { soon: true } : {}),
}));
export const hasNobleRight = (tier: number, name: string) => {
  const t = nobleInfo(tier);
  return !!t && NOBLE_RIGHTS.findIndex((r) => r.name === name) < t.rights;
};

// --- VIP subscription (store subscription, priced in TRY) -------------------------------
// `tl` is the store price and `was` the struck-through list price; the badge shows the saving. The store product is
// `vip_<days>d` (server/api/catalog.mjs VIP_SUBS, which tests/server-catalog.test.ts keeps equal); a live build buys
// it through the server (lib/live/vip).
export const VIP_PLANS = [
  { days: 7, tl: 155, was: 300, label: '7 Gün' },
  { days: 30, tl: 295, was: 1_199, label: '1 Ay' },
  { days: 90, tl: 619, was: 3_599, label: '3 Ay' },
].map((p) => ({ ...p, save: Math.floor((1 - p.tl / p.was) * 100) }));
/**
 * Comparison table; `true` / `false` render as a check / cross. Only what the server gives a subscriber today
 * (güncelleme 6): the call and match discounts, gold name, VIP medal, extra login reward and welcome box aren't built
 * yet, so the page doesn't sell them.
 */
export const VIP_COMPARE: [string, string | boolean, string | boolean][] = [
  ['Profiline bakanları gör', false, true],
  ['Seviyeleri gizle', false, true],
  ['Otomatik mesajları kapat', false, true],
  ['Profilinde abone rozeti', false, true],
];
/** "VIP Ayrıcalıkları" carousel (Ionicons names): the same rights, as above. */
export const VIP_PERKS: { name: string; desc: string; icon: string }[] = [
  { name: 'Ziyaretçiler', desc: 'Profiline bakanları gör', icon: 'eye' },
  { name: 'Seviyeleri gizle', desc: 'Cömertlik ve Yankı seviyeni gizle', icon: 'eye-off' },
  { name: 'Otomatik mesajlar', desc: 'İstediğinde kapat', icon: 'chatbubble-ellipses' },
  { name: 'Abone rozeti', desc: 'Profilinde taç görünür', icon: 'ribbon' },
];
/** "Hoş Geldin Kutusu": meant to come with every plan; the server doesn't grant it yet, so the page doesn't show it. */
export const VIP_GIFT_PACK: { name: string; emoji: string; art: ArtName; days: number; qty: number }[] = [
  { name: 'VIP Sohbet Balonu', emoji: '💬', art: 'ayricalik-sohbet-balonu', days: 7, qty: 1 },
  { name: 'VIP Giriş Efekti', emoji: '✨', art: 'ayricalik-giris-ekrani', days: 7, qty: 1 },
];

// --- Gates used across the app (written here and on the server; not settable from a panel yet) -----------------
export const GATES = {
  /** Invisible room entry: Rütbe right "Gizli oda girişi" (Albay+) */
  invisibleEntry: (noble: number) => hasNobleRight(noble, 'Gizli oda girişi'),
  /** Entry banner: Rütbe "Giriş efekti" or VIP (SVIP) "Özel giriş duyurusu" */
  entryBanner: (svip: number, noble: number) => noble >= 1 || svip >= 1,
  // Room lock: the server's perk table, any source (lib/levels-live-core hasPerkLive 'room_password').
};

// --- Recharge packs (TRY, store prices) -------------------------------------------------
// Owners, 24 Nov 2026: 1.000 coins = 220 TL in every pack, and Google Play sells nothing above 11.000 TL in Türkiye,
// so the nine packs run from 1.000 to 50.000 coins (server/api/catalog.mjs PACKS). `tl` is the list price; a live
// build shows the store's own price. The ids of the packs that stayed keep their coins; new sizes took new ids.
const PACK_LIST: { id: string; coins: number; tl: number; firstBonus?: number }[] = [
  { id: 'p1', coins: 1_000, firstBonus: 1_000, tl: 220 },
  { id: 'p10', coins: 2_500, tl: 550 },
  { id: 'p2', coins: 5_000, firstBonus: 2_500, tl: 1_100 },
  { id: 'p11', coins: 7_500, tl: 1_650 },
  { id: 'p3', coins: 10_000, tl: 2_200 },
  { id: 'p12', coins: 15_000, tl: 3_300 },
  { id: 'p4', coins: 20_000, tl: 4_400 },
  { id: 'p13', coins: 30_000, tl: 6_600 },
  { id: 'p5', coins: 50_000, tl: 11_000 },
];
export const RECHARGE_PACKS = PACK_LIST.map((p) => ({ ...p, price: `${p.tl.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL` }));
export type RechargePack = (typeof RECHARGE_PACKS)[number] & { bonus?: number };
