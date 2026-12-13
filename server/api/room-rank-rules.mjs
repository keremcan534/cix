// Dinamik oda sıralaması (the owners' "SimilarClub – Dinamik Oda Sıralama Sistemi V1.0", 29 Nov 2026): the rules and the
// sum, pure. Every number is Canlı ayarlar's (live-registry.mjs RANK_AMOUNTS, group "Oda sıralaması"), so the owners tune
// the ranking without a deploy; the defaults are the document's. room-rank.mjs gathers who is in each room and what
// they did, and calls scoreRoom.
//
// A room scores up to 100 (with the defaults) from six parts, each with its points per unit, its cap and its on/off:
//   users     each person in the room (listeners too, never twice, after `minStaySec` there; not AFK)   25
//   voice     each person who talked at least `voiceMinSec` in the last `voiceWindowMin` minutes           20
//   stay      each minute of the people's average time in the room (not AFK)                               20
//   gifts     each `giftCoins` coins of gifts sent in the room in the last `giftWindowMin` minutes        15
//   chat      each person who wrote in the room's chat in the last `chatWindowMin` minutes                10
//   returning each person here now who was here in the last `returnWindowH` hours, away `returnGapMin`+  10
// A seat, VIP, the agency, the owner's level and how long the room has been open give nothing.

// Each criterion is its own card in the panel (owners, 30 Nov 2026: the one long list was hard to read): Genel, the six
// parts in the score's order (each: on or off first, then its most points, then how it counts), and Mikrofonda AFK.
const GROUP = 'Oda sıralaması';
const onOff = (group, field, label, help) => ({ group, field, label, default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: `${help} 1: açık, 0: kapalı (bu kriter puan vermez).`, text: (a, b) => `${label}: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.` });
const n = (group, field, label, def, min, max, unit, help) => ({ group, field, label, default: def, bounds: { min, max, step: 1 }, unit, help, text: (a, b) => `${label}: ${a} → ${b}${unit}.` });
/** The panel's cards (web/pages/app-finance.js SETTING_SECTIONS lists them). */
export const RANK_GROUPS = [`${GROUP} · Genel`, `${GROUP} · 1. Kullanıcı sayısı`, `${GROUP} · 2. Sesli sohbet`, `${GROUP} · 3. Odada kalma`, `${GROUP} · 4. Hediyeler`, `${GROUP} · 5. Yazılı sohbet`, `${GROUP} · 6. Tekrar gelenler`, 'Mikrofonda AFK'];
const [GEN, USERS, VOICE, STAY, GIFT, CHAT, RET, AFK] = RANK_GROUPS;

/** Canlı ayarlar entries (live-registry.mjs roomEntries): key → { group, field, label, default, bounds, unit, help, text }. */
export const RANK_AMOUNTS = {
  rank_every_sec: n(GEN, 'rankEverySec', 'Sıralama güncelleme sıklığı', 60, 15, 600, ' sn', 'Oda puanları bu kadar saniyede bir yeniden hesaplanır.'),
  rank_min_stay_sec: n(GEN, 'rankMinStaySec', 'Sayılmak için en az kalma', 60, 0, 3600, ' sn', 'Odaya giren bu kadar saniye kalmadan sayılmaz (gir-çık ile puan toplanmasın).'),
  rank_afk_min: n(GEN, 'rankAfkMin', 'AFK: hareketsizlik süresi', 10, 1, 120, ' dk', 'Uygulama arka plandaysa ya da kişi bu kadar dakikadır ekrana dokunmadıysa AFK sayılır; AFK kişi puan oluşturmaz.'),

  rank_users_on: onOff(USERS, 'rankUsersOn', 'Benzersiz kullanıcı', 'Odadaki her farklı kişi (dinleyiciler dahil) puan verir.'),
  rank_users_max: n(USERS, 'rankUsersMax', 'Benzersiz kullanıcı: en çok puan', 25, 0, 100, '', 'Bu kriterden alınabilecek en yüksek puan.'),
  rank_users_per: n(USERS, 'rankUsersPer', 'Benzersiz kullanıcı: kişi başı puan', 1, 0, 20, '', 'Odadaki her farklı kişi bu kadar puan verir.'),

  rank_voice_on: onOff(VOICE, 'rankVoiceOn', 'Aktif sesli sohbet', 'Gerçekten konuşan her farklı kişi puan verir (mikrofonun açık olması yetmez).'),
  rank_voice_max: n(VOICE, 'rankVoiceMax', 'Sesli sohbet: en çok puan', 20, 0, 100, '', 'Bu kriterden alınabilecek en yüksek puan.'),
  rank_voice_per: n(VOICE, 'rankVoicePer', 'Sesli sohbet: kişi başı puan', 2, 0, 20, '', 'Yeterince konuşan her farklı kişi bu kadar puan verir.'),
  rank_voice_min_sec: n(VOICE, 'rankVoiceMinSec', 'Sesli sohbet: en az konuşma', 30, 5, 600, ' sn', 'Bir kişinin sayılması için pencere içinde toplam bu kadar saniye konuşması gerekir.'),
  rank_voice_window_min: n(VOICE, 'rankVoiceWindowMin', 'Sesli sohbet: değerlendirme aralığı', 10, 1, 120, ' dk', 'Konuşma bu kadar dakikalık son pencerede sayılır.'),

  rank_stay_on: onOff(STAY, 'rankStayOn', 'Odada kalma süresi', 'Odadakilerin ortalama kalma süresi puan verir.'),
  rank_stay_max: n(STAY, 'rankStayMax', 'Kalma süresi: en çok puan', 20, 0, 100, '', 'Bu kriterden alınabilecek en yüksek puan.'),
  rank_stay_per_min: n(STAY, 'rankStayPerMin', 'Kalma süresi: dakika başı puan', 1, 0, 20, '', 'Ortalama kalma süresinin her dakikası bu kadar puan verir (katsayı).'),

  rank_gift_on: onOff(GIFT, 'rankGiftOn', 'Gönderilen hediyeler', 'Odada gönderilen hediyelerin jetonu puan verir.'),
  rank_gift_max: n(GIFT, 'rankGiftMax', 'Hediye: en çok puan', 15, 0, 100, '', 'Bu kriterden alınabilecek en yüksek puan; üstündeki hediyeler ek puan vermez.'),
  rank_gift_coins: n(GIFT, 'rankGiftCoins', 'Hediye: bir puan için jeton', 1000, 10, 1_000_000, ' jeton', 'Pencere içinde gönderilen hediyelerin her bu kadar jetonu 1 puandır.'),
  rank_gift_window_min: n(GIFT, 'rankGiftWindowMin', 'Hediye: değerlendirme aralığı', 30, 1, 1440, ' dk', 'Hediyeler bu kadar dakikalık son pencerede sayılır.'),

  rank_chat_on: onOff(CHAT, 'rankChatOn', 'Aktif yazılı sohbet', 'Odanın sohbetine yazan her farklı kişi puan verir.'),
  rank_chat_max: n(CHAT, 'rankChatMax', 'Yazılı sohbet: en çok puan', 10, 0, 100, '', 'Bu kriterden alınabilecek en yüksek puan.'),
  rank_chat_per: n(CHAT, 'rankChatPer', 'Yazılı sohbet: kişi başı puan', 1, 0, 20, '', 'Yazan her farklı kişi bu kadar puan verir; aynı kişinin birden çok mesajı ek puan vermez.'),
  rank_chat_window_min: n(CHAT, 'rankChatWindowMin', 'Yazılı sohbet: değerlendirme aralığı', 10, 1, 120, ' dk', 'Mesajlar bu kadar dakikalık son pencerede sayılır.'),

  rank_return_on: onOff(RET, 'rankReturnOn', 'Tekrar gelen kullanıcılar', 'Odaya daha önce gelmiş ve yeniden gelen her farklı kişi puan verir.'),
  rank_return_max: n(RET, 'rankReturnMax', 'Tekrar gelen: en çok puan', 10, 0, 100, '', 'Bu kriterden alınabilecek en yüksek puan.'),
  rank_return_per: n(RET, 'rankReturnPer', 'Tekrar gelen: kişi başı puan', 1, 0, 20, '', 'Tekrar gelen her farklı kişi bu kadar puan verir.'),
  rank_return_window_h: n(RET, 'rankReturnWindowH', 'Tekrar gelen: geriye bakılan süre', 24, 1, 168, ' sa', 'Kişi odaya bu kadar saat içinde gelmiş olmalı.'),
  rank_return_gap_min: n(RET, 'rankReturnGapMin', 'Tekrar gelen: en az ayrı kalma', 30, 1, 1440, ' dk', 'Sürekli gir-çık ile puan toplanmasın: kişi odadan en az bu kadar dakika ayrı kalıp dönmeli.'),

  rank_afk_seat_min: n(AFK, 'rankAfkSeatMin', 'Mikrofonda AFK: Balkon’a alma süresi', 60, 0, 600, ' dk', 'Mikrofonda oturup mikrofonu kapalı olan ve bu kadar dakikadır ekrana dokunmayan kişi Balkon’a alınır; 5 dakika önce uyarılır. Mikrofonu açık olan AFK sayılmaz. Oda sahibi, Patron koltuğundaki kişi, ajans sahipleri ve eski uygulamalar alınmaz. 0: kapalı.'),
  rank_afk_seat_hold_min: n(AFK, 'rankAfkSeatHoldMin', 'Mikrofonda AFK: Balkon’dan sonra bekleme', 15, 0, 240, ' dk', 'Hareketsiz kaldığı için Balkon’a alınan kişi bu kadar dakika mikrofona çıkamaz; denerse “uygulamada olmadığın için sistem tarafından mikrofondan indirildin, N dakika sonra çıkabilirsin” yazar. Süre dolmadan bir mikrofona oturursa yeniden indirilir. 0: bekleme yok.'),
};

/** The rules from a Canlı ayarlar snapshot (its fields), the document's defaults where one is missing. */
export function rankRulesOf(s) {
  return Object.fromEntries(Object.values(RANK_AMOUNTS).map((x) => [x.field, Number.isSafeInteger(s?.[x.field]) ? s[x.field] : x.default]));
}
export const RANK_DEFAULTS = rankRulesOf(null);

/** The six parts' names as the panel shows them. */
export const RANK_PARTS = { users: 'Benzersiz kullanıcı', voice: 'Sesli sohbet', stay: 'Kalma süresi', gifts: 'Hediye', chat: 'Yazılı sohbet', returning: 'Tekrar gelen' };

/**
 * A room's score from what room-rank.mjs gathered:
 *   people:    [{ user, joinedAt (ms), afk }]  everyone in the room now (bots and deleted accounts already left out)
 *   talk:      Map user → seconds talked in the voice window (only people in the room)
 *   chatters:  Set of users who wrote in the chat window (only people in the room)
 *   giftCoins: coins of gifts sent in the room in the gift window
 *   returners: Set of users here now who came back (room_returns)
 * → { score, parts: { users, voice, stay, gifts, chat, returning }, counts }
 */
export function scoreRoom({ people, talk, chatters, giftCoins, returners }, rules = RANK_DEFAULTS, now = Date.now()) {
  const r = rules;
  const settled = people.filter((p) => !p.afk && now - p.joinedAt >= r.rankMinStaySec * 1000);
  const ids = new Set(settled.map((p) => p.user));
  const cap = (on, max, v) => (on ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
  const talkers = [...talk].filter(([u, sec]) => ids.has(u) && sec >= r.rankVoiceMinSec).length;
  const avgMin = settled.length ? settled.reduce((sum, p) => sum + (now - p.joinedAt), 0) / settled.length / 60_000 : 0;
  const writers = [...chatters].filter((u) => ids.has(u)).length;
  const back = [...returners].filter((u) => ids.has(u)).length;
  const parts = {
    users: cap(r.rankUsersOn, r.rankUsersMax, ids.size * r.rankUsersPer),
    voice: cap(r.rankVoiceOn, r.rankVoiceMax, talkers * r.rankVoicePer),
    stay: cap(r.rankStayOn, r.rankStayMax, Math.floor(avgMin) * r.rankStayPerMin),
    gifts: cap(r.rankGiftOn, r.rankGiftMax, giftCoins / Math.max(1, r.rankGiftCoins)),
    chat: cap(r.rankChatOn, r.rankChatMax, writers * r.rankChatPer),
    returning: cap(r.rankReturnOn, r.rankReturnMax, back * r.rankReturnPer),
  };
  const score = Object.values(parts).reduce((a, b) => a + b, 0);
  return { score, parts, counts: { people: people.length, counted: ids.size, afk: people.filter((p) => p.afk).length, talkers, avgMin: Math.round(avgMin * 10) / 10, giftCoins, writers, returners: back } };
}

/**
 * The room list's order: pinned rooms first (their place, then the older pin), then the score, then the people, then
 * the newer room. `pin`: { position } or null; `score`: null before the first count.
 */
export function rankOrder(a, b) {
  const pa = a.pin?.position ?? Infinity;
  const pb = b.pin?.position ?? Infinity;
  if (pa !== pb) return pa - pb;
  if (a.pin && b.pin) return new Date(a.pin.createdAt) - new Date(b.pin.createdAt);
  return (b.score ?? -1) - (a.score ?? -1) || Number(b.listeners) - Number(a.listeners) || new Date(b.created_at) - new Date(a.created_at);
}
