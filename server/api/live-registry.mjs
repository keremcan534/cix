// Canlı ayarlar (live settings): the keys the owner may change from the admin panel without a deploy, each with
// its type, bounds, default and the rule for when a change needs a second "emin misin?", plus the small sums the
// money handlers and the app share. Pure: no database and no core.mjs, so the app's tests can import it the way
// they import catalog.mjs. The defaults are today's constants and .env values, so an empty live_settings table
// changes nothing. The table, the in-memory snapshot and the admin routes are in live-settings.mjs.
//
// Never here, by design (they change only with a deploy or elsewhere): level thresholds and perks (Seviye ayarları,
// levels.mjs), the age limits and the 1:1 coin-to-diamond ratio, diamond lock
// hours, test and sandbox flags, TEST_DAILY, pack coins / product ids / TL prices (Play Console owns the price),
// gift prices (installed apps show the compiled price), the SMS provider and every secret.
//
// Values: null always means "back to the default". A set (features_off, gifts_hidden, shop_hidden, packs_hidden, rewards_off) is kept in
// its options' order, and an empty set is stored as null. Money rules: the exchange rate moves at most ±10 % per
// save, withdrawal limits can only go down from today's values.
import { COIN_VALUE_TL, EXCHANGE, GIFTS, PACKS, PAYOUT_USD_TRY, SHOP, WHOLESALE_TL, WITHDRAW, exchangeCoins, packsSetUp, payoutTl, tlOfCoins, wholesaleTl } from './catalog.mjs';
import { REMINDER_KINDS, REMINDER_LABEL } from './event-rules.mjs';
import { ASSISTANT_FIELDS, ASSISTANT_KINDS, ASSISTANT_TEXTS, CHEST_MIN_CONTRIBUTION, FAMILY_CATEGORIES, FAMILY_CHESTS, FAMILY_PERMS, FAMILY_RANKS, FAMILY_TASKS, FAMILY_THEMES, FAMILY_LEVELS, MEMBER_LEVELS, AKP_SOURCES, stepsOf, capacitiesOf, levelNamesOf, CHEST_TIERS, MONUMENT_STAGES, risingOf, amountsOf } from './family-rules.mjs';
import { MEDAL_RULES, TITLE_RULES } from './profile-rules.mjs';
import { HOST_BONUS_DEFAULT, HOST_BONUS_MIN } from './host-bonus-rules.mjs';
import { MARK_HOURS } from './profile-mark-rules.mjs';
import { LEVELS as BOND_LEVELS, levelsOf as bondLevelsOf } from './bond-rules.mjs';
import { AUTO_CHAT, AUTO_PARTS, AUTO_PART_LABEL, AUTO_PART_OFF, AUTO_TEXTS, NOTICE_CATEGORIES, NOTICE_LABEL, linesOf } from './auto-chat-rules.mjs';
import { GLOBAL_GIFT_AMOUNTS } from './global-gift-rules.mjs';
import { LUCKY_AMOUNTS } from './lucky-live-rules.mjs';
import { WIN_NEWS_AMOUNTS } from './win-news-rules.mjs';
import { DANCE_AMOUNTS } from './dance-rules.mjs';
import { NEARBY_AMOUNTS } from './nearby-rules.mjs';
import { GAME_API_AMOUNTS } from './game-provider-rules.mjs';
import { RANK_AMOUNTS } from './room-rank-rules.mjs';
import { REL_AMOUNTS, REL_ANNIVERSARIES, REL_LEVELS, REL_STORY_STEPS, REL_TITLES, relAnniversaryListOf, relLevelsOf, relStoryStepsOf, relTitlesOf } from './relationship-rules.mjs';
import { SHOP_PLAN_AMOUNTS } from './shop-plan-rules.mjs';
import { RIVAL_APPS, rivalListOf } from './rival-apps.mjs';
import { SUPPORT_AI_AMOUNTS } from './support-ai-rules.mjs';
import { BIRTHDAY_AMOUNTS, BIRTHDAY_TEXTS } from './birthday-rules.mjs';
import { CALENDAR_AMOUNTS } from './calendar-rules.mjs';
import { CONDITION_MAX, HOST_TASKS, HOST_TASKS_DEFAULT, PERIOD_LABEL, REWARD_MAX, goalMax } from './host-tasks-rules.mjs';

/** Every feature that can be switched off (features.mjs ROUTES). A stored list naming one no longer here still loads. */
export const FEATURES = ['gifts', 'purchases', 'topup', 'exchange', 'jeton', 'dm', 'rooms', 'withdraw', 'shop', 'iliski', 'tables', 'beauty', 'nearby'];
export const FEATURE_LABEL = {
  gifts: 'Hediye',
  purchases: 'Jeton satın alma',
  topup: 'Jeton yükleme',
  exchange: 'Elmas çevirme',
  jeton: 'Coins Bank',
  dm: 'Mesajlar',
  rooms: 'Odalar',
  withdraw: 'Para çekme',
  shop: 'Mağaza',
  // İlişki (Faz 6): new proposals and İlişki Merkezi's writes stop; relationships, their points and history stay.
  iliski: 'İlişki',
  // Oyun masası (tables.mjs): no new table, seat or hand; one being played ends.
  tables: 'Oyun masası',
  // The camera panel (app: components/beauty): only the app's; no route of its own.
  beauty: 'Güzellik ve filtre',
  // Yakındakiler by the phone's approximate location (nearby.mjs); off, by the profile cities.
  nearby: 'Yakındakiler (telefon konumu)',
};
/**
 * The app's emergency stop (live-settings-format.ts MONEY_STOP) as admin builds before the shop moved to the
 * server save it: when all five are off, Mağaza is off too, so the stop covers it from the day it ships.
 */
export const MONEY_STOP = ['gifts', 'topup', 'exchange', 'jeton', 'withdraw'];
/** What a switched-off feature's calls answer (503), old apps included. */
export const OFF_MESSAGE = 'Bu özellik geçici olarak kapalı';

/** A value the registry refuses, with the Turkish reason; live-settings.mjs answers it as a 400. */
export class LiveError extends Error {}
const bad = (msg) => {
  throw new LiveError(msg);
};

// --- .env: the config the app had before live settings (features.mjs) -----------------------------------------
/** "a, B,,c" → ['a', 'b', 'c']. */
export const listOf = (s) =>
  String(s ?? '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
const VERSION_RE = /^\d+(\.\d+){0,2}$/;

/** The app config from `e` (the environment): APP_MIN_VERSION, APP_UPDATE_URL(_IOS), APP_NOTICE, FEATURES_OFF. Bad values are left out. */
export function configOf(e = process.env) {
  const min = String(e.APP_MIN_VERSION ?? '').trim();
  const url = String(e.APP_UPDATE_URL ?? '').trim();
  const ios = String(e.APP_UPDATE_URL_IOS ?? '').trim();
  return {
    minVersion: VERSION_RE.test(min) ? min : null,
    updateUrl: /^https:\/\/\S+$/.test(url) ? url : null,
    // iPhone's own (its App Store page): APP_UPDATE_URL is Google Play's or an APK, which an iPhone can't open.
    updateUrlIos: /^https:\/\/\S+$/.test(ios) ? ios : null,
    notice: String(e.APP_NOTICE ?? '').trim().slice(0, 300) || null,
    featuresOff: [...new Set(listOf(e.FEATURES_OFF).filter((f) => FEATURES.includes(f)))],
  };
}

/** OTP_GLOBAL_PER_HOUR as features.mjs reads it: empty or invalid = 300, 0 = no SMS at all. */
const perHourOf = (v) => {
  const t = String(v ?? '').trim();
  const n = t === '' ? 300 : Number(t);
  return Number.isSafeInteger(n) && n >= 0 ? n : 300;
};

/** Canlı ayarlar › Yönetim sitesi: https://…, at most 200 characters. */
const SITE_RE = /^https:\/\/[^\s/]+\.[^\s]{2,}$/;
const siteOf = (v) => {
  const s = String(v ?? '').trim();
  return s.length <= 200 && SITE_RE.test(s) ? s : '';
};

/** The room entry notice as the app had it compiled (app/src/components/room/live-room.tsx, 28 Nov 2026). */
export const ROOM_RULES_NOTICE = 'Müstehcen, şiddet içeren ve yasa dışı içerik yasak. Görürsen kişinin kartından şikâyet et.';
/**
 * Reklam şikâyeti (ad-reports.mjs, owners 16 Dec 2026): what makes a reported chat line "another app's ad", beside the
 * contact filter. Words and phrases, comma separated; the owners add the other apps' names in the panel. The default
 * names no app: only the ways people invite others elsewhere.
 */
export const AD_TERMS = 'uygulamaya gel, uygulamasına gel, uygulamaya gelin, uygulamayı indir, uygulamasını indir, uygulamayı yükle, davet kodu, referans kodu, davet linki, play store, app store, apk, başka uygulama, bizim uygulama';
/** Words of chance play the new app must never get from the server (test/app-words.test.mjs has the full list). */
const STORE_WORDS = /casino|kasino|jackpot|lucky|kumar|bahis|rulet|poker|piyango|gambl|wager|lottery|şanslı|oyun salonu|rüzgâr gülü|pachinko|bilye/iu;

/** What each key means when it is null (or has no row): today's constants and the .env values of `e`. */
export function defaultsOf(e = process.env) {
  const cfg = configOf(e);
  return {
    features_off: [],
    test_ids: '',
    // Cihaz güvenliği (device-env.mjs): who may still sign in on an emulator; the switches are DEVICE_ENV_AMOUNTS.
    emulator_allow_ids: '',
    ...Object.fromEntries(Object.entries(DEVICE_ENV_AMOUNTS).map(([k, x]) => [k, x.default])),
    kasa_bank_ids: '10100002',
    room_rules_notice: ROOM_RULES_NOTICE,
    ad_terms: AD_TERMS,
    rival_apps: RIVAL_APPS,
    notice: cfg.notice,
    min_version: cfg.minVersion,
    // The deploy writes ADMIN_SITE (server.yml) once the finance panel it put up has all of Yönetim's pages.
    admin_site: siteOf(e.ADMIN_SITE),
    campaign: null,
    gifts_hidden: [],
    shop_hidden: [],
    packs_hidden: [],
    pack_setup: null,
    exchange_usd_try: EXCHANGE.usdTry,
    coin_value_tl: COIN_VALUE_TL,
    jeton_wholesale_tl: WHOLESALE_TL,
    payout_usd_try: PAYOUT_USD_TRY,
    diamonds_per_usd: EXCHANGE.diamondsPerUsd,
    host_weekly_bonus: HOST_BONUS_DEFAULT,
    host_tasks: HOST_TASKS_DEFAULT,
    withdraw_max_diamonds: WITHDRAW.maxDiamonds,
    withdraw_weekly_diamonds: WITHDRAW.weeklyDiamonds,
    otp_global_per_hour: perHourOf(e.OTP_GLOBAL_PER_HOUR),
    ...Object.fromEntries(Object.entries(ONE_ON_ONE).map(([k, x]) => [k, x.default])),
    // Çantam (backpack.mjs): the demo gives one Kalp as the task reward.
    backpack_call_task: 1,
    rewards_off: [],
    ...Object.fromEntries(Object.entries(REWARD_AMOUNTS).map(([k, x]) => [k, x.default])),
    // API oyunları (game-providers.mjs): game-provider-rules.mjs's numbers.
    ...Object.fromEntries(Object.entries(GAME_API_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Oda süslemesi (room-decor.mjs): both paid parts on, Özel süsleme 5.000 jeton for 30 days.
    room_decor_off: [],
    ...Object.fromEntries(Object.entries(DECOR_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Odalar: a room without its staff closes after 5 minutes (room-autoclose.mjs); Patron koltuğu 25.000 jeton, 10
    // dakika (boss-seat.mjs). The owner's numbers (Güncelleme 4).
    ...Object.fromEntries(Object.entries(ROOM_AMOUNTS).map(([k, x]) => [k, x.default])),
    ...Object.fromEntries(Object.entries(FINANCE_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Çift onay is off by default (owners, 13 Dec 2026: "2 yönetici onayı zor, ekip lazım buna sürekli"): one admin saves.
    // FINANCE_TWO_PERSON=1 in the server's own .env starts it on; the panel turns it on any time (off again only as a super admin).
    finance_two_person: e.FINANCE_TWO_PERSON === '1' ? 1 : FINANCE_AMOUNTS.finance_two_person.default,
    // Para çekmede iki kişili onay: off by default too (same day); WITHDRAW_TWO_PERSON=1 starts it on.
    withdraw_two_person: e.WITHDRAW_TWO_PERSON === '1' ? 1 : 0,
    // No end day: leading a big enough family keeps making a streamer (streamer-rule.mjs familyOwnerSql).
    family_owner_streamer_ends: null,
    // No day: "Kadın" shows on every account that chose it (woman-rule.mjs).
    woman_verify_from: null,
    // No day: every streamer's earnings are written, verified or not (earning-rule.mjs).
    woman_earn_from: null,
    // No day: Görüntülü mikrofonlar open only by hand (room_video_on).
    room_video_from: null,
    // Bağlar's level steps (bond-rules.mjs LEVELS), as the panel writes them.
    bond_levels: BOND_LEVELS.join(', '),
    // Aile's game (FAMILY_AMOUNTS): family-rules.mjs's numbers.
    ...Object.fromEntries(Object.entries(FAMILY_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Aile Faz 1: the ranks' names and the categories as family-rules.mjs has them.
    family_rank_names: FAMILY_RANKS.map((r) => r.name).join(', '),
    family_categories: FAMILY_CATEGORIES.join(', '),
    // Aile Asistanı (Faz 2): every kind on, the spec's words.
    family_assistant_off: [],
    ...Object.fromEntries(ASSISTANT_KINDS.map((k) => [`family_assistant_${k}`, ASSISTANT_TEXTS[k]])),
    // Aile gelişimi (Faz 3): off until the owners open it; the spec's numbers and tables.
    ...Object.fromEntries(Object.entries(GROWTH_AMOUNTS).map(([k, x]) => [k, x.default])),
    family_level_xp: FAMILY_LEVELS.map((l) => l.xp).join(', '),
    family_level_capacity: FAMILY_LEVELS.map((l) => l.capacity).join(', '),
    family_level_names: FAMILY_LEVELS.map((l) => l.name).join(', '),
    family_member_level_akp: MEMBER_LEVELS.map((l) => l.akp).join(', '),
    family_member_level_names: MEMBER_LEVELS.map((l) => l.name).join(', '),
    // Aile güvenliği (Faz 6): the scan on (it only flags).
    ...Object.fromEntries(Object.entries(GUARD_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Aile ekosistemi (Faz 5): off until the owners open it; the spec's stages.
    ...Object.fromEntries(Object.entries(ECO_AMOUNTS).map(([k, x]) => [k, x.default])),
    family_monument_goals: MONUMENT_STAGES.map((s) => s.goal).join(', '),
    family_monument_axp: MONUMENT_STAGES.map((s) => s.axp).join(', '),
    family_monument_abp: MONUMENT_STAGES.map((s) => s.abp).join(', '),
    // Aile rekabeti (Faz 4): off until the owners open it.
    ...Object.fromEntries(Object.entries(COMPETE_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Oda seviyeleri and Vitrin (ROOM_LEVEL_AMOUNTS, BADGE_AMOUNTS): room-rules.mjs's and profile-rules.mjs's numbers.
    ...Object.fromEntries(Object.entries(ROOM_LEVEL_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Dinamik oda sıralaması (room-rank-rules.mjs RANK_AMOUNTS): the owners' document's numbers.
    ...Object.fromEntries(Object.entries(RANK_AMOUNTS).map(([k, x]) => [k, x.default])),
    // İlişki (relationship-rules.mjs REL_AMOUNTS): the owners' decisions of 29 Nov 2026; the Kalp Seviyeleri' steps and
    // titles as the panel writes them.
    ...Object.fromEntries(Object.entries(REL_AMOUNTS).map(([k, x]) => [k, x.default])),
    rel_levels: REL_LEVELS.join(', '),
    rel_level_titles: REL_TITLES.join(', '),
    rel_anniversaries: REL_ANNIVERSARIES.join(', '),
    rel_story_steps: REL_STORY_STEPS.join(', '),
    // Çarşı'da otomatik süre paketleri (shop-plan-rules.mjs SHOP_PLAN_AMOUNTS): 7 gün %35, 15 gün %60.
    ...Object.fromEntries(Object.entries(SHOP_PLAN_AMOUNTS).map(([k, x]) => [k, x.default])),
    ...Object.fromEntries(Object.entries(BADGE_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Etkinlik Merkezi (events.mjs): every room owner may apply; 30 minutes ahead at least, 3 hours, 500 places.
    ...Object.fromEntries(Object.entries(EVENT_RULES).map(([k, x]) => [k, x.default])),
    // Every reminder on: 1 hour and 15 minutes before, and at the start.
    event_reminders_off: [],
    // Global hediye (global-gifts.mjs): from 300.000 coins, one announcement every 10 seconds (the owners, Güncelleme 7).
    ...Object.fromEntries(Object.entries(GLOBAL_GIFT_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Şanslı hediye (lucky.mjs): off until the owners switch it on (lucky-live-rules.mjs).
    ...Object.fromEntries(Object.entries(LUCKY_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Kazanç duyurusu (win-news.mjs): on, as before the games left (owners, 14 Dec 2026).
    ...Object.fromEntries(Object.entries(WIN_NEWS_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Dans Pisti (dance.mjs): off until every level's dance is there.
    ...Object.fromEntries(Object.entries(DANCE_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Yakındakiler (nearby.mjs): how far it looks.
    ...Object.fromEntries(Object.entries(NEARBY_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Destek'te yapay zekâ yanıtı (support-ai-rules.mjs SUPPORT_AI_AMOUNTS): off; its limits in dollars.
    ...Object.fromEntries(Object.entries(SUPPORT_AI_AMOUNTS).map(([k, x]) => [k, x.default])),
    // Otomatik mesaj (auto-chat-rules.mjs): the spec's numbers and texts, every part on, every SimilarClub Sistem notice on.
    auto_chat_off: [],
    ...Object.fromEntries(Object.entries(AUTO_CHAT).map(([k, x]) => [k, x.default])),
    ...Object.fromEntries(Object.entries(AUTO_TEXTS).map(([k, x]) => [k, x.default])),
    system_notices_off: [],
    // Doğum günü (birthday-rules.mjs): off until the owners switch it on; the message as the owners asked.
    ...Object.fromEntries(Object.entries(BIRTHDAY_AMOUNTS).map(([k, x]) => [k, x.default])),
    ...Object.fromEntries(Object.entries(BIRTHDAY_TEXTS).map(([k, x]) => [k, x.default])),
    // Takvim ve Özel Günler (calendar-rules.mjs): off until the owners open it.
    ...Object.fromEntries(Object.entries(CALENDAR_AMOUNTS).map(([k, x]) => [k, x.default])),
  };
}
/**
 * 1v1 (one-on-one.mjs): the prices in coins (the earner gets as many diamonds), the free matches and the heart
 * levels that open calls. key → [field, label, default, bounds, unit, sentence]. The streamer prices are the owners'
 * of 25 Nov 2026 (in diamonds, 1 coin = 1 diamond): a message 12, a voice call 100, a video call 190, a video match 100
 * and a voice match 60 a minute; any whole number (a message of 12 isn't a multiple of 10).
 */
const ONE = 'Birebir ve eşleşme';
const price = (max) => ({ min: 0, max, step: 1, money: true });
const ONE_ON_ONE = {
  dm_price: { field: 'dmPrice', label: 'Mesaj ücreti', default: 12, bounds: price(10_000), unit: ' jeton', help: 'Yayıncıya karşılıklı takip olmadan gönderilen her mesaj. Yayıncı aynı kadar elmas kazanır (1 jeton = 1 elmas). 0: ücretsiz.', text: (a, b) => `Mesaj başı ${a} → ${b} jeton.` },
  dm_photo_price: { field: 'dmPhotoPrice', label: 'Ücretli fotoğraf', default: 120, bounds: price(100_000), unit: ' jeton', help: 'Onaylı yayıncının mesajda gönderdiği ücretli fotoğrafı açmanın ücreti. Yayıncı aynı kadar elmas kazanır (1 jeton = 1 elmas). Açılmayan fotoğraf 2 dakikada silinir. 0: kapalı.', text: (a, b) => `Ücretli fotoğraf ${a} → ${b} jeton.` },
  // Sesli mesaj (owners, 17 Dec 2026; messages.mjs): the switch and a voice message's longest length. Off: newer apps
  // hide the microphone and the server refuses new ones; those sent before still play.
  dm_voice_on: { field: 'dmVoiceOn', label: 'Mesajda sesli mesaj', default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: birebir sohbette basılı tutup sesli mesaj gönderilebilir (yeni uygulamalarda). 0: mikrofon düğmesi görünmez, yeni sesli mesaj gönderilemez; gönderilmiş olanlar dinlenmeye devam eder. Sesli mesaj, yazılı mesajla aynı kurallara uyar (engelleme, mesaj izinleri, mesaj ücreti, geri alma, şikâyet).', text: (a, b) => `Mesajda sesli mesaj: ${Number(a) === 1 ? 'açık' : 'kapalı'} → ${Number(b) === 1 ? 'açık' : 'kapalı'}.` },
  // Sesli mesaj taraması (owners, 18 Dec 2026; dm-voice-scan.mjs): a voice message's words through the contact filter.
  dm_voice_scan_on: { field: 'dmVoiceScanOn', label: 'Sesli mesaj taraması', default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: birebir ve aile sohbetindeki sesli mesajlar yazıya çevrilip (OpenAI, en ucuz model) yazılı mesajla aynı iletişim filtresinden geçer; numara, IBAN, hesap adı söyleyen kayıt gönderilmez ve İletişim reddi olarak sayılır. Servis o an yanıt vermezse mesaj gider, sonra taranır; bilgi çıkarsa iki taraftan da geri alınır. Yalnız ses kaydı gider (ad, ID gitmez). Sunucuda OPENAI_API_KEY yoksa açık olsa da çalışmaz. 0: kapalı.', text: (a, b) => `Sesli mesaj taraması: ${Number(a) === 1 ? 'açık' : 'kapalı'} → ${Number(b) === 1 ? 'açık' : 'kapalı'}.` },
  dm_voice_seconds: { field: 'dmVoiceSeconds', label: 'Sesli mesaj en uzun (saniye)', default: 60, bounds: { min: 5, max: 180, step: 5 }, unit: ' saniye', help: 'Birebir sohbette bir sesli mesaj en çok bu kadar saniye olabilir. Kayıt bu sürede kendiliğinden durup gönderilir.', text: (a, b) => `Sesli mesaj en çok ${a} → ${b} saniye.` },
  call_voice_price: { field: 'callVoice', label: 'Sesli arama (dakika)', default: 100, bounds: price(100_000), unit: ' jeton', help: 'Yayıncıyla sesli aramanın dakikası. Yayıncı aynı kadar elmas kazanır (1 jeton = 1 elmas).', text: (a, b) => `Sesli arama dakikası ${a} → ${b} jeton. Süren aramalar başladıkları fiyatla devam eder.` },
  call_video_price: { field: 'callVideo', label: 'Görüntülü arama (dakika)', default: 190, bounds: price(100_000), unit: ' jeton', help: 'Yayıncıyla görüntülü aramanın dakikası. Yayıncı aynı kadar elmas kazanır (1 jeton = 1 elmas).', text: (a, b) => `Görüntülü arama dakikası ${a} → ${b} jeton. Süren aramalar başladıkları fiyatla devam eder.` },
  call_free: { field: 'callFree', label: 'Ücretsiz arama (24 saatte)', default: 3, bounds: { min: 0, max: 20, step: 1 }, unit: '', help: 'Kimsenin kazanmadığı aramalarda (yayıncı olmayan iki kişi ya da iki yayıncı) arayanın 24 saatte kullanabileceği ücretsiz arama. Her arama 1 hak.', text: (a, b) => `24 saatte ${a} → ${b} ücretsiz arama.` },
  call_free_seconds: { field: 'callSeconds', label: 'Ücretsiz arama süresi (saniye)', default: 58, bounds: { min: 15, max: 600, step: 1 }, unit: ' saniye', help: 'Ücretsiz bir arama en çok bu kadar sürer.', text: (a, b) => `Ücretsiz arama en çok ${a} → ${b} saniye sürer.` },
  call_plain_voice_price: { field: 'callPlainVoice', label: 'Sesli arama, hak bitince (dakika)', default: 600, bounds: price(100_000), unit: ' jeton', help: 'Kimsenin kazanmadığı sesli aramada ücretsiz hak bitince dakikası. Arayan öder.', text: (a, b) => `Hak bitince sesli arama dakikası ${a} → ${b} jeton.` },
  call_plain_video_price: { field: 'callPlainVideo', label: 'Görüntülü arama, hak bitince (dakika)', default: 750, bounds: price(100_000), unit: ' jeton', help: 'Kimsenin kazanmadığı görüntülü aramada ücretsiz hak bitince dakikası. Arayan öder.', text: (a, b) => `Hak bitince görüntülü arama dakikası ${a} → ${b} jeton.` },
  match_voice_price: { field: 'matchVoice', label: 'Sesli eşleşme (dakika)', default: 60, bounds: price(100_000), unit: ' jeton', help: 'Ücretsiz eşleşme hakkı bitince sesli eşleşmenin dakikası. Karşıdaki yayıncıysa aynı kadar elmas kazanır (1 jeton = 1 elmas).', text: (a, b) => `Sesli eşleşme dakikası ${a} → ${b} jeton.` },
  match_video_price: { field: 'matchVideo', label: 'Görüntülü eşleşme (dakika)', default: 100, bounds: price(100_000), unit: ' jeton', help: 'Ücretsiz eşleşme hakkı bitince görüntülü eşleşmenin dakikası. Karşıdaki yayıncıysa aynı kadar elmas kazanır (1 jeton = 1 elmas).', text: (a, b) => `Görüntülü eşleşme dakikası ${a} → ${b} jeton.` },
  call_charge_after_seconds: { field: 'callChargeAfter', label: 'İlk dakika kaçıncı saniyede kesilir', default: 10, bounds: { min: 0, max: 59, step: 1 }, unit: ' saniye', help: 'Ücretli arama ve eşleşmede (sesli, görüntülü) görüşme bu süreyi geçerse ödeyenden tam 1 dakikanın jetonu kesilir; daha kısa süren görüşme ücretsizdir. Sonraki dakikalar 60., 120. … saniyede başında kesilir.', text: (a, b) => `İlk dakika ${a} → ${b}. saniyeden sonra kesilir.` },
  call_earn_after_seconds: { field: 'callEarnAfter', label: 'Kazanç için en kısa görüşme', default: 30, bounds: { min: 0, max: 59, step: 1 }, unit: ' saniye', help: 'Yayıncı ilk dakikanın elmasını yalnız görüşme bu süreyi geçerse kazanır. Daha kısa süren ama kesme süresini geçen görüşmede ödenen 1 dakika kimseye elmas olmaz, sistemde kalır; ajansa komisyon doğmaz. Kesme süresinden kısa yazılırsa kesme süresi geçerlidir.', text: (a, b) => `Kazanç için en kısa görüşme ${a} → ${b} saniye.` },
  match_free: { field: 'matchFree', label: 'Ücretsiz eşleşme (24 saatte)', default: 3, bounds: { min: 0, max: 20, step: 1 }, unit: '', help: 'Yayıncı olmayan herkesin 24 saatte kullanabileceği ücretsiz eşleşme.', text: (a, b) => `24 saatte ${a} → ${b} ücretsiz eşleşme.` },
  match_free_seconds: { field: 'matchSeconds', label: 'Ücretsiz eşleşme süresi (saniye)', default: 58, bounds: { min: 15, max: 600, step: 1 }, unit: ' saniye', help: 'Ücretsiz bir eşleşme en çok bu kadar sürer.', text: (a, b) => `Ücretsiz eşleşme en çok ${a} → ${b} saniye sürer.` },
  greet_daily_women: { field: 'greetDaily', label: 'Kadınların günlük selam hakkı', default: 40, bounds: { min: 0, max: 1000, step: 1 }, unit: ' selam', help: 'Bir kadın günde (Türkiye saatiyle 00:00’dan) en çok bu kadar kişiye Selam verebilir (Selam düğmesinin mesajı); fazlası "Bugünlük selam hakkın bitti" der. 0: sınır yok.', text: (a, b) => (String(b) === '0' ? 'Kadınların selam sınırı kalktı.' : `Kadınların günlük selam hakkı ${a} → ${b}.`) },
  featured_msg_points: { field: 'featuredMsg', label: 'Öne Çıkanlar: mesaj puanı', default: 1, bounds: { min: 0, max: 1000, step: 1 }, unit: ' puan', help: 'Keşfet › Öne çıkanlar sırası bu haftanın (Pazartesi 00:00’dan, Türkiye saati) birebir başarı puanıyla: kişinin yazdığı ve aldığı her mesaj bu kadar puan. Otomatik mesajlar ve takip satırı sayılmaz. Erkekler en yüksek puanlı ajans yayıncılarını, kadınlar en yüksek puanlı erkekleri yukarıdan aşağı görür. 0: mesaj sayılmaz.', text: (a, b) => `Öne Çıkanlar mesaj puanı ${a} → ${b}.` },
  featured_voice_points: { field: 'featuredVoice', label: 'Öne Çıkanlar: sesli görüşme dakikası', default: 5, bounds: { min: 0, max: 10_000, step: 1 }, unit: ' puan', help: 'Sesli arama ya da eşleşmenin (arayan da aranan da, ücretli ya da ücretsiz) her dakikası bu kadar puan. 0: sayılmaz.', text: (a, b) => `Öne Çıkanlar sesli dakika puanı ${a} → ${b}.` },
  featured_video_points: { field: 'featuredVideo', label: 'Öne Çıkanlar: görüntülü görüşme dakikası', default: 10, bounds: { min: 0, max: 10_000, step: 1 }, unit: ' puan', help: 'Görüntülü arama ya da eşleşmenin (arayan da aranan da) her dakikası bu kadar puan. 0: sayılmaz.', text: (a, b) => `Öne Çıkanlar görüntülü dakika puanı ${a} → ${b}.` },
  featured_gift_coins: { field: 'featuredGiftCoins', label: 'Öne Çıkanlar: hediyede 1 puan', default: 100, bounds: { min: 1, max: 1_000_000, step: 1 }, unit: ' jeton', help: 'Birebir sohbette (aramalar dahil) gönderilen ya da alınan hediyenin bu kadar jetonu 1 puan.', text: (a, b) => `Öne Çıkanlar: hediyede ${a} → ${b} jeton 1 puan.` },
  heart_voice_level: { field: 'heartVoice', label: 'Sesli arama sıcaklık seviyesi', default: 2, bounds: { min: 0, max: 10, step: 1 }, unit: '', help: 'Yayıncıyı sesli aramak bu sıcaklık seviyesinde açılır. Onaylı yayıncı erkeği seviye olmadan arar. 0: hemen.', text: (a, b) => `Sesli arama sıcaklık seviyesi ${a} → ${b}.` },
  heart_video_level: { field: 'heartVideo', label: 'Görüntülü arama sıcaklık seviyesi', default: 3, bounds: { min: 0, max: 10, step: 1 }, unit: '', help: 'Yayıncıyı görüntülü aramak bu sıcaklık seviyesinde açılır. Onaylı yayıncı erkeği seviye olmadan arar. Seviye 3: 5.000 puan, 5.000 jetonluk bir hediye açar. 0: hemen.', text: (a, b) => `Görüntülü arama sıcaklık seviyesi ${a} → ${b}.` },
  // The heart's warmth (one-on-one.mjs heartPoints): chatting fills it a little, and it cools when the two go quiet.
  heart_msg_points: { field: 'heartMsg', label: 'Mesajın sıcaklık puanı', default: 2, bounds: { min: 0, max: 100, step: 1 }, unit: ' puan', help: 'İki kişi arasındaki her mesaj sıcaklığa bu kadar puan ekler (hediye ve ücretli dakika harcanan jeton kadar ekler). 0: mesaj sıcaklığı artırmaz.', text: (a, b) => `Mesaj başı sıcaklık puanı ${a} → ${b}.` },
  // No cap (owner, 30 Dec 2026: "sürekli konuşuyorlarsa sınır olmasın"); 60 before.
  heart_msg_daily: { field: 'heartMsgDaily', label: 'Mesajla günlük sıcaklık puanı', default: 0, bounds: { min: 0, max: 5000, step: 10 }, unit: ' puan', help: 'İki kişinin bir günde mesajla kazanabileceği en çok sıcaklık puanı. 0: sınır yok, her mesaj sayılır. Mesaj hiç saymasın istersen Mesajın sıcaklık puanını 0 yap.', text: (a, b) => `Mesajla günlük sıcaklık puanı ${a} → ${b}${Number(b) === 0 ? ' (sınır yok)' : ''}.` },
  heart_grace_days: { field: 'heartGrace', label: 'Sıcaklığın tam kaldığı süre', default: 7, bounds: { min: 0, max: 365, step: 1 }, unit: ' gün', help: 'Bir hediyenin, dakikanın ya da mesajın puanı bu kadar gün tam sayılır, sonra azalmaya başlar. Konuşmaya devam edenin sıcaklığı düşmez.', text: (a, b) => `Sıcaklık puanı ${a} → ${b} gün tam sayılır.` },
  heart_half_days: { field: 'heartHalf', label: 'Sıcaklığın yarıya inme süresi', default: 14, bounds: { min: 1, max: 365, step: 1 }, unit: ' gün', help: 'Tam sayılma süresi geçen puan bu kadar günde yarıya iner: sessiz kalan ikilinin sıcaklığı yavaş yavaş düşer, aramalar yeniden kapanabilir.', text: (a, b) => `Sıcaklık puanı ${a} → ${b} günde yarıya iner.` },
};
/** The 1v1 keys as registry entries; a price that more than doubles or halves needs the second confirmation. */
const oneOnOneEntries = () =>
  Object.fromEntries(
    Object.entries(ONE_ON_ONE).map(([k, x]) => [
      k,
      {
        field: x.field,
        group: ONE,
        label: x.label,
        help: x.help,
        type: 'int',
        bounds: x.bounds,
        parse: (v) => wholeOf(v, x.bounds, x.label, x.unit),
        big: (before, after) => after !== null && !!x.bounds.money && (after > before * 2 || after * 2 < before),
        impact: (before, after) => x.text(fmt(before), fmt(after)),
      },
    ]),
  );

/** Çantam (backpack.mjs): the gift the call task puts in the backpack, as the demo's "Görev ödülü" (Kalp). */
export const BACKPACK_TASK_GIFT = 'g2';

/**
 * Yeni üye ödülleri (referrals.mjs, purchases.mjs): the welcome coins, the invite reward for both people and its daily
 * cap per inviter, and a switch for each reward (the first-purchase gift's amounts are the packs', catalog.mjs). The
 * defaults are the demo's. Welcome and invite coins are normal coins (channels 'hosgeldin' and 'davet', wallet.mjs),
 * spent anywhere, gifts too.
 */
const REWARDS = 'Yeni üye ödülleri';
export const REWARD_SWITCHES = ['welcome', 'invite', 'first_purchase'];
export const REWARD_LABEL = { welcome: 'Hoş geldin jetonu', invite: 'Davet ödülü', first_purchase: 'İlk alım hediyesi' };
const REWARD_OFF_EFFECT = {
  welcome: 'Yeni hesaplar hoş geldin jetonu almaz.',
  invite: 'Yeni davet kodu girilemez ve davet ödülü ödenmez; bekleyen davetler açılınca ilk oda girişinde ödenir.',
  first_purchase: 'Paketlerde "Hoş geldin paketi" görünmez; ilk alımlar hediyesiz yüklenir.',
};
const REWARD_AMOUNTS = {
  welcome_coins: { field: 'welcomeCoins', label: 'Hoş geldin jetonu', default: 100, bounds: { min: 10, max: 1_000, step: 10 }, unit: ' jeton', help: 'Yeni hesaba bir kez verilen jeton; normal jeton gibi hediyede de harcanır (sahipler, 11 Ara 2026: insanlar deneme yapabilsin). Daha önce başka hesap açılmış telefona verilmez.', text: (a, b) => `Yeni hesaba ${a} → ${b} hoş geldin jetonu.` },
  invite_coins: { field: 'inviteCoins', label: 'Davet ödülü (kişi başı)', default: 200, bounds: { min: 10, max: 2_000, step: 10 }, unit: ' jeton', help: 'Davet edilen ilk odasına girince ikisine de verilen jeton; normal jeton gibi hediyede de harcanır (sahipler, 12 Ara 2026).', text: (a, b) => `Davet ödülü kişi başı ${a} → ${b} jeton.` },
  invite_daily_cap: { field: 'inviteDailyCap', label: 'Günlük davet ödülü sınırı', default: 10, bounds: { min: 1, max: 100, step: 1 }, unit: '', help: 'Bir kişinin bir günde (Türkiye saati) en çok kaç davetten ödül alacağı. Fazlası ertesi günkü ilk oda girişinde ödenir.', text: (a, b) => `Bir kişi günde en çok ${a} → ${b} davetten ödül alır.` },
};
/** The reward keys as registry entries; an amount or a cap that more than doubles needs the second confirmation. */
const rewardEntries = () => {
  const switches = { options: REWARD_SWITCHES, labels: REWARD_LABEL, max: REWARD_SWITCHES.length };
  return {
    rewards_off: {
      field: 'rewardsOff',
      group: REWARDS,
      label: 'Kapalı ödüller',
      help: 'Kapatılan ödül sunucuda hemen durur; verilmiş jetonlar geri alınmaz.',
      type: 'set',
      bounds: switches,
      parse: (v) => setOf(v, switches, 'Kapalı ödüller'),
      big: () => false,
      impact(before, after) {
        const off = added(before, after);
        const on = added(after, before);
        const out = off.map((k) => REWARD_OFF_EFFECT[k]);
        if (on.length) out.push(`Yeniden açılır: ${on.map((k) => REWARD_LABEL[k]).join(', ')}.`);
        return out.join(' ') || 'Görünür bir etkisi yok.';
      },
    },
    ...Object.fromEntries(
      Object.entries(REWARD_AMOUNTS).map(([k, x]) => [
        k,
        {
          field: x.field,
          group: REWARDS,
          label: x.label,
          help: x.help,
          type: 'int',
          bounds: x.bounds,
          parse: (v) => wholeOf(v, x.bounds, x.label, x.unit),
          big: (before, after) => after !== null && after > before * 2,
          impact: (before, after) => x.text(fmt(before), fmt(after)),
        },
      ]),
    ),
  };
};

/**
 * Oda süslemesi (room-decor.mjs): a switch for each paid part of a room's background, and the price and length of
 * Özel süsleme (the owner's own picture). The paid backgrounds' own prices are the catalog's (catalog.mjs ROOM_BGS).
 */
const DECOR = 'Oda süslemesi';
export const DECOR_SWITCHES = ['custom', 'paid'];
export const DECOR_LABEL = { custom: 'Özel süsleme (kendi görselini yükleme)', paid: 'Ücretli süslemeler' };
const DECOR_OFF_EFFECT = {
  custom: 'Yeni özel süsleme satın alınamaz; süresi devam edenler kalır ve görselini değiştirebilir.',
  paid: 'Ücretli süsleme satın alınamaz; alınmış olanlar süresi bitene kadar kullanılır.',
};
const DECOR_AMOUNTS = {
  room_bg_custom_price: { field: 'roomBgCustomPrice', label: 'Özel süsleme ücreti', default: 5_000, bounds: { min: 100, max: 100_000, step: 100, money: true }, unit: ' jeton', help: 'Oda sahibinin kendi görselini odasının arka planı yapmak için ödediği jeton. Yalnız yeni alımlarda geçerli olur.', text: (a, b) => `Özel süsleme ${a} → ${b} jeton.` },
  room_bg_custom_days: { field: 'roomBgCustomDays', label: 'Özel süsleme süresi (gün)', default: 30, bounds: { min: 1, max: 90, step: 1 }, unit: ' gün', help: 'Ödenen özel süslemenin kaç gün odada kalacağı. Süren süslemelerin bitiş günü değişmez.', text: (a, b) => `Yeni alınan özel süsleme ${a} → ${b} gün kalır.` },
};
// Etkinlik Merkezi (events.mjs): who may apply, how long and how big an event may be, the start's grace and the
// limit for events left unstarted. key → [field, label, default, bounds, unit, sentence].
const EVENTS = 'Etkinlikler';
const EVENT_RULES = {
  event_min_room_level: { field: 'eventMinRoomLevel', label: 'Başvuru için oda seviyesi', default: 1, bounds: { min: 1, max: 15, step: 1 }, unit: '', help: 'Bu seviyedeki ve üstündeki odaların sahibi ve Süper Yöneticisi etkinlik başvurusu yapabilir. 1: her oda.', text: (a, b) => `Etkinlik başvurusu Lv.${a} → Lv.${b} odadan itibaren.` },
  event_min_lead_minutes: { field: 'eventMinLead', label: 'En erken başlangıç (dakika sonra)', default: 30, bounds: { min: 0, max: 4320, step: 5 }, unit: ' dakika', help: 'Başvurudan en az bu kadar sonrası için etkinlik planlanabilir; incelemeye zaman kalsın.', text: (a, b) => `Etkinlik en erken ${a} → ${b} dakika sonrası için planlanır.` },
  event_max_minutes: { field: 'eventMaxMinutes', label: 'En uzun etkinlik (dakika)', default: 180, bounds: { min: 30, max: 720, step: 15 }, unit: ' dakika', help: 'Bir etkinlik en çok bu kadar sürer; süresi dolunca kendiliğinden biter.', text: (a, b) => `Bir etkinlik en çok ${a} → ${b} dakika sürer.` },
  event_max_capacity: { field: 'eventMaxCapacity', label: 'En fazla katılımcı', default: 500, bounds: { min: 10, max: 10_000, step: 10 }, unit: ' kişi', help: 'Bir etkinliğe en çok bu kadar yer ayrılabilir.', text: (a, b) => `Bir etkinliğe en çok ${a} → ${b} kişi yer ayırtabilir.` },
  event_grace_minutes: { field: 'eventGrace', label: 'Başlatma toleransı (dakika)', default: 15, bounds: { min: 5, max: 120, step: 5 }, unit: ' dakika', help: 'Başlangıç saatinden sonra bu süre içinde başlatılmayan etkinlik sona erer ve oda sahibine ihlal yazılır (etkinliği Süper Yönetici girse de).', text: (a, b) => `Başlangıçtan ${a} → ${b} dakika sonra başlatılmayan etkinlik sona erer.` },
  event_strike_limit: { field: 'eventStrikeLimit', label: 'İhlal sınırı (30 günde)', default: 3, bounds: { min: 1, max: 10, step: 1 }, unit: '', help: '30 gün içinde bu kadar etkinliği zamanında başlatılmayan oda bir süre yeni başvuru yapamaz; ne sahibi ne Süper Yöneticisi.', text: (a, b) => `30 günde ${a} → ${b} ihlalde başvuru durur.` },
  event_block_days: { field: 'eventBlockDays', label: 'Başvuru kısıtı (gün)', default: 14, bounds: { min: 1, max: 90, step: 1 }, unit: ' gün', help: 'İhlal sınırına ulaşan oda son ihlalden sonra bu kadar gün başvuru yapamaz.', text: (a, b) => `İhlal sınırında başvuru ${a} → ${b} gün durur.` },
};
/** The limits as registry entries, and the reminders switched off for everyone (event-rules.mjs REMINDER_KINDS). */
const eventEntries = () => {
  const reminders = { options: REMINDER_KINDS, labels: REMINDER_LABEL, max: REMINDER_KINDS.length };
  const names = (ks) => ks.map((k) => REMINDER_LABEL[k].toLocaleLowerCase('tr-TR')).join(', ');
  return {
    ...Object.fromEntries(
      Object.entries(EVENT_RULES).map(([k, x]) => [
        k,
        {
          field: x.field,
          group: EVENTS,
          label: x.label,
          help: x.help,
          type: 'int',
          bounds: x.bounds,
          parse: (v) => wholeOf(v, x.bounds, x.label, x.unit),
          big: () => false,
          impact: (before, after) => x.text(fmt(before), fmt(after)),
        },
      ]),
    ),
    event_reminders_off: {
      field: 'eventRemindersOff',
      group: EVENTS,
      label: 'Kapalı hatırlatmalar',
      help: 'Yer ayırtanlara etkinlikten 1 saat ve 15 dakika önce, bir de başlarken bildirim gider. Kapatılan hatırlatma kimseye gönderilmez; kişiler kendi hatırlatmalarını ayrıca kapatabilir.',
      type: 'set',
      bounds: reminders,
      parse: (v) => setOf(v, reminders, 'Kapalı hatırlatmalar'),
      big: () => false,
      impact(before, after) {
        const off = added(before, after);
        const on = added(after, before);
        const out = [];
        if (off.length) out.push(`Gönderilmeyecek hatırlatma: ${names(off)}.`);
        if (on.length) out.push(`Yeniden gönderilecek: ${names(on)}.`);
        return out.join(' ') || 'Görünür bir etkisi yok.';
      },
    },
  };
};
/** The decoration keys as registry entries; a price that more than doubles or halves needs the second confirmation. */
const decorEntries = () => {
  const switches = { options: DECOR_SWITCHES, labels: DECOR_LABEL, max: DECOR_SWITCHES.length };
  return {
    room_decor_off: {
      field: 'roomDecorOff',
      group: DECOR,
      label: 'Kapalı süsleme satışları',
      help: 'Kapatılan satış sunucuda hemen durur; alınmış süslemeler süresi bitene kadar kalır. Ücretsiz süslemeler ve oda kapağı etkilenmez.',
      type: 'set',
      bounds: switches,
      parse: (v) => setOf(v, switches, 'Kapalı süsleme satışları'),
      big: () => false,
      impact(before, after) {
        const off = added(before, after);
        const on = added(after, before);
        const out = off.map((k) => DECOR_OFF_EFFECT[k]);
        if (on.length) out.push(`Yeniden açılır: ${on.map((k) => DECOR_LABEL[k]).join(', ')}.`);
        return out.join(' ') || 'Görünür bir etkisi yok.';
      },
    },
    ...Object.fromEntries(
      Object.entries(DECOR_AMOUNTS).map(([k, x]) => [
        k,
        {
          field: x.field,
          group: DECOR,
          label: x.label,
          help: x.help,
          type: 'int',
          bounds: x.bounds,
          parse: (v) => wholeOf(v, x.bounds, x.label, x.unit),
          big: (before, after) => after !== null && !!x.bounds.money && (after > before * 2 || after * 2 < before),
          impact: (before, after) => x.text(fmt(before), fmt(after)),
        },
      ]),
    ),
  };
};

/**
 * Odalar: how long a room may be without its owner and every admin before it closes (room-autoclose.mjs), and the
 * Patron koltuğu's numbers (boss-seat.mjs): the coins one send needs to sit on the empty seat, and the minutes a
 * sitting lasts and each further gift of the holder adds.
 */
/** Aile yetkileri (family-rules.mjs FAMILY_PERMS): what each setting decides, and the ranks by their step. */
const PERM_LABEL = {
  profile: 'Aileyi düzenleme',
  announce: 'Duyuru yazma',
  members: 'Başvuru ve davet',
  link: 'Davet bağlantısı paylaşma',
  ranks: 'Rütbe verme',
  kick: 'Aileden çıkarma',
  log: 'Yönetim kayıtlarını görme',
  chat: 'Sohbette susturma ve silme',
  rooms: 'Aile odası bağlama',
  challenge: 'Aile Mücadelesi',
  treasury: 'Hazineden sandık açma',
};
const PERM_HELP = {
  profile: 'Ailenin adını, görünümünü, profilini ve kimlerin katılabileceğini değiştirebilen en alt rütbe.',
  announce: 'Ailenin duyurusunu yazabilen en alt rütbe.',
  members: 'Başvuruları kabul ya da reddedebilen ve davet gönderebilen en alt rütbe.',
  link: 'Ailenin davet bağlantısını alıp paylaşabilen en alt rütbe.',
  ranks: 'Kendisinden alttaki rütbeleri verebilen en alt rütbe (kimse kendi rütbesini ya da üstünü veremez).',
  kick: 'Kendisinden alt rütbedeki birini aileden çıkarabilen en alt rütbe.',
  log: 'Ailenin yönetim kayıtlarını (çıkarma, rütbe, devir) görebilen en alt rütbe.',
  chat: 'Aile sohbetinde kendisinden alt rütbedekini susturabilen ve mesajını silebilen en alt rütbe.',
  rooms: 'Kendi odasını aileye bağlayabilen (aile odası, yalnız üyelere açık oda, etkinlik odası) en alt rütbe.',
  challenge: 'Başka bir aileyi Aile Mücadelesine davet edebilen, gelen daveti kabul ya da reddedebilen ve itiraz yazabilen en alt rütbe.',
  treasury: 'Aile Hazinesi’nden birlik puanıyla sandık açabilen en alt rütbe.',
};
const RANK_WORD = Object.fromEntries(FAMILY_RANKS.map((r) => [r.step, r.step === 5 ? 'herkes' : `${r.name} ve üstü`]));
RANK_WORD[1] = 'yalnız Aile Reisi';

const ROOMS = 'Odalar';
const ROOM_AMOUNTS = {
  // Oda açma (rooms.mjs mayOpenRoom; owners, 5 Dec 2026): the Cömertlik level a person needs to open a room of their own.
  room_open_min_wealth: { field: 'roomOpenMinWealth', label: 'Oda açmak için Cömertlik seviyesi', default: 10, bounds: { min: 0, max: 50, step: 1 }, unit: '', help: 'Kendi odasını açmak için kişinin Cömertlik seviyesi en az bu kadar olmalı. 0: herkes açabilir. Daha önce odası olmuş kişiye ve yönetimin panelden açtığı odalara (ajans başvuruları) uygulanmaz.', text: (a, b) => `Oda açmak için Cömertlik Lv.${a} → Lv.${b}.` },
  room_staff_away_minutes: { field: 'roomStaffAwayMinutes', label: 'Yetkilisiz oda kapanır (dakika)', default: 5, bounds: { min: 0, max: 60, step: 1, big: 3, zero: 'Hiç kapanmaz' }, unit: ' dakika', help: 'Odada oda sahibi ya da yöneticisi bu kadar dakika yoksa herkes sesli odadan çıkarılır ve oda, yetkilisi gelene kadar kapalı kalır. Kısa bir bağlantı kopması odayı kapatmasın diye çok kısa tutma. 0: yetkilisi olmayan oda kapanmaz ve boş odalar da Odalar listesinde (dolu odalardan sonra) görünür; kapanmış oda yine yetkilisi gelince açılır.', text: (a, b) => (Number(b) === 0 ? `Yetkilisiz kalan oda artık kendiliğinden kapanmaz${Number(a) ? ` (önce ${a} dakika sonra kapanıyordu)` : ''}.` : Number(a) === 0 ? `Yetkilisiz kalan oda ${b} dakika sonra kapanır (önce hiç kapanmıyordu).` : `Yetkilisiz kalan oda ${a} → ${b} dakika sonra kapanır.`) },
  // Boş oda (owners, 26 Dec 2026): a room nobody is in closes after its own minutes, whatever the staff rule above says.
  room_empty_close_on: { field: 'roomEmptyCloseOn', label: 'Boş oda kendiliğinden kapanır', default: 0, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: odadaki son kişi (yetkili ya da değil) çıkınca süre başlar, dolunca oda kapanır (dinlenir) ve Odalar listesinden çıkar; süre dolmadan biri girerse sayım silinir. Kapanan oda silinmez, yetkilisi gelince açılır. Açıkken boş oda yalnız buradaki süreye uyar, "Yetkilisi olmayan oda" süresi yalnız içinde biri olan odalara işler. 0: boş oda için ayrı süre yok.', text: (a, b) => `Boş oda kendiliğinden kapanır: ${String(a) === '1' ? 'açık' : 'kapalı'} → ${String(b) === '1' ? 'açık' : 'kapalı'}.` },
  room_empty_minutes: { field: 'roomEmptyMinutes', label: 'Boş oda kapanma süresi', default: 5, bounds: { min: 1, max: 1_440, step: 1 }, unit: ' dakika', help: 'Odadan son kişi çıktıktan bu kadar dakika sonra oda kapanır. Yalnız "Boş oda kendiliğinden kapanır" açıkken işler. En çok 1.440 dakika (1 gün).', text: (a, b) => `İçinde kimse kalmayan oda ${a} → ${b} dakika sonra kapanır.` },
  // Owners, 17 Dec 2026: a room's admins open it while its owner is away (it opens as the owner's room). 0: only the owner.
  room_admin_open: { field: 'roomAdminOpen', label: 'Yönetici odayı açabilir', default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: oda sahibi yokken kapanan (dinlenen) odayı yöneticileri ve Süper Yöneticisi açabilir; oda sahibinin odası olarak açılır (adı, kapağı, ayarları, seviyesi onun), açan yönetici odada kalır, kimse kalmazsa oda yine kapanır. 0: kapanan odayı yalnız oda sahibi açar. Oda sahibinin kendi kapattığı oda, yönetimin kapattığı oda ve hesabı askıdaki ya da silinmiş sahibin odası hiçbir zaman açılmaz.', text: (a, b) => `Yönetici odayı açabilir: ${String(a) === '1' ? 'açık' : 'kapalı'} → ${String(b) === '1' ? 'açık' : 'kapalı'}.` },
  boss_seat_coins: { field: 'bossSeatCoins', label: 'Patron koltuğu: tek seferde en az', default: 25_000, bounds: { min: 1_000, max: 1_000_000, step: 1_000, money: true }, unit: ' jeton', help: 'Patron koltuğu boşken odada tek seferde bu kadar jetonluk hediye gönderen koltuğa oturur. Koltuktaki kişi etkilenmez.', text: (a, b) => `Boş koltuğa oturmak için tek seferde ${a} → ${b} jeton.` },
  // Oda sahibi bonusu (owners, 25 Nov 2026: "şu anda %0"): the share of the gifts in a room its owner would get. The
  // server has never paid one (a gift's diamonds are the recipient's; rooms.mjs, room-owner.mjs), so it is 0 and can't
  // be raised until that payment is written: a bonus the app showed and nobody paid would mislead the owners' users.
  room_owner_bonus_pct: { field: 'roomOwnerBonusPct', label: 'Oda sahibi bonusu', default: 0, bounds: { min: 0, max: 0, step: 1 }, unit: ' %', help: 'Odada gönderilen hediyelerden oda sahibine verilecek pay. Şu an %0: sunucu oda sahibine pay ödemiyor. 0’dan büyük yapılabilmesi için önce ödemenin yazılması gerekir (yazılımcıdan isteyin). Değişiklik kimseye bildirim göndermez.', text: (a, b) => `Oda sahibi bonusu %${a} → %${b}.` },
  boss_seat_minutes: { field: 'bossSeatMinutes', label: 'Patron koltuğu süresi (dakika)', default: 10, bounds: { min: 1, max: 60, step: 1 }, unit: ' dakika', help: 'Koltuğa oturan bu kadar dakika oturur; koltuktayken gönderdiği her hediye süreyi bir o kadar uzatır. Süren oturuşun bitişi değişmez.', text: (a, b) => `Patron koltuğunda oturma ve uzatma ${a} → ${b} dakika.` },
  // DJ modu (dj-live.mjs): a room's DJ or its owner sends a mixer's sound live from the mic, with no voice processing,
  // at this quality; how many at once in one room (each is a full music stream to every listener). 0: DJ modu off.
  dj_live_kbps: { field: 'djLiveKbps', label: 'DJ modu: yayın kalitesi', default: 96, bounds: { min: 0, max: 192, step: 8 }, unit: ' kbps', help: 'Odanın DJ’i ya da sahibi mikseri telefona bağlayıp müziği mikrofondan canlı verirken kullanılan ses kalitesi. Konuşma yaklaşık 32 kbps’tir; her DJ yayını odadaki her dinleyiciye bu kadar veri gönderir (ses sunucusunun trafiği). 0: DJ modu kapalı, kimse açamaz; açık olanlar kapanır.', text: (a, b) => (b === '0' ? `DJ modu kapatıldı (${a} kbps idi).` : a === '0' ? `DJ modu ${b} kbps ile açıldı.` : `DJ modu kalitesi ${a} → ${b} kbps.`) },
  // Görüntülü mikrofonlar (owners, 11 Dec 2026: "Yakında"): the Video layouts' camera seats. 0: the app shows those
  // layouts as Yakında and can't pick them (features.mjs videoSeats), the server refuses them (rooms.mjs) and grants no
  // camera (sanctions.mjs roomRights). 1: as before.
  room_video_on: { field: 'roomVideoOn', label: 'Görüntülü mikrofonlar', default: 0, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: odalarda Video düzenleri (kameralı mikrofonlar) seçilebilir. 0: uygulamada Video düzenleri “Yakında” yazar ve seçilemez, kameralar açılmaz; Video düzenindeki odalar normal düzene döner. Sinema Salonu (YouTube ekranı) etkilenmez.', text: (a, b) => `Görüntülü mikrofonlar: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.` },
  dj_live_per_room: { field: 'djLivePerRoom', label: 'DJ modu: bir odada aynı anda', default: 1, bounds: { min: 1, max: 4, step: 1 }, unit: ' DJ', help: 'Bir odada aynı anda en çok bu kadar kişi DJ modunda canlı yayın yapabilir. Biri kapatınca sıradaki açabilir.', text: (a, b) => `Bir odada aynı anda DJ modu ${a} → ${b} kişi.` },
  // Telefon sesi (dj-live.mjs, owners, 26 Dec 2026): what other apps play on the phone goes to the room.
  phone_sound_on: { field: 'phoneSoundOn', label: 'Telefon sesini odaya verme', default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: oda sahibi, yöneticiler ve DJ’ler telefonlarında çalan müziği (YouTube, Spotify gibi) odaya verebilir; yalnız Android’de ve yeni uygulamada. 0: kimse açamaz; o an açık olan, kapatılana kadar sürer. Ses kalitesi ve bir odada kaç kişi olacağı DJ modunun ayarlarından gelir; DJ modu kapalıysa bu da kapalıdır.', text: (a, b) => `Telefon sesini odaya verme: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.` },
  // Aile (streamer-rule.mjs, families.mjs): the owners' numbers, 18 Nov.
  // The owners' price, 25 Nov 2026 (500 before, in the code), 5.000 from Faz 1 (29 Nov 2026, the family spec): what
  // founding a family costs in coins. 0: free.
  family_found_price: { group: 'Aile', field: 'familyFoundPrice', label: 'Aile kurma ücreti', default: 5000, bounds: { min: 0, max: 1_000_000, step: 1, money: true }, unit: ' jeton', help: 'Uygulamada aile kurmanın ücreti; kuran kişinin jetonundan düşer. 0: ücretsiz. Yönetimin panelden kurduğu aile her zaman ücretsizdir. Eski uygulamalar 500 jeton yazdığı için fiyat 500’den farklıyken onlara “uygulamayı güncelle” denir, jeton çekilmez.', text: (a, b) => (String(b) === '0' ? `Aile kurmak ücretsiz oldu (${a} jetondu).` : `Aile kurma ücreti ${a} → ${b} jeton.`) },
  family_cashout_members: { group: 'Aile', field: 'familyCashoutMembers', label: 'Aile sahibinin çekim hakkı: en az üye', default: 10, bounds: { min: 0, max: 500, step: 1 }, unit: ' üye', help: 'Erkek hesaplar para çekemez; ajans sahipleri ile en az bu kadar üyeli ailenin sahibi hariç. Bu aile sahipleri yayıncı da sayılır. Aile kurmak ucuz olduğu için düşük tutma. “Aile liderliğinin yayıncılık hakkı: bitiş günü” geçince bu sayının etkisi kalmaz.', text: (a, b) => `Aile sahibinin çekim hakkı için gereken üye ${a} → ${b}.` },
  family_rejoin_days: { group: 'Aile', field: 'familyRejoinDays', label: 'Aileden ayrılan yayıncının bekleme süresi', default: 90, bounds: { min: 0, max: 365, step: 1 }, unit: ' gün', help: 'Kendi isteğiyle aileden ayrılan yayıncı bu kadar gün başka bir aileye katılamaz ve aile kuramaz. Ayrıldığı aileye dönebilir. Aileden çıkarılan kişi beklemez.', text: (a, b) => `Aileden ayrılan yayıncının bekleme süresi ${a} → ${b} gün.` },
  // Aile Faz 1 (docs/AILE_SISTEMI_PLAN.md, families.mjs, family-manage.mjs): the spec's numbers.
  family_found_min_level: { group: 'Aile', field: 'familyFoundMinLevel', label: 'Aile kurmak için en düşük Cömertlik seviyesi', default: 10, bounds: { min: 0, max: 100, step: 1 }, unit: '', help: 'Aile kurmak için kişinin Cömertlik seviyesi (yalnız satın alınan jetonla yapılan harcama) en az bu kadar olmalı; Yankı sayılmaz. Oda açmadaki gibi (Odalar › Oda açmak için Cömertlik). 0: koşul yok. Yönetimin panelden kurduğu aileye uygulanmaz.', text: (a, b) => `Aile kurmak için en düşük Cömertlik seviyesi ${a} → ${b}.` },
  family_found_min_days: { group: 'Aile', field: 'familyFoundMinDays', label: 'Aile kurmak için en az hesap yaşı', default: 7, bounds: { min: 0, max: 365, step: 1 }, unit: ' gün', help: 'Hesabı bu kadar günden yeni olan aile kuramaz. 0: koşul yok.', text: (a, b) => `Aile kurmak için hesap yaşı ${a} → ${b} gün.` },
  family_rejoin_hours: { group: 'Aile', field: 'familyRejoinHours', label: 'Aileden ayrılınca bekleme (herkes)', default: 24, bounds: { min: 0, max: 720, step: 1 }, unit: ' saat', help: 'Kendi isteğiyle aileden ayrılan herkes bu kadar saat hiçbir aileye katılamaz ve aile kuramaz. Yayıncının uzun bekleme süresi ayrıca işler. Aileden çıkarılan kişi beklemez. 0: bekleme yok.', text: (a, b) => `Aileden ayrılınca bekleme ${a} → ${b} saat.` },
  family_requests_max: { group: 'Aile', field: 'familyRequestsMax', label: 'Bir kişinin bekleyen başvuruları', default: 5, bounds: { min: 1, max: 20, step: 1 }, unit: ' aile', help: 'Bir kişi aynı anda en çok bu kadar aileye başvurmuş olabilir.', text: (a, b) => `Bekleyen başvuru sınırı ${a} → ${b} aile.` },
  family_quota_deputy: { group: 'Aile', field: 'familyQuotaDeputy', label: 'Rütbe kontenjanı: Reis Yardımcısı', default: 2, bounds: { min: 0, max: 20, step: 1 }, unit: ' kişi', help: 'Bir ailede en çok bu kadar Reis Yardımcısı olur. Düşürülünce fazla olanların rütbesi alınmaz; yalnızca yenisi verilmez.', text: (a, b) => `Reis Yardımcısı kontenjanı ${a} → ${b}.` },
  family_quota_manager: { group: 'Aile', field: 'familyQuotaManager', label: 'Rütbe kontenjanı: Aile Yöneticisi', default: 5, bounds: { min: 0, max: 50, step: 1 }, unit: ' kişi', help: 'Bir ailede en çok bu kadar Aile Yöneticisi olur. Düşürülünce fazla olanların rütbesi alınmaz; yalnızca yenisi verilmez.', text: (a, b) => `Aile Yöneticisi kontenjanı ${a} → ${b}.` },
  family_quota_senior: { group: 'Aile', field: 'familyQuotaSenior', label: 'Rütbe kontenjanı: Kıdemli Üye', default: 0, bounds: { min: 0, max: 500, step: 1 }, unit: ' kişi', help: 'Bir ailede en çok bu kadar Kıdemli Üye olur. 0: sınırsız.', text: (a, b) => `Kıdemli Üye kontenjanı ${a} → ${b} (0: sınırsız).` },
  family_transfer_hours: { group: 'Aile', field: 'familyTransferHours', label: 'Reislik devri: cevap süresi', default: 48, bounds: { min: 1, max: 336, step: 1 }, unit: ' saat', help: 'Reis aileyi birine devretmek isteyince o kişinin kabul etmesi için verilen süre. Süre dolarsa devir olmaz.', text: (a, b) => `Reislik devri cevap süresi ${a} → ${b} saat.` },
  family_disband_hours: { group: 'Aile', field: 'familyDisbandHours', label: 'Aileyi dağıtma: vazgeçme süresi', default: 72, bounds: { min: 1, max: 720, step: 1 }, unit: ' saat', help: 'Reis aileyi dağıtınca aile bu kadar saat sonra kapanır; bu sürede Reis vazgeçebilir. Kapanan aile silinmez, arşivde kalır.', text: (a, b) => `Dağıtma için vazgeçme süresi ${a} → ${b} saat.` },
  family_pins_max: { group: 'Aile', field: 'familyPinsMax', label: 'Aile sohbeti: sabit mesaj sayısı', default: 3, bounds: { min: 1, max: 10, step: 1 }, unit: ' mesaj', help: 'Aile sohbetinin üstünde en çok bu kadar sabit mesaj ya da duyuru durur; yenisi sabitlenince en eskisi iner.', text: (a, b) => `Sabit mesaj sınırı ${a} → ${b}.` },
  family_voice_seconds: { group: 'Aile', field: 'familyVoiceSeconds', label: 'Aile sohbeti: sesli mesaj süresi', default: 60, bounds: { min: 5, max: 180, step: 5 }, unit: ' saniye', help: 'Aile sohbetinde bir sesli mesaj en çok bu kadar saniye olabilir.', text: (a, b) => `Sesli mesaj süresi ${a} → ${b} saniye.` },
  family_mute_max_hours: { group: 'Aile', field: 'familyMuteMaxHours', label: 'Aile sohbeti: en uzun susturma', default: 168, bounds: { min: 1, max: 720, step: 1 }, unit: ' saat', help: 'Ailenin yöneticileri bir üyeyi aile sohbetinde en çok bu kadar saat susturabilir. Platform susturmaları ayrıdır.', text: (a, b) => `En uzun aile susturması ${a} → ${b} saat.` },
  family_link_days: { group: 'Aile', field: 'familyLinkDays', label: 'Davet bağlantısının ömrü', default: 7, bounds: { min: 1, max: 90, step: 1 }, unit: ' gün', help: 'Ailenin davet bağlantısı bu kadar gün geçerli kalır; yenisi alınınca eskisi hemen biter.', text: (a, b) => `Davet bağlantısı ${a} → ${b} gün geçerli.` },
  ...Object.fromEntries(
    Object.entries(FAMILY_PERMS).map(([k, d]) => [
      `family_perm_${k}`,
      { group: 'Aile yetkileri', field: `familyPerm_${k}`, label: PERM_LABEL[k], default: d, bounds: { min: 1, max: 5, step: 1 }, unit: '', help: `${PERM_HELP[k]} Değer, bunu yapabilen en alt rütbedir: 1 yalnız Aile Reisi, 2 Reis Yardımcısı ve üstü, 3 Aile Yöneticisi ve üstü, 4 Kıdemli Üye ve üstü, 5 herkes.`, text: (a, b) => `${PERM_LABEL[k]}: ${RANK_WORD[a] ?? a} → ${RANK_WORD[b] ?? b}.` },
    ]),
  ),
  // Özel albüm (private-album.mjs, owners 24 Nov 2026): one price for every streamer's album; its coins become the
  // streamer's diamonds as a gift's do. 0 closes it.
  private_album_price: { group: 'Özel albüm', field: 'privateAlbumPrice', label: 'Özel albüm fiyatı', default: 1_000, bounds: { min: 0, max: 100_000, step: 10, money: true }, unit: ' jeton', help: 'Ajanstaki onaylı bir yayıncının özel albümünü açmanın fiyatı. Jeton hediye gibi yayıncıya elmas olarak geçer, ajans komisyonu hediye gibi işler. Açan kişi albümü (sonradan eklenenler dahil) hep görür. 0: özel albüm kapalı; kimse açamaz, yayıncılar fotoğraf ekleyemez (önceden açanlar görmeye devam eder).', text: (a, b) => (b === '0' ? `Özel albüm kapatıldı (${a} jetondu).` : a === '0' ? `Özel albüm ${b} jetonla açıldı.` : `Özel albüm fiyatı ${a} → ${b} jeton.`) },
  // Kimlik doğrulama (verify.mjs, owners 26 Nov 2026): whether money out needs the ID check, and the month's budget for
  // the provider's sessions. Both only work with the provider's keys in .env (docs/YUZ_DOGRULAMA.md).
  verify_payout_required: { group: 'Kimlik doğrulama', field: 'verifyPayout', label: 'Para çekmede yüz doğrulaması şartı', default: 0, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: Para Çek, Jeton Noktası’na elmas bozdurma ve ajans ödemesi için yüz doğrulaması (canlı selfie) şart; kadın doğrulaması da sayılır. Kimlik kartı istenmez. 0: şart yok. Eski uygulamalar doğrulama yapamaz: yeni uygulama dağıtılıp Zorunlu sürüm yükseltilmeden açma, yoksa eski uygulamadaki yayıncılar para çekemez. Didit anahtarları yoksa şart uygulanmaz.', text: (a, b) => (b === '1' ? 'Para çekmede yüz doğrulaması şart oldu.' : 'Para çekmede yüz doğrulaması şartı kaldırıldı.') },
  // Para çekme (withdraw.mjs, money audit Dec 2026): two people per payout; whoever started it (Ödemeye başla) can't mark
  // it paid. Only a super admin turns it off (superOff, live-settings.mjs), and turning it off asks twice.
  withdraw_two_person: { group: 'Para çekme sınırları', field: 'withdrawTwoPerson', label: 'Para çekmede iki kişili onay', default: 0, bounds: { min: 0, max: 1, step: 1, big: 1 }, superOff: true, unit: '', help: '1: para çekme talebini Ödemeye başla ile alan yetkili, aynı talebi Ödendi olarak işaretleyemez; havaleyi başka bir yetkili onaylar. 0: tek kişi başlatıp ödendi işaretleyebilir (tek kişilik ekip için). Yalnız Süper yönetici kapatabilir.', text: (a, b) => (b === '1' ? 'Para çekmede iki kişili onay açıldı.' : 'Para çekmede iki kişili onay kapatıldı: tek yetkili ödeyebilir.') },
  // Payoneer ile ödeme (payoneer.mjs, owners 16 Dec 2026): staff send started withdrawals and approved agency payouts to
  // the person's linked Payoneer account. Works only with the program's keys in .env (docs/PAYONEER.md); on asks twice.
  payoneer_on: { group: 'Payoneer', field: 'payoneerOn', label: 'Payoneer ile ödeme', default: 0, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: yayıncılar uygulamada Payoneer hesabını bağlayıp Payoneer ile çekim isteyebilir; yetkililer başlatılmış çekimleri ve onaylı ajans ödemelerini panelden Payoneer ile gönderir, Payoneer ödeyince talep kendiliğinden ödendi olur. 0: Payoneer seçeneği görünmez, yeni gönderim yapılmaz (yoldaki gönderimler izlenmeye devam eder). Payoneer anahtarları yoksa çalışmaz. Eski uygulamalarda Payoneer seçeneği yoktur.', text: (a, b) => (b === '1' ? 'Payoneer ile ödeme açıldı.' : 'Payoneer ile ödeme kapatıldı.') },
  verify_monthly_usd: { group: 'Kimlik doğrulama', field: 'verifyMonthlyUsd', label: 'Aylık doğrulama bütçesi', default: 100, bounds: { min: 0, max: 100_000, step: 1 }, unit: ' USD', help: 'Bir ayda açılan doğrulamaların liste fiyatıyla en çok tutarı (kimlik 0,33 USD, yüz 0,15 USD). Dolunca o ay yeni doğrulama açılmaz. 0: yeni doğrulama kapalı (onaylanmış olanlar geçerli kalır).', text: (a, b) => (b === '0' ? 'Yeni doğrulamalar kapatıldı.' : `Aylık doğrulama bütçesi ${a} → ${b} USD.`) },
  // VIP yükseltme koruma dönemi (vip-month.mjs, owners 24 Nov 2026): an account that kept its VIP level but didn't move
  // up may put the month's evaluation off by `vip_extend_days` for `vip_extend_price` coins, in the last
  // `vip_extend_offer_days` days. Price 0: not offered (until the owners set it).
  vip_extend_price: { group: 'VIP', field: 'vipExtendPrice', label: 'VIP yükseltme koruma dönemi fiyatı', default: 0, bounds: { min: 0, max: 10_000_000, step: 100, money: true }, unit: ' jeton', help: 'Seviyesini koruyup yükseltemeyen VIP üye, ay sonuna yaklaşınca bu fiyatla değerlendirme tarihini aşağıdaki gün kadar erteler (ayda bir kez). 0: teklif edilmez.', text: (a, b) => (b === '0' ? `VIP koruma dönemi kapatıldı (${a} jetondu).` : `VIP koruma dönemi fiyatı ${a} → ${b} jeton.`) },
  vip_extend_days: { group: 'VIP', field: 'vipExtendDays', label: 'VIP yükseltme koruma dönemi süresi', default: 7, bounds: { min: 1, max: 31, step: 1 }, unit: ' gün', help: 'Satın alınınca VIP değerlendirmesi bu kadar gün ertelenir.', text: (a, b) => `VIP koruma dönemi ${a} → ${b} gün.` },
  vip_extend_offer_days: { group: 'VIP', field: 'vipExtendOfferDays', label: 'VIP koruma dönemi: kaç gün kala teklif edilir', default: 3, bounds: { min: 1, max: 15, step: 1 }, unit: ' gün', help: 'Değerlendirmeye bu kadar gün kala, seviyesini koruyup yükseltemeyen VIP üyeye koruma dönemi teklif edilir.', text: (a, b) => `VIP koruma dönemi teklifi ${a} → ${b} gün kala.` },
  // Bağlar (bonds.mjs, docs/BAGLAR.md): how many bonds of a kind one person may have, the requests and their days.
  bond_max_cift: { group: 'Bağlar', field: 'bondMaxCift', label: 'Çift bağı: kişi başına en fazla', default: 1, bounds: { min: 1, max: 5, step: 1 }, unit: ' bağ', help: 'Artık kullanılmıyor: Çift bağı İlişki oldu ve herkesin aynı anda tek ilişkisi olur (29 Kasım 2026). İlişkinin ayarları İlişki grubunda.', text: (a, b) => `Kişi başına Çift bağı ${a} → ${b}.` },
  bond_max_kin: { group: 'Bağlar', field: 'bondMaxKin', label: 'Aile bağları: türü başına en fazla', default: 1000, bounds: { min: 1, max: 1000, step: 1 }, unit: ' bağ', help: 'Kardeş, Bacı, Ağabey, Abla, Yenge ve Enişte bağlarının her birinden bir kişinin aynı anda kaç tane olabilir. 1000: pratikte sınırsız (sahiplerin kararı, Güncelleme 7). Kurulmuş bağlar sürer.', text: (a, b) => `Kardeş, Bacı, Ağabey, Abla, Yenge, Enişte: türü başına ${a} → ${b} bağ.` },
  bond_max_kanka: { group: 'Bağlar', field: 'bondMaxKanka', label: 'Kanka bağı: kişi başına en fazla', default: 1000, bounds: { min: 1, max: 1000, step: 1 }, unit: ' bağ', help: 'Bir kişinin aynı anda kaç Kanka bağı olabilir. 1000: pratikte sınırsız. Kurulmuş bağlar sürer.', text: (a, b) => `Kişi başına Kanka bağı ${a} → ${b}.` },
  bond_pending_max: { group: 'Bağlar', field: 'bondPendingMax', label: 'Bekleyen istek: en fazla', default: 1000, bounds: { min: 1, max: 1000, step: 1 }, unit: ' istek', help: 'Bir kişinin cevap bekleyen bağ isteği en çok bu kadar olabilir (her istek jetonunu bekletir). 1000: pratikte sınırsız.', text: (a, b) => `Aynı anda bekleyen bağ isteği ${a} → ${b}.` },
  bond_answer_days: { group: 'Bağlar', field: 'bondAnswerDays', label: 'İsteğe cevap süresi (gün)', default: 3, bounds: { min: 1, max: 14, step: 1 }, unit: ' gün', help: 'Bu süre içinde cevaplanmayan bağ isteğinin jetonu gönderene döner. Bekleyen isteklerin süresi değişmez.', text: (a, b) => `Yeni bağ isteklerine cevap süresi ${a} → ${b} gün.` },
  bond_cooldown_days: { group: 'Bağlar', field: 'bondCooldownDays', label: 'Bağ bitince bekleme (gün)', default: 7, bounds: { min: 0, max: 90, step: 1 }, unit: ' gün', help: 'Birinin bitirdiği bağın türü, aynı iki kişi arasında bu kadar gün yeniden kurulamaz; başka tür hemen kurulabilir. 0: hemen kurabilir.', text: (a, b) => `Bağ bitince yeniden kurmak için ${a} → ${b} gün beklenir.` },
  bond_talk_daily: { group: 'Bağlar', field: 'bondTalkDaily', label: 'Sohbetten günlük bağ puanı: en fazla', default: 10, bounds: { min: 0, max: 100, step: 1 }, unit: ' puan', help: 'Bağlı iki kişinin birbirine cevap verdiği her mesaj 1 bağ puanı getirir, iki kişi için günde en çok bu kadar (birkaç bağları varsa en yüksek seviyeli olana). 0: sohbet puan getirmez.', text: (a, b) => `Sohbetten günde en çok ${a} → ${b} bağ puanı.` },
  // The nightly drop and the end of a bond with no gift (bond-life.mjs, bond-rules.mjs DECAY; the owners' numbers).
  bond_drop_pct: { group: 'Bağlar', field: 'bondDropPct', label: 'Hediyesiz gece düşen puan (%)', default: 10, bounds: { min: 0, max: 50, step: 1 }, unit: ' %', help: 'O gün hediyeden puan almayan bağın puanından gece bu kadar yüzde düşer (en az aşağıdaki kadar). İki kişinin birkaç bağı varsa hediye en yüksek seviyeli olana yazılır, ötekiler düşer. Kabulden sonraki ilk gece düşmez. Mesajlaşma puan getirir ama düşüşü durdurmaz. 0: yüzde düşmez.', text: (a, b) => `Hediyesiz gece düşen bağ puanı %${a} → %${b}.` },
  bond_drop_flat: { group: 'Bağlar', field: 'bondDropFlat', label: 'Hediyesiz gece en az düşen puan', default: 10, bounds: { min: 0, max: 100_000, step: 1 }, unit: ' puan', help: 'Hediyesiz bir gecede bağdan en az bu kadar puan düşer (puan 0’ın altına inmez). 0: yalnız yüzde düşer.', text: (a, b) => `Hediyesiz gece en az ${a} → ${b} bağ puanı düşer.` },
  bond_idle_end_days: { group: 'Bağlar', field: 'bondIdleEndDays', label: 'Hediyesiz kalan bağ biter (gün)', default: 30, bounds: { min: 0, max: 365, step: 1 }, unit: ' gün', help: 'Bu kadar gün hediyeden puan almayan bağ kendiliğinden biter (her bağ ayrı sayılır): jeton iadesi yok, yeniden kurmak için bekleme yok. 0: hiç bitmez.', text: (a, b) => `Hediyesiz bağ ${a} → ${b} gün sonra biter.` },
  bond_idle_warn_days: { group: 'Bağlar', field: 'bondIdleWarnDays', label: 'Bitmeden önce uyarı (gün)', default: 3, bounds: { min: 0, max: 30, step: 1 }, unit: ' gün', help: 'Hediyesiz bağ bitmeden bu kadar gün önce iki tarafa SimilarClub Sistem’den bir kez uyarı gider. 0: uyarı yok.', text: (a, b) => `Bağ bitmeden ${a} → ${b} gün önce uyarı.` },
  // Koruma (guards.mjs, docs/KORUMA.md): coins per point, the day's least points and the midnight drop, the list's
  // length and the profile's threshold.
  guard_coins_per_point: { group: 'Koruma', field: 'guardCoinsPerPoint', label: 'Hediye: 1 koruma puanı için jeton', default: 250, bounds: { min: 1, max: 1_000_000, step: 1 }, unit: ' jeton', help: 'Koruyucunun korunana bir günde gönderdiği hediyelerin jetonu bu sayıya bölünür, yuvarlanır: o günün koruma puanı (250 ile 2.999 jetonluk kart 12 puan). Değişiklik birkaç dakikada işler.', text: (a, b) => `1 koruma puanı ${a} → ${b} jeton.` },
  guard_day_min_points: { group: 'Koruma', field: 'guardDayMinPoints', label: 'Günlük en az puan', default: 6, bounds: { min: 0, max: 100_000, step: 1 }, unit: ' puan', help: 'Koruyucu bir günde bu kadar puanlık hediye göndermezse gece puanı düşer. 0: hiç düşmez.', text: (a, b) => `Günlük en az ${a} → ${b} puan.` },
  guard_drop_points: { group: 'Koruma', field: 'guardDropPoints', label: 'Gece düşüşü', default: 8, bounds: { min: 0, max: 100_000, step: 1 }, unit: ' puan', help: 'Günlük en az puanı göndermeyen koruyucunun puanından gece düşen miktar. Puan 0 olunca koruma biter. 0: düşmez.', text: (a, b) => `Gece düşüşü ${a} → ${b} puan.` },
  guard_list_max: { group: 'Koruma', field: 'guardListMax', label: 'Koruma listesi: en fazla kişi', default: 50, bounds: { min: 10, max: 200, step: 1 }, unit: ' kişi', help: 'Benim Koruma listelerinde en çok bu kadar kişi görünür.', text: (a, b) => `Koruma listesinde ${a} → ${b} kişi.` },
  guard_threshold_max: { group: 'Koruma', field: 'guardThresholdMax', label: 'Eşik: en fazla', default: 200, bounds: { min: 0, max: 10_000_000, step: 1 }, unit: ' puan', help: 'Kişinin profilinde koyabileceği en yüksek koruma eşiği (koruyucunun görünmesi için gereken puan). Konmuş eşikler değişmez.', text: (a, b) => `Eşik sınırı ${a} → ${b} puan.` },
  guard_threshold_days: { group: 'Koruma', field: 'guardThresholdDays', label: 'Eşik değiştirme aralığı (gün)', default: 7, bounds: { min: 1, max: 30, step: 1 }, unit: ' gün', help: 'Kişi eşiğini en çok bu kadar günde bir değiştirebilir.', text: (a, b) => `Eşik ${a} → ${b} günde bir değişir.` },
  // Profil izleri (profile-marks.mjs, docs/PROFIL_IZLERI.md): how long a mark stays with no cleaning gift; 0 turns it off.
  mark_hours: { group: 'Profil izleri', field: 'markHours', label: 'Profil izi süresi (saat)', default: MARK_HOURS, bounds: { min: 0, max: 168, step: 1 }, unit: ' saat', help: 'Kaka gibi iz bırakan bir hediyenin izi alıcının profil fotoğrafında bu kadar saat kalır (izi temizleyen hediye gelirse daha önce gider). Hediyenin kendi süresi varsa o geçer. Konmuş izlerin bitişi değişmez. 0: profil izleri kapalı; bu hediyeler düz hediye olur ve hiçbir iz görünmez.', text: (a, b) => (b === '0' ? 'Profil izleri kapanır: hediyeler düz hediye olur, izler görünmez.' : `Yeni izler ${a} → ${b} saat kalır.`) },
};
/**
 * Aile's game (family-more.mjs, family-rules.mjs): each daily task's points (and the room task's minutes, the coin
 * tasks' coins per step), each weekly chest's goal and reward coins (ödül jetonu, spent in Çarşı), the least a member
 * must give to open one, and the family level each theme opens at. Built from family-rules.mjs, so the defaults stay
 * today's. A change counts from the next read: today's progress is counted again with it.
 */
const FAMILY_TASK_NAME = {
  'k-chat': 'Aile sohbetine mesaj',
  'k-room': 'Aile odasında kalma',
  'k-newbie': 'Yeni üyeye hediye',
  'k-checkin': 'Aile yoklaması',
  'k-roomgift': 'Aile odasında hediye',
  'k-cp': 'Çift hediyesi',
  'k-chatgift': 'Aile sohbetinde hediye',
};
const FAMILY_THEME_NAME = { gece: 'Gece Moru', ates: 'Kızıl Ay', orman: 'Zümrüt Orman', okyanus: 'Gece Mavisi', altin: 'Altın Saray', galaksi: 'Galaksi' };
const keyOfTask = (id) => id.slice(2).replace('-', '_');
const FAMILY_AMOUNTS = {
  ...Object.fromEntries(
    FAMILY_TASKS.flatMap((t) => {
      const name = FAMILY_TASK_NAME[t.id] ?? t.id;
      const k = keyOfTask(t.id);
      const out = [[`family_task_${k}_power`, { group: 'Aile görevleri', field: `familyTask_${k}_power`, task: t.id, part: 'power', label: `${name}: puan`, default: t.power, bounds: { min: 0, max: 100, step: 1 }, unit: ' puan', help: t.kind === 'count' ? `“${name}” görevi bitince verilen puan. 0: puan vermez.` : `“${name}” görevinde her adımda verilen puan. 0: puan vermez.`, text: (a, b) => `${name}: ${a} → ${b} puan.` }]];
      if (t.kind === 'rate') out.push([`family_task_${k}_per`, { group: 'Aile görevleri', field: `familyTask_${k}_per`, task: t.id, part: 'per', label: `${name}: kaç jetonda bir`, default: t.per, bounds: { min: 10, max: 1_000_000, step: 10 }, unit: ' jeton', help: `“${name}” görevinde her bu kadar jeton bir adım sayılır.`, text: (a, b) => `${name}: her ${a} → ${b} jetonda bir puan.` }]);
      else if (t.goal > 1) out.push([`family_task_${k}_goal`, { group: 'Aile görevleri', field: `familyTask_${k}_goal`, task: t.id, part: 'goal', label: `${name}: hedef (dakika)`, default: t.goal, bounds: { min: 1, max: 600, step: 1 }, unit: ' dakika', help: `“${name}” görevi bu kadar dakikada biter.`, text: (a, b) => `${name}: ${a} → ${b} dakika.` }]);
      return out;
    }),
  ),
  ...Object.fromEntries(
    FAMILY_CHESTS.flatMap((c) => [
      [`family_chest_${c.id}_need`, { group: 'Aile sandıkları', field: `familyChest_${c.id}_need`, chest: c.id, part: 'need', label: `${c.name}: haftalık hedef`, default: c.need, bounds: { min: 1_000, max: 100_000_000, step: 1_000 }, unit: ' güç', help: `Ailenin haftalık gücü bu kadar olunca ${c.name} açılır.`, text: (a, b) => `${c.name} ${a} → ${b} güçte açılır.` }],
      [`family_chest_${c.id}_coins`, { group: 'Aile sandıkları', field: `familyChest_${c.id}_coins`, chest: c.id, part: 'coins', label: `${c.name}: ödül jetonu`, default: c.coins, bounds: { min: 1, max: 1_000, step: 1, money: true }, unit: ' ödül jetonu', help: `${c.name}'nı açan her üyeye verilen ödül jetonu (Çarşı'da harcanır, çekilemez). Haftada bir kez.`, text: (a, b) => `${c.name}: üye başına ${a} → ${b} ödül jetonu.` }],
    ]),
  ),
  family_chest_min_contribution: { group: 'Aile sandıkları', field: 'familyChestMin', label: 'Sandık için en az katkı', default: CHEST_MIN_CONTRIBUTION, bounds: { min: 0, max: 1_000_000, step: 1 }, unit: '', help: 'Bir üyenin sandık açabilmesi için o hafta aileye verdiği en az katkı (hediye jetonu + görev puanı). 0: katkısız da açar.', text: (a, b) => `Sandık için en az katkı ${a} → ${b}.` },
  ...Object.fromEntries(
    FAMILY_THEMES.map((t) => [`family_theme_${t.id}_level`, { group: 'Aile', field: `familyTheme_${t.id}`, theme: t.id, label: `${FAMILY_THEME_NAME[t.id] ?? t.id} teması: aile seviyesi`, default: t.minLevel, bounds: { min: 1, max: 15, step: 1 }, unit: '', help: `${FAMILY_THEME_NAME[t.id] ?? t.id} teması bu aile seviyesinden itibaren seçilir. Seçilmiş tema kalır.`, text: (a, b) => `${FAMILY_THEME_NAME[t.id] ?? t.id} teması Lv.${a} → Lv.${b} ailede açılır.` }]),
  ),
};
/**
 * Aile gelişimi (Aile Faz 3, family-score.mjs): the new levels and tasks switch, the AKP → AXP coefficient, each
 * source's points and daily cap (spec §8), what counts as a chat line, when an invited newcomer counts as active, and
 * the activity status thresholds.
 */
const GROWTH = 'Aile gelişimi';
const GROWTH_AMOUNTS = {
  family_growth_on: { group: GROWTH, field: 'familyGrowthOn', label: 'Yeni aile seviyeleri ve görevler', default: 0, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: aile seviyesi ve kapasitesi aile deneyiminden (AXP) gelir, görev merkezi açılır; açıldığı an her aileye bir kez başlangıç deneyimi yazılır (bugünkü üyelerini alacak seviyenin alt sınırı). 0: bugünkü hediye gücüyle seviye.', text: (a, b) => `Yeni aile seviyeleri ${a ? 'açık' : 'kapalı'} → ${b ? 'açık' : 'kapalı'}.` },
  family_axp_pct: { group: GROWTH, field: 'familyAxpPct', label: 'Katkıdan aile deneyimine katsayı', default: 100, bounds: { min: 0, max: 1_000, step: 1 }, unit: '%', help: 'Bir üyenin kazandığı her katkı puanının (AKP) aileye deneyim (AXP) olarak yüzde kaçı yazılır. 100: 1 AKP = 1 AXP.', text: (a, b) => `AKP → AXP katsayısı %${a} → %${b}.` },
  ...Object.fromEntries(
    Object.entries(AKP_SOURCES).flatMap(([k, x]) => [
      [`family_akp_${k}`, { group: GROWTH, field: `familyAkp_${k}`, label: `Katkı puanı: ${x.label}`, default: x.points, bounds: { min: 0, max: 1_000, step: 1 }, unit: ' puan', help: `${x.label} için verilen katkı puanı (AKP). 0: bu kaynak puan vermez.`, text: (a, b) => `${x.label}: ${a} → ${b} puan.` }],
      [`family_akp_${k}_cap`, { group: GROWTH, field: `familyAkpCap_${k}`, label: `Günlük sınır: ${x.label}`, default: x.cap, bounds: { min: 0, max: 10_000, step: 1 }, unit: ' puan', help: `Bir üyenin bir günde (Türkiye saati) ${x.label.toLocaleLowerCase('tr-TR')} ile kazanabileceği en çok katkı puanı.`, text: (a, b) => `${x.label} günlük sınırı ${a} → ${b}.` }],
    ]),
  ),
  family_chat_min_chars: { group: GROWTH, field: 'familyChatMinChars', label: 'Puan veren sohbet mesajı: en az harf', default: 3, bounds: { min: 1, max: 50, step: 1 }, unit: ' harf', help: 'Aile sohbetinde bundan kısa mesaj ve aynı kişinin bir önceki mesajını tekrar eden mesaj puan vermez.', text: (a, b) => `Puan veren mesaj en az ${a} → ${b} harf.` },
  family_newbie_akp: { group: GROWTH, field: 'familyNewbieAkp', label: 'Yeni üye ne zaman aktif sayılır', default: 50, bounds: { min: 1, max: 10_000, step: 1 }, unit: ' puan', help: 'Davetle ya da davet bağlantısıyla gelen üye, katıldığı ilk 14 günde ailede bu kadar katkı puanı toplayınca aktif sayılır ve onu getiren kişi "aktif yeni üye" puanını alır.', text: (a, b) => `Yeni üye ${a} → ${b} puanda aktif sayılır.` },
  family_active_high_pct: { group: GROWTH, field: 'familyActiveHighPct', label: 'Çok Aktif aile: aktif üye oranı', default: 60, bounds: { min: 1, max: 100, step: 1 }, unit: '%', help: 'Son 7 günde üyelerinin en az bu kadarı aktif olan aile Çok Aktif görünür.', text: (a, b) => `Çok Aktif sınırı %${a} → %${b}.` },
  family_active_low_pct: { group: GROWTH, field: 'familyActiveLowPct', label: 'Aktif aile: aktif üye oranı', default: 30, bounds: { min: 1, max: 100, step: 1 }, unit: '%', help: 'Son 7 günde üyelerinin en az bu kadarı aktif olan aile Aktif görünür; altı Sakin, hiç aktif üyesi olmayan Hareketsiz. Durum seviyeyi düşürmez; seviye düşüşü aşağıdaki ayarlardadır.', text: (a, b) => `Aktif sınırı %${a} → %${b}.` },
  // Seviye düşüşü (owners, 8 Dec 2026): a family that earns no experience for some days loses levels (family-score.mjs decaySweep).
  family_decay_on: { group: GROWTH, field: 'familyDecayOn', label: 'Puan kazanmayan ailenin seviyesi düşer', default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: aile belirtilen gün boyunca hiç aile deneyimi (AXP) kazanmazsa seviyesi düşer; deneyimi yeni seviyesinin başlangıcına iner, Lv.1’in altına inmez. Kimse aileden çıkarılmaz; kapasitesi aşılan aile yalnız yeni üye alamaz. Yeni aile seviyeleri açıkken çalışır; puan ile birlikte baştan açık gelir (sahipler, 8 Ara 2026: sonradan açmak sonra gelene haksızlık olur). 0: kapalı.', text: (a, b) => `Seviye düşüşü: ${a === 1 ? 'açık' : 'kapalı'} → ${b === 1 ? 'açık' : 'kapalı'}.` },
  family_decay_days: { group: GROWTH, field: 'familyDecayDays', label: 'Seviye düşüşü: puan kazanılmayan gün', default: 7, bounds: { min: 1, max: 90, step: 1 }, unit: ' gün', help: 'Aile bu kadar gün hiç aile deneyimi kazanmazsa seviyesi düşer; düşüşten sonra yine bu kadar gün puan gelmezse bir kez daha düşer.', text: (a, b) => `Seviye düşüşü ${a} → ${b} gün puansızlıkta.` },
  family_decay_levels: { group: GROWTH, field: 'familyDecayLevels', label: 'Seviye düşüşü: bir seferde düşen seviye', default: 1, bounds: { min: 1, max: 9, step: 1 }, unit: ' seviye', help: 'Her düşüşte ailenin kaybettiği seviye sayısı.', text: (a, b) => `Bir seferde ${a} → ${b} seviye düşer.` },
  family_decay_warn_days: { group: GROWTH, field: 'familyDecayWarnDays', label: 'Seviye düşüşü: kaç gün önce uyarılır', default: 2, bounds: { min: 0, max: 30, step: 1 }, unit: ' gün', help: 'Düşüşten bu kadar gün önce Aile Asistanı aile sohbetine uyarı yazar ve bildirim gönderir. 0: uyarı yok.', text: (a, b) => `Düşüş uyarısı ${a} → ${b} gün önce.` },
};
const growthEntries = () => {
  const list = (key, field, label, help, parse, fmt) => ({
    field,
    group: GROWTH,
    label,
    help,
    type: 'text',
    bounds: { max: 400 },
    parse(v) {
      const xs = parse(v);
      if (!xs) bad(`${label}: ${help}`);
      return xs.join(', ');
    },
    big: () => true,
    impact: (before, after) => `${label}: ${fmt(parse(before) ?? [])} → ${fmt(parse(after) ?? [])}.`,
  });
  const nums = (xs) => xs.map((x) => x.toLocaleString('tr-TR')).join(', ');
  return {
    family_level_xp: list('family_level_xp', 'familyLevelXp', 'Aile seviyeleri: toplam deneyim', '10 tam sayı yaz, virgülle; ilki 0 ve her biri öncekinden büyük (Lv.1–Lv.10 için gereken toplam AXP).', (v) => stepsOf(v, 10), nums),
    family_level_capacity: list('family_level_capacity', 'familyLevelCapacity', 'Aile seviyeleri: üye kapasitesi', '10 sayı yaz, virgülle; her biri 10–5.000 ve öncekinden küçük değil. Düşürülünce kimse çıkarılmaz; dolu aile yeni üye alamaz.', (v) => capacitiesOf(v, 10), nums),
    family_level_names: list('family_level_names', 'familyLevelNames', 'Aile seviyeleri: adlar', '10 farklı ad yaz, virgülle; her biri 2–30 harf.', (v) => levelNamesOf(v, 10), (xs) => xs.join(', ')),
    family_member_level_akp: list('family_member_level_akp', 'familyMemberLevelAkp', 'Kişisel seviyeler: toplam katkı', '10 tam sayı yaz, virgülle; ilki 0 ve her biri öncekinden büyük (üyenin ailedeki Lv.1–Lv.10 için gereken toplam AKP).', (v) => stepsOf(v, 10), nums),
    family_member_level_names: list('family_member_level_names', 'familyMemberLevelNames', 'Kişisel seviyeler: adlar', '10 farklı ad yaz, virgülle; her biri 2–30 harf.', (v) => levelNamesOf(v, 10), (xs) => xs.join(', ')),
  };
};

/**
 * Aile rekabeti (Aile Faz 4, family-compete.mjs): the switch, the weekly prestige's targets (spec §10), the week's
 * rewards for the first three, and Aile Mücadelesi's rewards and rules. Rewards are experience, prestige and badges;
 * never coins.
 */
const COMPETE = 'Aile rekabeti';
const RANK = 'Aile sıralaması';
const COMPETE_AMOUNTS = {
  family_compete_on: { group: COMPETE, field: 'familyCompeteOn', label: 'Haftalık sıralama ve Aile Mücadelesi', default: 0, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: haftalık prestij (100 üzerinden, yedi parça) her dakika hesaplanır, Pazartesi 00:00’da hafta kapanır ve ilk üçe ödül yazılır; sıralama sekmeleri ve Aile Mücadelesi açılır. Aile gelişimi (yeni seviyeler) açık olmalı.', text: (a, b) => `Aile rekabeti ${a ? 'açık' : 'kapalı'} → ${b ? 'açık' : 'kapalı'}.` },
  family_app_active_target: { group: COMPETE, field: 'familyAppActiveTarget', label: 'Prestij hedefi: aktif üye', default: 20, bounds: { min: 1, max: 1_000, step: 1 }, unit: ' üye', help: 'Haftada bu kadar farklı üyesi aktif olan aile "aktif üye" parçasının (20 puan) tamamını alır.', text: (a, b) => `Aktif üye hedefi ${a} → ${b}.` },
  family_app_task_target: { group: COMPETE, field: 'familyAppTaskTarget', label: 'Prestij hedefi: üye başı görev', default: 5, bounds: { min: 1, max: 100, step: 1 }, unit: ' görev', help: 'Üye başına haftada bu kadar alınmış görev ödülü "görevler" parçasının (20 puan) tamamını verir.', text: (a, b) => `Üye başı görev hedefi ${a} → ${b}.` },
  family_app_social_target: { group: COMPETE, field: 'familyAppSocialTarget', label: 'Prestij hedefi: sosyal etkileşim', default: 300, bounds: { min: 1, max: 100_000, step: 1 }, unit: '', help: 'Haftada bu kadar geçerli sohbet mesajı ve farklı kişiyle konuşma "sosyal etkileşim" parçasının (15 puan) tamamını verir.', text: (a, b) => `Sosyal etkileşim hedefi ${a} → ${b}.` },
  family_app_room_target: { group: COMPETE, field: 'familyAppRoomTarget', label: 'Prestij hedefi: oda dakikası', default: 3_000, bounds: { min: 1, max: 1_000_000, step: 1 }, unit: ' üye-dakika', help: 'Üyelerin aile odalarında haftada toplam bu kadar dakikası "oda aktivitesi" parçasının (10 puan) tamamını verir.', text: (a, b) => `Oda dakikası hedefi ${a} → ${b}.` },
  family_app_gift_target: { group: COMPETE, field: 'familyAppGiftTarget', label: 'Prestij hedefi: hediye jetonu', default: 500_000, bounds: { min: 1_000, max: 100_000_000, step: 1_000 }, unit: ' jeton', help: 'Hediye parçası (10 puan) logaritmiktir: bu kadar jetonluk hediye tamamını verir, çok fazlası fark yaratmaz. Prestijin en çok %10’u hediyedendir.', text: (a, b) => `Hediye hedefi ${a} → ${b} jeton.` },
  family_app_min_members: { group: COMPETE, field: 'familyAppMinMembers', label: 'Prestij: küçük aile için en az sayılan üye', default: 5, bounds: { min: 1, max: 100, step: 1 }, unit: ' üye', help: 'Oranlar en az bu kadar üye varmış gibi hesaplanır; 3 üyeli ailenin 3 aktifi, 40 üyeli ailenin 30 aktifini geçmesin.', text: (a, b) => `Küçük aile sınırı ${a} → ${b}.` },
  ...Object.fromEntries(
    [1, 2, 3].flatMap((n, i) => [
      [`family_week_axp_${n}`, { group: COMPETE, field: `familyWeekAxp_${n}`, label: `Haftanın ${n}. ailesi: deneyim`, default: [3_000, 2_000, 1_000][i], bounds: { min: 0, max: 100_000, step: 100 }, unit: ' AXP', help: `Hafta kapanınca ${n}. olan aileye bir kez yazılan aile deneyimi.`, text: (a, b) => `${n}. aileye ${a} → ${b} deneyim.` }],
      [`family_week_prestige_${n}`, { group: COMPETE, field: `familyWeekPrestige_${n}`, label: `Haftanın ${n}. ailesi: prestij`, default: [300, 200, 100][i], bounds: { min: 0, max: 100_000, step: 10 }, unit: '', help: `Hafta kapanınca ${n}. olan ailenin kalıcı prestijine eklenen puan (rozetle birlikte).`, text: (a, b) => `${n}. aileye ${a} → ${b} prestij.` }],
    ]),
  ),
  family_challenge_win_axp: { group: COMPETE, field: 'familyChallengeWinAxp', label: 'Mücadele: kazanana deneyim', default: 2_000, bounds: { min: 0, max: 100_000, step: 100 }, unit: ' AXP', help: 'Aile Mücadelesini kazanan aileye bir kez yazılan deneyim. Berabere biterse iki aile katılım ödülünü alır.', text: (a, b) => `Mücadele kazananına ${a} → ${b} deneyim.` },
  family_challenge_play_axp: { group: COMPETE, field: 'familyChallengePlayAxp', label: 'Mücadele: katılana deneyim', default: 300, bounds: { min: 0, max: 100_000, step: 100 }, unit: ' AXP', help: 'Mücadeleyi kaybeden ya da berabere kalan aileye yazılan deneyim.', text: (a, b) => `Mücadeleye katılana ${a} → ${b} deneyim.` },
  family_challenge_win_prestige: { group: COMPETE, field: 'familyChallengeWinPrestige', label: 'Mücadele: kazanana prestij', default: 100, bounds: { min: 0, max: 10_000, step: 10 }, unit: '', help: 'Kazanan ailenin kalıcı prestijine eklenen puan ve "Mücadele galibi" rozeti.', text: (a, b) => `Mücadele kazananına ${a} → ${b} prestij.` },
  family_challenge_gift_pct: { group: COMPETE, field: 'familyChallengeGiftPct', label: 'Mücadele: hediyenin en çok payı', default: 10, bounds: { min: 0, max: 10, step: 1 }, unit: '%', help: 'Mücadele puanının en çok bu kadarı hediyeden gelebilir (şartname: en çok %10).', text: (a, b) => `Hediye payı %${a} → %${b}.` },
  family_challenge_dispute_hours: { group: COMPETE, field: 'familyChallengeDisputeHours', label: 'Mücadele: itiraz süresi', default: 24, bounds: { min: 1, max: 168, step: 1 }, unit: ' saat', help: 'Mücadele bittikten sonra iki aile bu kadar saat içinde itiraz yazabilir; yönetim panelden karar verir.', text: (a, b) => `İtiraz süresi ${a} → ${b} saat.` },
  // Aile sıralaması (owners, 21 Dec 2026): with Aile rekabeti off the Aileler list goes by the week's points, not by
  // coins, so one big sender can't carry a family (family-admin.mjs counts them each minute; family-rules.mjs rankPoints).
  family_rank_active_pts: { group: RANK, field: 'familyRankActivePts', label: 'Aktif üye puanı', default: 10, bounds: { min: 0, max: 1_000, step: 1 }, unit: ' puan', help: 'Hafta içinde hediye gönderen ya da aile sohbetine yazan her üye aileye bir kez bu kadar puan getirir.', text: (a, b) => `Aktif üye puanı ${a} → ${b}.` },
  family_rank_gift_coins: { group: RANK, field: 'familyRankGiftCoins', label: 'Hediye: 1 puan için jeton', default: 250, bounds: { min: 1, max: 1_000_000, step: 1 }, unit: ' jeton', help: 'Üyenin bu hafta gönderdiği hediyelerin jetonu bu sayıya bölünür (aşağı yuvarlanır): hediye puanı.', text: (a, b) => `1 hediye puanı ${a} → ${b} jeton.` },
  family_rank_gift_cap: { group: RANK, field: 'familyRankGiftCap', label: 'Hediye: üye başına haftada en çok', default: 20, bounds: { min: 0, max: 100_000, step: 1 }, unit: ' puan', help: 'Bir üyenin hediyeyle aileye bir haftada getirebileceği en çok puan. 0: hediye puan vermez.', text: (a, b) => `Hediye puanı sınırı ${a} → ${b}.` },
  family_rank_chat_per: { group: RANK, field: 'familyRankChatPer', label: 'Sohbet: 1 puan için mesaj', default: 5, bounds: { min: 1, max: 1_000, step: 1 }, unit: ' mesaj', help: 'Üyenin bu hafta aile sohbetine yazdığı geçerli mesajlar (silinmemiş, Aile gelişimindeki en az harf kadar) bu sayıya bölünür: sohbet puanı.', text: (a, b) => `1 sohbet puanı ${a} → ${b} mesaj.` },
  family_rank_chat_cap: { group: RANK, field: 'familyRankChatCap', label: 'Sohbet: üye başına haftada en çok', default: 10, bounds: { min: 0, max: 100_000, step: 1 }, unit: ' puan', help: 'Bir üyenin sohbetle aileye bir haftada getirebileceği en çok puan. 0: sohbet puan vermez.', text: (a, b) => `Sohbet puanı sınırı ${a} → ${b}.` },
};

/**
 * Aile ekosistemi (Aile Faz 5, family-eco.mjs): the switch, Aile Hazinesi's chest costs in union points, and Birlik
 * Anıtı's stage goals and rewards. Chests open cosmetic pieces; when this is on, the old weekly chests with reward coins
 * close (owners' decision #2).
 */
const ECO = 'Aile ekosistemi';
const ECO_AMOUNTS = {
  family_eco_on: { group: ECO, field: 'familyEcoOn', label: 'Aile Hazinesi, Birlik Anıtı ve koleksiyon', default: 0, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: hazine sandıkları birlik puanıyla kozmetik parça açar, Birlik Anıtı ve koleksiyon açılır; ödül jetonlu eski haftalık sandıklar kapanır (eski uygulama "güncelle" cevabı alır, jeton verilmez). Aile gelişimi açık olmalı.', text: (a, b) => `Aile ekosistemi ${a ? 'açık' : 'kapalı'} → ${b ? 'açık' : 'kapalı'}.` },
  ...Object.fromEntries(
    CHEST_TIERS.map((c) => [`family_chest_abp_${c.tier}`, { group: ECO, field: `familyChestAbp_${c.tier}`, label: `${c.name}: birlik puanı`, default: c.abp, bounds: { min: 1, max: 1_000_000, step: 1 }, unit: ' ABP', help: `${c.name} açmak bu kadar birlik puanı harcar ve koleksiyondan sıradaki ${c.name.toLocaleLowerCase('tr-TR')} parçasını verir.`, text: (a, b) => `${c.name} ${a} → ${b} birlik puanı.` }]),
  ),
};
const ecoEntries = () => {
  const list = (field, label, help, parse) => ({
    field,
    group: ECO,
    label,
    help,
    type: 'text',
    bounds: { max: 200 },
    parse(v) {
      const xs = parse(v);
      if (!xs) bad(`${label}: ${help}`);
      return xs.join(', ');
    },
    big: () => true,
    impact: (before, after) => `${label}: ${(parse(before) ?? []).join(', ')} → ${(parse(after) ?? []).join(', ')}.`,
  });
  return {
    family_monument_goals: list('familyMonumentGoals', 'Birlik Anıtı: aşama puanları', '5 tam sayı yaz, virgülle; her biri öncekinden büyük (Temel Taşı → Birlik Anıtı için ayın puanı).', (v) => risingOf(v, 5)),
    family_monument_axp: list('familyMonumentAxp', 'Birlik Anıtı: aşama deneyimi', '5 tam sayı yaz, virgülle (her aşama tamamlanınca aileye yazılan deneyim).', (v) => amountsOf(v, 5)),
    family_monument_abp: list('familyMonumentAbp', 'Birlik Anıtı: aşama birlik puanı', '5 tam sayı yaz, virgülle (her aşama tamamlanınca aileye yazılan birlik puanı).', (v) => amountsOf(v, 5)),
  };
};

/**
 * Aile güvenliği (Aile Faz 6, family-guard.mjs): the hourly scan's switch and thresholds. A flag takes nothing away;
 * staff decide in the panel's Şüpheli tab.
 */
// Cihaz güvenliği (owners, 21 Dec 2026: "uygulamaya emülatör ile giriş yapılamasın"; device-env.mjs): the emulator
// block and the Play Integrity check at sign-in. Play Integrity stays off until the owners have set it up in Play
// Console (docs/EMULATOR.md).
const DEVICE_ENV = 'Cihaz güvenliği';
const onOff = (v) => (Number(v) === 1 ? 'açık' : 'kapalı');
const DEVICE_ENV_AMOUNTS = {
  emulator_block_on: { group: DEVICE_ENV, field: 'emulatorBlockOn', label: 'Emülatör engeli', default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: bilgisayardaki Android emülatörlerinden (BlueStacks, LDPlayer, Nox, MEmu, MuMu, Genymotion, Android Studio, Google Play Games PC) ve iPhone simülatöründen giriş ve yeni hesap açma reddedilir; açık oturum uygulama yeniden açılınca kapanır. Kişi “Similar Club emülatörde kullanılamaz.” görür. Yalnız yeni uygulama sürümleri emülatörü bildirir; eski sürümler hiç etkilenmez. Yöneticiler, moderatörler ve aşağıdaki izinli ID’ler girebilir. 0: kapalı.', text: (a, b) => `Emülatör engeli: ${onOff(a)} → ${onOff(b)}.` },
  integrity_on: { group: DEVICE_ENV, field: 'integrityOn', label: 'Play Integrity denetimi', default: 0, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: Android’de girişte Google Play’den cihaz doğrulaması istenir; Google “gerçek, değiştirilmemiş cihaz” ve “Play’den indirilmiş uygulama” demezse giriş reddedilir (root’lu telefon, Play dışından kurulan APK, emülatör). Google cevap vermezse ya da telefon doğrulama alamazsa (Google hizmeti olmayan telefon) giriş engellenmez, yalnız sayılır. Önce Play Console’da Play Integrity açılmalı (docs/EMULATOR.md). Sunucuda Google hizmet hesabı yoksa açık olsa da çalışmaz. 0: kapalı.', text: (a, b) => `Play Integrity denetimi: ${onOff(a)} → ${onOff(b)}.` },
};

const GUARD = 'Aile güvenliği';
const GUARD_AMOUNTS = {
  family_guard_on: { group: GUARD, field: 'familyGuardOn', label: 'Şüpheli etkinlik taraması', default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: '1: saatte bir aileler taranır (aynı cihaz, sık aile değiştirme, karşılıklı büyük hediye, birçok ailede görev ödülü); bulunanlar panelin Şüpheli sekmesine düşer. Tarama hiçbir şeyi kendisi geri almaz.', text: (a, b) => `Şüpheli taraması ${a ? 'açık' : 'kapalı'} → ${b ? 'açık' : 'kapalı'}.` },
  family_guard_every_min: { group: GUARD, field: 'familyGuardEveryMin', label: 'Tarama sıklığı', default: 60, bounds: { min: 5, max: 1_440, step: 5 }, unit: ' dakika', help: 'Taramanın kaç dakikada bir yapılacağı.', text: (a, b) => `Tarama ${a} → ${b} dakikada bir.` },
  family_guard_device_accounts: { group: GUARD, field: 'familyGuardDeviceAccounts', label: 'Aynı cihazda en çok üye', default: 2, bounds: { min: 2, max: 20, step: 1 }, unit: ' hesap', help: 'Bir ailenin bu kadar ya da daha çok üyesi son 30 günde aynı telefonu kullandıysa işaretlenir (aynı evden aile üyeleri de olabilir: inceleyin).', text: (a, b) => `Aynı cihaz sınırı ${a} → ${b} hesap.` },
  family_guard_hops: { group: GUARD, field: 'familyGuardHops', label: 'Haftada aileye katılma', default: 3, bounds: { min: 2, max: 50, step: 1 }, unit: ' kez', help: 'Son 7 günde bu kadar kez aileye katılan kişi işaretlenir.', text: (a, b) => `Haftalık katılma sınırı ${a} → ${b}.` },
  family_guard_ring_coins: { group: GUARD, field: 'familyGuardRingCoins', label: 'Karşılıklı hediye eşiği', default: 20_000, bounds: { min: 1_000, max: 10_000_000, step: 1_000 }, unit: ' jeton', help: 'Aynı ailenin iki üyesi son 7 günde birbirine her yönde bu kadar ya da daha çok hediye gönderdiyse ikisi de işaretlenir.', text: (a, b) => `Karşılıklı hediye eşiği ${a} → ${b} jeton.` },
  family_guard_reward_families: { group: GUARD, field: 'familyGuardRewardFamilies', label: 'Görev ödülü alınan aile sayısı', default: 2, bounds: { min: 2, max: 20, step: 1 }, unit: ' aile', help: 'Son 30 günde bu kadar farklı ailede görev ödülü alan kişi işaretlenir.', text: (a, b) => `Görev ödülü aile sınırı ${a} → ${b}.` },
  family_guard_alert: { group: GUARD, field: 'familyGuardAlert', label: 'Uyarı: açık şüpheli kayıt', default: 20, bounds: { min: 1, max: 100_000, step: 1 }, unit: ' kayıt', help: 'Bakılmamış şüpheli kayıt bu sayıya ulaşınca sağlık uyarısı ("family_suspicious") verilir.', text: (a, b) => `Şüpheli uyarı eşiği ${a} → ${b}.` },
};

/** Aile's tasks, chests and themes as Canlı ayarlar has them (snapshot `s`), in family-rules.mjs's shapes. */
export function familyRulesOf(s) {
  const v = (field, d) => (Number.isSafeInteger(s?.[field]) ? s[field] : d);
  return {
    tasks: FAMILY_TASKS.map((t) => {
      const k = keyOfTask(t.id);
      return { ...t, power: v(`familyTask_${k}_power`, t.power), per: t.kind === 'rate' ? v(`familyTask_${k}_per`, t.per) : t.per, goal: t.kind === 'count' ? v(`familyTask_${k}_goal`, t.goal) : t.goal };
    }),
    chests: FAMILY_CHESTS.map((c) => ({ ...c, need: v(`familyChest_${c.id}_need`, c.need), coins: v(`familyChest_${c.id}_coins`, c.coins) })),
    chestMin: v('familyChestMin', CHEST_MIN_CONTRIBUTION),
    themes: FAMILY_THEMES.map((t) => ({ ...t, minLevel: v(`familyTheme_${t.id}`, t.minLevel) })),
    // Faz 1: the ranks with their names, what each may do (the lowest step allowed), the quotas (0: no limit) and the
    // categories.
    ranks: ((names) => FAMILY_RANKS.map((r, i) => ({ ...r, name: names?.[i] ?? r.name })))(rankNamesOf(s?.familyRankNames)),
    perms: Object.fromEntries(Object.entries(FAMILY_PERMS).map(([k, d]) => [k, v(`familyPerm_${k}`, d)])),
    quotas: { reis: 1, yardimci: v('familyQuotaDeputy', 2), yonetici: v('familyQuotaManager', 5), kidemli: v('familyQuotaSenior', 0), uye: 0 },
    categories: categoriesOf(s?.familyCategories) ?? FAMILY_CATEGORIES,
    // Faz 2: the chat's pins, voice notes and mutes; Aile Asistanı's switches and words.
    pinsMax: v('familyPinsMax', 3),
    voiceSeconds: v('familyVoiceSeconds', 60),
    muteMaxHours: v('familyMuteMaxHours', 168),
    assistant: {
      off: new Set(Array.isArray(s?.familyAssistantOff) || s?.familyAssistantOff instanceof Set ? s.familyAssistantOff : []),
      texts: Object.fromEntries(ASSISTANT_KINDS.map((k) => [k, typeof s?.[`familyAssistant_${k}`] === 'string' && s[`familyAssistant_${k}`] ? s[`familyAssistant_${k}`] : ASSISTANT_TEXTS[k]])),
    },
    // Faz 3: the score engine's numbers and the level tables.
    growth: (() => {
      const xp = stepsOf(s?.familyLevelXp, 10) ?? FAMILY_LEVELS.map((l) => l.xp);
      const cap = capacitiesOf(s?.familyLevelCapacity, 10) ?? FAMILY_LEVELS.map((l) => l.capacity);
      const names = levelNamesOf(s?.familyLevelNames, 10) ?? FAMILY_LEVELS.map((l) => l.name);
      const akp = stepsOf(s?.familyMemberLevelAkp, 10) ?? MEMBER_LEVELS.map((l) => l.akp);
      const mnames = levelNamesOf(s?.familyMemberLevelNames, 10) ?? MEMBER_LEVELS.map((l) => l.name);
      return {
        on: v('familyGrowthOn', 0) === 1,
        axpPct: v('familyAxpPct', 100),
        sources: Object.fromEntries(Object.entries(AKP_SOURCES).map(([k, x]) => [k, { label: x.label, points: v(`familyAkp_${k}`, x.points), cap: v(`familyAkpCap_${k}`, x.cap) }])),
        chatMinChars: v('familyChatMinChars', 3),
        newbieAkp: v('familyNewbieAkp', 50),
        activity: { high: v('familyActiveHighPct', 60), low: v('familyActiveLowPct', 30) },
        decay: { on: v('familyDecayOn', 0) === 1, days: v('familyDecayDays', 7), levels: v('familyDecayLevels', 1), warnDays: v('familyDecayWarnDays', 2) },
        levels: FAMILY_LEVELS.map((l, i) => ({ n: l.n, name: names[i], xp: xp[i], capacity: cap[i] })),
        memberLevels: MEMBER_LEVELS.map((l, i) => ({ n: l.n, name: mnames[i], akp: akp[i] })),
      };
    })(),
    // Faz 6: the suspicious-activity scan.
    guard: { on: v('familyGuardOn', 1) === 1, everyMin: v('familyGuardEveryMin', 60), deviceAccounts: v('familyGuardDeviceAccounts', 2), hops: v('familyGuardHops', 3), ringCoins: v('familyGuardRingCoins', 20_000), rewardFamilies: v('familyGuardRewardFamilies', 2), alert: v('familyGuardAlert', 20) },
    // Faz 5: the treasury's chests and Birlik Anıtı's stages.
    eco: {
      on: v('familyEcoOn', 0) === 1,
      chests: CHEST_TIERS.map((c) => ({ ...c, abp: v(`familyChestAbp_${c.tier}`, c.abp) })),
      stages: ((goals, axp, abp) => MONUMENT_STAGES.map((st, i) => ({ ...st, goal: goals?.[i] ?? st.goal, axp: axp?.[i] ?? st.axp, abp: abp?.[i] ?? st.abp })))(risingOf(s?.familyMonumentGoals, 5), amountsOf(s?.familyMonumentAxp, 5), amountsOf(s?.familyMonumentAbp, 5)),
    },
    // Faz 4: the weekly prestige's targets, the week's rewards and Aile Mücadelesi's.
    compete: {
      on: v('familyCompeteOn', 0) === 1,
      targets: { active: v('familyAppActiveTarget', 20), tasks: v('familyAppTaskTarget', 5), social: v('familyAppSocialTarget', 300), room: v('familyAppRoomTarget', 3_000), gifts: v('familyAppGiftTarget', 500_000), minMembers: v('familyAppMinMembers', 5) },
      week: [1, 2, 3].map((n, i) => ({ place: n, axp: v(`familyWeekAxp_${n}`, [3_000, 2_000, 1_000][i]), prestige: v(`familyWeekPrestige_${n}`, [300, 200, 100][i]) })),
      challenge: { winAxp: v('familyChallengeWinAxp', 2_000), playAxp: v('familyChallengePlayAxp', 300), winPrestige: v('familyChallengeWinPrestige', 100), giftPct: v('familyChallengeGiftPct', 10), disputeHours: v('familyChallengeDisputeHours', 24) },
    },
    // Aile sıralaması (rekabet kapalıyken): the week's points of each member.
    rank: {
      active: v('familyRankActivePts', 10),
      giftCoins: Math.max(1, v('familyRankGiftCoins', 250)),
      giftCap: v('familyRankGiftCap', 20),
      chatPer: Math.max(1, v('familyRankChatPer', 5)),
      chatCap: v('familyRankChatCap', 10),
    },
  };
}

/** "Aile Reisi, …" → the five rank names, or null when it isn't five different names of 2–24 letters. */
export function rankNamesOf(v) {
  const xs = typeof v === 'string' ? v.split(',').map((x) => x.trim().replace(/\s+/g, ' ')) : null;
  if (!xs || xs.length !== FAMILY_RANKS.length || xs.some((x) => x.length < 2 || x.length > 24 || CONTROL_ALL.test(x))) return null;
  return new Set(xs.map((x) => x.toLocaleLowerCase('tr-TR'))).size === xs.length ? xs : null;
}
/** "Sohbet, Oyun, …" → the categories, or null when it isn't 1–16 different names of 2–30 letters. */
export function categoriesOf(v) {
  const xs = typeof v === 'string' ? v.split(',').map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean) : null;
  if (!xs || !xs.length || xs.length > 16 || xs.some((x) => x.length < 2 || x.length > 30 || CONTROL_ALL.test(x))) return null;
  return new Set(xs.map((x) => x.toLocaleLowerCase('tr-TR'))).size === xs.length ? xs : null;
}

/**
 * Oda seviyeleri (room-rules.mjs, rooms.mjs): the level Mikrofon izni and Patron koltuğu open at, the room's own
 * forbidden words, and how many people a room of each level may hold. One busy 200-person room fills one core
 * (docs/YUK_TESTI.md): the caps stay within today's largest (5.000).
 */
const ROOM_CAPS_DEFAULT = [50, 100, 200, 300, 500, 600, 800, 1_200, 1_350, 1_500, 1_750, 2_000, 2_500, 3_000, 5_000];
const LEVELS_GROUP = 'Oda seviyeleri';
const ROOM_LEVEL_AMOUNTS = {
  room_mic_min_level: { group: LEVELS_GROUP, field: 'roomMicMinLevel', label: 'Mikrofon izni: oda seviyesi', default: 4, bounds: { min: 1, max: 15, step: 1 }, unit: '', help: 'Oda sahibi "Mikrofonu yalnız üyeler alsın" ayarını bu oda seviyesinden itibaren açabilir. Açılmış ayar kalır.', text: (a, b) => `Mikrofon izni Lv.${a} → Lv.${b} odada açılır.` },
  room_boss_min_level: { group: LEVELS_GROUP, field: 'roomBossMinLevel', label: 'Patron koltuğu: oda seviyesi', default: 3, bounds: { min: 1, max: 15, step: 1 }, unit: '', help: 'Patron koltuğu bu oda seviyesinden itibaren açılır ve çalışır.', text: (a, b) => `Patron koltuğu Lv.${a} → Lv.${b} odada açılır.` },
  room_words_max: { group: LEVELS_GROUP, field: 'roomWordsMax', label: 'Odanın yasaklı kelimeleri: en fazla', default: 30, bounds: { min: 5, max: 100, step: 1 }, unit: ' kelime', help: 'Bir odanın kendi yasaklı kelime listesine eklenebilecek en çok kelime.', text: (a, b) => `Oda başına yasaklı kelime ${a} → ${b}.` },
  ...Object.fromEntries(
    ROOM_CAPS_DEFAULT.map((n, i) => [
      `room_cap_lv${i + 1}`,
      { group: LEVELS_GROUP, field: `roomCapLv${i + 1}`, label: `Lv.${i + 1} oda: en fazla kişi`, default: n, bounds: { min: 10, max: 5_000, step: 10 }, unit: ' kişi', help: `Lv.${i + 1} bir odaya aynı anda girebilecek ve üye olabilecek en çok kişi. Tek sunucu yoğun bir 200 kişilik odayı taşır; yüksek sayılar sunucuyu büyütmeyi gerektirir.`, text: (a, b) => `Lv.${i + 1} oda ${a} → ${b} kişi alır.` },
    ]),
  ),
};
/** The rooms' numbers as Canlı ayarlar has them (snapshot `s`). */
export function roomNumbersOf(s) {
  const v = (field, d) => (Number.isSafeInteger(s?.[field]) ? s[field] : d);
  return {
    micMinLevel: v('roomMicMinLevel', 4),
    bossMinLevel: v('roomBossMinLevel', 3),
    wordsMax: v('roomWordsMax', 30),
    caps: ROOM_CAPS_DEFAULT.map((n, i) => v(`roomCapLv${i + 1}`, n)),
  };
}
// Ajans statüsü (aday / aktif ajans, the monthly penalty, the inactive days) left Canlı ayarlar on 24 Nov 2026: the
// weekly levels replaced the first two (agency-levels.mjs) and the owners fixed the inactive days at 60
// (agency-activity.mjs). A stored value of those keys is ignored.

/** Vitrin (profiles.mjs): what earns a medal or a title. Earned ones come and go with the rule. */
const BADGES = 'Profil rozetleri';
const BADGE_AMOUNTS = {
  medal_week_top: { group: BADGES, field: 'medalWeekTop', label: 'Haftanın Yıldızı: haftanın ilk kaçı', default: MEDAL_RULES.weekTop, bounds: { min: 1, max: 50, step: 1 }, unit: ' kişi', help: 'Bu haftanın Yankı sıralamasında ilk bu kadar kişi Haftanın Yıldızı madalyası alır.', text: (a, b) => `Haftanın Yıldızı: ilk ${a} → ${b} kişi.` },
  medal_generous_people: { group: BADGES, field: 'medalGenerousPeople', label: 'Cömert Kalp: farklı kişiye hediye', default: MEDAL_RULES.generousPeople, bounds: { min: 1, max: 1_000, step: 1 }, unit: ' kişi', help: 'Bu kadar farklı kişiye hediye gönderen Cömert Kalp madalyası alır.', text: (a, b) => `Cömert Kalp: ${a} → ${b} farklı kişi.` },
  medal_friends: { group: BADGES, field: 'medalFriends', label: 'Sosyal Kelebek: arkadaş sayısı', default: MEDAL_RULES.friends, bounds: { min: 1, max: 10_000, step: 1 }, unit: ' arkadaş', help: 'Karşılıklı takipleştiği bu kadar kişisi olan Sosyal Kelebek madalyası alır.', text: (a, b) => `Sosyal Kelebek: ${a} → ${b} arkadaş.` },
  title_room_level: { group: BADGES, field: 'titleRoomLevel', label: 'Oda Efsanesi: oda seviyesi', default: TITLE_RULES.roomLevel, bounds: { min: 1, max: 15, step: 1 }, unit: '', help: 'Odası bu seviyeye ulaşan Oda Efsanesi unvanını alır.', text: (a, b) => `Oda Efsanesi: Lv.${a} → Lv.${b} oda.` },
  title_rising_charm: { group: BADGES, field: 'titleRisingCharm', label: 'Yükselen Yıldız: Yankı seviyesi', default: TITLE_RULES.risingCharm, bounds: { min: 1, max: 50, step: 1 }, unit: '', help: 'Katıldıktan sonraki günlerde bu Yankı seviyesine ulaşan Yükselen Yıldız unvanını alır.', text: (a, b) => `Yükselen Yıldız: Yankı Lv.${a} → Lv.${b}.` },
  title_rising_days: { group: BADGES, field: 'titleRisingDays', label: 'Yükselen Yıldız: katıldıktan sonra gün', default: TITLE_RULES.risingDays, bounds: { min: 1, max: 365, step: 1 }, unit: ' gün', help: 'Yükselen Yıldız unvanı katıldıktan sonra bu kadar gün içinde kazanılır.', text: (a, b) => `Yükselen Yıldız: ilk ${a} → ${b} gün.` },
};

/**
 * Ödeme güvenliği (finance-guard.mjs, Dec 2026; docs/PARA_DENETIMI.md › Ödeme güvenliği): the limits and review
 * thresholds of money leaving the platform. Each only refuses or holds more when tightened; loosening one is a critical
 * change (CRITICAL below: a second staff member approves it). 0 turns a review signal off.
 */
const PAY_GUARD = 'Ödeme güvenliği';
const FINANCE_AMOUNTS = {
  withdraw_daily_diamonds: { group: 'Para çekme sınırları', field: 'withdrawDaily', label: 'Günlük en çok (çekim + bozdurma)', default: 5_000_000, bounds: { min: 10_000, max: 10_000_000, step: 10_000 }, unit: ' elmas', help: 'Bir kişinin bir günde (00:00–23:59, Türkiye saati) Para Çek talebi ve Jeton Noktası’na bozdurma ile en çok nakde çevirebileceği elmas. Reddedilen ve iptal edilen talepler sayılmaz. Hesaba özel daha düşük sınır Ödeme güvenliği › Hesap limitleri’nden verilir. Çift onay açıksa artırmak ikinci bir yöneticinin onayını ister.', text: (a, b) => `Günde en çok ${a} → ${b} elmas nakde çevrilebilir (çekim + bozdurma).` },
  // Owners, 18 Dec 2026: "yayıncılar 10usd altında işlem yapamamalı": a host's sale to a Jeton Noktası (jeton.mjs
  // sell-diamonds), and an agency's transfer to one (agency.mjs payouts/bank; a closed agency excepted), is at least this
  // many USD of diamonds (catalog.mjs sellMinDiamonds). Çevir keeps EXCHANGE.minDiamonds.
  sell_min_usd: { group: 'Para çekme sınırları', field: 'sellMinUsd', label: 'Elmas bozdurma ve ajans aktarımı: en az', default: 10, bounds: { min: 0, max: 1_000, step: 1 }, unit: ' USD', help: 'Bir yayıncının Jeton Noktası’na (Coins Bank) tek seferde bozdurabileceği ve ajans sahibinin hak edişten aktarabileceği en az elmas, USD olarak (kapanmış ajans kalanını yine aktarır): elmas sayısı o anki elmas değeriyle hesaplanır (1 USD = 1.000 elmas iken 10 USD = 10.000 elmas). Altında bozdurma ve aktarım yapılamaz; uygulama düğmeyi kapatır. Yapılmış işlemler değişmez. Çevir etkilenmez. 0: yalnız 100 elmas alt sınırı kalır. Çift onay açıksa düşürmek ikinci bir yöneticinin onayını ister.', text: (a, b) => (b === '0' ? 'Elmas bozdurmada USD alt sınırı kalktı (en az 100 elmas).' : `Elmas bozdurma en az ${a} → ${b} USD.`) },
  payout_daily_usd: { group: PAY_GUARD, field: 'payoutDailyUsd', label: 'Platformun günlük ödeme tavanı', default: 25_000, bounds: { min: 100, max: 10_000_000, step: 100 }, unit: ' USD', help: 'Ekibin bir günde (Türkiye saati) ödemeye alabileceği toplam: Ödemeye başla denen çekim talepleri ve onaylanan ajans ödemeleri birlikte. Dolunca o gün yenisi ödemeye alınamaz; ertesi gün açılır. Yanlış kur ya da hatalı bakiye fark edilmeden çok para çıkmasın diye. Çift onay açıksa artırmak ikinci bir yöneticinin onayını ister.', text: (a, b) => `Günlük ödeme tavanı ${a} → ${b} USD.` },
  payout_review_usd: { group: PAY_GUARD, field: 'reviewUsd', label: 'İnceleme: en az talep', default: 300, bounds: { min: 0, max: 100_000, step: 10 }, unit: ' USD', help: 'Bu tutardan küçük çekim talepleri ani kazanç, yeni hesap ve tek kaynak işaretlerine bakılmadan geçer. Daha büyük talepte işaret varsa talep incelemeye alınır: başka bir yetkili serbest bırakmadan ödemeye alınamaz; yöneticilere bildirim gider. 0: her talep işaretlere bakılır.', text: (a, b) => `İnceleme ${a} → ${b} USD ve üstü taleplere bakar.` },
  payout_review_spike_x: { group: PAY_GUARD, field: 'reviewSpikeX', label: 'İnceleme: ani kazanç katı', default: 5, bounds: { min: 0, max: 100, step: 1 }, unit: ' kat', help: 'Son 24 saatte kazanılan elmas, önceki 30 günün günlük ortalamasının bu kadar katından fazlaysa talep incelemeye alınır (hiç geçmişi olmayan hesapta son 24 saat de yeterli sayılır). 0: bu işarete bakılmaz.', text: (a, b) => (b === '0' ? 'Ani kazanç işaretine bakılmaz.' : `Ani kazanç: günlük ortalamanın ${a} → ${b} katı.`) },
  payout_review_new_days: { group: PAY_GUARD, field: 'reviewNewDays', label: 'İnceleme: yeni hesap (gün)', default: 7, bounds: { min: 0, max: 365, step: 1 }, unit: ' gün', help: 'Bu kadar günden yeni hesabın talebi incelemeye alınır. 0: bu işarete bakılmaz.', text: (a, b) => (b === '0' ? 'Yeni hesap işaretine bakılmaz.' : `Yeni hesap: ilk ${a} → ${b} gün.`) },
  payout_review_ring_pct: { group: PAY_GUARD, field: 'reviewRingPct', label: 'İnceleme: tek kaynaktan gelir', default: 95, bounds: { min: 0, max: 100, step: 1 }, unit: ' %', help: 'Son 30 günün hediye elmasının bu kadarı ya da fazlası tek bir kişiden geldiyse talep incelemeye alınır (iki hesap arasında para döndürme şüphesi). 0: bu işarete bakılmaz.', text: (a, b) => (b === '0' ? 'Tek kaynak işaretine bakılmaz.' : `Tek kaynak: gelirin %${a} → %${b} ve fazlası.`) },
  diamond_spike_hour: { group: PAY_GUARD, field: 'diamondSpikeHour', label: 'Saatlik olağan dışı elmas artışı', default: 5_000_000, bounds: { min: 0, max: 1_000_000_000, step: 10_000 }, unit: ' elmas', help: 'Bir hesaba bir saatte bundan fazla elmas gelirse hesabın nakde çevirmesi (çekim, bozdurma) durdurulur ve yöneticilere bildirilir; bir yetkili inceleyip Hesap limitleri’nden açar. Kazanılan elmas hesapta kalır. 0: bakılmaz.', text: (a, b) => (b === '0' ? 'Saatlik elmas artışına bakılmaz.' : `Saatte ${a} → ${b} elmastan fazla artış durdurulur.`) },
  // Owners, 16–17 Dec 2026: every coin a Jeton Noktası sells brings in the Coins Bank sale value less this much:
  // "Coins Bank yüklemelerinde yukarı yuvarlıyoruz" (jeton.mjs bankSaleKurus).
  jeton_fire_pct: { group: 'Jeton Noktası', field: 'jetonFirePct', label: 'Coins Bank satışında fire', default: 5, bounds: { min: 0, max: 50, step: 1 }, unit: ' %', help: 'Coins Bank (Jeton Noktası) bir kişiye jeton sattığında satış, o an Coins Bank satış değerinden bu kadar yüzde düşülerek finans paneline gelir yazılır: yüklemede miktar yukarı yuvarlandığı için. Örnek: 1.000 jeton = 220 TL ve %5 fire ile her satılan jeton 0,209 TL. Değişiklik sonraki satışlara uygulanır; yapılmış satışlar değişmez. 0: fire düşülmez.', text: (a, b) => `Coins Bank satışında fire %${a} → %${b}.` },
  finance_two_person: { group: PAY_GUARD, field: 'financeTwoPerson', label: 'Kritik finans ayarlarında çift onay', default: 0, bounds: { min: 0, max: 1, step: 1, big: 1 }, superOff: true, unit: '', help: '1: kur, elmas değeri, jeton değeri, toptan fiyat ve satış firesi, yayıncı bonusu, paket ve kampanya ayarlarının her değişikliği ile çekim sınırlarının, ödeme tavanının, inceleme eşiklerinin ve hoş geldin/davet jetonlarının gevşetilmesi ikinci bir yöneticinin onayıyla geçerli olur: ilk kaydeden öneri bırakır, başka bir yönetici aynı değişikliği kaydeder ya da öneriyi onaylar. 0: tek kişi kaydeder (tek kişilik ekip için). Yalnız Süper yönetici kapatabilir; kapatılınca bütün yöneticilere bildirim gider.', text: (a, b) => (b === '1' ? 'Kritik finans ayarlarında çift onay açıldı.' : 'Kritik finans ayarlarında çift onay kapatıldı: tek yönetici kaydedebilir.') },
};

/**
 * Kritik finans ayarları (çift onay; live-settings.mjs): while finance_two_person is on, a change of one of these waits
 * for a second staff member. 'any': a rate, price table or bonus; either way changes what is paid. 'up' / 'down': a
 * limit or a safeguard; only loosening it waits, so tightening one in an emergency never does. 'up0': raising it or
 * setting it to 0 (off) loosens.
 */
export const CRITICAL = Object.freeze({
  exchange_usd_try: 'any',
  coin_value_tl: 'any',
  jeton_wholesale_tl: 'any',
  jeton_fire_pct: 'any',
  payout_usd_try: 'any',
  diamonds_per_usd: 'any',
  host_weekly_bonus: 'any',
  // Yayıncı görevleri (host-tasks.mjs): diamonds given for tasks.
  host_tasks: 'any',
  pack_setup: 'any',
  campaign: 'any',
  withdraw_max_diamonds: 'up',
  withdraw_weekly_diamonds: 'up',
  withdraw_daily_diamonds: 'up',
  payout_daily_usd: 'up',
  welcome_coins: 'up',
  invite_coins: 'up',
  invite_daily_cap: 'up',
  payout_review_usd: 'up',
  payout_review_spike_x: 'up0',
  payout_review_new_days: 'down',
  sell_min_usd: 'down',
  payout_review_ring_pct: 'up0',
  diamond_spike_hour: 'up0',
  withdraw_two_person: 'down',
  verify_payout_required: 'down',
  // Payoneer ile ödeme: turning it on lets staff send money out through Payoneer.
  payoneer_on: 'up',
  // Yörünge (orbit.mjs): what stays of every coin spent there, and the most one person wins in a round.
  orbit_house_pct: 'any',
  // Rüzgâr (wind.mjs): what stays of every coin spent there.
  wind_house_pct: 'any',
  // Doğrulamasız yayıncının kazancı (earning-rule.mjs): what a streamer is paid, and her agency.
  woman_earn_from: 'any',
  orbit_max_win: 'up',
});
/** True when changing `key` from `before` to `after` (both in effect) needs a second staff member (CRITICAL). */
export function isCritical(key, before, after) {
  const k = CRITICAL[key];
  if (!k) return false;
  if (k === 'any') return JSON.stringify(before ?? null) !== JSON.stringify(after ?? null);
  if (k === 'up') return after > before;
  if (k === 'up0') return before !== 0 && (after === 0 || after > before);
  return after < before;
}

/** The room keys as registry entries (`text` gets both values written out, "1.000", so a 0 is '0'); a coin amount that more than doubles or halves, or a close sooner than 3 minutes, asks twice. */
const roomEntries = (table = ROOM_AMOUNTS) =>
  Object.fromEntries(
    Object.entries(table).map(([k, x]) => [
      k,
      {
        field: x.field,
        group: x.group ?? ROOMS,
        label: x.label,
        help: x.help,
        type: 'int',
        bounds: x.bounds,
        parse: (v) => wholeOf(v, x.bounds, x.label, x.unit),
        big: (before, after) => after !== null && ((!!x.bounds.money && (after > before * 2 || after * 2 < before)) || (x.bounds.big !== undefined && after < x.bounds.big)),
        impact: (before, after) => x.text(fmt(before), fmt(after)),
        // Only a super admin may turn it off (live-settings.mjs superOnly).
        ...(x.superOff && { superOff: true }),
      },
    ]),
  );

/**
 * API oyunları (game-providers.mjs, game-provider-rules.mjs GAME_API_AMOUNTS): the biggest bet and a round's most win
 * as a multiple of its stakes. Raising either asks twice; lowering never does (it only refuses more). The same for
 * Destek's AI (SUPPORT_AI_AMOUNTS): switching it on or raising a limit asks twice.
 */
const gameApiEntries = (table = GAME_API_AMOUNTS) =>
  Object.fromEntries(
    Object.entries(table).map(([k, x]) => [
      k,
      {
        field: x.field,
        group: x.group,
        label: x.label,
        help: x.help,
        type: 'int',
        bounds: x.bounds,
        parse: (v) => wholeOf(v, x.bounds, x.label, x.unit),
        big: x.big ?? ((before, after) => after !== null && after > before),
        impact: (before, after) => x.text(fmt(before), fmt(after)),
      },
    ]),
  );

const freezeDeep = (o) => (o && typeof o === 'object' ? Object.freeze(Object.values(o).forEach(freezeDeep) ?? o) : o);
export const DEFAULTS = freezeDeep(defaultsOf());

// --- Small pure sums -------------------------------------------------------------------------------------------
/** "1.2.3" → [1, 2, 3]; missing parts are 0, a "v" or a suffix ("-beta") is ignored (as the app reads it). Null when it isn't one. */
export function parseVersion(v) {
  const m = typeof v === 'string' && v.length <= 40 ? /^\s*v?(\d{1,9})(?:\.(\d{1,9}))?(?:\.(\d{1,9}))?(?:[-+].*)?\s*$/.exec(v) : null;
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}
/** -1 when a is older than b, 0 when equal, 1 when newer. Something that isn't a version counts as 0.0.0. */
export function compareVersion(a, b) {
  const x = parseVersion(a) ?? [0, 0, 0];
  const y = parseVersion(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/**
 * Zorunlu sürüm: the phones it holds, [platform, their name, their store]. Android always; an iPhone only once it has an
 * App Store page to update from (APP_UPDATE_URL_IOS, features.mjs isIphone).
 */
export const heldPlatforms = (env) => [['android', 'Android', 'Google Play'], ...(env?.updateUrlIos ? [['ios', 'iPhone', 'App Store']] : [])];
/** A version may be forced once this many phones have it (or a newer one): before its store has it, everyone is locked out. */
export const MIN_VERSION_PHONES = 20;
/** `phones` (live-settings.mjs phonesSeen: [{ platform, version, n }]) of a platform, those on `version` or newer if given. */
const phonesOn = (phones, platform, version = null) => (phones ?? []).reduce((n, p) => (p.platform === platform && (!version || compareVersion(p.version, version) >= 0) ? n + p.n : n), 0);

const ms = (t) => (t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : Number(t));
/** Campaign coins for a pack of `coins` bought at `at`: floor(coins × percent / 100) while startsAt ≤ at < endsAt, else 0. */
export function campaignBonus(coins, campaign, at = Date.now()) {
  if (!campaign || !Number.isSafeInteger(coins) || coins <= 0) return 0;
  const t = ms(at);
  return t >= Date.parse(campaign.startsAt) && t < Date.parse(campaign.endsAt) ? Math.floor((coins * campaign.percent) / 100) : 0;
}

const IST_DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
/** The finance panel's campaign_ref: 'kampanya_YYYYMMDD_<percent>', the date of startsAt in Istanbul. */
export function campaignRef(campaign) {
  const p = Object.fromEntries(IST_DAY.formatToParts(new Date(campaign.startsAt)).map((x) => [x.type, x.value]));
  return `kampanya_${p.year}${p.month}${p.day}_${campaign.percent}`;
}

const cents = (r) => Math.round(r * 100);
/** True when the live rate gives at least what the client showed (rates in TL with 2 decimals). */
export const exchangeOk = (liveRate, clientRate) => Number.isFinite(clientRate) && Number.isFinite(liveRate) && cents(liveRate) >= cents(clientRate);

// --- Turkish text --------------------------------------------------------------------------------------------
const fmt = (n) => n.toLocaleString('tr-TR');
const rateText = (r) => r.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** TL per 1.000 coins: 1,00–5.000,00 with at most two decimals. */
function tlPer1000Of(v, what) {
  if (typeof v !== 'number' || !Number.isFinite(v)) bad(`${what} bir sayı olmalı`);
  if (Math.abs(cents(v) - v * 100) > 1e-6) bad(`${what} en çok 2 ondalık basamaklı olabilir`);
  const r = cents(v) / 100;
  if (r < 1 || r > 5000) bad(`${what} 1,00 ile 5.000,00 TL arasında olmalı`);
  return r;
}
/** A TL-per-1.000 setting moves at most 50 % in one save (a slipped digit is a tenfold price). */
function stepCheck(before, after, what) {
  const b = cents(before);
  if (Math.abs(cents(after) - b) * 2 <= b) return;
  bad(`${what} bir kayıtta en çok %50 değişebilir: şimdi ${rateText(before)} TL, yeni değer ${rateText(Math.ceil(b / 2) / 100)}–${rateText(Math.floor((b * 3) / 2) / 100)} TL arasında olmalı`);
}
const pctText = (x) => `${x >= 0 ? '+' : '-'}%${Math.abs(x).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
const when = (iso) => new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const some = (xs) => (xs.length > 6 ? `${xs.slice(0, 6).join(', ')} ve ${xs.length - 6} tane daha` : xs.join(', '));
const giftName = (id) => GIFTS.get(id)?.name ?? id;
const shopName = (sku) => SHOP.get(sku)?.name ?? sku;
const packName = (id) => `${fmt(PACKS.find((p) => p.id === id)?.coins ?? 0)} jeton`;
/**
 * A stored pack setup against today's packs: entries of packs no longer sold are dropped, a pack it doesn't name joins
 * with no extra coins and its compiled first-purchase gift, and the places run 1… in the stored order (new packs by
 * size after the others), so a setup saved before the packs changed still reads.
 */
function storedPackSetup(v) {
  const kept = PACKS.map((p, i) => ({ id: p.id, i, x: v[p.id] && typeof v[p.id] === 'object' ? v[p.id] : null }));
  const rank = (e) => (e.x && Number.isFinite(Number(e.x.order)) ? Number(e.x.order) : 1_000 + e.i);
  kept.sort((a, b) => rank(a) - rank(b) || a.i - b.i);
  return Object.fromEntries(kept.map((e, k) => [e.id, { extra: e.x?.extra ?? 0, first: e.x ? (e.x.first ?? null) : null, order: k + 1 }]));
}
const added = (before, after) => after.filter((x) => !before.includes(x));

/** The sentence each newly switched-off feature adds to the preview. */
const OFF_EFFECT = {
  gifts: 'Yeni hediye gönderimi durur.',
  purchases: 'Jeton satın alma durur. Ödemesi alınmış satın almalar açınca tekrar denenir; 3 günden uzun kapalı kalırsa Google parayı iade eder.',
  topup: 'Test jeton yüklemesi durur.',
  exchange: "Elmas çevirme ve Jeton Noktası'na bozdurma durur.",
  jeton: 'Jeton Noktası aktarımları ve toptan satış durur.',
  dm: 'Yeni özel mesaj gönderilemez.',
  rooms: 'Yeni oda açılamaz, odalara girilemez.',
  withdraw: 'Yeni para çekme talebi alınmaz; bekleyen talepler sürer.',
  shop: 'Mağazadan alım durur (eski uygulamalar dahil); alınmış ürünler kalır ve giyilebilir.',
  tables: 'Odalarda yeni oyun masası açılamaz, el dağıtılmaz; süren el biter.',
  beauty: 'Görüntülü aramada ve odadaki kamerada güzellik ve filtre düğmesi gizlenir, görüntü olduğu gibi gider; maske çalışır, seçilen ayarlar telefonda kalır.',
  nearby: 'Yakındakiler telefonun konumunu sormaz, yalnız profildeki şehre göre gösterir; uzaklıklar da şehirden hesaplanır.',
};

/**
 * Otomatik mesaj (auto-chat.mjs, message-holds.mjs, system-notices.mjs): the switches, the numbers, the texts (one
 * message per line) and SimilarClub Sistem's categories. A change of the reply window more than doubles or halves asks
 * twice: it decides who gets a paid message's coins.
 */
/**
 * Aile Asistanı (family-chat.mjs, the owners' family spec §14): the system lines in a family's chat. Each kind can be
 * switched off and its words changed; {…} names what the line fills in (a word it doesn't know stays as written).
 */
const ASSISTANT = 'Aile Asistanı';
const ASSISTANT_LABEL = { welcome: 'Yeni üye', rank: 'Rütbe', leader: 'Yeni reis', level: 'Seviye atlama', weekly: 'Haftalık özet', anniversary: 'Yıldönümü', decay_warn: 'Seviye düşüşü uyarısı', decay: 'Seviye düştü' };
const assistantEntries = () => {
  const kinds = { options: ASSISTANT_KINDS, labels: ASSISTANT_LABEL, max: ASSISTANT_KINDS.length };
  return {
    family_assistant_off: {
      field: 'familyAssistantOff',
      group: ASSISTANT,
      label: 'Kapalı mesajlar',
      help: 'Aile Asistanı kapatılan türde mesaj yazmaz. Yazılmış mesajlar kalır.',
      type: 'set',
      bounds: kinds,
      parse: (v) => setOf(v, kinds, 'Kapalı mesajlar'),
      big: () => false,
      impact(before, after) {
        const off = added(before, after).map((k) => ASSISTANT_LABEL[k]);
        const on = added(after, before).map((k) => ASSISTANT_LABEL[k]);
        return [off.length ? `Kapanır: ${off.join(', ')}.` : '', on.length ? `Açılır: ${on.join(', ')}.` : ''].filter(Boolean).join(' ') || 'Görünür bir etkisi yok.';
      },
    },
    ...Object.fromEntries(
      ASSISTANT_KINDS.map((k) => [
        `family_assistant_${k}`,
        {
          field: `familyAssistant_${k}`,
          group: ASSISTANT,
          label: `${ASSISTANT_LABEL[k]} mesajı`,
          help: `Aile Asistanı'nın ${ASSISTANT_LABEL[k].toLocaleLowerCase('tr-TR')} mesajı, en çok 200 harf. Yerine konan sözler: ${ASSISTANT_FIELDS[k].map((f) => `{${f}}`).join(', ')}.`,
          type: 'text',
          bounds: { max: 200 },
          parse(v) {
            if (typeof v !== 'string') bad(`${ASSISTANT_LABEL[k]} mesajı metin olmalı`);
            const t = v.trim();
            if (t.length < 3 || t.length > 200) bad(`${ASSISTANT_LABEL[k]} mesajı 3–200 harf olmalı`);
            if (CONTROL_ALL.test(t)) bad(`${ASSISTANT_LABEL[k]} mesajında özel karakter olamaz`);
            const unknown = [...t.matchAll(/\{([^{}]{1,12})\}/g)].map((m) => m[1]).filter((f) => !ASSISTANT_FIELDS[k].includes(f));
            if (unknown.length) bad(`${ASSISTANT_LABEL[k]} mesajında bilinmeyen söz: {${unknown[0]}}. Kullanılabilenler: ${ASSISTANT_FIELDS[k].map((f) => `{${f}}`).join(', ')}`);
            return t;
          },
          big: () => false,
          impact: (before, after) => `${ASSISTANT_LABEL[k]} mesajı: “${before}” → “${after}”.`,
        },
      ]),
    ),
  };
};

const AUTO = 'Otomatik mesaj';
const NOTICES = 'SimilarClub Sistem';
const autoEntries = () => {
  const parts = { options: AUTO_PARTS, labels: AUTO_PART_LABEL, max: AUTO_PARTS.length };
  const cats = { options: NOTICE_CATEGORIES, labels: NOTICE_LABEL, max: NOTICE_CATEGORIES.length };
  return {
    auto_chat_off: {
      field: 'autoChatOff',
      group: AUTO,
      label: 'Kapalı bölümler',
      help: 'Kapatılan bölüm sunucuda hemen durur. Gönderilmiş mesajlar kalır; cevap bekleyen ücretli mesajların süresi işler.',
      type: 'set',
      bounds: parts,
      parse: (v) => setOf(v, parts, 'Kapalı bölümler'),
      big: () => false,
      impact(before, after) {
        const out = added(before, after).map((k) => AUTO_PART_OFF[k]);
        const on = added(after, before);
        if (on.length) out.push(`Yeniden açılır: ${on.map((k) => AUTO_PART_LABEL[k]).join(', ')}.`);
        return out.join(' ') || 'Görünür bir etkisi yok.';
      },
    },
    ...Object.fromEntries(
      Object.entries(AUTO_CHAT).map(([k, x]) => [
        k,
        {
          field: x.field,
          group: AUTO,
          label: x.label,
          help: x.help,
          type: 'int',
          bounds: x.bounds,
          parse: (v) => wholeOf(v, x.bounds, x.label, x.unit),
          big: (before, after) => after !== null && !!x.bounds.money && (after === 0 || before === 0 || after > before * 2 || after * 2 < before),
          impact: (before, after) => x.text(fmt(before), fmt(after)),
        },
      ]),
    ),
    ...Object.fromEntries(
      Object.entries(AUTO_TEXTS).map(([k, x]) => [
        k,
        {
          field: x.field,
          group: AUTO,
          label: x.label,
          help: x.help,
          type: 'text',
          bounds: { max: 4000 },
          parse(v) {
            if (typeof v !== 'string') bad(`${x.label} metin olmalı`);
            if (v.length > 4000) bad(`${x.label} en çok 4.000 karakter olabilir`);
            if (CONTROL.test(v)) bad(`${x.label}: satır sonu dışında özel karakter olamaz`);
            const lines = linesOf(v, 1000);
            if (!lines.length) bad(`${x.label}: en az bir satır gerekli`);
            if (lines.length > x.lines) bad(`${x.label}: en çok ${x.lines} satır olabilir`);
            if (lines.some((l) => l.length > 300)) bad(`${x.label}: bir satır en çok 300 karakter olabilir`);
            return lines.join('\n');
          },
          big: () => false,
          impact: (before, after) => `${linesOf(after).length} satır: “${linesOf(after)[0] ?? ''}”${linesOf(after).length > 1 ? ' …' : ''}`,
        },
      ]),
    ),
    system_notices_off: {
      field: 'systemNoticesOff',
      group: NOTICES,
      label: 'Kapalı bildirimler',
      help: 'SimilarClub Sistem sohbetine (eski uygulamada Similar Ekibi) gitmeyecek bildirim türleri. Para ve ödül işlemleri bildirimden bağımsız yapılır.',
      type: 'set',
      bounds: cats,
      // A list saved before a category was retired ('pk', 17 Dec 2026) still reads: the retired one drops out.
      parse: (v, ctx = {}) => setOf(ctx.stored && Array.isArray(v) ? v.filter((c) => NOTICE_CATEGORIES.includes(c)) : v, cats, 'Kapalı bildirimler'),
      big: () => false,
      impact(before, after) {
        const off = added(before, after);
        const on = added(after, before);
        const out = [];
        if (off.length) out.push(`Gitmez: ${off.map((k) => NOTICE_LABEL[k]).join(', ')}.`);
        if (on.length) out.push(`Yeniden gider: ${on.map((k) => NOTICE_LABEL[k]).join(', ')}.`);
        return out.join(' ') || 'Görünür bir etkisi yok.';
      },
    },
  };
};

/** Doğum günü's texts (birthday-rules.mjs BIRTHDAY_TEXTS): `{ad}` the person's name; never a chance-game word (they reach the app). */
const birthdayEntries = () =>
  Object.fromEntries(
    Object.entries(BIRTHDAY_TEXTS).map(([k, x]) => [
      k,
      {
        field: x.field,
        group: 'Doğum günü',
        label: x.label,
        help: x.help,
        type: 'text',
        bounds: { max: x.max },
        parse(v) {
          if (typeof v !== 'string') bad(`${x.label} metin olmalı`);
          const s = v.trim();
          if (!s) bad(`${x.label} boş olamaz`);
          if (s.length > x.max) bad(`${x.label} en çok ${x.max} karakter olabilir`);
          if (CONTROL.test(s)) bad(`${x.label}: satır sonu dışında özel karakter olamaz`);
          if (s.split('\n').length > x.lines) bad(x.lines === 1 ? `${x.label} tek satır olmalı` : `${x.label} en çok ${x.lines} satır olabilir`);
          if (STORE_WORDS.test(s)) bad(`${x.label}: şans oyunu sözü olamaz (mağaza incelemesi)`);
          return s;
        },
        big: () => false,
        impact: (before, after) => `${x.label}: “${String(after).split('\n')[0]}”${String(after).includes('\n') ? ' …' : ''}`,
      },
    ]),
  );

// --- Checks ----------------------------------------------------------------------------------------------------
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_ALL = /[\u0000-\u001f\u007f]/;

function setOf(v, { options, max }, what) {
  if (!Array.isArray(v)) bad(`${what} bir liste olmalı`);
  if (v.length > max) bad(`${what}: en çok ${max} seçilebilir`);
  for (const x of v) if (typeof x !== 'string' || !options.includes(x)) bad(`${what}: bilinmeyen seçim ${JSON.stringify(x)?.slice(0, 30)}`);
  if (new Set(v).size !== v.length) bad(`${what}: aynı seçim iki kez var`);
  return v.length ? options.filter((o) => v.includes(o)) : null;
}

function wholeOf(v, { min, max, step }, what, unit = '') {
  if (Number.isSafeInteger(v) && v >= min && v <= max && v % step === 0) return v;
  const range = `${fmt(min)}–${fmt(max)}${unit}`;
  return bad(step > 1 ? `${what} ${range} arasında, ${fmt(step)}'in katı olmalı` : `${what} ${range} arasında tam sayı olmalı`);
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const timeOf = (v, what) => {
  const t = typeof v === 'string' && ISO.test(v) ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : bad(`${what} geçerli bir zaman olmalı`);
};
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// --- Days ------------------------------------------------------------------------------------------------------
// A day is 'YYYY-MM-DD' in Istanbul, where it starts at 00:00 (UTC+3 all year since 2016).
const DAY_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
// The panel's field for an unknown type is a plain one with a number keypad on phones, whose separator may be a comma.
const TR_DAY_RE = /^(\d{1,2})[./,-](\d{1,2})[./,-](\d{4})$/;
/** '2027-01-15' or '15.01.2027' (also 15/1/2027, 15,01,2027) → '2027-01-15'; null when it is no day of the calendar. */
export function dayOf(v) {
  const s = String(v ?? '').trim();
  const m = DAY_RE.exec(s);
  const t = m ? null : TR_DAY_RE.exec(s);
  if (!m && !t) return null;
  const [y, mo, d] = (m ? [m[1], m[2], m[3]] : [t[3], t[2], t[1]]).map(Number);
  const at = new Date(Date.UTC(y, mo - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return null;
  return at.toISOString().slice(0, 10);
}
/** The instant day `d` ('YYYY-MM-DD') starts in Istanbul, in ms. */
export const dayStartMs = (d) => Date.parse(`${d}T00:00:00+03:00`);
/** The day in Istanbul at instant `t` (ms). */
export const istanbulDay = (t = Date.now()) => new Date(t + 3 * HOUR).toISOString().slice(0, 10);
/** Day `d` in words: "15 Ocak 2027". */
export const dayWords = (d) => new Date(dayStartMs(d)).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Aile liderinin yayıncılığı (owners, 29 Nov 2026: the family plan's decision 1, docs/YAYINCI_KURALLARI.md): from
 * family_owner_streamer_ends on, leading a family makes nobody a streamer, so a man who leads one can no longer take
 * money out. The people it touches are told at least this many days ahead (family-streamer.mjs): the day saved starts
 * at least that many times 24 hours after the save.
 */
export const FAMILY_STREAMER_NOTICE_DAYS = 30;
/** The first day family_owner_streamer_ends may be when saved at `now`. */
export function firstEndDay(now = Date.now()) {
  const d = istanbulDay(now + FAMILY_STREAMER_NOTICE_DAYS * DAY);
  return dayStartMs(d) >= now + FAMILY_STREAMER_NOTICE_DAYS * DAY ? d : istanbulDay(dayStartMs(d) + DAY + HOUR);
}

/**
 * Every key: `field` (the snapshot's name for it), `group` (the panel's card), `label`, `help`, `type`, `bounds`
 * (sent to the panel as they are), `default`, `parse(value, ctx)` → the cleaned value or a LiveError, `big(before,
 * after)` → true when the change needs a second confirmation, `change(before, after, ctx)` (save-time rules that
 * depend on the current value or the admin's app), `impact(before, after, ctx)` → the preview sentence.
 * `before` is the value in effect now. `after` is the new value (null = default) for big, and the value that will
 * be in effect for change and impact (ctx.raw: the value to be saved, null = default).
 */
/** Test hesapları (test_ids): the app IDs written, each 6–12 digits, at most 20, without repeats; null when malformed. */
export function testIdsOf(v) {
  if (v === null || v === undefined) return [];
  if (typeof v !== 'string') return null;
  const xs = v.split(/[\s,;]+/).filter(Boolean);
  if (xs.length > 20 || !xs.every((x) => /^\d{6,12}$/.test(x))) return null;
  return [...new Set(xs)];
}

export const REGISTRY = {
  features_off: {
    field: 'featuresOff',
    group: 'Acil durum',
    label: 'Kapalı özellikler',
    help: 'Kapatılan özellik sunucuda hemen durur; eski uygulamalar da etkilenir. Sunucu ayarında (.env) kapalı olan burada açılamaz.',
    type: 'set',
    bounds: { options: FEATURES, labels: FEATURE_LABEL, max: FEATURES.length },
    parse(v, ctx = {}) {
      // A stored list may name a feature a later version dropped: the rest still holds.
      const off = setOf(ctx.stored && Array.isArray(v) ? v.filter((f) => FEATURES.includes(f)) : v, REGISTRY.features_off.bounds, 'Kapalı özellikler');
      return off && MONEY_STOP.every((f) => off.includes(f)) && !off.includes('shop') ? FEATURES.filter((f) => off.includes(f) || f === 'shop') : off;
    },
    big: () => false,
    impact(before, after, ctx) {
      const off = added(before, after);
      const on = added(after, before);
      // Switched off in .env and not in the saved list: the admin may think they turned it on.
      const kept = (ctx.env?.featuresOff ?? []).filter((f) => !(ctx.raw ?? []).includes(f));
      const out = [];
      if (off.length) out.push(...off.map((f) => OFF_EFFECT[f]), `Eski uygulamalar "${OFF_MESSAGE}" mesajı görür.`);
      if (on.length) out.push(`Yeniden açılır: ${on.map((f) => FEATURE_LABEL[f]).join(', ')}.`);
      if (kept.length) out.push(`Sunucu ayarında kapalı kalır: ${kept.map((f) => FEATURE_LABEL[f]).join(', ')}.`);
      if (MONEY_STOP.every((f) => after.includes(f))) out.push('Para özelliklerinin hepsi kapalıyken Mağaza da kapalı kalır; açmak için önce birini aç.');
      return out.join(' ') || 'Görünür bir etkisi yok.';
    },
  },
  // The SimilarClub notice that opens the chat on every room entry (owners, 30 Nov 2026: editable here; the short text
  // stays). An app since then shows this text (GET /api/config roomRules); an older one its own compiled copy. A group of its own: the app's
  // Test hesapları (owners, 12 Dec 2026: "idye özel bir şey yapsak, test etmekte zorlanıyorum"): these app IDs read
  // Cömertlik and Yankı at the top level everywhere (test-admin.mjs), so every level gate opens for them. Coins, VIP
  // and rankings stay their own. Empty: nobody.
  test_ids: {
    field: 'testIds',
    group: 'Test hesapları',
    label: 'Test hesapları (uygulama ID)',
    help: 'Buraya yazılan uygulama ID’lerinin Cömertlik ve Yankı seviyesi en üstte sayılır: seviye isteyen her şey (Şanslı hediye, oda açma, oyunlar…) onlara açılır. Oyunlarda “Yöneticiler ve test hesapları” durumundaki sağlayıcı ve oyunları da yöneticiler gibi görürler (Oyunlar açıkken). Jeton, VIP ve sıralamalar değişmez; profilde de en üst seviye görünür. Virgülle en çok 20 ID. Boş: kimse.',
    type: 'text',
    bounds: { max: 300 },
    parse(v) {
      const ids = testIdsOf(v);
      if (!ids) bad('Test hesapları: virgülle ayrılmış uygulama ID’leri yaz (her biri 6–12 rakam, en çok 20 tane)');
      return ids.join(', ');
    },
    big: () => false,
    impact: (before, after) => {
      const a = testIdsOf(before) ?? [];
      const b = testIdsOf(after) ?? [];
      return b.length ? `Seviye kilitleri şu ID’lere açık: ${b.join(', ')}${a.length ? ` (önce: ${a.join(', ')})` : ''}.` : 'Test hesabı kalmadı.';
    },
  },
  // Kasa'nın Coins Bank'ı (owners, 18 Dec 2026: "şuanda biz coins bank işletiyoruz"; only this ID, not every Jeton
  // Noktası): what these banks pay sellers outside the app is the company's cash. A sale to one marked paid (jeton.mjs
  // markSalePaid) goes to the panel as a payout (Kasa: çıkan); one not paid yet is owed (withdrawals summary kasaSales).
  kasa_bank_ids: {
    field: 'kasaBankIds',
    group: 'Para çekme sınırları',
    label: 'Kasadan ödeyen Coins Bank (uygulama ID)',
    help: 'Şirketin işlettiği Coins Bank hesaplarının uygulama ID’leri. Bunlara yapılan elmas bozdurma ve ajans hak edişi aktarımı Gelen bozdurmalar’da Kabul et ile ödendi işaretlenince TL karşılığı panelde Kasa’dan çıkan olarak düşer; beklerken Kasa’da Ödenecekler’de durur. Başka Jeton Noktası’na yapılanlar kasaya girmez. Önceden kabul edilmiş bozdurmalar değişmez. Virgülle en çok 20 ID. Boş: hiçbiri.',
    type: 'text',
    bounds: { max: 300 },
    parse(v) {
      const ids = testIdsOf(v);
      if (!ids) bad('Kasadan ödeyen Coins Bank: virgülle ayrılmış uygulama ID’leri yaz (her biri 6–12 rakam, en çok 20 tane)');
      return ids.join(', ');
    },
    big: () => true,
    impact: (before, after) => {
      const a = testIdsOf(before) ?? [];
      const b = testIdsOf(after) ?? [];
      return b.length ? `Kasadan ödeyen Coins Bank: ${b.join(', ')}${a.length ? ` (önce: ${a.join(', ')})` : ''}.` : 'Hiçbir Coins Bank’ın bozdurması kasaya girmez.';
    },
  },
  // Emülatör engeli (device-env.mjs): these app IDs may still sign in on an emulator or a device Play Integrity
  // refuses (a tester's computer). Staff (yönetici, moderatör) always may.
  emulator_allow_ids: {
    field: 'emulatorAllowIds',
    group: DEVICE_ENV,
    label: 'Emülatörde girebilen ID’ler',
    help: 'Buraya yazılan uygulama ID’leri emülatör engeline ve Play Integrity denetimine takılmaz (bilgisayarda deneme yapan ekip, test hesapları). Yöneticiler ve moderatörler zaten takılmaz. Yeni hesap emülatörde hiç açılamaz; ID önce telefonda açılmış olmalı. Boş: yalnız personel.',
    type: 'text',
    bounds: { max: 300 },
    parse(v) {
      const ids = testIdsOf(v);
      if (!ids) bad('Emülatörde girebilen ID’ler: virgülle ayrılmış uygulama ID’leri yaz (her biri 6–12 rakam, en çok 20 tane)');
      return ids.join(', ');
    },
    big: () => false,
    impact: (before, after) => {
      const a = testIdsOf(before) ?? [];
      const b = testIdsOf(after) ?? [];
      return b.length ? `Emülatörde girebilir: ${b.join(', ')}${a.length ? ` (önce: ${a.join(', ')})` : ''}.` : 'Emülatörde yalnız personel girebilir.';
    },
  },
  // Yönetim shows Odalar as numbers (live-settings-format ROOM_NUMBER_KEYS).
  room_rules_notice: {
    field: 'roomRulesNotice',
    group: 'Odaya giriş uyarısı',
    label: 'Odaya girişte SimilarClub uyarısı',
    help: 'Odaya her girişte sohbetin ilk satırında "SimilarClub" başlığıyla görünen kural uyarısı, en çok 400 karakter. Boş bırakılamaz. Mağaza incelemesine takılmasın diye şans oyunu sözleri (kumar, bahis, şanslı…) yazılamaz. Eski uygulamalar kendi kısa metnini gösterir.',
    type: 'text',
    bounds: { max: 400 },
    parse(v) {
      if (typeof v !== 'string') bad('Uyarı metin olmalı');
      const s = v.trim();
      if (!s) bad('Uyarı boş olamaz');
      if (s.length > 400) bad('Uyarı en çok 400 karakter olabilir');
      if (CONTROL.test(s)) bad('Uyarıda satır sonu dışında özel karakter olamaz');
      if (STORE_WORDS.test(s)) bad('Uyarıda şans oyunu sözü olamaz (mağaza incelemesi)');
      return s;
    },
    big: () => false,
    impact: (before, after) => `Odaya girişte şu uyarı görünür: "${after}"`,
  },
  ad_terms: {
    field: 'adTerms',
    group: 'Reklam şikâyeti',
    label: 'Reklam sayılan kelimeler',
    help: 'Şikâyet edilen sohbet satırında bunlardan biri geçerse (ya da iletişim filtresine takılırsa) satır reklam sayılır: özel mesajda gönderen hemen susturulur, odada 10 dakika içinde iki farklı kişi şikâyet edince. Virgülle ayır; diğer uygulamaların adlarını buraya ekle. Büyük/küçük harf ve Türkçe harfler fark etmez; 4 harften uzun olanlar araya boşluk ya da nokta konarak yazılsa da yakalanır. Boş bırakılırsa yalnız iletişim filtresi bakılır. En çok 2.000 karakter.',
    type: 'text',
    bounds: { max: 2000 },
    parse(v) {
      if (typeof v !== 'string') bad('Liste metin olmalı');
      const xs = v.split(',').map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean);
      if (xs.some((x) => x.length < 2 || x.length > 60)) bad('Her kelime 2–60 karakter olmalı');
      if (xs.some((x) => CONTROL_ALL.test(x))) bad('Listede özel karakter olamaz');
      const s = [...new Set(xs)].join(', ');
      if (s.length > 2000) bad('Liste en çok 2.000 karakter olabilir');
      return s;
    },
    big: () => false,
    impact: (before, after) => {
      const a = String(before ?? '').split(', ').filter(Boolean);
      const b = String(after ?? '').split(', ').filter(Boolean);
      const add = b.filter((x) => !a.includes(x));
      const drop = a.filter((x) => !b.includes(x));
      return [add.length ? `Eklenen: ${add.join(', ')}.` : '', drop.length ? `Çıkan: ${drop.join(', ')}.` : ''].filter(Boolean).join(' ') || (b.length ? 'Liste aynı kalır.' : 'Yalnız iletişim filtresi bakılır.');
    },
  },
  rival_apps: {
    field: 'rivalApps',
    group: 'Reklam şikâyeti',
    label: 'Rakip uygulamalar',
    help: 'Bu adlardan biri bir mesajda, oda sohbetinde, anda, yorumda, aile ya da ajans yazısında veya profilde geçerse Yaptırımlar › Reklam uyarıları\'na bilgi düşer; kimse kendiliğinden susturulmaz. Aynı kişi aynı uygulamayı gün içinde tekrar yazarsa yeni uyarı gelmez. Virgülle ayır. Gündelik bir sözcük ya da insan adı olan adın sonuna * koy (Lama*, Layla*): yalnız "uygulama", "app", "indir" gibi bir sözün yanında sayılır. Hazır listedeki adları yazan mesaj zaten gitmez; buraya senin eklediğin adda mesaj gider, yalnız bilgi gelir. Oda sohbetinde senin eklediğin adlar yakalanmaz, çünkü oda sohbeti sunucudan geçmez. Boş bırakılırsa ad uyarısı kapanır. En çok 8.000 karakter.',
    type: 'text',
    bounds: { max: 8000 },
    parse(v) {
      if (typeof v !== 'string') bad('Liste metin olmalı');
      const xs = v.split(/[,\n]/).map((x) => x.trim().replace(/\s+/g, ' ').replace(/\s*\*+$/, '*')).filter(Boolean);
      if (xs.some((x) => CONTROL_ALL.test(x))) bad('Listede özel karakter olamaz');
      for (const x of xs) if (x.length > 41 || !rivalListOf(x).map.size) bad(`"${x.slice(0, 41)}" olmaz: her ad 3–40 karakter olmalı ve harf taşımalı`);
      const { map, weak } = rivalListOf(xs.join(','));
      const s = [...map].map(([k, name]) => (weak.has(k) ? `${name}*` : name)).join(', ');
      if (s.length > 8000) bad('Liste en çok 8.000 karakter olabilir');
      return s;
    },
    big: () => false,
    impact: (before, after) => {
      const a = String(before ?? '').split(', ').filter(Boolean);
      const b = String(after ?? '').split(', ').filter(Boolean);
      const add = b.filter((x) => !a.includes(x));
      const drop = a.filter((x) => !b.includes(x));
      return [add.length ? `Eklenen: ${add.join(', ')}.` : '', drop.length ? `Çıkan: ${drop.join(', ')}.` : ''].filter(Boolean).join(' ') || (b.length ? 'Liste aynı kalır.' : 'Rakip uygulama adları için uyarı gelmez.');
    },
  },
  notice: {
    field: 'notice',
    group: 'Acil durum',
    label: 'Duyuru',
    help: 'Uygulamanın üstünde görünen kısa duyuru, en çok 300 karakter. Boş metin duyuruyu kaldırır; varsayılan sunucu ayarındaki duyurudur.',
    type: 'text',
    bounds: { max: 300 },
    parse(v) {
      if (typeof v !== 'string') bad('Duyuru metin olmalı');
      const s = v.trim();
      if (s.length > 300) bad('Duyuru en çok 300 karakter olabilir');
      if (CONTROL.test(s)) bad('Duyuruda satır sonu dışında özel karakter olamaz');
      return s;
    },
    big: () => false,
    impact(before, after, ctx) {
      if (after) return `Uygulamada şu duyuru görünür: "${after}"`;
      return ctx.raw === '' && ctx.env?.notice ? 'Duyuru kalkar; sunucu ayarındaki duyuru da gösterilmez.' : 'Duyuru kalkar.';
    },
  },
  campaign: {
    field: 'campaign',
    group: 'Kampanya',
    label: 'Kampanya',
    help: 'Her paket alımına yüzde olarak ek jeton. Kampanya jetonu ayrı tutulur; satın alma iade edilirse geri alınır. Mağaza deneme alımlarına (Play test, TestFlight) verilmez; test sunucusundaki test mağazası alımları alır.',
    type: 'campaign',
    bounds: { percent: { min: 5, max: 50, step: 5 }, bigPercent: 25, startsFromMinutes: -5, startsToDays: 30, durationHours: { min: 1, max: 14 * 24 }, label: { min: 3, max: 40 } },
    /** `stored`: a value saved earlier (or one a rollback brings back): its start is not compared with now. */
    parse(v, { now = Date.now(), stored = false } = {}) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) bad('Kampanya bilgisi eksik');
      const percent = wholeOf(v.percent, REGISTRY.campaign.bounds.percent, 'Kampanya yüzdesi');
      const starts = timeOf(v.startsAt, 'Kampanya başlangıcı');
      const ends = timeOf(v.endsAt, 'Kampanya bitişi');
      if (!stored && (starts < now - 5 * MINUTE || starts > now + 30 * DAY)) bad('Kampanya şimdi ile 30 gün sonrası arasında başlamalı');
      if (ends < starts + HOUR || ends > starts + 14 * DAY) bad('Kampanya en az 1 saat, en çok 14 gün sürebilir');
      const label = typeof v.label === 'string' ? v.label.trim() : '';
      if (label.length < 3 || label.length > 40 || CONTROL_ALL.test(label)) bad('Kampanya adı 3–40 karakter olmalı');
      return { percent, startsAt: new Date(starts).toISOString(), endsAt: new Date(ends).toISOString(), label };
    },
    big: (before, after) => !!after && after.percent > REGISTRY.campaign.bounds.bigPercent,
    impact(before, after, ctx) {
      if (!after) return before ? 'Kampanya biter. Önceden verilen kampanya jetonları geri alınmaz.' : 'Kampanya yok.';
      const ended = Date.parse(after.endsAt) <= (ctx.now ?? Date.now());
      return [
        `%${after.percent} kampanya "${after.label}": 50.000 jetonluk paket alan +${fmt(campaignBonus(50_000, after, after.startsAt))} kampanya jetonu alır.`,
        `${when(after.startsAt)} – ${when(after.endsAt)} (İstanbul saati).`,
        ended ? 'Bitiş zamanı geçmiş; kimse kampanya jetonu almaz.' : 'Eski uygulamalar kampanyayı göstermez; duyuru da yaz.',
      ].join(' ');
    },
  },
  gifts_hidden: {
    field: 'giftsHidden',
    group: 'Hediyeler ve paketler',
    label: 'Gizli hediyeler',
    help: 'Gizlenen hediye listeden çıkar ve sunucu onu reddeder. Fiyatlar değişmez.',
    type: 'set',
    bounds: { options: [...GIFTS.keys()], max: GIFTS.size, bigAdded: 5 },
    parse: (v) => setOf(v, REGISTRY.gifts_hidden.bounds, 'Gizli hediyeler'),
    big: (before, after) => !!after && added(before, after).length > REGISTRY.gifts_hidden.bounds.bigAdded,
    impact(before, after) {
      const hide = added(before, after);
      const show = added(after, before);
      const out = [];
      if (hide.length) out.push(`Gizlenir: ${some(hide.map(giftName))}. Eski uygulamalarda görünmeye devam eder; gönderince "Bu hediye artık yok" uyarısı çıkar, jeton düşmez.`);
      if (show.length) out.push(`Yeniden görünür: ${some(show.map(giftName))}.`);
      return out.join(' ') || 'Görünür bir etkisi yok.';
    },
  },
  shop_hidden: {
    field: 'shopHidden',
    group: 'Hediyeler ve paketler',
    label: 'Mağazada gizli ürünler',
    help: 'Gizlenen ürün mağazadan çıkar ve satın alınamaz. Alan kişide kalır, süresi bitene kadar kullanır. Fiyatlar değişmez.',
    type: 'set',
    bounds: { options: [...SHOP.keys()], labels: Object.fromEntries([...SHOP.values()].map((x) => [x.sku, x.name])), max: SHOP.size, bigAdded: 5 },
    parse: (v) => setOf(v, REGISTRY.shop_hidden.bounds, 'Mağazada gizli ürünler'),
    big: (before, after) => !!after && added(before, after).length > REGISTRY.shop_hidden.bounds.bigAdded,
    impact(before, after) {
      const hide = added(before, after);
      const show = added(after, before);
      const out = [];
      if (hide.length) out.push(`Mağazada gizlenir: ${some(hide.map(shopName))}. Alanlarda kalır; eski uygulamalarda görünse de satın alınamaz, jeton düşmez.`);
      if (show.length) out.push(`Mağazada yeniden satılır: ${some(show.map(shopName))}.`);
      return out.join(' ') || 'Görünür bir etkisi yok.';
    },
  },
  packs_hidden: {
    field: 'packsHidden',
    group: 'Hediyeler ve paketler',
    label: 'Gizli paketler',
    help: 'Gizlenen jeton paketi mağazada görünmez. En az bir paket açık kalmalı; satışı durdurmak için Jeton satın almayı kapat.',
    type: 'set',
    bounds: { options: PACKS.map((p) => p.id), labels: Object.fromEntries(PACKS.map((p) => [p.id, packName(p.id)])), max: PACKS.length - 1 },
    parse(v, ctx = {}) {
      // A stored list from before the packs changed (24 Nov 2026) may name a retired pack: it is no longer sold anyway.
      if (ctx.stored && Array.isArray(v)) v = v.filter((id) => PACKS.some((p) => p.id === id));
      if (Array.isArray(v) && v.length >= PACKS.length) bad('En az bir paket mağazada kalmalı; satışı durdurmak için Jeton satın almayı kapat');
      return setOf(v, REGISTRY.packs_hidden.bounds, 'Gizli paketler');
    },
    big: () => false,
    impact(before, after) {
      const hide = added(before, after);
      const show = added(after, before);
      const out = [];
      if (hide.length) out.push(`Mağazada gizlenir: ${hide.map(packName).join(', ')}. Ödemesi alınmış satın almalar yine yüklenir.`);
      if (show.length) out.push(`Mağazada yeniden görünür: ${show.map(packName).join(', ')}.`);
      return out.join(' ') || 'Görünür bir etkisi yok.';
    },
  },
  pack_setup: {
    field: 'packSetup',
    group: 'Hediyeler ve paketler',
    label: 'Jeton paketleri',
    help: 'Her paketin ek jetonu (her alımda paketin üstüne), ilk alım hediyesi ve listedeki sırası. Paketin kendi jetonu ve fiyatı Google Play ürününe bağlıdır, buradan değişmez. Ek jeton ve hediye ayrı tutulur; satın alma iade edilirse geri alınır. Eski uygulamalar ek jetonu göstermez ama verilir.',
    type: 'packs',
    bounds: { packs: PACKS.map((p) => ({ id: p.id, coins: p.coins, firstBonus: p.firstBonus, tl: p.tl, label: packName(p.id) })), maxShare: 1, bigShare: 0.5 },
    parse(v, ctx = {}) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) bad('Paket ayarı eksik');
      // A setup saved before the packs changed (24 Nov 2026): the retired packs drop out, the new ones take the next
      // places with no extra coins, and the order closes up, so the panel's extra coins and gifts are kept.
      if (ctx.stored) v = storedPackSetup(v);
      const out = {};
      const orders = new Set();
      for (const [id, x] of Object.entries(v)) {
        const p = PACKS.find((q) => q.id === id);
        if (!p) bad(`Bilinmeyen paket: ${String(id).slice(0, 20)}`);
        if (!x || typeof x !== 'object' || Array.isArray(x)) bad(`${packName(id)}: ayar eksik`);
        const extra = wholeOf(x.extra ?? 0, { min: 0, max: p.coins, step: 1 }, `${packName(id)} ek jetonu`);
        const first = x.first === null || x.first === undefined ? null : wholeOf(x.first, { min: 0, max: p.coins, step: 1 }, `${packName(id)} ilk alım hediyesi`);
        const order = wholeOf(x.order, { min: 1, max: PACKS.length, step: 1 }, `${packName(id)} sırası`);
        if (orders.has(order)) bad(`İki paket aynı sırada olamaz (${order})`);
        orders.add(order);
        out[id] = { extra, first, order };
      }
      if (Object.keys(out).length !== PACKS.length) bad('Her paketin ayarı gönderilmeli');
      return out;
    },
    big: (before, after) => !!after && Object.entries(after).some(([id, x]) => x.extra > PACKS.find((p) => p.id === id).coins * REGISTRY.pack_setup.bounds.bigShare),
    impact(before, after) {
      if (!after) return 'Paketler uygulamanın kendi değerlerine döner: ek jeton yok, ilk alım hediyeleri ve sıra varsayılan.';
      const lines = packsSetUp(after).map((p) => `${packName(p.id)}${p.extra ? ` +${fmt(p.extra)} ek` : ''}${p.firstBonus ? ` (ilk alımda +${fmt(p.firstBonus)})` : ''}`);
      return `Sıra: ${lines.join(', ')}. Ödemesi alınmış ama henüz yüklenmemiş satın almalar yüklenirken yeni ek jetonu alır.`;
    },
  },
  exchange_usd_try: {
    field: 'usdTry',
    group: 'Çevirme kuru',
    label: 'Çevirme kuru',
    help: 'Elmas çevirmede 1 USD kaç TL sayılır. 40,00–75,00 arası; bir kayıtta en çok %10 değişir.',
    type: 'number',
    bounds: { min: 40, max: 75, decimals: 2, maxStepPct: 10, bigStepPct: 3 },
    parse(v) {
      if (typeof v !== 'number' || !Number.isFinite(v)) bad('Kur bir sayı olmalı');
      if (Math.abs(cents(v) - v * 100) > 1e-6) bad('Kur en çok 2 ondalık basamaklı olabilir');
      const r = cents(v) / 100;
      if (r < 40 || r > 75) bad('Kur 40,00 ile 75,00 arasında olmalı');
      return r;
    },
    change(before, after) {
      const b = cents(before);
      if (Math.abs(cents(after) - b) * 10 <= b) return;
      const lo = Math.max(4000, Math.ceil((b * 9) / 10)) / 100;
      const hi = Math.min(7500, Math.floor((b * 11) / 10)) / 100;
      bad(`Kur bir kayıtta en çok %10 değişebilir: şimdi ${rateText(before)}, yeni değer ${rateText(lo)}–${rateText(hi)} arasında olmalı`);
    },
    big: (before, after) => after !== null && Math.abs(cents(after) - cents(before)) * 100 > cents(before) * REGISTRY.exchange_usd_try.bounds.bigStepPct,
    impact(before, after) {
      const out = [`10.000 💎 = ${fmt(exchangeCoins(10_000, before))} → ${fmt(exchangeCoins(10_000, after))} jeton (${pctText(((after - before) / before) * 100)}).`];
      if (cents(after) < cents(EXCHANGE.usdTry)) out.push(`Kur ${rateText(EXCHANGE.usdTry)} altında: eski uygulamalar çevirmede "uygulamayı güncelle" uyarısı alır.`);
      return out.join(' ');
    },
  },
  coin_value_tl: {
    field: 'coinValueTl',
    group: 'Jeton değeri',
    label: '1.000 jeton = ? TL',
    help: 'Jetonun TL değeri: paketlerin liste fiyatı (1.000 jeton bu kadar TL), Çevir (elmas → jeton) ve Jeton Noktası bozdurma hesapları buradan. Kullanıcının ödediği fiyatı Google Play belirler: Play Console’daki paket fiyatlarını aynı gün bu değere göre güncelle. 1,00–5.000,00 TL; bir kayıtta en çok %50 değişir.',
    type: 'number',
    bounds: { min: 1, max: 5000, decimals: 2, maxStepPct: 50, bigStepPct: 5 },
    parse: (v) => tlPer1000Of(v, 'Jeton değeri'),
    change: (before, after) => stepCheck(before, after, 'Jeton değeri'),
    big: (before, after) => after !== null && Math.abs(cents(after) - cents(before)) * 100 > cents(before) * REGISTRY.coin_value_tl.bounds.bigStepPct,
    impact(before, after, ctx) {
      const usdTry = ctx.next?.usdTry ?? EXCHANGE.usdTry;
      return [
        `1.000 jeton ${rateText(before)} → ${rateText(after)} TL (${pctText(((after - before) / before) * 100)}); 50.000 jetonluk paket ${rateText(tlOfCoins(50_000, before))} → ${rateText(tlOfCoins(50_000, after))} TL.`,
        `Çevir: 10.000 💎 = ${fmt(exchangeCoins(10_000, usdTry, before))} → ${fmt(exchangeCoins(10_000, usdTry, after))} jeton.`,
        'Play Console’daki paket fiyatlarını da güncelle. Eski uygulamalar Çevir’de "uygulamayı güncelle" uyarısı alır.',
      ].join(' ');
    },
  },
  jeton_wholesale_tl: {
    field: 'wholesaleTl',
    group: 'Jeton Noktası',
    label: 'Coins Bank satış değeri: 1.000 jeton = ? TL',
    help: 'Coins Bank’ın (Jeton Noktası) bir kişiye sattığı her jeton, satış anında bu değerden Coins Bank satışında fire kadar düşülerek finans paneline gelir yazılır (220 TL = jeton başı 0,22 TL). Üretim (stok) gelir yazılmaz; gelir satışta. Yönetim jeton yüklemesinin hesaplayıcısı da bu orandan başlar. Değişiklik sonraki satışlara uygulanır; yapılmış satışlar değişmez. 1,00–5.000,00 TL; bir kayıtta en çok %50 değişir.',
    type: 'number',
    bounds: { min: 1, max: 5000, decimals: 2, maxStepPct: 50, bigStepPct: 5 },
    parse: (v) => tlPer1000Of(v, 'Toptan fiyat'),
    change: (before, after) => stepCheck(before, after, 'Toptan fiyat'),
    big: (before, after) => after !== null && Math.abs(cents(after) - cents(before)) * 100 > cents(before) * REGISTRY.jeton_wholesale_tl.bounds.bigStepPct,
    impact: (before, after) =>
      `Coins Bank satış değeri: 1.000 jeton ${rateText(before)} → ${rateText(after)} TL (${pctText(((after - before) / before) * 100)}); 100.000 jeton ${rateText(wholesaleTl(100_000, before))} → ${rateText(wholesaleTl(100_000, after))} TL (fire düşülmeden). Yapılmış satışlar değişmez.`,
  },
  host_weekly_bonus: {
    field: 'hostBonus',
    group: 'Ödemeler',
    label: 'Yayıncı haftalık bonusu',
    help: 'Ajansa bağlı yayıncı, haftada (Pazartesi 00:00 – Pazar 23:59:59, Türkiye saati) kazandığı elmasa göre ulaştığı baremin bonusunu alır; bir sonraki baremi tamamlayamayan bulunduğu baremin bonusunu alır. Bonus için haftada en az 10.000 elmas (10 USD) kazanmak gerekir; bu alt sınır sabittir. Her Pazartesi 00:00’da biten hafta için elmas olarak yüklenir, SimilarClub Sistem’den bildirilir; ajansa komisyon doğurmaz. Kapatılırsa o hafta ödenmez. Barem: "şu kadar elmastan itibaren, şu kadar bonus"; en üst baremin üstü en üst baremin bonusunu alır.',
    type: 'tiers',
    bounds: { maxTiers: 30, min: HOST_BONUS_MIN, max: 1_000_000_000 },
    /** `stored`: a value saved before the minimum (3 Dec 2026) still holds; its tiers below it pay nothing (payingTiers). */
    parse(v, ctx = {}) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) bad('Bonus ayarı eksik');
      if (typeof v.on !== 'boolean') bad('Bonus: açık / kapalı seçimi geçersiz');
      if (!Array.isArray(v.tiers) || v.tiers.length < 1 || v.tiers.length > 30) bad('Bonus: 1–30 barem olmalı');
      let last = 0;
      let lastBonus = 0;
      const tiers = v.tiers.map((t, i) => {
        const from = t && Number.isSafeInteger(t.from) && t.from >= 1 && t.from <= 1_000_000_000 ? t.from : null;
        const bonus = t && Number.isSafeInteger(t.bonus) && t.bonus >= 0 && t.bonus <= 1_000_000_000 ? t.bonus : null;
        if (from === null || bonus === null) bad(`Bonus ${i + 1}. barem: elmas ve bonus tam sayı olmalı (1 elmastan itibaren)`);
        if (from < HOST_BONUS_MIN && !ctx.stored) bad(`Bonus ${i + 1}. barem: en az ${fmt(HOST_BONUS_MIN)} elmas olmalı (haftalık alt sınır)`);
        if (from <= last) bad(`Bonus baremleri küçükten büyüğe ve her biri bir öncekinden büyük olmalı (${i + 1}. barem)`);
        if (bonus < lastBonus) bad(`Bonus ${i + 1}. barem: bonus bir öncekinden az olamaz`);
        last = from;
        lastBonus = bonus;
        return Object.freeze({ from, bonus });
      });
      return Object.freeze({ on: v.on, tiers: Object.freeze(tiers) });
    },
    big: (before, after) => !!after && (after.on !== before.on || JSON.stringify(after.tiers) !== JSON.stringify(before.tiers)),
    impact(before, after) {
      if (!after.on) return 'Yayıncı haftalık bonusu kapanır: kapalıyken biten haftalar için bonus ödenmez.';
      const t = after.tiers;
      return `${t.length} barem: ${fmt(t[0].from)} elmastan ${fmt(t[0].bonus)} bonus … ${fmt(t.at(-1).from)} elmas ve üstü ${fmt(t.at(-1).bonus)} bonus. Değişiklik bir sonraki hafta kapanışında (Pazartesi 00:00) ödenen bonuslarda geçerli; ödenmiş bonuslar değişmez.`;
    },
  },
  host_tasks: {
    field: 'hostTasks',
    group: 'Ödemeler',
    label: 'Yayıncı görevleri',
    help: 'Haftalık bonus alabilen yayıncıların günlük, haftalık ve aylık görevleri. Biten görevin elması yayıncı “Al” deyince, almadıysa dönem bitince yüklenir. Bu elmaslar haftalık bonusa ve bonus baremine sayılmaz, ajansa komisyon doğurmaz. Haftalık ve aylık ödüller, o hafta ya da ay en az şu kadar elmas kazanana açılır (0: şartsız). Her görev ayrı açılıp kapanır; hedefi ve elması değişir. Kamera görevleri yalnız Görüntülü mikrofonlar açıkken görünür. Kapalıyken biten gün, hafta ya da ay ödenmez.',
    type: 'tasks',
    bounds: {
      minMax: CONDITION_MAX,
      rewardMax: REWARD_MAX,
      tasks: HOST_TASKS.map((t) => ({ id: t.id, period: t.period, area: t.area, unit: t.unit, easy: t.easy, goalMax: goalMax(t), least: t.least })),
    },
    /** `stored`: a task the app no longer has is left out; one added since takes its default. */
    parse(v, ctx = {}) {
      if (!v || typeof v !== 'object' || Array.isArray(v) || !v.tasks || typeof v.tasks !== 'object' || Array.isArray(v.tasks)) bad('Yayıncı görevleri ayarı eksik');
      if (typeof v.on !== 'boolean') bad('Yayıncı görevleri: açık / kapalı seçimi geçersiz');
      const whole = (n, min, max, name) => (Number.isSafeInteger(n) && n >= min && n <= max ? n : bad(`${name} ${fmt(min)}–${fmt(max)} arasında tam sayı olmalı`));
      const known = new Set(HOST_TASKS.map((t) => t.id));
      const odd = Object.keys(v.tasks).find((id) => !known.has(id));
      if (odd && !ctx.stored) bad('Yayıncı görevleri: bilinmeyen görev');
      const tasks = {};
      for (const t of HOST_TASKS) {
        const x = v.tasks[t.id];
        if (!x) {
          if (!ctx.stored) bad('Yayıncı görevleri: listede eksik görev var');
          tasks[t.id] = HOST_TASKS_DEFAULT.tasks[t.id];
          continue;
        }
        const name = `${PERIOD_LABEL[t.period]} görev (${t.id})`;
        if (typeof x.on !== 'boolean') bad(`${name}: açık / kapalı seçimi geçersiz`);
        tasks[t.id] = Object.freeze({
          on: x.on,
          goal: whole(x.goal, 1, goalMax(t), `${name}: hedef`),
          reward: whole(x.reward, 1, REWARD_MAX[t.period], `${name}: elmas`),
          ...(t.unit === 'day' && { least: whole(x.least, 1, 720, `${name}: günlük dakika`) }),
        });
      }
      return Object.freeze({ on: v.on, minWeek: whole(v.minWeek, 0, CONDITION_MAX, 'Haftalık kazanç şartı'), minMonth: whole(v.minMonth, 0, CONDITION_MAX, 'Aylık kazanç şartı'), tasks: Object.freeze(tasks) });
    },
    big: (before, after) => !!after && JSON.stringify(after) !== JSON.stringify(before),
    impact(before, after) {
      if (!after.on) return 'Yayıncı görevleri kapanır: yayıncılar görev ekranını eskisi gibi görür, kapalıyken biten gün, hafta ve ay ödenmez.';
      const open = HOST_TASKS.filter((t) => after.tasks[t.id].on);
      const sum = (p) => open.filter((t) => t.period === p).reduce((n, t) => n + after.tasks[t.id].reward, 0);
      const month = sum('day') * 30 + sum('week') * 4 + sum('month');
      return `${open.length} görev açık. Bir yayıncı hepsini bitirirse günde ${fmt(sum('day'))}, haftada ${fmt(sum('week'))}, ayda ${fmt(sum('month'))}; bir ayda toplam en çok ${fmt(month)} elmas. Haftalık ödül için en az ${fmt(after.minWeek)}, aylık için ${fmt(after.minMonth)} elmas kazanç gerekir.`;
    },
  },
  diamonds_per_usd: {
    field: 'diamondsPerUsd',
    group: 'Ödemeler',
    label: 'Elmas değeri: 1 USD = ? elmas',
    help: 'Yayıncının elmasının değeri: para çekmede, ajans komisyonunun USD karşılığında, Jeton Noktası bozdurmasında ve Çevir\'de (elmas → jeton) kullanılır. Açık talepler oluşturuldukları andaki USD ile kalır. 100–100.000; bir kayıtta en çok %25 değişir.',
    type: 'int',
    bounds: { min: 100, max: 100_000, step: 1, maxStepPct: 25, bigStepPct: 5 },
    parse: (v) => wholeOf(v, REGISTRY.diamonds_per_usd.bounds, 'Elmas değeri', ' elmas'),
    change(before, after) {
      if (Math.abs(after - before) * 4 <= before) return;
      bad(`Elmas değeri bir kayıtta en çok %25 değişebilir: şimdi 1 USD = ${fmt(before)} elmas, yeni değer ${fmt(Math.ceil((before * 3) / 4))}–${fmt(Math.floor((before * 5) / 4))} arasında olmalı`);
    },
    big: (before, after) => after !== null && Math.abs(after - before) * 100 > before * REGISTRY.diamonds_per_usd.bounds.bigStepPct,
    impact: (before, after, ctx) => {
      const rate = ctx.next?.payoutUsdTry ?? PAYOUT_USD_TRY;
      const usd = (per) => Math.floor((1_000_000 / per) * 100) / 100;
      return `1.000.000 💎 = ${rateText(usd(before))} → ${rateText(usd(after))} USD (ödeme kuruyla ${rateText(payoutTl(usd(before), rate))} → ${rateText(payoutTl(usd(after), rate))} TL). Açık talepler kendi USD'leriyle kalır; eski uygulamalar USD tahminlerini eski değerle gösterir.`;
    },
  },
  payout_usd_try: {
    field: 'payoutUsdTry',
    group: 'Ödemeler',
    label: 'Ödeme kuru: 1 USD = ? TL',
    help: 'Yayıncılara ve ajanslara ödeme yaparken baz alınan kur: para çekme ve ajans ödemelerinde gönderilecek TL, Jeton Noktası bozdurmasında yayıncıya ödenecek TL bu kurla hesaplanır. Ödendi işaretlenen ödemeye o anki kur yazılır; sonradan değişmez. 30,00–100,00; bir kayıtta en çok %10 değişir.',
    type: 'number',
    bounds: { min: 30, max: 100, decimals: 2, maxStepPct: 10, bigStepPct: 3 },
    parse(v) {
      if (typeof v !== 'number' || !Number.isFinite(v)) bad('Ödeme kuru bir sayı olmalı');
      if (Math.abs(cents(v) - v * 100) > 1e-6) bad('Ödeme kuru en çok 2 ondalık basamaklı olabilir');
      const r = cents(v) / 100;
      if (r < 30 || r > 100) bad('Ödeme kuru 30,00 ile 100,00 arasında olmalı');
      return r;
    },
    change(before, after) {
      const b = cents(before);
      if (Math.abs(cents(after) - b) * 10 <= b) return;
      bad(`Ödeme kuru bir kayıtta en çok %10 değişebilir: şimdi ${rateText(before)}, yeni değer ${rateText(Math.ceil((b * 9) / 10) / 100)}–${rateText(Math.floor((b * 11) / 10) / 100)} arasında olmalı`);
    },
    big: (before, after) => after !== null && Math.abs(cents(after) - cents(before)) * 100 > cents(before) * REGISTRY.payout_usd_try.bounds.bigStepPct,
    impact: (before, after) =>
      `1 USD ${rateText(before)} → ${rateText(after)} TL (${pctText(((after - before) / before) * 100)}): 1.000 USD'lik ödeme ${rateText(payoutTl(1000, before))} → ${rateText(payoutTl(1000, after))} TL. Ödenmiş ödemeler değişmez.`,
  },
  withdraw_max_diamonds: {
    field: 'withdrawMax',
    group: 'Para çekme sınırları',
    label: 'Tek talep en çok',
    help: 'Bir para çekme talebinde istenebilecek en çok elmas. Yalnız bugünkü değerden aşağı çekilebilir.',
    type: 'int',
    bounds: { min: WITHDRAW.minDiamonds, max: WITHDRAW.maxDiamonds, step: 10_000 },
    parse: (v) => wholeOf(v, REGISTRY.withdraw_max_diamonds.bounds, 'Tek talep sınırı', ' elmas'),
    big: () => false,
    impact(before, after, ctx) {
      const weekly = ctx.next?.withdraw_weekly_diamonds;
      return `Tek talepte en çok ${fmt(before)} → ${fmt(after)} 💎 istenebilir. Bekleyen talepler etkilenmez.${weekly < after ? ` Haftalık sınır daha düşük olduğu için tek talepte en çok ${fmt(weekly)} 💎 istenebilir.` : ''}`;
    },
  },
  withdraw_weekly_diamonds: {
    field: 'withdrawWeekly',
    group: 'Para çekme sınırları',
    label: 'Haftalık en çok',
    help: 'Bir haftada (Pazartesi 00:00 – Pazar 23:59:59, Türkiye saati) istenebilecek en çok elmas; her Pazartesi 00:00\'da yenilenir. Yalnız bugünkü değerden aşağı çekilebilir.',
    type: 'int',
    bounds: { min: WITHDRAW.minDiamonds, max: WITHDRAW.weeklyDiamonds, step: 10_000 },
    parse: (v) => wholeOf(v, REGISTRY.withdraw_weekly_diamonds.bounds, 'Haftalık sınır', ' elmas'),
    big: () => false,
    impact(before, after, ctx) {
      const max = ctx.next?.withdraw_max_diamonds;
      return `Haftada en çok ${fmt(before)} → ${fmt(after)} 💎 istenebilir. Bekleyen talepler etkilenmez.${after < max ? ' Tek talep sınırından düşük olduğu için tek talepte de en çok bu kadar istenebilir.' : ''}`;
    },
  },
  // Ödeme güvenliği (FINANCE_AMOUNTS above), next to the withdrawal limits.
  ...roomEntries(FINANCE_AMOUNTS),
  otp_global_per_hour: {
    field: 'otpPerHour',
    group: 'SMS',
    label: 'Saatlik SMS kodu sınırı',
    help: 'Bütün numaralara bir saatte gönderilecek en çok giriş kodu. 0: SMS ile giriş durur, Google ile giriş açık kalır.',
    type: 'int',
    bounds: { min: 0, max: 2000, step: 1, big: 1000 },
    parse: (v) => wholeOf(v, REGISTRY.otp_global_per_hour.bounds, 'Saatlik SMS sınırı'),
    big: (before, after) => after !== null && after > REGISTRY.otp_global_per_hour.bounds.big,
    impact: (before, after) => (after === 0 ? 'SMS ile giriş kodu gönderimi durur; Google ile giriş açık kalır.' : `Saatte en çok ${fmt(before)} → ${fmt(after)} SMS kodu gönderilir (bütün numaralar).`),
  },
  min_version: {
    field: 'minVersion',
    group: 'Zorunlu sürüm',
    label: 'Zorunlu sürüm',
    help: `Bu sürümden eski uygulamalar güncellemeden açılmaz (iPhone, App Store sayfası eklenince). En az ${MIN_VERSION_PHONES} telefonda görülmeyen sürüm seçilemez. Kaldırmak için 1.0.0 yazın.`,
    type: 'version',
    bounds: { pattern: VERSION_RE.source, maxLength: 20 },
    parse(v) {
      const s = typeof v === 'string' ? v.trim() : '';
      if (s.length > 20 || !VERSION_RE.test(s)) bad('Sürüm 1.2.3 biçiminde olmalı');
      return s;
    },
    change(before, after, { phones, env, raw } = {}) {
      // Back to the default: .env's version, which the admin can't pick here.
      if (raw === null || after === null) return;
      // A lower one lets phones in; it locks nobody.
      if (before && compareVersion(after, before) <= 0) return;
      for (const [platform, name, store] of heldPlatforms(env)) {
        const n = phonesOn(phones, platform, after);
        if (n < MIN_VERSION_PHONES)
          bad(`${after} zorunlu yapılamaz: son 7 günde yalnız ${n} ${name} telefonda görüldü, en az ${MIN_VERSION_PHONES} olmalı. Sürüm ${store}’da herkese açılmadan zorunlu olursa kimse uygulamaya giremez.`);
      }
    },
    big: (before, after) => after !== null,
    impact(before, after, ctx) {
      if (!after) return 'Zorunlu güncelleme kalkar.';
      const held = heldPlatforms(ctx.env).map(([platform, name]) => {
        const all = phonesOn(ctx.phones, platform);
        return `Son 7 günde görülen ${fmt(all)} ${name} telefondan ${fmt(all - phonesOn(ctx.phones, platform, after))} tanesi güncellemeden giremez.`;
      });
      return [
        ctx.raw === null ? `Sunucu ayarındaki zorunlu sürüm (${after}) geçerli olur.` : `${after} sürümünden eski uygulamalar "Güncelleme gerekli" ekranında kalır.`,
        ...(ctx.phones ? held : []),
        ...(ctx.env?.updateUrlIos ? [] : ['iPhone’lar etkilenmez.']),
      ].join(' ');
    },
  },
  ...oneOnOneEntries(),
  backpack_call_task: {
    field: 'backpackCallTask',
    group: 'Çantam',
    label: `Görev ödülü: çantaya ${giftName(BACKPACK_TASK_GIFT)}`,
    help: `Günlük "1 görüntülü arama yap" görevini tamamlayana ödül jetonuyla birlikte çantasına verilen ${giftName(BACKPACK_TASK_GIFT)} (${fmt(GIFTS.get(BACKPACK_TASK_GIFT).price)} jeton değerinde). Çantadan gönderen jeton harcamaz; alanın elması 7 gün kilitli kalır, ajans komisyonu ödenmez. 0: verilmez, çantadakiler yine gönderilebilir.`,
    type: 'int',
    bounds: { min: 0, max: 5, step: 1, big: 2 },
    parse: (v) => wholeOf(v, REGISTRY.backpack_call_task.bounds, 'Çantaya verilen hediye', ' adet'),
    big: (before, after) => after !== null && after > REGISTRY.backpack_call_task.bounds.big,
    impact: (before, after) =>
      after === 0 ? 'Görev ödülüyle çantaya hediye verilmez. Çantada olanlar gönderilebilir.' : `Görev ödülüyle çantaya günde ${fmt(before)} → ${fmt(after)} ${giftName(BACKPACK_TASK_GIFT)} verilir.`,
  },
  ...rewardEntries(),
  ...gameApiEntries(),
  ...decorEntries(),
  ...roomEntries(),
  // Görüntülü mikrofonlar (owners, 24 Dec 2026): the day room_video_on turns on by itself, at 00:00 Istanbul
  // (live-settings.mjs openVideoOnDay, which clears the day then, so the switch alone closes it afterwards).
  room_video_from: {
    field: 'roomVideoFrom',
    // Its own group: the app's old in-app list of the "Odalar" keys (live-settings-format.ts) has no dates.
    group: 'Görüntülü mikrofonlar',
    label: 'Görüntülü mikrofonlar: kendiliğinden açılma günü',
    help: 'Bu gün saat 00.00’da (İstanbul) “Görüntülü mikrofonlar” kendiliğinden Açık olur ve gün silinir; o güne kadar uygulamada “Yakında” yazar. Yeni uygulama sürümü gerekmez. Sonradan kapatmak için düğmeyi Kapalı yapmak yeter. Gün 2027-01-18 ya da 18.01.2027 diye yazılır; boş bırakılırsa kendiliğinden açılmaz.',
    type: 'date',
    bounds: { format: 'YYYY-MM-DD' },
    /** '' is no day, like the default; a day is kept as 'YYYY-MM-DD'. */
    parse(v) {
      if (typeof v !== 'string') bad('Açılma günü bir tarih olmalı (2027-01-18 ya da 18.01.2027)');
      if (!v.trim()) return '';
      const d = dayOf(v);
      if (!d) bad('Açılma günü geçerli bir tarih olmalı (2027-01-18 ya da 18.01.2027)');
      if (d < '2026-01-01' || d > '2100-12-31') bad('Açılma günü 2026 ile 2100 arasında olmalı');
      return d;
    },
    change(before, after, { now = Date.now() } = {}) {
      if (!after || after === before) return;
      const first = istanbulDay(now + DAY);
      if (after < first) bad(`Açılma günü en erken ${dayWords(first)} olabilir; hemen açmak için “Görüntülü mikrofonlar” düğmesini Açık yapın.`);
    },
    big: () => false,
    impact(before, after, ctx = {}) {
      if (!after) return before ? 'Kendiliğinden açılma iptal olur; görüntülü mikrofonlar yalnız düğmeyle açılır.' : 'Görünür bir etkisi yok.';
      if (ctx.next?.room_video_on) return `Görüntülü mikrofonlar şu an zaten açık; ${dayWords(after)} günü bir şey değişmez.`;
      return `${dayWords(after)} günü saat 00.00’da (İstanbul) görüntülü mikrofonlar kendiliğinden açılır; o güne kadar “Yakında” yazar.`;
    },
  },
  family_owner_streamer_ends: {
    field: 'familyOwnerStreamerEnds',
    group: 'Aile',
    label: 'Aile liderliğinin yayıncılık hakkı: bitiş günü',
    help: `Bu günden itibaren (İstanbul saatiyle 00.00) aile lideri olmak kimseyi yayıncı yapmaz: yalnız aile lideri olduğu için yayıncı sayılanlar ücretli mesaj ve arama kazancını, erkek liderler ayrıca Para Çek ve Jeton Noktası’na elmas bozdurma hakkını kaybeder. Gün 2027-01-15 ya da 15.01.2027 diye yazılır ve en erken ${FAMILY_STREAMER_NOTICE_DAYS} gün sonrası olabilir (sahiplerin kararı: ${FAMILY_STREAMER_NOTICE_DAYS} gün önceden duyuru). Kaydedilince etkilenen kişilere birkaç dakika içinde SimilarClub Sistem’den bildirim gider; o güne kadar lider olanlar da duyar. Kazanılmış elmaslar ve o güne kadar açılmış çekim talepleri olduğu gibi kalır. Ajans sahipleri, ajanstaki ve yönetimdeki kadın yayıncılar etkilenmez. Varsayılan (boş): bitiş günü yok. Gün geçtikten sonra “Varsayılana dön”: aile liderleri yeniden yayıncı sayılır.`,
    type: 'date',
    bounds: { noticeDays: FAMILY_STREAMER_NOTICE_DAYS, format: 'YYYY-MM-DD' },
    /** '' is no end day, like the default; a day is kept as 'YYYY-MM-DD'. */
    parse(v) {
      if (typeof v !== 'string') bad('Bitiş günü bir tarih olmalı (2027-01-15 ya da 15.01.2027)');
      if (!v.trim()) return '';
      const d = dayOf(v);
      if (!d) bad('Bitiş günü geçerli bir tarih olmalı (2027-01-15 ya da 15.01.2027)');
      if (d < '2026-01-01' || d > '2100-12-31') bad('Bitiş günü 2026 ile 2100 arasında olmalı');
      return d;
    },
    // A new day (also one a rollback brings back) gives everyone it touches their days of notice. Clearing it is
    // always possible.
    change(before, after, { now = Date.now() } = {}) {
      if (!after || after === before) return;
      const first = firstEndDay(now);
      if (after < first) bad(`Bitiş günü en erken ${dayWords(first)} olabilir: etkilenen kişilere en az ${FAMILY_STREAMER_NOTICE_DAYS} gün önceden haber verilir.`);
    },
    // Money out for the men who lead a family: every change asks twice.
    big: () => true,
    impact(before, after, ctx = {}) {
      const now = ctx.now ?? Date.now();
      const members = ctx.next?.family_cashout_members ?? DEFAULTS.family_cashout_members;
      if (!after) {
        if (!before) return 'Görünür bir etkisi yok.';
        return dayStartMs(before) <= now
          ? `Aile liderleri yeniden yayıncı sayılır: en az ${fmt(members)} üyeli ailenin lideri para çekebilir ve ücretli mesajdan kazanır. Bitiş bildirimi alan kişilere “geri alındı” bildirimi gider.`
          : `${dayWords(before)} için duyurulan değişiklik iptal olur; aile liderleri yayıncı sayılmaya devam eder. Bitiş bildirimi alan kişilere iptal bildirimi gider.`;
      }
      return [
        `${dayWords(after)} (İstanbul saatiyle 00.00) itibaren aile liderliği kimseyi yayıncı yapmaz.`,
        'Yalnız aile lideri olduğu için yayıncı olanlar ücretli mesaj ve arama kazancını, erkek liderler ayrıca Para Çek ve Jeton Noktası’na elmas bozdurma hakkını kaybeder.',
        'Kazanılmış elmaslar ve o güne kadar açılmış çekim talepleri olduğu gibi kalır; elmaslar Çevir ile jetona çevrilebilir.',
        'Ajans sahipleri, ajanstaki ve yönetimdeki kadın yayıncılar etkilenmez.',
        before && dayStartMs(before) > now
          ? `Önceki gün (${dayWords(before)}) geçersiz olur; bildirim alanlara yeni gün yazılır.`
          : 'Etkilenen kişilere birkaç dakika içinde SimilarClub Sistem’den bildirim gider; eski uygulamalarda da Similar Ekibi’nde görünür.',
      ].join(' ');
    },
  },
  // Kadın yüz doğrulaması (owners, 30 Nov 2026; woman-rule.mjs): the day "Kadın" starts needing a face check.
  woman_verify_from: {
    field: 'womanVerifyFrom',
    group: 'Kimlik doğrulama',
    label: 'Kadın doğrulaması: başlangıç günü',
    help: `Bu günden itibaren (İstanbul saatiyle 00.00) profilde “Kadın” yalnız yüz doğrulamasını geçmiş hesaplarda görünür: canlı selfie profil fotoğrafıyla eşleşir, aynı yüz başka hesapta yoktur ve yapay zekâ fotoğrafı kadın olarak okur (diyemezse ekip Doğrulamalar’da karar verir). Doğrulamamış kadın hesaplar başkalarına cinsiyetsiz görünür; yayıncılık, para çekme, Hemen Tanış ve kadın hesap özellikleri doğrulayana kadar kapanır (aşağıda kazanç günü girilmişse yayıncılık o güne kadar sürer); ajans sözleşmeleri bozulmaz, o güne kadar açılmış çekim talepleri olduğu gibi işlenir. Gün en erken ${FAMILY_STREAMER_NOTICE_DAYS} gün sonrası olabilir; kaydedilmiş gün, gelmeden istenen ileri bir güne ertelenebilir. Kaydedilince doğrulamamış kadın hesaplara bildirim gider. Kadın başına doğrulama yaklaşık 0,25 USD; gün ayarlıyken kadınların doğrulaması aylık bütçeye takılmaz, bu yüzden Didit kredisini kadın sayısına göre yükleyin. Varsayılan (boş): şart yok.`,
    type: 'date',
    bounds: { noticeDays: FAMILY_STREAMER_NOTICE_DAYS, format: 'YYYY-MM-DD' },
    parse(v) {
      if (typeof v !== 'string') bad('Başlangıç günü bir tarih olmalı (2027-01-15 ya da 15.01.2027)');
      if (!v.trim()) return '';
      const d = dayOf(v);
      if (!d) bad('Başlangıç günü geçerli bir tarih olmalı (2027-01-15 ya da 15.01.2027)');
      if (d < '2026-01-01' || d > '2100-12-31') bad('Başlangıç günü 2026 ile 2100 arasında olmalı');
      return d;
    },
    // A day already announced may move later while it hasn't come (owners, 24 Dec 2026: 11 → 18 January): nobody's
    // notice gets shorter.
    change(before, after, { now = Date.now() } = {}) {
      if (!after || after === before) return;
      if (before && dayStartMs(before) > now && after > before) return;
      const first = firstEndDay(now);
      if (after < first) bad(`Başlangıç günü en erken ${dayWords(first)} olabilir: kadın hesaplara en az ${FAMILY_STREAMER_NOTICE_DAYS} gün önceden haber verilir.`);
    },
    big: () => true,
    impact(before, after, { now = Date.now() } = {}) {
      if (!after) return before ? 'Kadın doğrulaması zorunluluğu kalkar: “Kadın” seçen her hesap yeniden kadın görünür. Doğrulamalar ve rozetler kalır.' : 'Görünür bir etkisi yok.';
      const told =
        before && dayStartMs(before) > now
          ? `Önceki gün (${dayWords(before)}) geçersiz olur; yeni gün doğrulamamış kadın hesaplara birkaç dakika içinde SimilarClub Sistem’den yazılır.`
          : 'Doğrulamamış kadın hesaplara birkaç dakika içinde SimilarClub Sistem’den bildirim gider.';
      return `${dayWords(after)} (İstanbul saatiyle 00.00) itibaren profilde kadın yalnız yüzünü doğrulamış hesaplarda görünür; doğrulamayanlar cinsiyetsiz görünür ve kadın hesap özellikleri kapanır. ${told}`;
    },
  },
  // Doğrulamasız yayıncının kazancı (owners, 24 Dec 2026; earning-rule.mjs): the day earnings start needing the check.
  woman_earn_from: {
    field: 'womanEarnFrom',
    group: 'Kimlik doğrulama',
    label: 'Doğrulamasız yayıncının kazancı: başlangıç günü',
    help: 'Bu günden itibaren (İstanbul saatiyle 00.00) cinsiyet doğrulaması olmayan kadın hesaba gelen hediye, ücretli mesaj ve arama kazancı yazılmaz: elması geçmez, ajansına komisyon doğmaz, haftalık bonusu ödenmez ve doğrulayınca da geri verilmez. Gönderenin jetonu normal harcanır. O güne kadar kazanılmış hiçbir şey silinmez. Doğrulaması ekip kararı bekleyen, ajans sahibi, Coins Bank ve ekip test hesapları etkilenmez. Gün girilince doğrulamasız kadın da ajansa katılabilir ve doğrulamamış yayıncılara bildirim gider. En erken yarın olabilir. Kimlerin doğrulamadığı: Doğrulamalar › Doğrulanmamış yayıncılar. Varsayılan (boş): kural kapalı, herkesin kazancı yazılır.',
    type: 'date',
    bounds: { noticeDays: 1, format: 'YYYY-MM-DD' },
    parse(v) {
      if (typeof v !== 'string') bad('Başlangıç günü bir tarih olmalı (2027-01-18 ya da 18.01.2027)');
      if (!v.trim()) return '';
      const d = dayOf(v);
      if (!d) bad('Başlangıç günü geçerli bir tarih olmalı (2027-01-18 ya da 18.01.2027)');
      if (d < '2026-01-01' || d > '2100-12-31') bad('Başlangıç günü 2026 ile 2100 arasında olmalı');
      return d;
    },
    // Never today or a day gone by: what was earned since then is already written, and nothing written is taken back.
    change(before, after, { now = Date.now() } = {}) {
      if (!after || after === before) return;
      if (dayStartMs(after) <= now) bad(`Başlangıç günü en erken ${dayWords(istanbulDay(dayStartMs(istanbulDay(now)) + DAY + HOUR))} olabilir: yazılmış kazanç geri alınmaz.`);
    },
    big: () => true,
    impact(before, after, { now = Date.now() } = {}) {
      if (!after) {
        if (!before) return 'Görünür bir etkisi yok.';
        return dayStartMs(before) <= now
          ? 'Kural kalkar: doğrulamasız yayıncıların bundan sonraki kazancı ve ajans komisyonu yeniden yazılır. Kural sürerken yazılmayanlar geri verilmez.'
          : `${dayWords(before)} için duyurulan kural iptal olur; herkesin kazancı yazılmaya devam eder.`;
      }
      return `${dayWords(after)} (İstanbul saatiyle 00.00) itibaren cinsiyet doğrulaması olmayan kadın yayıncının hediye, mesaj ve arama kazancı ile ajansının komisyonu yazılmaz, sonradan da verilmez. O güne kadar kazanılanlar olduğu gibi kalır. Doğrulamamış yayıncılara birkaç dakika içinde SimilarClub Sistem’den bildirim gider.`;
    },
  },
  // Bağlar's level steps (bond-rules.mjs LEVELS), written as the panel shows them: "0, 10, 30, …".
  bond_levels: {
    field: 'bondLevels',
    group: 'Bağlar',
    label: 'Seviye basamakları (puan)',
    help: 'Lv1 … Lv20 için gereken bağ puanı, virgülle ve küçükten büyüğe: 20 sayı, ilki 0. Her 100 jeton 1 puan. Değişince herkesin seviyesi yeni basamaklarla hesaplanır; seviyesi değişene ilk hediyede bildirim gider.',
    type: 'text',
    bounds: { max: 300 },
    parse(v) {
      const xs = bondLevelsOf(v);
      if (!xs) bad('Seviye basamakları: 20 tam sayı yaz, virgülle; ilki 0 ve her biri öncekinden büyük olmalı');
      return xs.join(', ');
    },
    big: () => true,
    impact: (before, after) => `Lv2 ${fmt(bondLevelsOf(before)?.[1] ?? 0)} → ${fmt(bondLevelsOf(after)?.[1] ?? 0)}, Lv10 ${fmt(bondLevelsOf(before)?.[9] ?? 0)} → ${fmt(bondLevelsOf(after)?.[9] ?? 0)}, Lv20 ${fmt(bondLevelsOf(before)?.[19] ?? 0)} → ${fmt(bondLevelsOf(after)?.[19] ?? 0)} puan.`,
  },
  // Aile (family-rules.mjs): the five ranks' names and the family categories, written as the panel shows them.
  family_rank_names: {
    field: 'familyRankNames',
    group: 'Aile yetkileri',
    label: 'Rütbe adları',
    help: 'Beş rütbenin uygulamada görünen adı, virgülle ve üstten alta: Aile Reisi, Reis Yardımcısı, Aile Yöneticisi, Kıdemli Üye, Aile Üyesi. Her ad 2–24 harf.',
    type: 'text',
    bounds: { max: 200 },
    parse(v) {
      const xs = rankNamesOf(v);
      if (!xs) bad('Rütbe adları: virgülle ayrılmış 5 ad yaz, her biri 2–24 harf ve hepsi farklı');
      return xs.join(', ');
    },
    big: () => false,
    impact: (before, after) => `Rütbe adları: ${(rankNamesOf(before) ?? []).join(', ')} → ${(rankNamesOf(after) ?? []).join(', ')}.`,
  },
  family_categories: {
    field: 'familyCategories',
    group: 'Aile',
    label: 'Aile kategorileri',
    help: 'Aile kurarken seçilen kategoriler, virgülle: en çok 16, her biri 2–30 harf. Listeden çıkarılan kategoriyi seçmiş aileler onu göstermeye devam eder; yeniden seçilemez.',
    type: 'text',
    bounds: { max: 600 },
    parse(v) {
      const xs = categoriesOf(v);
      if (!xs) bad('Aile kategorileri: virgülle ayrılmış 1–16 kategori yaz, her biri 2–30 harf ve hepsi farklı');
      return xs.join(', ');
    },
    big: () => false,
    impact: (before, after) => `Aile kategorileri: ${(categoriesOf(before) ?? []).join(', ')} → ${(categoriesOf(after) ?? []).join(', ')}.`,
  },
  ...roomEntries(FAMILY_AMOUNTS),
  ...roomEntries(ROOM_LEVEL_AMOUNTS),
  ...roomEntries(RANK_AMOUNTS),
  ...roomEntries(REL_AMOUNTS),
  // Kalp Seviyeleri (relationship-rules.mjs): the İDP each level needs and its title, written as the panel shows them.
  rel_levels: {
    field: 'relLevels',
    group: 'İlişki',
    label: 'Kalp Seviyesi eşikleri (İDP)',
    help: 'Lv1, Lv2, … için gereken toplam İlişki Deneyimi, virgülle ve küçükten büyüğe: 2–20 sayı, ilki 0. Değişince seviyeler yeni eşiklerle hesaplanır; eşik yükselirse kimse kazandığı İDP\'yi kaybetmez, yalnız seviye numarası değişebilir.',
    type: 'text',
    bounds: { max: 300 },
    parse(v) {
      const xs = relLevelsOf(v);
      if (!xs) bad('Kalp Seviyesi eşikleri: 2–20 tam sayı yaz, virgülle; ilki 0 ve her biri öncekinden büyük olmalı');
      return xs.join(', ');
    },
    big: () => true,
    impact: (before, after) => `Lv2 ${fmt(relLevelsOf(before)?.[1] ?? 0)} → ${fmt(relLevelsOf(after)?.[1] ?? 0)}, son seviye ${fmt(relLevelsOf(before)?.at(-1) ?? 0)} → ${fmt(relLevelsOf(after)?.at(-1) ?? 0)} İDP.`,
  },
  rel_level_titles: {
    field: 'relLevelTitles',
    group: 'İlişki',
    label: 'Kalp Seviyesi unvanları',
    help: 'Her seviyenin adı, virgülle ve sırayla (Lv1 ilk). Eşik sayısı kadar yazın; eksik kalanlar "Lv.N" diye görünür.',
    type: 'text',
    bounds: { max: 600 },
    parse(v) {
      const xs = relTitlesOf(v);
      if (!xs) bad('Kalp Seviyesi unvanları: 2–20 ad yaz, virgülle; her biri 2–30 karakter');
      return xs.join(', ');
    },
    big: () => false,
    impact: (before, after) => `Unvanlar: ${before} → ${after}`,
  },
  // Yıldönümleri (relationship-life.mjs): the days a relationship is celebrated, once each.
  rel_anniversaries: {
    field: 'relAnniversaries',
    group: 'İlişki',
    label: 'Yıldönümü günleri',
    help: 'İlişkinin kutlandığı günler, virgülle ve küçükten büyüğe (1–20 gün). Her biri bir ilişkiye bir kez: anı kartı, bildirim, Merkezde kutlama. Geçmiş günler sonradan eklenirse o güne gelmiş ilişkiler bir kez kutlanır.',
    type: 'text',
    bounds: { max: 200 },
    parse(v) {
      const xs = relAnniversaryListOf(v);
      if (!xs) bad('Yıldönümü günleri: 1–20 tam sayı yaz, virgülle; her biri öncekinden büyük olmalı');
      return xs.join(', ');
    },
    big: () => false,
    impact: (before, after) => `Yıldönümleri: ${before} → ${after}`,
  },
  // Bizim Hikâyemiz (relationship-life.mjs): the shared tasks that open each of its five chapters.
  rel_story_steps: {
    field: 'relStorySteps',
    group: 'İlişki',
    label: 'Bizim Hikâyemiz: bölüm başına görev',
    help: 'Beş bölümü (İlk Karşılaşma … Sonsuz Hikâye) açmak için toplam tamamlanan ortak görev, virgülle ve küçükten büyüğe. Açılan bölüm geri alınmaz.',
    type: 'text',
    bounds: { max: 100 },
    parse(v) {
      const xs = relStoryStepsOf(v);
      if (!xs) bad('Bizim Hikâyemiz: beş tam sayı yaz, virgülle; her biri öncekinden büyük olmalı');
      return xs.join(', ');
    },
    big: () => false,
    impact: (before, after) => `Bölümler: ${before} → ${after}`,
  },
  ...roomEntries(SHOP_PLAN_AMOUNTS),
  ...roomEntries(BIRTHDAY_AMOUNTS),
  ...birthdayEntries(),
  ...roomEntries(CALENDAR_AMOUNTS),
  ...roomEntries(BADGE_AMOUNTS),
  ...eventEntries(),
  ...roomEntries(GLOBAL_GIFT_AMOUNTS),
  ...roomEntries(LUCKY_AMOUNTS),
  ...roomEntries(WIN_NEWS_AMOUNTS),
  ...roomEntries(DANCE_AMOUNTS),
  ...roomEntries(NEARBY_AMOUNTS),
  ...gameApiEntries(SUPPORT_AI_AMOUNTS),
  ...autoEntries(),
  ...assistantEntries(),
  ...roomEntries(GROWTH_AMOUNTS),
  ...growthEntries(),
  ...roomEntries(COMPETE_AMOUNTS),
  ...roomEntries(ECO_AMOUNTS),
  ...ecoEntries(),
  ...roomEntries(GUARD_AMOUNTS),
  ...roomEntries(DEVICE_ENV_AMOUNTS),
  admin_site: {
    field: 'adminSite',
    group: 'Yönetim',
    label: 'Yönetim sitesi',
    help: 'Doluyken (https://…) uygulamadaki Yönetim ekranı açılmaz, personel bu adresteki siteye gider; herkesin sitede hesabı olmalı. Varsayılanı kurulum yazar: Yönetim sayfaları olan finans panelinin adresi. Boş kaydedilirse Yönetim ekranı uygulamada yeniden açılır. Eski uygulamalarda ekran açık kalır.',
    type: 'text',
    bounds: { max: 200 },
    parse(v) {
      if (typeof v !== 'string') bad('Yönetim sitesi adresi metin olmalı');
      const s = v.trim();
      if (s && !SITE_RE.test(s)) bad('Yönetim sitesi https:// ile başlayan bir adres olmalı');
      if (s.length > 200) bad('Yönetim sitesi adresi en çok 200 karakter olabilir');
      return s;
    },
    // Closing the in-app screen asks twice, also by going back to a default that is a site; opening it again doesn't.
    big(before, after) {
      const to = after === null ? REGISTRY.admin_site.default : after;
      return !!to && !before;
    },
    impact(before, after) {
      if (after) return `Uygulamadaki Yönetim ekranı açılmaz, personel ${after} adresine gider. Eski uygulamalarda ekran açık kalır.`;
      return 'Yönetim ekranı uygulamada yeniden açılır.';
    },
  },
};
for (const k of Object.keys(REGISTRY)) REGISTRY[k].default = DEFAULTS[k];
freezeDeep(REGISTRY);

const known = (key) => typeof key === 'string' && Object.hasOwn(REGISTRY, key);

/**
 * The cleaned value of `key` (null = the default), or a LiveError with the Turkish reason. ctx.now: the time to
 * check a campaign's start against; ctx.stored: a value saved earlier (its start is not compared with now).
 */
export function validate(key, value, ctx = {}) {
  if (!known(key)) bad(`Bilinmeyen ayar: ${String(key).slice(0, 48)}`);
  if (value === null) return null;
  if (value === undefined) bad(`${REGISTRY[key].label}: değer gerekli (varsayılana dönmek için null)`);
  return REGISTRY[key].parse(value, ctx);
}

/**
 * Save-time rules on top of validate(): the rate's ±10 % step (also when going back to the default), a forced
 * version no newer than the admin's app. `before` is in effect now, `after` will be; ctx.raw is the value to be
 * saved (null = default; when left out, `after`).
 */
export function checkChange(key, before, after, ctx = {}) {
  REGISTRY[key].change?.(before, after, { raw: after, ...ctx });
}

/**
 * Most coins Çevir may pay per diamond. A gift turns one coin into one diamond, so at a coin or more per diamond,
 * gifting between two accounts and converting back makes coins (and diamonds to cash out) from nothing; the margin
 * leaves room for diamonds that come on top of a gift. Today: 1.000 💎 = 230 coins.
 */
export const CEVIR_MAX_PER_DIAMOND = 0.9;
const CEVIR_KEYS = ['exchange_usd_try', 'coin_value_tl', 'diamonds_per_usd'];

/**
 * Save-time rules across settings, after each key's own (checkChange): the Çevir settings together must keep Çevir
 * under CEVIR_MAX_PER_DIAMOND. `next` is effectiveOf() the settings as they will be; `keys` the keys being saved
 * (a save that touches none of them is not held up by them).
 */
export function checkCombination(next, keys) {
  if (!CEVIR_KEYS.some((k) => keys.has(k))) return;
  const per1000 = exchangeCoins(1000, next.exchange_usd_try, next.coin_value_tl, next.diamonds_per_usd);
  if (exchangeCoins(1_000_000, next.exchange_usd_try, next.coin_value_tl, next.diamonds_per_usd) < CEVIR_MAX_PER_DIAMOND * 1_000_000) return;
  bad(
    `Bu değerlerle Çevir 1.000 elmasa ${fmt(per1000)} jeton verir; en çok ${fmt(CEVIR_MAX_PER_DIAMOND * 1000 - 1)} olabilir, yoksa hediye ve Çevir arasında jeton kendiliğinden çoğalır. ${CEVIR_KEYS.map((k) => REGISTRY[k].label).join(', ')} ayarlarını birlikte buna göre seç.`,
  );
}

/** True when changing `key` from `before` (in effect now) to `after` (null = default) needs a second confirmation. */
export const isBig = (key, before, after) => REGISTRY[key].big(before, after);

/** The preview sentence for `key` going from `before` to `after` (both in effect). ctx: { env: configOf(), next: effectiveOf(after snapshot), raw, now }. */
export const impactOf = (key, before, after, ctx = {}) => REGISTRY[key].impact(before, after, ctx);

// --- Snapshot --------------------------------------------------------------------------------------------------
const readOnlySet = (xs) => {
  const s = new Set(xs);
  const no = () => {
    throw new TypeError('the live settings snapshot is read-only');
  };
  Object.defineProperties(s, { add: { value: no }, delete: { value: no }, clear: { value: no } });
  return Object.freeze(s);
};

/**
 * The settings in effect, frozen, from `rows` ({ key, value }, newest per key; a later row for the same key wins)
 * over the defaults of `e`. A value the registry no longer accepts (e.g. bounds tightened by a later deploy) and
 * unknown keys are ignored; the first are listed in `invalid`. FEATURES_OFF is always added to the live list,
 * and the live notice and minimum version replace .env's ('' = no notice, null = .env's).
 *   { v, featuresOff: Set, notice, minVersion, adminSite, giftsHidden: Set, shopHidden: Set, packsHidden: Set, campaign, usdTry, withdrawMax,
 *     withdrawWeekly, otpPerHour, dmPrice, callVoice, callVideo, callFree, callSeconds, callPlainVoice, callPlainVideo,
 *     matchVoice, matchVideo, callChargeAfter, callEarnAfter, matchFree, matchSeconds, greetDaily, featuredMsg, featuredVoice, featuredVideo, featuredGiftCoins, heartVoice,
 *     heartVideo, heartMsg, heartMsgDaily, heartGrace, heartHalf, backpackCallTask, rewardsOff: Set, welcomeCoins, inviteCoins, inviteDailyCap,
 *     providerMinBet, providerMaxBet, providerMaxWinX, roomDecorOff: Set, roomBgCustomPrice, roomBgCustomDays, roomStaffAwayMinutes, roomEmptyCloseOn, roomEmptyMinutes, bossSeatCoins,
 *     bossSeatMinutes, eventMinRoomLevel, eventMinLead, eventMaxMinutes, eventMaxCapacity, eventGrace, eventStrikeLimit,
 *     eventBlockDays, eventRemindersOff: Set, globalGiftMinPrice, globalGiftGapSeconds, invalid }
 */
export function snapshotOf(rows = [], e = process.env, { v = 0 } = {}) {
  const d = defaultsOf(e);
  const envOff = configOf(e).featuresOff;
  const raw = {};
  const invalid = new Set();
  for (const r of rows ?? []) {
    if (!r || !known(r.key)) continue;
    try {
      raw[r.key] = validate(r.key, r.value, { stored: true });
      invalid.delete(r.key);
    } catch {
      delete raw[r.key];
      invalid.add(r.key);
    }
  }
  const val = (k) => raw[k] ?? d[k];
  const notice = val('notice');
  const campaign = val('campaign');
  return Object.freeze({
    v,
    featuresOff: readOnlySet([...envOff, ...val('features_off').filter((f) => !envOff.includes(f))]),
    notice: notice === '' ? null : notice,
    testIds: val('test_ids'),
    kasaBankIds: val('kasa_bank_ids'),
    emulatorAllowIds: val('emulator_allow_ids'),
    ...Object.fromEntries(Object.entries(DEVICE_ENV_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    roomRulesNotice: val('room_rules_notice'),
    adTerms: val('ad_terms'),
    rivalApps: val('rival_apps'),
    minVersion: val('min_version'),
    adminSite: val('admin_site') || null,
    giftsHidden: readOnlySet(val('gifts_hidden')),
    shopHidden: readOnlySet(val('shop_hidden')),
    packsHidden: readOnlySet(val('packs_hidden')),
    packSetup: val('pack_setup') && Object.freeze({ ...val('pack_setup') }),
    campaign: campaign && Object.freeze({ ...campaign }),
    usdTry: val('exchange_usd_try'),
    coinValueTl: val('coin_value_tl'),
    wholesaleTl: val('jeton_wholesale_tl'),
    payoutUsdTry: val('payout_usd_try'),
    diamondsPerUsd: val('diamonds_per_usd'),
    hostBonus: val('host_weekly_bonus'),
    hostTasks: val('host_tasks'),
    withdrawMax: val('withdraw_max_diamonds'),
    withdrawWeekly: val('withdraw_weekly_diamonds'),
    otpPerHour: val('otp_global_per_hour'),
    ...Object.fromEntries(Object.entries(ONE_ON_ONE).map(([k, x]) => [x.field, val(k)])),
    backpackCallTask: val('backpack_call_task'),
    rewardsOff: readOnlySet(val('rewards_off')),
    ...Object.fromEntries(Object.entries(REWARD_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(GAME_API_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    roomDecorOff: readOnlySet(val('room_decor_off')),
    ...Object.fromEntries(Object.entries(DECOR_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(ROOM_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(FINANCE_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    // 'YYYY-MM-DD' or null ('' is saved for "no end day" too).
    familyOwnerStreamerEnds: val('family_owner_streamer_ends') || null,
    womanVerifyFrom: val('woman_verify_from') || null,
    womanEarnFrom: val('woman_earn_from') || null,
    roomVideoFrom: val('room_video_from') || null,
    // As written ("0, 10, 30"); bonds.mjs reads it with bond-rules.mjs levelsOf.
    bondLevels: val('bond_levels'),
    ...Object.fromEntries(Object.entries(FAMILY_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    familyRankNames: val('family_rank_names'),
    familyCategories: val('family_categories'),
    familyAssistantOff: readOnlySet(val('family_assistant_off')),
    ...Object.fromEntries(ASSISTANT_KINDS.map((k) => [`familyAssistant_${k}`, val(`family_assistant_${k}`)])),
    ...Object.fromEntries(Object.entries(GROWTH_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    familyLevelXp: val('family_level_xp'),
    familyLevelCapacity: val('family_level_capacity'),
    familyLevelNames: val('family_level_names'),
    familyMemberLevelAkp: val('family_member_level_akp'),
    familyMemberLevelNames: val('family_member_level_names'),
    ...Object.fromEntries(Object.entries(COMPETE_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(ECO_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(GUARD_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    familyMonumentGoals: val('family_monument_goals'),
    familyMonumentAxp: val('family_monument_axp'),
    familyMonumentAbp: val('family_monument_abp'),
    ...Object.fromEntries(Object.entries(ROOM_LEVEL_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(RANK_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(REL_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    // As written ("0, 500, …"); relationship-rules.mjs relLevelTable reads them.
    relLevels: val('rel_levels'),
    relLevelTitles: val('rel_level_titles'),
    relAnniversaries: val('rel_anniversaries'),
    relStorySteps: val('rel_story_steps'),
    ...Object.fromEntries(Object.entries(SHOP_PLAN_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(BADGE_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(EVENT_RULES).map(([k, x]) => [x.field, val(k)])),
    eventRemindersOff: readOnlySet(val('event_reminders_off')),
    ...Object.fromEntries(Object.entries(GLOBAL_GIFT_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(LUCKY_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(WIN_NEWS_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(DANCE_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(NEARBY_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(SUPPORT_AI_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    autoChatOff: readOnlySet(val('auto_chat_off')),
    ...Object.fromEntries(Object.entries(AUTO_CHAT).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(AUTO_TEXTS).map(([k, x]) => [x.field, val(k)])),
    systemNoticesOff: readOnlySet(val('system_notices_off')),
    ...Object.fromEntries(Object.entries(BIRTHDAY_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(BIRTHDAY_TEXTS).map(([k, x]) => [x.field, val(k)])),
    ...Object.fromEntries(Object.entries(CALENDAR_AMOUNTS).map(([k, x]) => [x.field, val(k)])),
    invalid: Object.freeze([...invalid]),
  });
}

/** Each key's value in effect in snapshot `s`, as JSON (sets as lists): what the panel and the preview show. */
export function effectiveOf(s) {
  const out = {};
  for (const [k, r] of Object.entries(REGISTRY)) {
    const x = s[r.field];
    out[k] = x instanceof Set ? [...x] : x;
  }
  return out;
}
