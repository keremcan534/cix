// Rütbe ayrıcalıkları as the app knows them without a server (the demo) and the username styles it draws (server:
// server/api/rank-catalog.mjs; tests/rank.test.ts fails on drift). A live build reads each right's state from the
// server (GET /api/ranks/me/privileges); the styles' colors are drawn from here, the server only names the one worn.

export type RankCategory = 'identity' | 'profile' | 'room' | 'chat' | 'gifts' | 'family' | 'collection';
export const RANK_CATEGORIES: { key: RankCategory; name: string }[] = [
  { key: 'identity', name: 'Kimlik ve Prestij' },
  { key: 'profile', name: 'Profil Kişiselleştirme' },
  { key: 'room', name: 'Sesli Oda Ayrıcalıkları' },
  { key: 'chat', name: 'Sohbet Ayrıcalıkları' },
  { key: 'gifts', name: 'Hediyeler ve Emojiler' },
  { key: 'family', name: 'Aile Ayrıcalıkları' },
  { key: 'collection', name: 'Özel Koleksiyonlar' },
];

export type RankQuotaType = 'none' | 'catalog' | 'days' | 'daily' | 'active_assignments';
/** A right as the demo shows it: from which tier it opens (null: none), whether it is built, whether one can turn it off. */
export type RankPrivilegeDef = { key: string; name: string; description: string; /** Rütbe Ayrıcalıklarım's switch words, where the right has its own. */ switchName?: string; switchDescription?: string; category: RankCategory; quotaType: RankQuotaType; from: number | null; built: boolean; toggle: boolean };

/** The owners' matrix (§4), each right's lowest tier; `built` as the server marks it (ready or partial). */
export const RANK_PRIVILEGES: RankPrivilegeDef[] = [
  { key: 'RANK_BADGE', name: 'Rütbe rozeti', description: 'Adının yanında rütbe rozetin: profil, oda, mesajlar, sıralamalar.', switchName: 'Rütbemi göster', switchDescription: 'Kapatınca rozetin, çerçeven, balonun, giriş efektin, ad stilin gizlenir ve Rütbeliler listesinde görünmezsin.', category: 'identity', quotaType: 'none', from: 1, built: true, toggle: true },
  { key: 'RANK_AVATAR_FRAME', name: 'Özel profil çerçevesi', description: 'Rütbene özel profil çerçevesi; önizle, tak, çıkar.', category: 'identity', quotaType: 'none', from: 1, built: true, toggle: true },
  { key: 'RANK_USERNAME_STYLE', name: 'Özel kullanıcı adı stili', description: 'Renkli, altın tonlu ya da gradyan kullanıcı adı.', category: 'identity', quotaType: 'none', from: 1, built: true, toggle: true },
  { key: 'RANK_PROFILE_CARD', name: 'Özel profil kartı', description: 'Odada açılan kartında rütbe tasarımı.', category: 'identity', quotaType: 'none', from: 1, built: true, toggle: true },
  { key: 'RANK_PRIVILEGE_SETTINGS', name: 'Rütbe ayrıcalık ayarları', description: 'Rütbe Ayrıcalıklarım ekranı: her ayrıcalığı aç, kapat, özelleştir.', category: 'identity', quotaType: 'none', from: 1, built: true, toggle: false },
  { key: 'RANK_ENTRY_EFFECT', name: 'Rütbe giriş animasyonu', description: 'Odaya girişinde adın ve rütbenle giriş animasyonu.', category: 'room', quotaType: 'none', from: 1, built: true, toggle: true },
  { key: 'RANK_MEMBER_LIST', name: 'Rütbe kullanıcı listesi', description: 'Oda kullanıcı listesinde Rütbeliler sekmesinde görün.', category: 'room', quotaType: 'none', from: 1, built: true, toggle: true },
  { key: 'RANK_MIC_EFFECT', name: 'Rütbeye özel mikrofon efekti', description: 'Koltukta ve konuşurken rütbene özel efekt.', category: 'room', quotaType: 'none', from: 1, built: true, toggle: true },
  { key: 'RANK_DYNAMIC_ROOM_COVER', name: 'Dinamik oda kapağı', description: 'Sahibi olduğun odalarda hareketli kapak; aynı anda en fazla kotan kadar oda.', category: 'room', quotaType: 'active_assignments', from: 3, built: true, toggle: false },
  { key: 'RANK_ROOM_WELCOME_MESSAGE', name: 'Özel oda karşılama mesajı', description: 'Odana girenlere sistem mesajı olarak karşılama.', category: 'room', quotaType: 'none', from: 3, built: true, toggle: true },
  { key: 'RANK_CUSTOM_ROOM_BACKGROUND', name: 'Özel oda arka planı', description: 'Yetkili olduğun odalara özel arka plan; aynı anda en fazla kotan kadar oda.', category: 'room', quotaType: 'active_assignments', from: 4, built: true, toggle: false },
  { key: 'RANK_ROOM_ENTRY_MUSIC', name: 'Özel oda giriş müziği', description: 'Odaya girerken kısa, lisanslı bir giriş müziği.', category: 'room', quotaType: 'none', from: 4, built: true, toggle: true },
  { key: 'RANK_ANIMATED_AVATAR', name: 'Hareketli profil fotoğrafı', description: 'Kısa, sessiz, döngülü hareketli profil fotoğrafı.', category: 'profile', quotaType: 'none', from: 2, built: true, toggle: true },
  { key: 'RANK_PROFILE_BACKGROUND', name: 'Özel profil arka planı', description: 'Profilinde rütbene özel arka plan.', category: 'profile', quotaType: 'none', from: 2, built: true, toggle: true },
  { key: 'RANK_VISITOR_HISTORY', name: 'Profil ziyaretçi geçmişi', description: 'Profiline bakanları geriye dönük gör (gizli ziyaretler görünmez).', category: 'profile', quotaType: 'days', from: 2, built: true, toggle: false },
  { key: 'RANK_PROFILE_ANIMATION', name: 'Özel profil animasyonu', description: 'Profilinde hafif, kontrollü bir rütbe animasyonu.', category: 'profile', quotaType: 'none', from: 3, built: true, toggle: true },
  { key: 'RANK_CHAT_BUBBLE', name: 'Özel mesaj balonu', description: 'Mesajlarda ve aile sohbetinde rütbe balonu.', category: 'chat', quotaType: 'none', from: 2, built: true, toggle: true },
  { key: 'RANK_CHAT_THEME', name: 'Özel sohbet teması', description: 'Mesaj ekranında kendi göreceğin rütbe teması.', category: 'chat', quotaType: 'none', from: 2, built: true, toggle: true },
  { key: 'RANK_ROOM_TRANSLATION', name: 'Oda mesaj çevirisi', description: 'Oda mesajlarını "Çevir" ile çevir; günlük ek hak.', category: 'chat', quotaType: 'daily', from: 3, built: false, toggle: false },
  { key: 'RANK_PREMIUM_EMOJI', name: 'Özel hareketli emojiler', description: 'Rütbe Emojileri sekmesi; kademen yükseldikçe daha çok emoji.', category: 'gifts', quotaType: 'catalog', from: 1, built: true, toggle: false },
  { key: 'RANK_EXCLUSIVE_GIFT', name: 'Rütbeye özel hediyeler', description: 'Rütbe Hediyeleri kategorisi; jetonla gönderilir, rütbe ücretsiz yapmaz.', category: 'gifts', quotaType: 'none', from: 1, built: true, toggle: false },
  { key: 'RANK_FAMILY_TRANSLATION', name: 'Aile mesaj çevirisi', description: 'Aile sohbetinde "Çevir"; günlük ek hak.', category: 'family', quotaType: 'daily', from: 3, built: false, toggle: false },
  { key: 'RANK_FAMILY_EMBLEM', name: 'Gelişmiş Aile arması seçimi', description: 'Ailende arma yetkin varsa rütbe armaları.', category: 'family', quotaType: 'none', from: 4, built: true, toggle: false },
  { key: 'RANK_CUSTOM_ENTRY_EFFECT', name: 'Kişiselleştirilmiş giriş efekti', description: 'Hazır şablondan rengini ve yazını seç; onaydan sonra aktif.', category: 'collection', quotaType: 'none', from: 5, built: true, toggle: true },
  { key: 'RANK_EXCLUSIVE_GIFT_CATALOG', name: 'Özel Rütbe hediye kataloğu', description: 'En üst kademeye özel hediye kataloğu.', category: 'collection', quotaType: 'none', from: 5, built: true, toggle: false },
];

export type NameStyleKind = 'color' | 'gradient' | 'emblem' | 'glow';
/** Kullanıcı adı stilleri (§10), as the server lists them; `colors` top to bottom for a gradient. */
/** Oda giriş müzikleri (the server's ENTRY_MUSICS; components/rank/entry-music plays them). */
export const ENTRY_MUSICS: { key: string; name: string }[] = [
  { key: 'zafer', name: 'Zafer' },
  { key: 'kristal', name: 'Kristal' },
  { key: 'saray', name: 'Saray' },
  { key: 'yildiz', name: 'Yıldız' },
  { key: 'davul', name: 'Davul' },
];
export const NAME_STYLES: { key: string; name: string; kind: NameStyleKind; minTier: number; colors: string[] }[] = [
  { key: 'rose', name: 'Gül', kind: 'color', minTier: 1, colors: ['#FF7EB3'] },
  { key: 'sky', name: 'Gökyüzü', kind: 'color', minTier: 1, colors: ['#6EC8FF'] },
  { key: 'emblem', name: 'Simgeli', kind: 'emblem', minTier: 1, colors: [] },
  { key: 'gold', name: 'Altın', kind: 'gradient', minTier: 2, colors: ['#f5e3ae', '#f0d494', '#e8bf78', '#e0ae64', '#d89f55'] },
  { key: 'sunset', name: 'Gün batımı', kind: 'gradient', minTier: 3, colors: ['#FFD36E', '#FFB067', '#FF8A73', '#FF6F91'] },
  { key: 'aurora', name: 'Kutup ışığı', kind: 'gradient', minTier: 4, colors: ['#7CF7D4', '#6EE0F0', '#6EC8FF', '#B892FF'] },
  { key: 'glow', name: 'Işıltı', kind: 'glow', minTier: 5, colors: ['#FFF4DE', '#F5D7A1'] },
];
export const nameStyleOf = (key: string | null | undefined) => (key ? NAME_STYLES.find((x) => x.key === key) : undefined);

/**
 * Kişiselleştirilmiş giriş efekti (server/api/rank-catalog.mjs CUSTOM_ENTRY_*; tests/rank.test.ts fails on drift): the
 * templates (components/fx/entry banners), the banner colours and the longest line.
 */
export const CUSTOM_ENTRY_TEMPLATES: { key: string; name: string }[] = [
  { key: 'tac', name: 'Taç' },
  { key: 'aslan', name: 'Aslan' },
  { key: 'saray', name: 'Saray' },
  { key: 'anka', name: 'Anka' },
  { key: 'gemi', name: 'Gemi' },
];
export const CUSTOM_ENTRY_COLORS: { key: string; name: string; colors: [string, string] }[] = [
  { key: 'altin', name: 'Altın', colors: ['#B45309', '#FCD34D'] },
  { key: 'gul', name: 'Gül', colors: ['#BE123C', '#F472B6'] },
  { key: 'gece', name: 'Gece', colors: ['#1E3A8A', '#60A5FA'] },
  { key: 'zumrut', name: 'Zümrüt', colors: ['#065F46', '#34D399'] },
  { key: 'yakut', name: 'Yakut', colors: ['#7F1D1D', '#F87171'] },
  { key: 'gumus', name: 'Gümüş', colors: ['#334155', '#CBD5E1'] },
];
export const CUSTOM_ENTRY_MAX = 30;

/**
 * Rütbe Emojileri (RANK_PREMIUM_EMOJI; server/api/rank-catalog.mjs RANK_EMOJI, tests/rank.test.ts fails on drift): the
 * 20 in the order they open, a tier the first N. Their pictures and which are open come from the server (GET
 * /api/ranks/emoji); this list only names them, so a token in a message is known as a Rütbe emoji.
 */
export const RANK_EMOJI: { id: string; name: string; emoji: string }[] = [
  { id: 'rutbe-kalkan', name: 'Şövalye Kalkanı', emoji: '🛡️' },
  { id: 'rutbe-kilic', name: 'Çapraz Kılıç', emoji: '⚔️' },
  { id: 'rutbe-gul', name: 'Saray Gülü', emoji: '🌹' },
  { id: 'rutbe-yildiz', name: 'Altın Yıldız', emoji: '⭐' },
  { id: 'rutbe-defne', name: 'Defne Tacı', emoji: '🌿' },
  { id: 'rutbe-kupa', name: 'Zafer Kupası', emoji: '🏆' },
  { id: 'rutbe-muhur', name: 'Kraliyet Mührü', emoji: '📜' },
  { id: 'rutbe-sancak', name: 'Sancak', emoji: '🚩' },
  { id: 'rutbe-kale', name: 'Kale', emoji: '🏰' },
  { id: 'rutbe-asa', name: 'Asa', emoji: '🪄' },
  { id: 'rutbe-yuzuk', name: 'Mühür Yüzüğü', emoji: '💍' },
  { id: 'rutbe-elmas', name: 'Elmas', emoji: '💎' },
  { id: 'rutbe-kalp', name: 'Kanatlı Kalp', emoji: '💖' },
  { id: 'rutbe-fener', name: 'Saray Feneri', emoji: '🏮' },
  { id: 'rutbe-arma', name: 'Hanedan Arması', emoji: '🛡️' },
  { id: 'rutbe-kure', name: 'Hükümdar Küresi', emoji: '🔮' },
  { id: 'rutbe-taht', name: 'Taht', emoji: '👑' },
  { id: 'rutbe-tac', name: 'Altın Taç', emoji: '👑' },
  { id: 'rutbe-hanedan', name: 'Hanedan', emoji: '⚜️' },
  { id: 'rutbe-gorkem', name: 'Görkem', emoji: '✨' },
];
