// What a room wears while its event runs (owners, 20 Dec 2026): besides the theme's background, everyone on a mic has
// the theme's frame and voice wave, and every chat line its bubble. It is a layer over what each phone draws: the ids
// below take the place of the worn ones while the room's running event has that theme, and nothing is written anywhere
// (not the person's frame, not the room's background). So the end, an early end, a closed room, a step down from the
// mic or a restart brings everything back by itself; a frame or background changed during the event is kept and shows
// once it ends. Sade dresses nothing, as a theme this app doesn't know.
// The pictures: components/events/event-dress-art. Pure numbers here, so the tests can read them.
import type { FrameArtSize } from '@/data/frame-art';

/** A theme's set: its frame's measure (data/frame-art), its colour, how fast its wave turns, its bubble's picture (330 px wide). */
export type EventDress = { frame: FrameArtSize; glow: string; spin: number; bubble: { h: number; t: number; b: number } };

export const EVENT_DRESS: Record<string, EventDress> = {
  'ilk-selam': { frame: { hole: 0.27, reach: { x: 0.494, top: 0.492, bottom: 0.494 } }, glow: '#2DD4E0', spin: 3, bubble: { h: 146, t: 50, b: 58 } },
  pasta: { frame: { hole: 0.27, reach: { x: 0.494, top: 0.492, bottom: 0.494 } }, glow: '#FF7AB8', spin: 4, bubble: { h: 157, t: 53, b: 63 } },
  siir: { frame: { hole: 0.2363, reach: { x: 0.488, top: 0.472, bottom: 0.494 } }, glow: '#34D399', spin: 3, bubble: { h: 165, t: 56, b: 66 } },
  sahne: { frame: { hole: 0.27, reach: { x: 0.494, top: 0.492, bottom: 0.494 } }, glow: '#A855F7', spin: 0, bubble: { h: 158, t: 54, b: 63 } },
  yildiz: { frame: { hole: 0.27, reach: { x: 0.494, top: 0.494, bottom: 0.494 } }, glow: '#B9C4FF', spin: 3, bubble: { h: 154, t: 52, b: 62 } },
  sarki: { frame: { hole: 0.2321, reach: { x: 0.494, top: 0.49, bottom: 0.497 } }, glow: '#3B9BFF', spin: 4, bubble: { h: 155, t: 59, b: 62 } },
  kupa: { frame: { hole: 0.2696, reach: { x: 0.497, top: 0.49, bottom: 0.494 } }, glow: '#F6A623', spin: 4, bubble: { h: 159, t: 54, b: 64 } },
  'iki-kalp': { frame: { hole: 0.2696, reach: { x: 0.492, top: 0.494, bottom: 0.497 } }, glow: '#FF4D73', spin: 3, bubble: { h: 151, t: 51, b: 60 } },
  pk: { frame: { hole: 0.2173, reach: { x: 0.49, top: 0.497, bottom: 0.481 } }, glow: '#E9B44C', spin: 0, bubble: { h: 157, t: 53, b: 63 } },
  ocak: { frame: { hole: 0.27, reach: { x: 0.488, top: 0.492, bottom: 0.494 } }, glow: '#FF8A3D', spin: 3, bubble: { h: 157, t: 53, b: 63 } },
  'altin-gala': { frame: { hole: 0.2691, reach: { x: 0.494, top: 0.492, bottom: 0.497 } }, glow: '#F6BD60', spin: 3, bubble: { h: 159, t: 54, b: 64 } },
};

const PREFIX = 'etkinlik:';
/** The id that stands for the worn frame, wave and bubble in a room whose running event has `theme`; undefined: their own. */
export const eventDressId = (theme: string | null | undefined): string | undefined => (theme && Object.hasOwn(EVENT_DRESS, theme) ? PREFIX + theme : undefined);
/** The theme such an id stands for; null for any other id (a shop frame's, none). */
export function eventThemeOf(id: string | null | undefined): string | null {
  if (!id?.startsWith(PREFIX)) return null;
  const theme = id.slice(PREFIX.length);
  return Object.hasOwn(EVENT_DRESS, theme) ? theme : null;
}
