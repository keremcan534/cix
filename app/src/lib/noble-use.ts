// Where each open Rütbe right is used (the Rütbe page's card for a right): one sentence, and the screen that has its
// switch when there is one. A right with no screen works on its own. Keyed by the right's server key (data/status
// NOBLE_RIGHTS `engine`, else `perk`); tests/noble-use.test.ts fails when an open right has no sentence here.

export type RightUse = { how: string; to?: 'privileges' | 'settings' | 'levels' };

export const RIGHT_USE: Record<string, RightUse> = {
  RANK_MEMBER_LIST: { how: 'Odadaki kişi listesinde Rütbeliler sekmesinde görünürsün.', to: 'privileges' },
  badge: { how: 'Nişanın odada, profilinde, mesajlarda ve sıralamalarda adının yanında görünür.', to: 'privileges' },
  entry_greeting: { how: 'Odaya girdiğinde adın ve rütbenle giriş gösterisi oynar.', to: 'privileges' },
  room_password: { how: 'Kendi odanda Oda Ayarları › Oda kilitli satırından şifre koyarsın.' },
  hide_levels: { how: 'Cömertlik ve Yankı seviyeni başkalarından gizlersin. Anahtarı Abonelik sekmesinin altında.', to: 'levels' },
  RANK_AVATAR_FRAME: { how: 'Rütbenin çerçevesi profil fotoğrafında görünür.', to: 'privileges' },
  RANK_EXCLUSIVE_GIFT: { how: 'Hediye panelinde Rütbe hediyeleri açılır; jetonla gönderilir.' },
  RANK_MIC_EFFECT: { how: 'Koltuktayken ve konuşurken rütbene özel mikrofon efekti görünür.', to: 'privileges' },
  RANK_PREMIUM_EMOJI: { how: 'Emoji panelinde Rütbe sekmesi: kademen yükseldikçe daha çok hareketli emoji açılır.' },
  RANK_CHAT_BUBBLE: { how: 'Mesajlarda ve aile sohbetinde yazıların rütbenin renginde görünür.', to: 'privileges' },
  RANK_PROFILE_CARD: { how: 'Odada adına dokununca açılan kartın rütbe tasarımıyla görünür.', to: 'privileges' },
  RANK_USERNAME_STYLE: { how: 'Adının rengini Ayrıcalıklarım ekranından seçersin.', to: 'privileges' },
  silent_visit: { how: 'Açıkken baktığın profillerde iz ve bildirim kalmaz. Rütbe Ayrıcalıklarım ya da Ayarlar › VIP ayrıcalıklarım\'dan açıp kapatabilirsin.', to: 'settings' },
  privacy_online: { how: 'Ayarlar › Gizlilik: çevrimiçi ve son görülme bilgini kapatırsın.', to: 'settings' },
  privacy_room: { how: 'Ayarlar › Gizlilik: bulunduğun odayı gizlersin.', to: 'settings' },
  privacy_global: { how: 'Ayarlar › Gizlilik: genel duyurularda adın görünmez.', to: 'settings' },
  privacy_marks: { how: 'Ayarlar › Gizlilik: profiline iz bırakılmasını kapatırsın.', to: 'settings' },
  privacy_profile: { how: 'Ayarlar › Gizlilik: profil bilgilerini yalnız takip ettiklerin görür.', to: 'settings' },
};
export const USE_BUTTON = { privileges: 'Ayrıcalıklarım', settings: 'Ayarlar’a git', levels: 'Aboneliğe git' } as const;

export const rightUseOf = (r: { engine?: string; perk?: string }): RightUse | undefined => RIGHT_USE[r.engine ?? ''] ?? RIGHT_USE[r.perk ?? ''];
