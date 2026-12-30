// The photo grid's rules (owner, 30 Dec 2026: "bu tasarımın içine ilk sıraya kamera simgesi koy, açılışa 2 farklı
// seçenek getirme"): a photo button opens the person's photos at once, the camera before them. Plain logic, no phone
// here (tests/photo-grid.test.ts); the screen is components/photo-grid.
import { clampOffset, type Offset, type Size } from '@/lib/photo-zoom';

/**
 * How this phone shows the photos:
 * - own: our own grid, its first tile the camera. iPhone, and Android up to 12, where the app already holds the
 *   permission it needs (the song list's). From Android 13 it would take READ_MEDIA_IMAGES, which Google Play gives only
 *   to apps that can't do without it (plugins/with-no-media-read keeps it out).
 * - phone: Android's own grid drawn inside our sheet, no permission (modules/similar-photo-grid). It takes no tile of
 *   ours, so the camera stands above it.
 * - tiles: an Android 13+ phone without that grid: the camera, then a tile that opens the phone's gallery.
 * - direct: a browser asks by itself, and only straight from the tap.
 */
export type GridWay = 'own' | 'phone' | 'tiles' | 'direct';

export function gridWay({ os, version, embedded }: { os: string; version: number; embedded: boolean }): GridWay {
  if (os === 'ios') return 'own';
  if (os !== 'android') return 'direct';
  if (embedded) return 'phone';
  return version <= 32 ? 'own' : 'tiles';
}

/** limited: iPhone, only the photos the person selected. asking: not answered yet. */
export type GridAccess = 'asking' | 'all' | 'limited' | 'none';

export function accessOf(res: { granted: boolean; accessPrivileges?: string }): GridAccess {
  if (!res.granted) return 'none';
  return res.accessPrivileges === 'limited' ? 'limited' : 'all';
}

export type GridTile<P> = { kind: 'photo'; key: string; photo: P } | { kind: 'camera' | 'left' | 'more' | 'gallery'; key: string };

/** The tiles in order: the camera, a photo left over from a camera the phone closed, the photos, then what else helps. */
export function gridTiles<P extends { id: string }>({ access, photos, left }: { access: GridAccess; photos: P[]; left?: boolean }): GridTile<P>[] {
  const out: GridTile<P>[] = [{ kind: 'camera', key: 'camera' }];
  if (left) out.push({ kind: 'left', key: 'left' });
  if (access === 'all' || access === 'limited') {
    const seen = new Set<string>();
    for (const photo of photos) {
      if (seen.has(photo.id)) continue;
      seen.add(photo.id);
      out.push({ kind: 'photo', key: `p:${photo.id}`, photo });
    }
  }
  if (access === 'limited') out.push({ kind: 'more', key: 'more' });
  if (access === 'none') out.push({ kind: 'gallery', key: 'gallery' });
  return out;
}

/** The size a `photo` is drawn at to fill `frame` with no gap, its proportions kept (resizeMode "cover"). */
export function coverSize(photo: Size, frame: Size): Size {
  const k = Math.max(frame.width / photo.width, frame.height / photo.height);
  return { width: photo.width * k, height: photo.height * k };
}

/** The part of `photo` (in its own pixels) that shows in `frame` at this zoom and offset (from the centre, in dp). */
export function cutOf(photo: Size, frame: Size, scale: number, offset: Offset): { originX: number; originY: number; width: number; height: number } {
  const drawn = coverSize(photo, frame);
  const at = clampOffset(offset, scale, drawn, frame);
  const k = photo.width / (drawn.width * scale);
  const width = Math.max(1, Math.min(photo.width, Math.round(frame.width * k)));
  const height = Math.max(1, Math.min(photo.height, Math.round(frame.height * k)));
  const inside = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v))) + 0;
  return {
    originX: inside((photo.width - frame.width * k) / 2 - at.x * k, photo.width - width),
    originY: inside((photo.height - frame.height * k) / 2 - at.y * k, photo.height - height),
    width,
    height,
  };
}
