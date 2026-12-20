// The pictures of an event theme's set (data/event-dress has the rule and the numbers; assets/events/tema): the frame
// still and as its sheet of moving steps (tools/frames), the voice wave (Hareketli halka, 192 px, 50 steps) and the
// chat bubble stretched with its corners kept.
import { EVENT_DRESS, eventThemeOf } from '@/data/event-dress';
import type { BubbleLook, WaveLook } from '@/lib/shop-live-core';

const FRAME: Record<string, number> = {
  'ilk-selam': require('../../../assets/events/tema/cerceve-ilk-selam.webp'),
  pasta: require('../../../assets/events/tema/cerceve-pasta.webp'),
  siir: require('../../../assets/events/tema/cerceve-siir.webp'),
  sahne: require('../../../assets/events/tema/cerceve-sahne.webp'),
  yildiz: require('../../../assets/events/tema/cerceve-yildiz.webp'),
  sarki: require('../../../assets/events/tema/cerceve-sarki.webp'),
  kupa: require('../../../assets/events/tema/cerceve-kupa.webp'),
  'iki-kalp': require('../../../assets/events/tema/cerceve-iki-kalp.webp'),
  pk: require('../../../assets/events/tema/cerceve-pk.webp'),
  ocak: require('../../../assets/events/tema/cerceve-ocak.webp'),
  'altin-gala': require('../../../assets/events/tema/cerceve-altin-gala.webp'),
};
const SHEET: Record<string, number> = {
  'ilk-selam': require('../../../assets/events/tema/cerceve-kareler-ilk-selam.webp'),
  pasta: require('../../../assets/events/tema/cerceve-kareler-pasta.webp'),
  siir: require('../../../assets/events/tema/cerceve-kareler-siir.webp'),
  sahne: require('../../../assets/events/tema/cerceve-kareler-sahne.webp'),
  yildiz: require('../../../assets/events/tema/cerceve-kareler-yildiz.webp'),
  sarki: require('../../../assets/events/tema/cerceve-kareler-sarki.webp'),
  kupa: require('../../../assets/events/tema/cerceve-kareler-kupa.webp'),
  'iki-kalp': require('../../../assets/events/tema/cerceve-kareler-iki-kalp.webp'),
  pk: require('../../../assets/events/tema/cerceve-kareler-pk.webp'),
  ocak: require('../../../assets/events/tema/cerceve-kareler-ocak.webp'),
  'altin-gala': require('../../../assets/events/tema/cerceve-kareler-altin-gala.webp'),
};
const WAVE: Record<string, number> = {
  'ilk-selam': require('../../../assets/events/tema/dalga-ilk-selam.webp'),
  pasta: require('../../../assets/events/tema/dalga-pasta.webp'),
  siir: require('../../../assets/events/tema/dalga-siir.webp'),
  sahne: require('../../../assets/events/tema/dalga-sahne.webp'),
  yildiz: require('../../../assets/events/tema/dalga-yildiz.webp'),
  sarki: require('../../../assets/events/tema/dalga-sarki.webp'),
  kupa: require('../../../assets/events/tema/dalga-kupa.webp'),
  'iki-kalp': require('../../../assets/events/tema/dalga-iki-kalp.webp'),
  pk: require('../../../assets/events/tema/dalga-pk.webp'),
  ocak: require('../../../assets/events/tema/dalga-ocak.webp'),
  'altin-gala': require('../../../assets/events/tema/dalga-altin-gala.webp'),
};
const BUBBLE: Record<string, number> = {
  'ilk-selam': require('../../../assets/events/tema/balon-ilk-selam.webp'),
  pasta: require('../../../assets/events/tema/balon-pasta.webp'),
  siir: require('../../../assets/events/tema/balon-siir.webp'),
  sahne: require('../../../assets/events/tema/balon-sahne.webp'),
  yildiz: require('../../../assets/events/tema/balon-yildiz.webp'),
  sarki: require('../../../assets/events/tema/balon-sarki.webp'),
  kupa: require('../../../assets/events/tema/balon-kupa.webp'),
  'iki-kalp': require('../../../assets/events/tema/balon-iki-kalp.webp'),
  pk: require('../../../assets/events/tema/balon-pk.webp'),
  ocak: require('../../../assets/events/tema/balon-ocak.webp'),
  'altin-gala': require('../../../assets/events/tema/balon-altin-gala.webp'),
};
/** The example people of the preview and the guide. */
export const SAMPLE_FACES: number[] = [
  require('../../../assets/events/yuz/ornek-1.webp'),
  require('../../../assets/events/yuz/ornek-2.webp'),
  require('../../../assets/events/yuz/ornek-3.webp'),
  require('../../../assets/events/yuz/ornek-4.webp'),
  require('../../../assets/events/yuz/ornek-5.webp'),
  require('../../../assets/events/yuz/ornek-6.webp'),
  require('../../../assets/events/yuz/ornek-7.webp'),
  require('../../../assets/events/yuz/ornek-8.webp'),
  require('../../../assets/events/yuz/ornek-9.webp'),
];

const each = <T>(make: (theme: string) => T): Record<string, T> => Object.fromEntries(Object.keys(EVENT_DRESS).map((t) => [t, make(t)]));
const FRAMES = each((t) => ({ ...EVENT_DRESS[t].frame, src: FRAME[t], sheet: SHEET[t], glow: EVENT_DRESS[t].glow }));
const WAVES = each((t): WaveLook => ({ style: 'anim', colors: [EVENT_DRESS[t].glow], spin: EVENT_DRESS[t].spin, art: { url: '', src: WAVE[t] } }));
const BUBBLES = each((t): BubbleLook => {
  const { h, t: top, b } = EVENT_DRESS[t].bubble;
  return { colors: ['#1B1426', '#1B1426'], text: '#FFFFFF', art: { url: '', src: BUBBLE[t], w: 330, h, t: top, r: 100, b, l: 100, pad: { x: 19, y: -2 } } };
});
const pick =
  <T>(of: Record<string, T>) =>
  (id: string | null | undefined): T | undefined => {
    const t = eventThemeOf(id);
    return t ? of[t] : undefined;
  };
export const eventFrameOf = pick(FRAMES);
export const eventWaveOf = pick(WAVES);
export const eventBubbleOf = pick(BUBBLES);
