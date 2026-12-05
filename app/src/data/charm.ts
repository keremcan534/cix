// Yankı Seviyesi (charm level): Lv.0–50 from charm points, shown on every user. It reflects how much
// others engage with you and directly affects two things:
//   - earnings: a bonus on diamonds from received gifts (charmBonusPct),
//   - popularity: a higher place in Keşfet and suggestions (charmRankBoost).
// Points: 1 diamond received from gifts = 1 point, plus small amounts for likes on moments and
// one-to-one conversations (capped per day so they can't be farmed).
import { levelFromTable, type LevelPerk, type LevelTier } from '@/data/wealth';

/**
 * The owners' table (4 Dec 2026, server/api/profile-rules.mjs CHARM_XP): Lv.1 at 20 points, Lv.50 at 117.320.756. A
 * higher top than Cömertlik: received diamonds add up from many senders.
 */
export const CHARM_XP = [
  0, 20, 57, 114, 224, 431, 798, 1_451, 2_591, 4_546,
  7_837, 13_284, 22_140, 36_058, 57_667, 90_594, 139_845, 212_179, 316_513, 464_343,
  670_136, 951_651, 1_330_135, 1_830_309, 2_480_093, 3_310_000, 3_343_435, 3_411_668, 3_517_184, 3_663_733,
  3_856_561, 4_102_724, 4_411_532, 4_795_143, 5_269_388, 5_854_876, 6_578_512, 7_475_582, 8_592_623, 9_991_422,
  11_754_614, 13_993_588, 16_859_744, 20_560_664, 25_383_536, 31_729_420, 40_163_822, 51_492_080, 66_872_831, 87_990_567,
  117_320_756,
];
export const CHARM_MAX = CHARM_XP.length - 1;
export const charmLevelOf = (xp: number) => levelFromTable(CHARM_XP, xp);

export const CHARM_TIERS: LevelTier[] = [
  { from: 0, to: 5, name: 'Kıvılcım', icon: 'flash', colors: ['#94A3B8', '#334155'], ink: '#F8FAFC', art: 'yanki-simge-kivilcim', emblem: 'yanki-amblem-kivilcim', look: 'kivilcim' },
  { from: 6, to: 10, name: 'Işıltı', icon: 'sparkles', colors: ['#5EEAD4', '#115E59'], ink: '#F0FDFA', art: 'yanki-simge-isilti', emblem: 'yanki-amblem-isilti', look: 'isilti' },
  { from: 11, to: 15, name: 'Parıltı', icon: 'moon', colors: ['#FCD34D', '#92400E'], ink: '#FFFBEB', art: 'yanki-simge-parilti', emblem: 'yanki-amblem-parilti', look: 'parilti' },
  { from: 16, to: 20, name: 'Şafak', icon: 'heart', colors: ['#FB7185', '#9F1239'], ink: '#FFF1F2', art: 'yanki-simge-safak', emblem: 'yanki-amblem-safak', look: 'safak' },
  { from: 21, to: 25, name: 'Ay Işığı', icon: 'musical-notes', colors: ['#FB923C', '#9A3412'], ink: '#FFF7ED', art: 'yanki-simge-ay-isigi', emblem: 'yanki-amblem-ay-isigi', look: 'ay-isigi' },
  { from: 26, to: 30, name: 'Yıldız', icon: 'star', colors: ['#F472B6', '#831843'], ink: '#FDF2F8', art: 'yanki-simge-yildiz', emblem: 'yanki-amblem-yildiz', look: 'yildiz' },
  { from: 31, to: 35, name: 'Kutup Yıldızı', icon: 'color-palette', colors: ['#E879F9', '#86198F'], ink: '#FDF4FF', art: 'yanki-simge-kutup-yildizi', emblem: 'yanki-amblem-kutup-yildizi', look: 'kutup-yildizi' },
  { from: 36, to: 40, name: 'Gökkuşağı', icon: 'flower', colors: ['#F9A8D4', '#BE185D'], ink: '#500724', art: 'yanki-simge-gokkusagi', emblem: 'yanki-amblem-gokkusagi', look: 'gokkusagi' },
  { from: 41, to: 45, name: 'Kutup Işığı', icon: 'rose', colors: ['#EF4444', '#450A0A'], ink: '#FEF2F2', art: 'yanki-simge-kutup-isigi', emblem: 'yanki-amblem-kutup-isigi', look: 'kutup-isigi' },
  { from: 46, to: 50, name: 'Efsane Yankı', icon: 'diamond', colors: ['#C084FC', '#3B0764'], ink: '#FAF5FF', art: 'yanki-simge-efsane', emblem: 'yanki-amblem-efsane', look: 'efsane-yanki' },
];
export const charmTier = (level: number) => CHARM_TIERS.find((t) => level >= t.from && level <= t.to) ?? CHARM_TIERS[0];

/** Extra diamonds (%) on received gift diamonds. */
export const charmBonusPct = (level: number) => (level >= 46 ? 5 : level >= 36 ? 4 : level >= 26 ? 3 : level >= 16 ? 2 : level >= 6 ? 1 : 0);
/** Ranking weight in Keşfet and suggestions (0–50). */
export const charmRankBoost = (level: number) => level;

export const CHARM_PERKS: LevelPerk[] = [
  { key: 'badge', title: 'Yankı rozeti', detail: 'Profilinde ve Ana Sayfa kartında adının yanında', emoji: '🏅', art: 'ayricalik-cazibe-rozeti', from: 1, kind: 'privilege' },
  { key: 'rank', title: 'Ana Sayfa’da öne çıkma', detail: 'Çevrim içi kişiler arasında seviyen yüksekse daha üstte', emoji: '📈', art: 'ayricalik-kesfette-one-cikma', from: 1, kind: 'privilege' },
  { key: 'moments', title: 'Anlar’da paylaşım', detail: 'Anlar’a fotoğraf ve yazı paylaşabilirsin', emoji: '📸', art: 'ayricalik-kisisel-album-animasyonlu-gorsel', from: 5, kind: 'privilege' },
  { key: 'bonus', title: 'Kazanç bonusu', detail: 'Aldığın hediyelerin elmasına ek', emoji: '💎', art: 'ayricalik-kazanc-bonusu', from: 6, kind: 'privilege', soon: true },
  { key: 'bubble', title: 'Sohbet balonu', detail: 'Oda sohbetinde seviye renginde balon', emoji: '💬', art: 'ayricalik-sohbet-balonu', from: 6, kind: 'costume', soon: true },
  { key: 'medal', title: 'Yankı madalyası', detail: 'Profil vitrininde grubunun amblemi', emoji: '🎖️', art: 'ayricalik-cazibe-madalyasi', from: 11, kind: 'costume', soon: true },
  { key: 'entry', title: 'Giriş efekti', detail: 'Odaya girişte seviye renginde karşılama', emoji: '✨', art: 'ayricalik-giris-efekti', from: 11, kind: 'costume', soon: true },
  { key: 'wave', title: 'Mikrofon halkası', detail: 'Konuşurken seviye renginde ses halkası', emoji: '🎙️', art: 'ayricalik-mikrofon-dalgasi', from: 16, kind: 'costume', soon: true },
  { key: 'frame', title: 'Profil çerçevesi', detail: 'Grubunun renklerinde avatar çerçevesi', emoji: '🖼️', art: 'ayricalik-profil-cercevesi', from: 21, kind: 'costume', soon: true },
  { key: 'ride', title: 'Özel araç', detail: 'Odaya girişte gösterilen araç', emoji: '🛸', art: 'ayricalik-ozel-arac', from: 31, kind: 'costume', soon: true },
];
