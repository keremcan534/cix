// Rütbe ayrıcalıkları, the compiled catalog (docs/RUTBE_MOTORU.md): the five tiers' keys, the page's groups, every
// right the app may give with its starting matrix (the owners' Rütbe Sistemi Şartnamesi v1.0, §4), and the username
// styles (§10). Plain data with no imports, so the app's tests can compare its own copy (app/src/data/rank.ts) with it;
// rank-privilege-rules.mjs builds the rules on it.

/** The five Rütbe tiers (Şövalye … Dük; their names, prices and days are Seviye ayarları'). R1–R5 are only keys. */
export const TIERS = 5;

/** The page's groups (§39). */
export const CATEGORIES = Object.freeze([
  { key: 'identity', name: 'Kimlik ve Prestij' },
  { key: 'profile', name: 'Profil Kişiselleştirme' },
  { key: 'room', name: 'Sesli Oda Ayrıcalıkları' },
  { key: 'chat', name: 'Sohbet Ayrıcalıkları' },
  { key: 'gifts', name: 'Hediyeler ve Emojiler' },
  { key: 'family', name: 'Aile Ayrıcalıkları' },
  { key: 'collection', name: 'Özel Koleksiyonlar' },
]);

// --- Every right -------------------------------------------------------------------------------------------------
const on = (from) => Array.from({ length: TIERS }, (_, i) => i + 1 >= from);
const param = (key, name, value, min, max, unit = '', help = '') => Object.freeze({ key, name, value, min, max, unit, help });
export const FEE_HELP = 'Ek jeton ücreti sahiplerin kararıyla açılır; o güne kadar 0 dışında bir değer kaydedilmez.';

/**
 * `defaults`: per tier, true/false (quota none) or the quota (0: closed at that tier; null for catalog: all).
 * `route`: the app's fixed screen for it (§36 routeKey; never a URL). `needs`: what is missing before it can be built.
 */
export const PRIVILEGE_LIST = [
  // Kimlik ve Prestij
  { key: 'RANK_BADGE', name: 'Rütbe rozeti', description: 'Adının yanında rütbe rozetin: profil, oda, mesajlar, sıralamalar.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'ready', toggle: true, merge: 'UNION', route: 'rank.badge', linked: 'badge',
    // Rütbe Ayrıcalıklarım's switch (owners, 16 Dec 2026): off hides all of my Rütbe (rank-privileges.mjs rankLookOf),
    // so its words say so; the Rütbe page and the panel keep the right's own name.
    switchName: 'Rütbemi göster', switchDescription: 'Kapatınca rozetin, çerçeven, balonun, giriş efektin, ad stilin gizlenir ve Rütbeliler listesinde görünmezsin.' },
  { key: 'RANK_AVATAR_FRAME', name: 'Özel profil çerçevesi', description: 'Rütbene özel profil çerçevesi; önizle, tak, çıkar.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.frame', linked: 'frame' },
  { key: 'RANK_USERNAME_STYLE', name: 'Özel kullanıcı adı stili', description: 'Renkli, altın tonlu ya da gradyan kullanıcı adı.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.name_style' },
  { key: 'RANK_PROFILE_CARD', name: 'Özel profil kartı', description: 'Odada açılan kartında rütbe tasarımı.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.profile_card' },
  { key: 'RANK_PRIVILEGE_SETTINGS', name: 'Rütbe ayrıcalık ayarları', description: 'Rütbe Ayrıcalıklarım ekranı: her ayrıcalığı aç, kapat, özelleştir.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'ready', merge: 'OVERRIDE', route: 'rank.settings' },
  // Sesli Oda Ayrıcalıkları
  { key: 'RANK_ENTRY_EFFECT', name: 'Rütbe giriş animasyonu', description: 'Odaya girişinde adın ve rütbenle giriş animasyonu.', category: 'room', quotaType: 'none', defaults: on(1), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.entry', linked: 'entry_greeting', params: [param('cooldownSec', 'Tekrar bekleme', 60, 10, 3600, ' sn', 'Gir-çık ile tekrar oynamasın.')] },
  { key: 'RANK_MEMBER_LIST', name: 'Rütbe kullanıcı listesi', description: 'Oda kullanıcı listesinde Rütbeliler sekmesinde görün.', category: 'room', quotaType: 'none', defaults: on(1), status: 'ready', toggle: true, merge: 'UNION', route: 'rank.member_list' },
  { key: 'RANK_MIC_EFFECT', name: 'Rütbeye özel mikrofon efekti', description: 'Koltukta ve konuşurken rütbene özel efekt.', category: 'room', quotaType: 'none', defaults: on(1), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.mic_effect' },
  { key: 'RANK_DYNAMIC_ROOM_COVER', name: 'Dinamik oda kapağı', description: 'Sahibi olduğun odalarda hareketli kapak; aynı anda en fazla kotan kadar oda.', category: 'room', quotaType: 'active_assignments', defaults: [0, 0, 1, 3, 5], status: 'ready', ownership: true, moderation: true, merge: 'MAX', route: 'rank.room_cover' },
  { key: 'RANK_ROOM_WELCOME_MESSAGE', name: 'Özel oda karşılama mesajı', description: 'Odana girenlere sistem mesajı olarak karşılama.', category: 'room', quotaType: 'none', defaults: on(3), status: 'ready', toggle: true, ownership: true, moderation: true, merge: 'OVERRIDE', route: 'rank.room_welcome', params: [param('maxChars', 'En uzun metin', 120, 20, 300, ' karakter'), param('repeatHours', 'Aynı kişiye tekrar', 24, 1, 168, ' sa')] },
  { key: 'RANK_CUSTOM_ROOM_BACKGROUND', name: 'Özel oda arka planı', description: 'Yetkili olduğun odalara özel arka plan; aynı anda en fazla kotan kadar oda.', category: 'room', quotaType: 'active_assignments', defaults: [0, 0, 0, 1, 3], status: 'ready', ownership: true, moderation: true, merge: 'MAX', route: 'rank.room_background', params: [param('feeCoins', 'Ek jeton ücreti', 0, 0, 0, ' jeton', FEE_HELP)] },
  { key: 'RANK_ROOM_ENTRY_MUSIC', name: 'Özel oda giriş müziği', description: 'Odaya girerken kısa, lisanslı bir giriş müziği.', category: 'room', quotaType: 'none', defaults: on(4), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.entry_music', params: [param('maxSeconds', 'En uzun süre', 5, 1, 5, ' sn'), param('cooldownSec', 'Tekrar bekleme', 300, 30, 3600, ' sn')] },
  // Profil Kişiselleştirme
  { key: 'RANK_ANIMATED_AVATAR', name: 'Hareketli profil fotoğrafı', description: 'Kısa, sessiz, döngülü hareketli profil fotoğrafı.', category: 'profile', quotaType: 'none', defaults: on(2), status: 'ready', toggle: true, moderation: true, merge: 'UNION', route: 'rank.animated_avatar', params: [param('maxSeconds', 'En uzun süre', 5, 1, 5, ' sn'), param('maxKb', 'En büyük dosya', 3072, 256, 3072, ' KB'), param('maxPx', 'En büyük boyut', 512, 128, 512, ' px')] },
  { key: 'RANK_PROFILE_BACKGROUND', name: 'Özel profil arka planı', description: 'Profilinde rütbene özel arka plan.', category: 'profile', quotaType: 'none', defaults: on(2), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.profile_background' },
  { key: 'RANK_VISITOR_HISTORY', name: 'Profil ziyaretçi geçmişi', description: 'Profiline bakanları geriye dönük gör (gizli ziyaretler görünmez).', category: 'profile', quotaType: 'days', defaults: [0, 3, 7, 15, 30], status: 'ready', merge: 'MAX', route: 'rank.visitors', },
  { key: 'RANK_PROFILE_ANIMATION', name: 'Özel profil animasyonu', description: 'Profilinde hafif, kontrollü bir rütbe animasyonu.', category: 'profile', quotaType: 'none', defaults: on(3), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.profile_animation' },
  // Sohbet Ayrıcalıkları
  { key: 'RANK_CHAT_BUBBLE', name: 'Özel mesaj balonu', description: 'Mesajlarda ve aile sohbetinde rütbe balonu.', category: 'chat', quotaType: 'none', defaults: on(2), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.chat_bubble' },
  { key: 'RANK_CHAT_THEME', name: 'Özel sohbet teması', description: 'Mesaj ekranında kendi göreceğin rütbe teması.', category: 'chat', quotaType: 'none', defaults: on(2), status: 'ready', toggle: true, merge: 'EXCLUSIVE', route: 'rank.chat_theme' },
  { key: 'RANK_ROOM_TRANSLATION', name: 'Oda mesaj çevirisi', description: 'Oda mesajlarını "Çevir" ile çevir; günlük ek hak.', category: 'chat', quotaType: 'daily', defaults: [0, 0, 50, 150, 500], status: 'needs_provider', merge: 'SUM', route: 'rank.translation', needs: 'Google çeviri anahtarı (sunucuda GOOGLE_TRANSLATE_KEY; girilince kendiliğinden açılır)', params: [param('dailyChars', 'Günlük toplam sınır', 200000, 0, 5000000, ' karakter', 'Bütün kullanıcıların bir günde çevirebileceği toplam karakter (oda ve aile çevirisi birlikte); sağlayıcının faturasını sınırlar.')] },
  // Hediyeler ve Emojiler
  { key: 'RANK_PREMIUM_EMOJI', name: 'Özel hareketli emojiler', description: 'Rütbe Emojileri sekmesi; kademen yükseldikçe daha çok emoji.', category: 'gifts', quotaType: 'catalog', defaults: [3, 6, 10, 15, null], status: 'ready', merge: 'UNION', route: 'rank.emoji' },
  { key: 'RANK_EXCLUSIVE_GIFT', name: 'Rütbeye özel hediyeler', description: 'Rütbe Hediyeleri kategorisi; jetonla gönderilir, rütbe ücretsiz yapmaz.', category: 'gifts', quotaType: 'none', defaults: on(1), status: 'ready', merge: 'UNION', route: 'rank.gifts' },
  // Aile Ayrıcalıkları
  { key: 'RANK_FAMILY_TRANSLATION', name: 'Aile mesaj çevirisi', description: 'Aile sohbetinde "Çevir"; günlük ek hak.', category: 'family', quotaType: 'daily', defaults: [0, 0, 50, 150, 500], status: 'needs_provider', merge: 'SUM', route: 'rank.family_translation', needs: 'Google çeviri anahtarı (sunucuda GOOGLE_TRANSLATE_KEY; oda çevirisiyle aynı anahtar, girilince kendiliğinden açılır)' },
  { key: 'RANK_FAMILY_EMBLEM', name: 'Gelişmiş Aile arması seçimi', description: 'Ailende arma yetkin varsa rütbe armaları.', category: 'family', quotaType: 'none', defaults: on(4), status: 'ready', merge: 'UNION', route: 'rank.family_emblem' },
  // Özel Koleksiyonlar
  { key: 'RANK_CUSTOM_ENTRY_EFFECT', name: 'Kişiselleştirilmiş giriş efekti', description: 'Hazır şablondan rengini ve yazını seç; onaydan sonra aktif.', category: 'collection', quotaType: 'none', defaults: on(5), status: 'ready', toggle: true, moderation: true, merge: 'EXCLUSIVE', route: 'rank.custom_entry' },
  { key: 'RANK_EXCLUSIVE_GIFT_CATALOG', name: 'Özel Rütbe hediye kataloğu', description: 'En üst kademeye özel hediye kataloğu.', category: 'collection', quotaType: 'none', defaults: on(5), status: 'ready', merge: 'UNION', route: 'rank.gift_catalog' },
];


/**
 * Kullanıcı adı stilleri (§10): colored, gold, gradient, with the tier's emblem, a light glow. A higher tier opens more
 * of them (`minTier`); the person picks one (Rütbe Ayrıcalıklarım). Colors only: no words or marks staff names carry, so
 * nobody looks like a manager or moderator. `colors`: one for a plain color, top to bottom for a gradient.
 */
/**
 * Oda giriş müzikleri (owners, 29 Nov 2026: the team makes the sounds): short original tunes made for the app (no
 * licence needed, app/assets/sounds/rutbe-giris-*.wav), at most 4 seconds. The person picks one (none until they do).
 */
export const ENTRY_MUSICS = [
  { key: 'zafer', name: 'Zafer' },
  { key: 'kristal', name: 'Kristal' },
  { key: 'saray', name: 'Saray' },
  { key: 'yildiz', name: 'Yıldız' },
  { key: 'davul', name: 'Davul' },
];
/**
 * Kişiselleştirilmiş giriş efekti (RANK_CUSTOM_ENTRY_EFFECT): the templates a Dük picks from (app components/fx/entry's
 * own banners, which every app since the shop's entry effects draws), the colours (top to bottom of the banner) and the
 * longest line. The line passes the contact filter and staff approve the whole before rooms show it.
 */
export const CUSTOM_ENTRY_TEMPLATES = [
  { key: 'tac', name: 'Taç' },
  { key: 'aslan', name: 'Aslan' },
  { key: 'saray', name: 'Saray' },
  { key: 'anka', name: 'Anka' },
  { key: 'gemi', name: 'Gemi' },
];
export const CUSTOM_ENTRY_COLORS = [
  { key: 'altin', name: 'Altın', colors: ['#B45309', '#FCD34D'] },
  { key: 'gul', name: 'Gül', colors: ['#BE123C', '#F472B6'] },
  { key: 'gece', name: 'Gece', colors: ['#1E3A8A', '#60A5FA'] },
  { key: 'zumrut', name: 'Zümrüt', colors: ['#065F46', '#34D399'] },
  { key: 'yakut', name: 'Yakut', colors: ['#7F1D1D', '#F87171'] },
  { key: 'gumus', name: 'Gümüş', colors: ['#334155', '#CBD5E1'] },
];
export const CUSTOM_ENTRY_MAX = 30;
export const NAME_STYLES = [
  { key: 'rose', name: 'Gül', kind: 'color', minTier: 1, colors: ['#FF7EB3'] },
  { key: 'sky', name: 'Gökyüzü', kind: 'color', minTier: 1, colors: ['#6EC8FF'] },
  { key: 'emblem', name: 'Simgeli', kind: 'emblem', minTier: 1, colors: [] },
  { key: 'gold', name: 'Altın', kind: 'gradient', minTier: 2, colors: ['#f5e3ae', '#f0d494', '#e8bf78', '#e0ae64', '#d89f55'] },
  { key: 'sunset', name: 'Gün batımı', kind: 'gradient', minTier: 3, colors: ['#FFD36E', '#FFB067', '#FF8A73', '#FF6F91'] },
  { key: 'aurora', name: 'Kutup ışığı', kind: 'gradient', minTier: 4, colors: ['#7CF7D4', '#6EE0F0', '#6EC8FF', '#B892FF'] },
  { key: 'glow', name: 'Işıltı', kind: 'glow', minTier: 5, colors: ['#FFF4DE', '#F5D7A1'] },
];

/**
 * Rütbe Emojileri (RANK_PREMIUM_EMOJI, rank-emoji.mjs): the 20 the team drew (tools/rank-art.py), in the order they
 * open, each [id, name, the emoji text lines and older apps fall back to]; a tier opens the first N (its quota).
 */
export const RANK_EMOJI = Object.freeze(
  [
    ['rutbe-kalkan', 'Şövalye Kalkanı', '🛡️'],
    ['rutbe-kilic', 'Çapraz Kılıç', '⚔️'],
    ['rutbe-gul', 'Saray Gülü', '🌹'],
    ['rutbe-yildiz', 'Altın Yıldız', '⭐'],
    ['rutbe-defne', 'Defne Tacı', '🌿'],
    ['rutbe-kupa', 'Zafer Kupası', '🏆'],
    ['rutbe-muhur', 'Kraliyet Mührü', '📜'],
    ['rutbe-sancak', 'Sancak', '🚩'],
    ['rutbe-kale', 'Kale', '🏰'],
    ['rutbe-asa', 'Asa', '🪄'],
    ['rutbe-yuzuk', 'Mühür Yüzüğü', '💍'],
    ['rutbe-elmas', 'Elmas', '💎'],
    ['rutbe-kalp', 'Kanatlı Kalp', '💖'],
    ['rutbe-fener', 'Saray Feneri', '🏮'],
    ['rutbe-arma', 'Hanedan Arması', '🛡️'],
    ['rutbe-kure', 'Hükümdar Küresi', '🔮'],
    ['rutbe-taht', 'Taht', '👑'],
    ['rutbe-tac', 'Altın Taç', '👑'],
    ['rutbe-hanedan', 'Hanedan', '⚜️'],
    ['rutbe-gorkem', 'Görkem', '✨'],
  ].map(([id, name, emoji]) => Object.freeze({ id, name, emoji })),
);
