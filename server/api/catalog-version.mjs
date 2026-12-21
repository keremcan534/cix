// The catalog's version: GET /api/catalog's `v` and GET /api/config's, summed here once. A phone reads the whole catalog
// again whenever the config's `v` differs from its catalog's (app lib/remote-control.ts), so a part only one of them
// added made every phone, older ones too, download it on each config read (the rocket's videos were left out of the
// config's until Dec 2026).
import { autoWordsRev } from './auto-words.mjs';
import { bondLooksRev } from './bond-looks.mjs';
import { calendarRev } from './calendar.mjs';
import { customGiftsRev, rocketGiftsRev } from './custom-gifts.mjs';
import { emojiRev } from './emoji.mjs';
import { levelsRev } from './levels.mjs';
import { luckyArtRev } from './lucky-art.mjs';
import { markKindsRev } from './mark-kinds.mjs';
import { roomBgsRev } from './room-bgs.mjs';
import { rocketVideosRev } from './room-rocket-videos.mjs';
import { shopItemsRev } from './shop-items.mjs';

/**
 * Grows with every live settings save (`s`, live-settings.mjs live()), every change in Yönetim › Hediyeler (its İz
 * türleri too), Emojiler, Mağaza, Oda arka planı and Bağ işaretleri, every Seviye ayarları save, every Oda roketi
 * launch video and every change in Takvim ve Özel Günler, a season opening or closing too, and every Şanslı package's
 * icon or video (lucky-art.mjs), and every translation of a name (auto-words.mjs), and every change in which
 * rocket-only gifts the phones must know (custom-gifts.mjs setRocketGifts).
 */
export const catalogV = (s) => s.v + customGiftsRev() + rocketGiftsRev() + emojiRev() + levelsRev() + shopItemsRev() + rocketVideosRev() + markKindsRev() + bondLooksRev() + roomBgsRev() + calendarRev() + luckyArtRev() + autoWordsRev();
