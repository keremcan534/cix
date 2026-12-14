// Kazanç duyurusu (win-news.mjs, docs/HEDIYE_YONETIMI.md "Kazanç duyurusu") as Canlı ayarlar entries (live-registry.mjs,
// the room keys' shape). Pure, like the registry, so the app's tests can import it.
//
// Two floors for a Şanslı win, both needed: the multiple (how rare it was) and the coins (how big it was), so a cheap
// package's ×200 (4.000 coins) stays in its own room while an Altın Nal ×50 (25.000) reaches every room. The room's own
// strip keeps its own floor (Şanslı hediye ayarı › Duyuru çarpanı, lucky_config.announceFrom, 50×): it is the room's
// small news, this banner is everyone's, so the two are set apart.
export const WIN_NEWS_GROUP = 'Kazanç duyurusu';
const onOff = (v) => (v === '1' ? 'açık' : 'kapalı');
export const WIN_NEWS_AMOUNTS = {
  // Owners, 14 Dec 2026: "Evet, geri getir" (the banner of Güncelleme 5, gone with the retired games on 1 Dec).
  win_news_on: {
    group: WIN_NEWS_GROUP,
    field: 'winNewsOn',
    label: 'Kazanç duyurusu',
    default: 1,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: 'Açıkken Şanslı hediye ve oyunlardaki büyük kazançlar ile patlayan oda roketleri, uygulaması açık herkesin bulunduğu odada üstte bir bantla duyurulur (kişinin kendi ülkesindekiler). Adını gizleyen "Bir kullanıcı" olarak görünür. Test hesaplarının kazançları duyurulmaz. Kapalıyken hiçbiri duyurulmaz.',
    text: (a, b) => `Kazanç duyurusu: ${onOff(a)} → ${onOff(b)}.`,
  },
  win_news_lucky_min_x: {
    group: WIN_NEWS_GROUP,
    field: 'winNewsLuckyMinX',
    label: 'Kazanç duyurusu: Şanslı en az kat',
    default: 50,
    bounds: { min: 1, max: 1000, step: 1 },
    unit: ' kat',
    help: 'Şanslı hediyede bir gönderimin en büyük katı en az bu kadar ve kazancı en az aşağıdaki jeton kadarsa bütün odalarda duyurulur. Odanın kendi şeridi ayrıdır: Şanslı hediye ayarı › Duyuru çarpanı.',
    text: (a, b) => `Şanslı kazanç duyurusu en az ${a} → ${b} kat.`,
  },
  win_news_lucky_min_coins: {
    group: WIN_NEWS_GROUP,
    field: 'winNewsLuckyMinCoins',
    label: 'Kazanç duyurusu: Şanslı en az kazanç',
    default: 10_000,
    bounds: { min: 0, max: 10_000_000, step: 100, money: true },
    unit: ' jeton',
    help: 'Şanslı hediyede bir gönderimin kazancı en az bu kadar jeton olmalı (kat şartıyla birlikte). 0: yalnız kat şartı.',
    text: (a, b) => `Şanslı kazanç duyurusu en az ${a} → ${b} jeton.`,
  },
  win_news_games_on: {
    group: WIN_NEWS_GROUP,
    field: 'winNewsGamesOn',
    label: 'Kazanç duyurusu: oyunlar',
    default: 1,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: 'Açıkken oyunlarda tek seferde ödenen büyük kazançlar da duyurulur.',
    text: (a, b) => `Oyun kazancı duyurusu: ${onOff(a)} → ${onOff(b)}.`,
  },
  win_news_games_min_coins: {
    group: WIN_NEWS_GROUP,
    field: 'winNewsGamesMinCoins',
    label: 'Kazanç duyurusu: oyunda en az kazanç',
    default: 10_000,
    bounds: { min: 1, max: 10_000_000, step: 100, money: true },
    unit: ' jeton',
    help: 'Oyunda tek seferde en az bu kadar jeton kazanılınca duyurulur.',
    text: (a, b) => `Oyun kazancı duyurusu en az ${a} → ${b} jeton.`,
  },
  // Owners, 14 Dec 2026: "bu bantta odalarda patlayan roket bildirimleri de olsun".
  win_news_rocket_on: {
    group: WIN_NEWS_GROUP,
    field: 'winNewsRocketOn',
    label: 'Kazanç duyurusu: oda roketi',
    default: 1,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: 'Açıkken bir odada roket patlayınca (seviyesi dolunca) bütün odalarda "X odasında 3. seviye roket patladı" bandı çıkar; banda dokunan o odaya gider. Kilitli, şifreli ya da üyelere özel odaların roketi duyurulmaz.',
    text: (a, b) => `Roket duyurusu: ${onOff(a)} → ${onOff(b)}.`,
  },
  win_news_rocket_min_level: {
    group: WIN_NEWS_GROUP,
    field: 'winNewsRocketMinLevel',
    label: 'Kazanç duyurusu: roket en az seviye',
    default: 1,
    bounds: { min: 1, max: 5, step: 1 },
    unit: '',
    help: 'Bu seviye ve üstündeki roketler duyurulur (1: hepsi).',
    text: (a, b) => `Roket duyurusu en az ${a} → ${b}. seviye.`,
  },
};

/** Whether a Şanslı send (`best` its biggest multiple, `payout` its coins) is announced with these settings. */
export function luckyWinNews({ best, payout }, s) {
  return !!s.winNewsOn && Number(payout) > 0 && Number(best) >= s.winNewsLuckyMinX && Number(payout) >= s.winNewsLuckyMinCoins;
}
/** Whether a game's paid win (`coins`, whole) is announced. */
export function gameWinNews(coins, s) {
  return !!s.winNewsOn && !!s.winNewsGamesOn && Number(coins) > 0 && Number(coins) >= s.winNewsGamesMinCoins;
}
/** Whether a rocket launch of `level` is announced. */
export function rocketNews(level, s) {
  return !!s.winNewsOn && !!s.winNewsRocketOn && Number(level) >= s.winNewsRocketMinLevel;
}
/** A game win's multiple: its coins over the round's stakes (both in hundredths), whole, or null under ×2 / unknown. */
export function gameMult(wonCents, stakedCents) {
  const w = Number(wonCents);
  const st = Number(stakedCents);
  if (!(st > 0) || !(w > 0)) return null;
  const m = Math.floor(w / st);
  return m >= 2 ? m : null;
}
