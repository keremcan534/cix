// Stickers: one PNG per sticker of the sticker packs (data/catalog STICKER_PACKS), custom-drawn at 192 px
// (docs/GORSEL_URETIM_LISTESI.md §3 and §21, docs/CIKARTMA_URETIM_LISTESI.md), and the free Duygular, Müzik and Hamle
// packs (the emoji panel's Emoji tab): Google's Animated Noto Emoji as Lottie animations (CC BY 4.0), played by
// components/lottie-sticker. The dice's faces on a mic are the die pictures in assets/art. Stickers are
// what the packs sell; standard Unicode emoji are free and always drawn as text. A sticker travels as a token
// (lib/stickers), so typing an emoji never shows a paid sticker. Two files are duplicates and not wired:
// tepki-eglence-yerlere-yattim (= temel-kahkaha) and tepki-vip-kristal (= vip-elmas). Every other delivered sticker is
// in a pack (Ses Odası, Çay Ocağı, Duygular+, Kutlama and Maskot Hayvanlar; the §21 VIP emojis in VIP), so none waits
// for one. A new one goes into SRC below together with its pack (data/catalog, and server/api/catalog.mjs for a sold
// pack). The Penguen pack moves on every phone and the web: each sticker is a sheet of frames and a still (SPRITES,
// components/sprite-sticker), made from the designer's animated WebPs.
// Yönetim › Emojiler (server/api/emoji.mjs) may give a sticker another picture, or add stickers of its own, with no app
// update: their address comes with the catalog (lib/live/emoji-live stickerArt), a PNG/WebP drawn as an image or a
// Lottie animation played like the Duygular ones; such a picture wins over the app's own. Names and emoji come from
// there too.
import { useCallback, useContext, useState } from 'react';
import { Image, Platform, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/components/text';
import { LottieSticker, type StickerPlay } from '@/components/lottie-sticker';
import { StageDancer, type DancerArt } from '@/components/stage-dancer';
import { SpriteSticker, type SpriteArt } from '@/components/sprite-sticker';
import { StickersHidden } from '@/components/sticker-rest';
import { isStageSticker, liveSticker, stickerArt } from '@/lib/live/emoji-live';
import { bigEmojiSize, emojiOnlyCount, emojiRuns } from '@/lib/emoji-text';
import { mentionRuns } from '@/lib/room-mention';
import { STILL_AT } from '@/lib/emoji-panel';
import { MIRRORED_ART, MOVE_ART } from '@/lib/room-moves';
import { restsAtOnce } from '@/lib/sticker-play';
import { stickerIdOf, stickersOf as matchStickers, stickerText } from '@/lib/stickers';
import { colors, fonts, inMyTone } from '@/theme';

const SRC: Record<string, number> = {
  'temel-gulumseme': require('../../assets/reactions/tepki-temel-gulumseme.webp'),
  'temel-kahkaha': require('../../assets/reactions/tepki-temel-kahkaha.webp'),
  'temel-asik': require('../../assets/reactions/tepki-temel-asik.webp'),
  'temel-duygulandim': require('../../assets/reactions/tepki-temel-duygulandim.webp'),
  'temel-mutlu': require('../../assets/reactions/tepki-temel-mutlu.webp'),
  'temel-uzgun': require('../../assets/reactions/tepki-temel-uzgun.webp'),
  'temel-kizgin': require('../../assets/reactions/tepki-temel-kizgin.webp'),
  'temel-begendim': require('../../assets/reactions/tepki-temel-begendim.webp'),
  'temel-tesekkurler': require('../../assets/reactions/tepki-temel-tesekkurler.webp'),
  'temel-selam': require('../../assets/reactions/tepki-temel-selam.webp'),
  'temel-dusunuyorum': require('../../assets/reactions/tepki-temel-dusunuyorum.webp'),
  'temel-uykulu': require('../../assets/reactions/tepki-temel-uykulu.webp'),
  'eglence-cilgin': require('../../assets/reactions/tepki-eglence-cilgin.webp'),
  'eglence-havali': require('../../assets/reactions/tepki-eglence-havali.webp'),
  'eglence-parti': require('../../assets/reactions/tepki-eglence-parti.webp'),
  'eglence-palyaco': require('../../assets/reactions/tepki-eglence-palyaco.webp'),
  'eglence-hayalet': require('../../assets/reactions/tepki-eglence-hayalet.webp'),
  'eglence-ters-gulus': require('../../assets/reactions/tepki-eglence-ters-gulus.webp'),
  'eglence-beynim-yandi': require('../../assets/reactions/tepki-eglence-beynim-yandi.webp'),
  'ask-kalp': require('../../assets/reactions/tepki-ask-kalp.png'),
  'ask-iki-kalp': require('../../assets/reactions/tepki-ask-iki-kalp.webp'),
  'ask-opucuk': require('../../assets/reactions/tepki-ask-opucuk.png'),
  'ask-kalp-eller': require('../../assets/reactions/tepki-ask-kalp-eller.webp'),
  'ask-oklu-kalp': require('../../assets/reactions/tepki-ask-oklu-kalp.webp'),
  'ask-opucuk-at': require('../../assets/reactions/tepki-ask-opucuk-at.webp'),
  'ask-gul': require('../../assets/reactions/tepki-ask-gul.webp'),
  'ask-donen-kalpler': require('../../assets/reactions/tepki-ask-donen-kalpler.webp'),
  'hayvanlar-kopek': require('../../assets/reactions/tepki-hayvanlar-kopek.webp'),
  'hayvanlar-kedi': require('../../assets/reactions/tepki-hayvanlar-kedi.webp'),
  'hayvanlar-tilki': require('../../assets/reactions/tepki-hayvanlar-tilki.webp'),
  'hayvanlar-panda': require('../../assets/reactions/tepki-hayvanlar-panda.webp'),
  'hayvanlar-kurbaga': require('../../assets/reactions/tepki-hayvanlar-kurbaga.webp'),
  'hayvanlar-tek-boynuzlu-at': require('../../assets/reactions/tepki-hayvanlar-tek-boynuzlu-at.webp'),
  'hayvanlar-penguen': require('../../assets/reactions/tepki-hayvanlar-penguen.webp'),
  'hayvanlar-ari': require('../../assets/reactions/tepki-hayvanlar-ari.webp'),
  'vip-tac': require('../../assets/reactions/tepki-vip-tac.webp'),
  'vip-elmas': require('../../assets/reactions/tepki-vip-elmas.webp'),
  'vip-ates': require('../../assets/reactions/tepki-vip-ates.png'),
  'vip-isilti': require('../../assets/reactions/tepki-vip-isilti.png'),
  'vip-kupa': require('../../assets/reactions/tepki-vip-kupa.png'),
  'vip-aslan': require('../../assets/reactions/tepki-vip-aslan.webp'),
  'vip-zambak-armasi': require('../../assets/reactions/tepki-vip-zambak-armasi.webp'),
  'vip-tacli-kalp': require('../../assets/reactions/tepki-vip-tacli-kalp.png'),
  'vip-altin-mikrofon': require('../../assets/reactions/tepki-vip-altin-mikrofon.png'),
  'vip-kristal-gul': require('../../assets/reactions/tepki-vip-kristal-gul.png'),
  'vip-altin-alkis': require('../../assets/reactions/tepki-vip-altin-alkis.png'),
  'vip-alevli-elmas': require('../../assets/reactions/tepki-vip-alevli-elmas.png'),
  'vip-saygi-selami': require('../../assets/reactions/tepki-vip-saygi-selami.png'),
  'vip-monoklu-goz-kirpma': require('../../assets/reactions/tepki-vip-monoklu-goz-kirpma.png'),
  'vip-uykulu-hilal': require('../../assets/reactions/tepki-vip-uykulu-hilal.png'),
  'animasyonlu-havai-fisek': require('../../assets/reactions/tepki-animasyonlu-havai-fisek.png'),
  'animasyonlu-maytap': require('../../assets/reactions/tepki-animasyonlu-maytap.png'),
  'animasyonlu-gokkusagi': require('../../assets/reactions/tepki-animasyonlu-gokkusagi.webp'),
  'animasyonlu-patlama': require('../../assets/reactions/tepki-animasyonlu-patlama.png'),
  'animasyonlu-konfeti': require('../../assets/reactions/tepki-animasyonlu-konfeti.png'),
  'animasyonlu-disko-topu': require('../../assets/reactions/tepki-animasyonlu-disko-topu.webp'),
  'oda-alkis': require('../../assets/reactions/tepki-oda-alkis.png'),
  'oda-saskin': require('../../assets/reactions/tepki-oda-saskin.webp'),
  // Ses Odası
  'oda-mikrofonda': require('../../assets/reactions/tepki-oda-mikrofonda.png'),
  'oda-soz-istiyorum': require('../../assets/reactions/tepki-oda-soz-istiyorum.png'),
  'oda-sessizdeyim': require('../../assets/reactions/tepki-oda-sessizdeyim.png'),
  'oda-kulakligi-taktim': require('../../assets/reactions/tepki-oda-kulakligi-taktim.png'),
  'oda-alkis-yagmuru': require('../../assets/reactions/tepki-oda-alkis-yagmuru.png'),
  'oda-pk-hazir': require('../../assets/reactions/tepki-oda-pk-hazir.png'),
  'oda-dj': require('../../assets/reactions/tepki-oda-dj.png'),
  'oda-sahne-senin': require('../../assets/reactions/tepki-oda-sahne-senin.png'),
  // Çay Ocağı
  'cay-cay-ister-misin': require('../../assets/reactions/tepki-cay-cay-ister-misin.png'),
  'cay-simit': require('../../assets/reactions/tepki-cay-simit.png'),
  'cay-turk-kahvesi': require('../../assets/reactions/tepki-cay-turk-kahvesi.png'),
  'cay-nazar': require('../../assets/reactions/tepki-cay-nazar.png'),
  'cay-lokum': require('../../assets/reactions/tepki-cay-lokum.png'),
  'cay-afiyet-olsun': require('../../assets/reactions/tepki-cay-afiyet-olsun.png'),
  'cay-kolay-gelsin': require('../../assets/reactions/tepki-cay-kolay-gelsin.png'),
  'cay-gecmis-olsun': require('../../assets/reactions/tepki-cay-gecmis-olsun.png'),
  // Duygular+
  'duygu-utandim': require('../../assets/reactions/tepki-duygu-utandim.png'),
  'duygu-kiskandim': require('../../assets/reactions/tepki-duygu-kiskandim.png'),
  'duygu-eridim': require('../../assets/reactions/tepki-duygu-eridim.png'),
  'duygu-sinirden-buhar': require('../../assets/reactions/tepki-duygu-sinirden-buhar.png'),
  'duygu-sevincten-agliyorum': require('../../assets/reactions/tepki-duygu-sevincten-agliyorum.png'),
  'duygu-kalbim-kirildi': require('../../assets/reactions/tepki-duygu-kalbim-kirildi.png'),
  'duygu-sabah-kahvesi': require('../../assets/reactions/tepki-duygu-sabah-kahvesi.png'),
  'duygu-kafam-karisik': require('../../assets/reactions/tepki-duygu-kafam-karisik.png'),
  // Kutlama
  'kutlama-dogum-gunu': require('../../assets/reactions/tepki-kutlama-dogum-gunu.png'),
  'kutlama-tebrikler': require('../../assets/reactions/tepki-kutlama-tebrikler.png'),
  'kutlama-sampanya': require('../../assets/reactions/tepki-kutlama-sampanya.png'),
  'kutlama-hediye-acti': require('../../assets/reactions/tepki-kutlama-hediye-acti.png'),
  'kutlama-yildiz': require('../../assets/reactions/tepki-kutlama-yildiz.png'),
  'kutlama-madalya': require('../../assets/reactions/tepki-kutlama-madalya.png'),
  'kutlama-dans': require('../../assets/reactions/tepki-kutlama-dans.png'),
  'kutlama-havai-fisek': require('../../assets/reactions/tepki-kutlama-havai-fisek.png'),
  // Maskot Hayvanlar
  'kostum-kedi': require('../../assets/reactions/tepki-kostum-kedi.png'),
  'kostum-ayi': require('../../assets/reactions/tepki-kostum-ayi.png'),
  'kostum-tavsan': require('../../assets/reactions/tepki-kostum-tavsan.png'),
  'kostum-dinozor': require('../../assets/reactions/tepki-kostum-dinozor.png'),
  'kostum-ari': require('../../assets/reactions/tepki-kostum-ari.png'),
  'kostum-penguen': require('../../assets/reactions/tepki-kostum-penguen.png'),
  'kostum-tilki': require('../../assets/reactions/tepki-kostum-tilki.png'),
  'kostum-aslan': require('../../assets/reactions/tepki-kostum-aslan.png'),
  // The face a Hamle die landed on (lib/room-moves diceFace).
  'hamle-zar-1': require('../../assets/art/zar-zar-yuzu-1.webp'),
  'hamle-zar-2': require('../../assets/art/zar-zar-yuzu-2.webp'),
  'hamle-zar-3': require('../../assets/art/zar-zar-yuzu-3.webp'),
  'hamle-zar-4': require('../../assets/art/zar-zar-yuzu-4.webp'),
  'hamle-zar-5': require('../../assets/art/zar-zar-yuzu-5.webp'),
  'hamle-zar-6': require('../../assets/art/zar-zar-yuzu-6.webp'),
};

/** The animated stickers (Duygular): each animation is read only when it is first drawn (it is code-sized data). */
const ANIM: Record<string, () => object> = {
  'duygu-kahkaha': () => require('../../assets/reactions/duygu/duygu-kahkaha.json'),
  'duygu-yerlere-yattim': () => require('../../assets/reactions/duygu/duygu-yerlere-yattim.json'),
  'duygu-sirit': () => require('../../assets/reactions/duygu/duygu-sirit.json'),
  'duygu-asik': () => require('../../assets/reactions/duygu/duygu-asik.json'),
  'duygu-opucuk': () => require('../../assets/reactions/duygu/duygu-opucuk.json'),
  'duygu-sevgi': () => require('../../assets/reactions/duygu/duygu-sevgi.json'),
  'duygu-kalbim': () => require('../../assets/reactions/duygu/duygu-kalbim.json'),
  'duygu-yanan-kalp': () => require('../../assets/reactions/duygu/duygu-yanan-kalp.json'),
  'duygu-havali': () => require('../../assets/reactions/duygu/duygu-havali.json'),
  'duygu-goz-kirp': () => require('../../assets/reactions/duygu/duygu-goz-kirp.json'),
  'duygu-sarildim': () => require('../../assets/reactions/duygu/duygu-sarildim.json'),
  'duygu-yalvaris': () => require('../../assets/reactions/duygu/duygu-yalvaris.json'),
  'duygu-duygulandim': () => require('../../assets/reactions/duygu/duygu-duygulandim.json'),
  'duygu-hungur': () => require('../../assets/reactions/duygu/duygu-hungur.json'),
  'duygu-uyudum': () => require('../../assets/reactions/duygu/duygu-uyudum.json'),
  'duygu-of-ya': () => require('../../assets/reactions/duygu/duygu-of-ya.json'),
  'duygu-olamaz': () => require('../../assets/reactions/duygu/duygu-olamaz.json'),
  'duygu-dusunceli': () => require('../../assets/reactions/duygu/duygu-dusunceli.json'),
  'duygu-afalladim': () => require('../../assets/reactions/duygu/duygu-afalladim.json'),
  'duygu-beyin-yakti': () => require('../../assets/reactions/duygu/duygu-beyin-yakti.json'),
  'duygu-parti': () => require('../../assets/reactions/duygu/duygu-parti.json'),
  'duygu-alkis': () => require('../../assets/reactions/duygu/duygu-alkis.json'),
  'duygu-super': () => require('../../assets/reactions/duygu/duygu-super.json'),
  'duygu-alev': () => require('../../assets/reactions/duygu/duygu-alev.json'),
  'duygu-sinirli': () => require('../../assets/reactions/duygu/duygu-sinirli.json'),
  'duygu-sus': () => require('../../assets/reactions/duygu/duygu-sus.json'),
  'duygu-yildiz-goz': () => require('../../assets/reactions/duygu/duygu-yildiz-goz.json'),
  'duygu-eriyorum': () => require('../../assets/reactions/duygu/duygu-eriyorum.json'),
  'duygu-selam-dur': () => require('../../assets/reactions/duygu/duygu-selam-dur.json'),
  'duygu-deli-dolu': () => require('../../assets/reactions/duygu/duygu-deli-dolu.json'),
  'duygu-kikirdama': () => require('../../assets/reactions/duygu/duygu-kikirdama.json'),
  'duygu-yuz-numara': () => require('../../assets/reactions/duygu/duygu-yuz-numara.json'),
  'duygu-neseli': () => require('../../assets/reactions/duygu/duygu-neseli.json'),
  'duygu-tatli': () => require('../../assets/reactions/duygu/duygu-tatli.json'),
  'duygu-agzim-sulandi': () => require('../../assets/reactions/duygu/duygu-agzim-sulandi.json'),
  'duygu-muzip': () => require('../../assets/reactions/duygu/duygu-muzip.json'),
  'duygu-esniyorum': () => require('../../assets/reactions/duygu/duygu-esniyorum.json'),
  'duygu-goz-ucuyla': () => require('../../assets/reactions/duygu/duygu-goz-ucuyla.json'),
  'duygu-basim-dondu': () => require('../../assets/reactions/duygu/duygu-basim-dondu.json'),
  'duygu-dondum': () => require('../../assets/reactions/duygu/duygu-dondum.json'),
  'duygu-igrenc': () => require('../../assets/reactions/duygu/duygu-igrenc.json'),
  'duygu-hapsu': () => require('../../assets/reactions/duygu/duygu-hapsu.json'),
  'duygu-hastayim': () => require('../../assets/reactions/duygu/duygu-hastayim.json'),
  'duygu-kaka': () => require('../../assets/reactions/duygu/duygu-kaka.json'),
  'duygu-seytan': () => require('../../assets/reactions/duygu/duygu-seytan.json'),
  'duygu-hayalet': () => require('../../assets/reactions/duygu/duygu-hayalet.json'),
  'duygu-duymadim': () => require('../../assets/reactions/duygu/duygu-duymadim.json'),
  'duygu-soylemem': () => require('../../assets/reactions/duygu/duygu-soylemem.json'),
  'duygu-kavga': () => require('../../assets/reactions/duygu/duygu-kavga.json'),
  // The kiss mark is the Hamle's flying kiss (the same Noto animation).
  'duygu-dudak': () => require('../../assets/reactions/duygu/hamle-opucuk.json'),
  'muzik-dans': () => require('../../assets/reactions/duygu/muzik-dans.json'),
  'muzik-disko': () => require('../../assets/reactions/duygu/muzik-disko.json'),
  'muzik-eller-havaya': () => require('../../assets/reactions/duygu/muzik-eller-havaya.json'),
  'muzik-rock': () => require('../../assets/reactions/duygu/muzik-rock.json'),
  'muzik-notalar': () => require('../../assets/reactions/duygu/muzik-notalar.json'),
  'muzik-konfeti': () => require('../../assets/reactions/duygu/muzik-konfeti.json'),
  'muzik-davul': () => require('../../assets/reactions/duygu/muzik-davul.json'),
  'muzik-gitar': () => require('../../assets/reactions/duygu/muzik-gitar.json'),
  'muzik-marakas': () => require('../../assets/reactions/duygu/muzik-marakas.json'),
  'muzik-trompet': () => require('../../assets/reactions/duygu/muzik-trompet.json'),
  'muzik-saksafon': () => require('../../assets/reactions/duygu/muzik-saksafon.json'),
  'muzik-keman': () => require('../../assets/reactions/duygu/muzik-keman.json'),
  'hamle-yumruk-sol': () => require('../../assets/reactions/duygu/hamle-yumruk-sol.json'),
  'hamle-yumruk-sag': () => require('../../assets/reactions/duygu/hamle-yumruk-sag.json'),
  'hamle-zar': () => require('../../assets/reactions/duygu/hamle-zar.json'),
  'hamle-tas': () => require('../../assets/reactions/duygu/hamle-tas.json'),
  'hamle-kagit': () => require('../../assets/reactions/duygu/hamle-kagit.json'),
  'hamle-makas': () => require('../../assets/reactions/duygu/hamle-makas.json'),
  'hamle-carpma': () => require('../../assets/reactions/duygu/hamle-carpma.json'),
  'hamle-opucuk': () => require('../../assets/reactions/duygu/hamle-opucuk.json'),
  // Hamle picks that share another sticker's art: the kiss to either side is the blowing kiss (the left one drawn
  // turned round, lib/room-moves MIRRORED_ART), in the panel and on the mic alike; Taş Kağıt Makas shows its fist.
  'hamle-opucuk-sol': () => require('../../assets/reactions/duygu/duygu-opucuk.json'),
  'hamle-opucuk-sag': () => require('../../assets/reactions/duygu/duygu-opucuk.json'),
  'hamle-tkm': () => require('../../assets/reactions/duygu/hamle-tas.json'),
  // Our own (21 Dec 2026, drawn with Codex and moved part by part, emoji-lottie): two Duygular and three Hamle throws,
  // each drawn facing right (the left one turned round, MIRRORED_ART), with what flies and what lands.
  'duygu-gul': () => require('../../assets/reactions/duygu/duygu-gul.json'),
  'duygu-gokkusagi': () => require('../../assets/reactions/duygu/duygu-gokkusagi.json'),
  'hamle-tukur-sol': () => require('../../assets/reactions/duygu/hamle-tukur.json'),
  'hamle-tukur-sag': () => require('../../assets/reactions/duygu/hamle-tukur.json'),
  'hamle-tekme-sol': () => require('../../assets/reactions/duygu/hamle-tekme.json'),
  'hamle-tekme-sag': () => require('../../assets/reactions/duygu/hamle-tekme.json'),
  'hamle-nazar-sol': () => require('../../assets/reactions/duygu/hamle-nazar.json'),
  'hamle-nazar-sag': () => require('../../assets/reactions/duygu/hamle-nazar.json'),
  'hamle-damla': () => require('../../assets/reactions/duygu/hamle-damla.json'),
  'hamle-sicrama': () => require('../../assets/reactions/duygu/hamle-sicrama.json'),
  'hamle-ayak-sol': () => require('../../assets/reactions/duygu/hamle-ayak.json'),
  'hamle-ayak-sag': () => require('../../assets/reactions/duygu/hamle-ayak.json'),
  'hamle-boncuk': () => require('../../assets/reactions/duygu/hamle-boncuk.json'),
  'hamle-pirilti': () => require('../../assets/reactions/duygu/hamle-pirilti.json'),
};
/**
 * Each of those standing still, as a picture (scripts/emoji-stills.mjs, its first frame): the emoji panel shows a page of
 * them at once, and as animations every one was written out, sent over and unpacked before the page could show (76 of
 * them, 5.4 MB, each time the Emoji tab opened).
 */
const ANIM_STILL: Record<string, number> = {
  'duygu-kahkaha': require('../../assets/reactions/duygu/duygu-kahkaha.webp'),
  'duygu-yerlere-yattim': require('../../assets/reactions/duygu/duygu-yerlere-yattim.webp'),
  'duygu-sirit': require('../../assets/reactions/duygu/duygu-sirit.webp'),
  'duygu-asik': require('../../assets/reactions/duygu/duygu-asik.webp'),
  'duygu-opucuk': require('../../assets/reactions/duygu/duygu-opucuk.webp'),
  'duygu-sevgi': require('../../assets/reactions/duygu/duygu-sevgi.webp'),
  'duygu-kalbim': require('../../assets/reactions/duygu/duygu-kalbim.webp'),
  'duygu-yanan-kalp': require('../../assets/reactions/duygu/duygu-yanan-kalp.webp'),
  'duygu-havali': require('../../assets/reactions/duygu/duygu-havali.webp'),
  'duygu-goz-kirp': require('../../assets/reactions/duygu/duygu-goz-kirp.webp'),
  'duygu-sarildim': require('../../assets/reactions/duygu/duygu-sarildim.webp'),
  'duygu-yalvaris': require('../../assets/reactions/duygu/duygu-yalvaris.webp'),
  'duygu-duygulandim': require('../../assets/reactions/duygu/duygu-duygulandim.webp'),
  'duygu-hungur': require('../../assets/reactions/duygu/duygu-hungur.webp'),
  'duygu-uyudum': require('../../assets/reactions/duygu/duygu-uyudum.webp'),
  'duygu-of-ya': require('../../assets/reactions/duygu/duygu-of-ya.webp'),
  'duygu-olamaz': require('../../assets/reactions/duygu/duygu-olamaz.webp'),
  'duygu-dusunceli': require('../../assets/reactions/duygu/duygu-dusunceli.webp'),
  'duygu-afalladim': require('../../assets/reactions/duygu/duygu-afalladim.webp'),
  'duygu-beyin-yakti': require('../../assets/reactions/duygu/duygu-beyin-yakti.webp'),
  'duygu-parti': require('../../assets/reactions/duygu/duygu-parti.webp'),
  'duygu-alkis': require('../../assets/reactions/duygu/duygu-alkis.webp'),
  'duygu-super': require('../../assets/reactions/duygu/duygu-super.webp'),
  'duygu-alev': require('../../assets/reactions/duygu/duygu-alev.webp'),
  'duygu-sinirli': require('../../assets/reactions/duygu/duygu-sinirli.webp'),
  'duygu-sus': require('../../assets/reactions/duygu/duygu-sus.webp'),
  'duygu-yildiz-goz': require('../../assets/reactions/duygu/duygu-yildiz-goz.webp'),
  'duygu-eriyorum': require('../../assets/reactions/duygu/duygu-eriyorum.webp'),
  'duygu-selam-dur': require('../../assets/reactions/duygu/duygu-selam-dur.webp'),
  'duygu-deli-dolu': require('../../assets/reactions/duygu/duygu-deli-dolu.webp'),
  'duygu-kikirdama': require('../../assets/reactions/duygu/duygu-kikirdama.webp'),
  'duygu-yuz-numara': require('../../assets/reactions/duygu/duygu-yuz-numara.webp'),
  'duygu-neseli': require('../../assets/reactions/duygu/duygu-neseli.webp'),
  'duygu-tatli': require('../../assets/reactions/duygu/duygu-tatli.webp'),
  'duygu-agzim-sulandi': require('../../assets/reactions/duygu/duygu-agzim-sulandi.webp'),
  'duygu-muzip': require('../../assets/reactions/duygu/duygu-muzip.webp'),
  'duygu-esniyorum': require('../../assets/reactions/duygu/duygu-esniyorum.webp'),
  'duygu-goz-ucuyla': require('../../assets/reactions/duygu/duygu-goz-ucuyla.webp'),
  'duygu-basim-dondu': require('../../assets/reactions/duygu/duygu-basim-dondu.webp'),
  'duygu-dondum': require('../../assets/reactions/duygu/duygu-dondum.webp'),
  'duygu-igrenc': require('../../assets/reactions/duygu/duygu-igrenc.webp'),
  'duygu-hapsu': require('../../assets/reactions/duygu/duygu-hapsu.webp'),
  'duygu-hastayim': require('../../assets/reactions/duygu/duygu-hastayim.webp'),
  'duygu-kaka': require('../../assets/reactions/duygu/duygu-kaka.webp'),
  'duygu-seytan': require('../../assets/reactions/duygu/duygu-seytan.webp'),
  'duygu-hayalet': require('../../assets/reactions/duygu/duygu-hayalet.webp'),
  'duygu-duymadim': require('../../assets/reactions/duygu/duygu-duymadim.webp'),
  'duygu-soylemem': require('../../assets/reactions/duygu/duygu-soylemem.webp'),
  'duygu-kavga': require('../../assets/reactions/duygu/duygu-kavga.webp'),
  'duygu-dudak': require('../../assets/reactions/duygu/hamle-opucuk.webp'),
  'muzik-dans': require('../../assets/reactions/duygu/muzik-dans.webp'),
  'muzik-disko': require('../../assets/reactions/duygu/muzik-disko.webp'),
  'muzik-eller-havaya': require('../../assets/reactions/duygu/muzik-eller-havaya.webp'),
  'muzik-rock': require('../../assets/reactions/duygu/muzik-rock.webp'),
  'muzik-notalar': require('../../assets/reactions/duygu/muzik-notalar.webp'),
  'muzik-konfeti': require('../../assets/reactions/duygu/muzik-konfeti.webp'),
  'muzik-davul': require('../../assets/reactions/duygu/muzik-davul.webp'),
  'muzik-gitar': require('../../assets/reactions/duygu/muzik-gitar.webp'),
  'muzik-marakas': require('../../assets/reactions/duygu/muzik-marakas.webp'),
  'muzik-trompet': require('../../assets/reactions/duygu/muzik-trompet.webp'),
  'muzik-saksafon': require('../../assets/reactions/duygu/muzik-saksafon.webp'),
  'muzik-keman': require('../../assets/reactions/duygu/muzik-keman.webp'),
  'hamle-yumruk-sol': require('../../assets/reactions/duygu/hamle-yumruk-sol.webp'),
  'hamle-yumruk-sag': require('../../assets/reactions/duygu/hamle-yumruk-sag.webp'),
  'hamle-zar': require('../../assets/reactions/duygu/hamle-zar.webp'),
  'hamle-tas': require('../../assets/reactions/duygu/hamle-tas.webp'),
  'hamle-kagit': require('../../assets/reactions/duygu/hamle-kagit.webp'),
  'hamle-makas': require('../../assets/reactions/duygu/hamle-makas.webp'),
  'hamle-carpma': require('../../assets/reactions/duygu/hamle-carpma.webp'),
  'hamle-opucuk': require('../../assets/reactions/duygu/hamle-opucuk.webp'),
  'hamle-opucuk-sol': require('../../assets/reactions/duygu/duygu-opucuk.webp'),
  'hamle-opucuk-sag': require('../../assets/reactions/duygu/duygu-opucuk.webp'),
  'hamle-tkm': require('../../assets/reactions/duygu/hamle-tas.webp'),
  'duygu-gul': require('../../assets/reactions/duygu/duygu-gul.webp'),
  'duygu-gokkusagi': require('../../assets/reactions/duygu/duygu-gokkusagi.webp'),
  'hamle-tukur-sol': require('../../assets/reactions/duygu/hamle-tukur.webp'),
  'hamle-tukur-sag': require('../../assets/reactions/duygu/hamle-tukur.webp'),
  'hamle-tekme-sol': require('../../assets/reactions/duygu/hamle-tekme.webp'),
  'hamle-tekme-sag': require('../../assets/reactions/duygu/hamle-tekme.webp'),
  'hamle-nazar-sol': require('../../assets/reactions/duygu/hamle-nazar.webp'),
  'hamle-nazar-sag': require('../../assets/reactions/duygu/hamle-nazar.webp'),
  'hamle-damla': require('../../assets/reactions/duygu/hamle-damla.webp'),
  'hamle-sicrama': require('../../assets/reactions/duygu/hamle-sicrama.webp'),
  'hamle-ayak-sol': require('../../assets/reactions/duygu/hamle-ayak.webp'),
  'hamle-ayak-sag': require('../../assets/reactions/duygu/hamle-ayak.webp'),
  'hamle-boncuk': require('../../assets/reactions/duygu/hamle-boncuk.webp'),
  'hamle-pirilti': require('../../assets/reactions/duygu/hamle-pirilti.webp'),
};
/** Sahne's dancers: a sheet of eight poses each, danced on the room's beat (components/stage-dancer). */
const DANCERS: Record<string, DancerArt> = {
  'sahne-dj-panda': { sheet: require('../../assets/reactions/sahne/sahne-dj-panda-pozlar.webp') },
  'sahne-roman-havasi': { sheet: require('../../assets/reactions/sahne/sahne-roman-havasi-pozlar.webp'), more: require('../../assets/reactions/sahne/sahne-roman-havasi-pozlar2.webp') },
  'sahne-halay': { sheet: require('../../assets/reactions/sahne/sahne-halay-pozlar.webp'), more: require('../../assets/reactions/sahne/sahne-halay-pozlar2.webp') },
  'sahne-ankara-misket': { sheet: require('../../assets/reactions/sahne/sahne-ankara-misket-pozlar.webp'), more: require('../../assets/reactions/sahne/sahne-ankara-misket-pozlar2.webp') },
  'sahne-zeybek': { sheet: require('../../assets/reactions/sahne/sahne-zeybek-pozlar.webp'), more: require('../../assets/reactions/sahne/sahne-zeybek-pozlar2.webp') },
  'sahne-horon': { sheet: require('../../assets/reactions/sahne/sahne-horon-pozlar.webp'), more: require('../../assets/reactions/sahne/sahne-horon-pozlar2.webp') },
  'sahne-kolbasti': { sheet: require('../../assets/reactions/sahne/sahne-kolbasti-pozlar.webp'), more: require('../../assets/reactions/sahne/sahne-kolbasti-pozlar2.webp') },
  'sahne-disco-kedi': { sheet: require('../../assets/reactions/sahne/sahne-disco-kedi-pozlar.webp') },
  'sahne-civciv-shuffle': { sheet: require('../../assets/reactions/sahne/sahne-civciv-shuffle-pozlar.webp') },
  'sahne-minik-ejderha': { sheet: require('../../assets/reactions/sahne/sahne-minik-ejderha-pozlar.webp') },
  'sahne-dansci-ayicik': { sheet: require('../../assets/reactions/sahne/sahne-dansci-ayicik-pozlar.webp') },
  'sahne-dj-ahtapot': { sheet: require('../../assets/reactions/sahne/sahne-dj-ahtapot-pozlar.webp') },
  'sahne-zip-zip-tavsan': { sheet: require('../../assets/reactions/sahne/sahne-zip-zip-tavsan-pozlar.webp') },
  'sahne-disco-penguen': { sheet: require('../../assets/reactions/sahne/sahne-disco-penguen-pozlar.webp') },
  'sahne-mini-aslan': { sheet: require('../../assets/reactions/sahne/sahne-mini-aslan-pozlar.webp') },
  'sahne-uzay-diskosu': { sheet: require('../../assets/reactions/sahne/sahne-uzay-diskosu-pozlar.webp') },
  'sahne-parti-baslasin': { sheet: require('../../assets/reactions/sahne/sahne-parti-baslasin-pozlar.webp') },
  'sahne-amigo-civciv': { sheet: require('../../assets/reactions/sahne/sahne-amigo-civciv-pozlar.webp') },
  'sahne-uykucu-koala': { sheet: require('../../assets/reactions/sahne/sahne-uykucu-koala-pozlar.webp') },
  'sahne-sarkici-kurbaga': { sheet: require('../../assets/reactions/sahne/sahne-sarkici-kurbaga-pozlar.webp') },
};
const CAK: readonly [number, number] = [require('../../assets/reactions/sahne/sahne-cak-ayi-pozlar.webp'), require('../../assets/reactions/sahne/sahne-cak-ayi2-pozlar.webp')];
const CAY: readonly [number, number] = [require('../../assets/reactions/sahne/sahne-cay-ayi-pozlar.webp'), require('../../assets/reactions/sahne/sahne-cay-tavsan-pozlar.webp')];
const BARIS: readonly [number, number] = [require('../../assets/reactions/sahne/sahne-baris-tilki-pozlar.webp'), require('../../assets/reactions/sahne/sahne-baris-tavsan-pozlar.webp')];
const KAHKAHA: readonly [number, number] = [require('../../assets/reactions/sahne/sahne-kahkaha-panda-pozlar.webp'), require('../../assets/reactions/sahne/sahne-kahkaha-sari-pozlar.webp')];
/** A duet's phases told with its two sheets (starter: 0–3 asking, 4–6 together, 7 alone; answerer: 0–3, then 4–7). */
const duetStory = (id: string, [a, b]: readonly [number, number]): Record<string, DancerArt> => ({
  [id]: { sheet: a, story: { poses: [0, 1, 2, 3], ms: 650, loop: true } },
  [`${id}-cevap`]: { sheet: b, story: { poses: [0, 1, 2, 3], ms: 650 } },
  [`${id}-basari`]: { sheet: a, story: { poses: [4, 5, 6, 4, 6], ms: 600, loop: true } },
  [`${id}-basari2`]: { sheet: b, story: { poses: [4, 5, 6, 7], ms: 750, loop: true } },
  [`${id}-cevapsiz`]: { sheet: a, story: { poses: [7], ms: 1_000 } },
});
const STORIES: Record<string, DancerArt> = {
  ...duetStory('sahne-cak-beslik', CAK),
  ...duetStory('sahne-bir-cay', CAY),
  ...duetStory('sahne-barisalim-mi', BARIS),
  ...duetStory('sahne-kahkaha', KAHKAHA),
  'sahne-surpriz-kutusu': { sheet: require('../../assets/reactions/sahne/sahne-surpriz-kutusu-pozlar.webp'), story: { poses: [0, 1, 2, 3, 4, 5, 6, 7], ms: 1_000 } },
};
/** The folk dances with a partner: the starter's dancer and the answerer's, each on their own mic, on the room's beat. */
const danceTogether = (id: string, a: DancerArt, b: DancerArt): Record<string, DancerArt> => ({ [id]: a, [`${id}-cevap`]: b, [`${id}-basari`]: a, [`${id}-basari2`]: b, [`${id}-cevapsiz`]: a });
const TOGETHER: Record<string, DancerArt> = {
  ...danceTogether('sahne-ritim-dueti', { sheet: require('../../assets/reactions/sahne/sahne-ritim-ejder-pozlar.webp') }, { sheet: require('../../assets/reactions/sahne/sahne-ritim-ejder2-pozlar.webp') }),
  ...danceTogether('sahne-halay-cek', DANCERS['sahne-halay'], { sheet: require('../../assets/reactions/sahne/sahne-halay-es-pozlar.webp') }),
  ...danceTogether('sahne-horon-cek', DANCERS['sahne-horon'], { sheet: require('../../assets/reactions/sahne/sahne-horon-es-pozlar.webp') }),
};
/** Sahne's stills (the panel, reduced motion): some of the animations open empty, so their first frame says nothing. */
const STAGE_STILL: Record<string, number> = {
  'sahne-dj-panda': require('../../assets/reactions/sahne/sahne-dj-panda.webp'),
  'sahne-zip-zip-tavsan': require('../../assets/reactions/sahne/sahne-zip-zip-tavsan.webp'),
  'sahne-disco-kedi': require('../../assets/reactions/sahne/sahne-disco-kedi.webp'),
  'sahne-civciv-shuffle': require('../../assets/reactions/sahne/sahne-civciv-shuffle.webp'),
  'sahne-minik-ejderha': require('../../assets/reactions/sahne/sahne-minik-ejderha.webp'),
  'sahne-dansci-ayicik': require('../../assets/reactions/sahne/sahne-dansci-ayicik.webp'),
  'sahne-dj-ahtapot': require('../../assets/reactions/sahne/sahne-dj-ahtapot.webp'),
  'sahne-disco-penguen': require('../../assets/reactions/sahne/sahne-disco-penguen.webp'),
  'sahne-uykucu-koala': require('../../assets/reactions/sahne/sahne-uykucu-koala.webp'),
  'sahne-sarkici-kurbaga': require('../../assets/reactions/sahne/sahne-sarkici-kurbaga.webp'),
  'sahne-amigo-civciv': require('../../assets/reactions/sahne/sahne-amigo-civciv.webp'),
  'sahne-mini-aslan': require('../../assets/reactions/sahne/sahne-mini-aslan.webp'),
  'sahne-uzay-diskosu': require('../../assets/reactions/sahne/sahne-uzay-diskosu.webp'),
  'sahne-parti-baslasin': require('../../assets/reactions/sahne/sahne-parti-baslasin.webp'),
  'sahne-cak-beslik': require('../../assets/reactions/sahne/sahne-cak-beslik.webp'),
  'sahne-ritim-dueti': require('../../assets/reactions/sahne/sahne-ritim-dueti.webp'),
  'sahne-bir-cay': require('../../assets/reactions/sahne/sahne-bir-cay.webp'),
  'sahne-barisalim-mi': require('../../assets/reactions/sahne/sahne-barisalim-mi.webp'),
  'sahne-kahkaha': require('../../assets/reactions/sahne/sahne-kahkaha.webp'),
  'sahne-roman-havasi': require('../../assets/reactions/sahne/sahne-roman-havasi.webp'),
  'sahne-halay': require('../../assets/reactions/sahne/sahne-halay.webp'),
  'sahne-ankara-misket': require('../../assets/reactions/sahne/sahne-ankara-misket.webp'),
  'sahne-zeybek': require('../../assets/reactions/sahne/sahne-zeybek.webp'),
  'sahne-horon': require('../../assets/reactions/sahne/sahne-horon.webp'),
  'sahne-kolbasti': require('../../assets/reactions/sahne/sahne-kolbasti.webp'),
  'sahne-halay-cek': require('../../assets/reactions/sahne/sahne-halay-cek.webp'),
  'sahne-horon-cek': require('../../assets/reactions/sahne/sahne-horon-cek.webp'),
  'sahne-surpriz-kutusu': require('../../assets/reactions/sahne/sahne-surpriz-kutusu.webp'),
};
/** The Penguen pack: a sheet of frames and a still per sticker (components/sprite-sticker). */
const SPRITES: Record<string, SpriteArt> = {
  'penguen-kahkaha': { sheet: require('../../assets/reactions/penguen/penguen-kahkaha-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-kahkaha.webp'), frames: 9, cols: 3, frameMs: 120 },
  'penguen-yerlere-yatarak-gulme': { sheet: require('../../assets/reactions/penguen/penguen-yerlere-yatarak-gulme-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-yerlere-yatarak-gulme.webp'), frames: 9, cols: 3, frameMs: 120 },
  'penguen-aglama': { sheet: require('../../assets/reactions/penguen/penguen-aglama-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-aglama.webp'), frames: 9, cols: 3, frameMs: 140 },
  'penguen-hickirarak-aglama': { sheet: require('../../assets/reactions/penguen/penguen-hickirarak-aglama-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-hickirarak-aglama.webp'), frames: 9, cols: 3, frameMs: 130 },
  'penguen-kizgin': { sheet: require('../../assets/reactions/penguen/penguen-kizgin-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-kizgin.webp'), frames: 9, cols: 3, frameMs: 120 },
  'penguen-asik': { sheet: require('../../assets/reactions/penguen/penguen-asik-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-asik.webp'), frames: 9, cols: 3, frameMs: 130 },
  'penguen-opucuk': { sheet: require('../../assets/reactions/penguen/penguen-opucuk-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-opucuk.webp'), frames: 9, cols: 3, frameMs: 130 },
  'penguen-masum-bakis': { sheet: require('../../assets/reactions/penguen/penguen-masum-bakis-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-masum-bakis.webp'), frames: 9, cols: 3, frameMs: 140 },
  'penguen-saskin': { sheet: require('../../assets/reactions/penguen/penguen-saskin-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-saskin.webp'), frames: 9, cols: 3, frameMs: 140 },
  'penguen-utanma': { sheet: require('../../assets/reactions/penguen/penguen-utanma-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-utanma.webp'), frames: 9, cols: 3, frameMs: 170 },
  'penguen-uyku': { sheet: require('../../assets/reactions/penguen/penguen-uyku-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-uyku.webp'), frames: 9, cols: 3, frameMs: 220 },
  'penguen-goz-devirme': { sheet: require('../../assets/reactions/penguen/penguen-goz-devirme-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-goz-devirme.webp'), frames: 9, cols: 3, frameMs: 170 },
  'penguen-dans': { sheet: require('../../assets/reactions/penguen/penguen-dans-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-dans.webp'), frames: 9, cols: 3, frameMs: 150 },
  'penguen-alkis': { sheet: require('../../assets/reactions/penguen/penguen-alkis-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-alkis.webp'), frames: 9, cols: 3, frameMs: 130 },
  'penguen-kalp': { sheet: require('../../assets/reactions/penguen/penguen-kalp-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-kalp.webp'), frames: 9, cols: 3, frameMs: 160 },
  'penguen-sevgi': { sheet: require('../../assets/reactions/penguen/penguen-sevgi-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-sevgi.webp'), frames: 9, cols: 3, frameMs: 150 },
  'penguen-onay': { sheet: require('../../assets/reactions/penguen/penguen-onay-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-onay.webp'), frames: 9, cols: 3, frameMs: 160 },
  'penguen-begenmeme': { sheet: require('../../assets/reactions/penguen/penguen-begenmeme-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-begenmeme.webp'), frames: 9, cols: 3, frameMs: 160 },
  'penguen-selam': { sheet: require('../../assets/reactions/penguen/penguen-selam-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-selam.webp'), frames: 9, cols: 3, frameMs: 140 },
  'penguen-sessiz-ol': { sheet: require('../../assets/reactions/penguen/penguen-sessiz-ol-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-sessiz-ol.webp'), frames: 9, cols: 3, frameMs: 180 },
  'penguen-sarki-soyle': { sheet: require('../../assets/reactions/penguen/penguen-sarki-soyle-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-sarki-soyle.webp'), frames: 9, cols: 3, frameMs: 170 },
  'penguen-kutlama': { sheet: require('../../assets/reactions/penguen/penguen-kutlama-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-kutlama.webp'), frames: 9, cols: 3, frameMs: 160 },
  'penguen-sarilma': { sheet: require('../../assets/reactions/penguen/penguen-sarilma-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-sarilma.webp'), frames: 9, cols: 3, frameMs: 170 },
  'penguen-cosku': { sheet: require('../../assets/reactions/penguen/penguen-cosku-kareler.webp'), still: require('../../assets/reactions/penguen/penguen-cosku.webp'), frames: 9, cols: 3, frameMs: 130 },
};

/** Whether a sticker moves (an animation or a sheet of frames, not a picture); a picture from the server decides for it. */
export const isAnimatedSticker = (id: string) => {
  const art = stickerArt(id);
  return art ? art.kind === 'lottie' : id in ANIM || id in SPRITES || id in DANCERS || id in STORIES || id in TOGETHER;
};

export const REACTION_TAB_ANIMATED = require('../../assets/reactions/tepki-sekme-hareketli.webp');
export const EMOJI_PACKS_ICON = require('../../assets/reactions/magaza-emoji-paketleri.webp');

export const stickerArtOf = (id: string): number | undefined => SRC[id] ?? SPRITES[id]?.still ?? STAGE_STILL[id];

/** The stickers of a stickers-only message (at most 3), or null for anything else. */
export const stickersOf = (text: string) => matchStickers(text, (id) => id in SRC || id in ANIM || id in SPRITES || id in DANCERS || id in STORIES || id in TOGETHER || !!stickerArt(id));

/** Text for previews (inbox, notifications): sticker tokens become their names. */
export const messagePreview = (text: string) => stickerText(text, (id) => liveSticker(id)?.name);

/** One source object per address, so an image or animation isn't handed a new source on every render. */
const remoteSources = new Map<string, { uri: string }>();
const remoteSource = (uri: string) => {
  let s = remoteSources.get(uri);
  if (!s) remoteSources.set(uri, (s = { uri }));
  return s;
};

export type { StickerPlay };

/**
 * A sticker by id. One drawn facing the other way (the kiss to the left) is turned round here, wherever it shows.
 * `at`: when the line it stands in was sent (a chat's), so an iPhone moves only the new ones (lib/sticker-play).
 */
export function StickerArt({ id, size, play = 'still', at }: { id: string; size: number; play?: StickerPlay; at?: number | string }) {
  if (MIRRORED_ART.has(id)) {
    return (
      <View style={{ transform: [{ scaleX: -1 }] }}>
        <StickerFace id={id} size={size} play={play} at={at} />
      </View>
    );
  }
  return <StickerFace id={id} size={size} play={play} at={at} />;
}

/**
 * An animated sticker that plays once, on an iPhone: a new line's plays, then its picture takes its place (lib/sticker-play);
 * the animation goes only once the picture is there, so nothing blinks. An old line's is the picture from the start.
 */
function OnceSticker({ source, still, size, at, label, fallback }: { source: object; still: number; size: number; at?: number | string; label?: string; fallback: string }) {
  const hidden = useContext(StickersHidden);
  const [stage, setStage] = useState<'moving' | 'played' | 'still'>(() => (restsAtOnce({ platform: Platform.OS, at, hidden, now: Date.now() }) ? 'still' : 'moving'));
  const played = useCallback(() => setStage((s) => (s === 'moving' ? 'played' : s)), []);
  const box = { width: size, height: size };
  return (
    <View style={box}>
      {stage !== 'still' && <LottieSticker source={source} size={size} play="once" label={label} fallback={fallback} onPlayed={played} />}
      {stage !== 'moving' && (
        <Image
          source={still}
          style={[box, stage === 'played' && StyleSheet.absoluteFill]}
          resizeMode="contain"
          onLoadEnd={stage === 'played' ? () => setStage('still') : undefined}
          accessibilityLabel={label}
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}

function StickerFace({ id, size, play, at }: { id: string; size: number; play: StickerPlay; at?: number | string }) {
  const src = SRC[id];
  // A catalog sticker, or one of the pictures a Hamle plays (lib/room-moves).
  const sticker = liveSticker(id) ?? MOVE_ART[id];
  // A picture from Yönetim › Emojiler: an admin's sticker, or one of the app's given another.
  const remote = stickerArt(id);
  if (remote?.kind === 'lottie') return <LottieSticker source={remoteSource(remote.url)} size={size} play={play} label={sticker?.name} fallback={sticker?.emoji ?? '❔'} stillAt={isStageSticker(id) ? 0.4 : undefined} />;
  if (remote) return <Image source={remoteSource(remote.url)} style={{ width: size, height: size }} resizeMode="contain" accessibilityLabel={sticker?.name} accessibilityIgnoresInvertColors />;
  const sprite = SPRITES[id];
  if (sprite) return <SpriteSticker art={sprite} size={size} play={play} label={sticker?.name} />;
  // A duet's other phases have no picture of their own: its start's.
  const still = play === 'still' ? STAGE_STILL[id.replace(/-(cevap|basari2?|cevapsiz)$/, '')] : undefined;
  if (still) return <Image source={still} style={{ width: size, height: size }} resizeMode="contain" accessibilityLabel={sticker?.name} accessibilityIgnoresInvertColors />;
  const dancer = DANCERS[id] ?? STORIES[id] ?? TOGETHER[id];
  if (dancer) return <StageDancer art={dancer} size={size} label={sticker?.name} />;
  if (play === 'still' && ANIM_STILL[id]) return <Image source={ANIM_STILL[id]} style={{ width: size, height: size }} resizeMode="contain" accessibilityLabel={sticker?.name} accessibilityIgnoresInvertColors />;
  const anim = ANIM[id];
  if (anim && play === 'once' && Platform.OS === 'ios' && ANIM_STILL[id]) return <OnceSticker source={anim()} still={ANIM_STILL[id]} size={size} at={at} label={sticker?.name} fallback={sticker?.emoji ?? '❔'} />;
  if (anim) return <LottieSticker source={anim()} size={size} play={play} label={sticker?.name} fallback={sticker?.emoji ?? '❔'} stillAt={STILL_AT[id]} />;
  if (!src) return <Text style={{ fontSize: Math.round(size * 0.82), lineHeight: Math.round(size * 1.05) }}>{sticker?.emoji ?? '❔'}</Text>;
  return <Image source={src} style={{ width: size, height: size }} resizeMode="contain" accessibilityLabel={sticker?.name} accessibilityIgnoresInvertColors />;
}

/** A reaction: a sticker token draws its sticker (an animated one plays as `play` says), a standard emoji is text. */
export function ReactionArt({ emoji, size, textStyle, play }: { emoji: string; size: number; textStyle?: StyleProp<TextStyle>; play?: StickerPlay }) {
  const id = stickerIdOf(emoji);
  if (id) return <StickerArt id={id} size={size} play={play} />;
  return <Text style={[{ fontSize: Math.round(size * 0.82), lineHeight: Math.round(size * 1.05) }, textStyle]}>{emoji}</Text>;
}

/** Message body: a stickers-only message shows its stickers large; anything else is text. */
/** Message text with its emoji drawn larger: one to three emoji alone are drawn large, emoji in text a size up. */
/** A plain run with its emoji drawn a little larger than the text around them. */
function emojiPieces(text: string, base: number, key: string) {
  return emojiRuns(text).map((r, i) =>
    r.emoji ? (
      <Text key={`${key}-${i}`} style={{ fontSize: base + 5 }}>
        {r.text}
      </Text>
    ) : (
      r.text
    ),
  );
}

/** A line height set for the words is too small for the larger emoji: Android then cuts the emoji and the letters' tails. */
const roomy = (style: StyleProp<TextStyle>, base: number) => {
  const lh = StyleSheet.flatten(style)?.lineHeight;
  const need = Math.ceil((base + 5) * 1.26);
  return lh && lh < need ? [style, { lineHeight: need }] : style;
};

// @bahset: a name in the line stands out; mine in gold on a light of its own, so I see it's me at a glance.
const MENTION: TextStyle = { color: '#FF94C2', fontFamily: fonts.displayBold };
const MENTION_ME: TextStyle = { color: colors.gold, fontFamily: fonts.displayBold, backgroundColor: 'rgba(246,189,96,0.18)' };
const same = (a: string, b?: string) => !!b && a.trim().toLocaleLowerCase('tr-TR') === b.trim().toLocaleLowerCase('tr-TR');

/** A line of text. `mentions` (the room's names) draws each "@Name" in its own color; `me` (my name) in gold. */
export function EmojiText({ text, style, mentions, me }: { text: string; style?: StyleProp<TextStyle>; mentions?: readonly string[]; me?: string }) {
  const named = mentions?.length ? mentionRuns(text, mentions) : null;
  if (named?.some((r) => r.name)) {
    const base = StyleSheet.flatten(style)?.fontSize ?? 15;
    return (
      <Text style={named.some((r) => !r.name && emojiRuns(r.text).some((x) => x.emoji)) ? roomy(style, base) : style}>
        {named.map((r, i) =>
          r.name ? (
            <Text key={i} style={same(r.name, me) ? MENTION_ME : inMyTone(MENTION)}>
              {r.text}
            </Text>
          ) : (
            emojiPieces(r.text, base, String(i))
          ),
        )}
      </Text>
    );
  }
  const big = bigEmojiSize(emojiOnlyCount(text));
  if (big) return <Text style={[style, { fontSize: big, lineHeight: Math.round(big * 1.2) }]}>{text.trim()}</Text>;
  const runs = emojiRuns(text);
  if (!runs.some((r) => r.emoji)) return <Text style={style}>{text}</Text>;
  const base = StyleSheet.flatten(style)?.fontSize ?? 15;
  return <Text style={roomy(style, base)}>{emojiPieces(text, base, 'e')}</Text>;
}

/** `at`: when the message was sent (StickerArt). */
export function MessageText({ text, style, size = 44, at }: { text: string; style?: StyleProp<TextStyle>; size?: number; at?: number | string }) {
  const stickers = stickersOf(text);
  if (!stickers) return <EmojiText text={messagePreview(text)} style={style} />;
  return (
    <View style={{ flexDirection: 'row', gap: 2 }} accessibilityLabel={messagePreview(text)}>
      {stickers.map((id, i) => (
        <StickerArt key={i} id={id} size={size} play="once" at={at} />
      ))}
    </View>
  );
}
