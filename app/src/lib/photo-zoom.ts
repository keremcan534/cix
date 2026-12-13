// The arithmetic of the full-screen photo (components/photo-viewer.tsx): the photo is drawn whole ("contain") at the
// screen's size, two fingers enlarge it up to MAX_ZOOM, one finger moves an enlarged photo inside its edges, a
// double tap goes to DOUBLE_TAP_ZOOM at the tapped point and back, and a downward swipe of an unenlarged photo
// closes it. Pure numbers so they can be tested without a phone.

export const MAX_ZOOM = 4;
export const DOUBLE_TAP_ZOOM = 2.5;
/** How far (dp) or how fast (dp/ms) a downward swipe must go to close the photo. */
export const DISMISS_DISTANCE = 120;
export const DISMISS_VELOCITY = 1;

export type Size = { width: number; height: number };
export type Offset = { x: number; y: number };

/** The size a `photo` is drawn at in a `box` when it is shown whole, its proportions kept (resizeMode "contain"). */
export function containSize(photo: Size, box: Size): Size {
  if (!(photo.width > 0 && photo.height > 0 && box.width > 0 && box.height > 0)) return box;
  const k = Math.min(box.width / photo.width, box.height / photo.height);
  return { width: photo.width * k, height: photo.height * k };
}

/** A zoom kept between the whole photo (1) and MAX_ZOOM. */
export function clampZoom(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(MAX_ZOOM, Math.max(1, scale));
}

/**
 * An offset from the centre kept so that an enlarged photo never leaves a gap at an edge it fills: on each axis it
 * moves at most half of what overflows the box, and not at all where the drawn photo is narrower than the box.
 */
export function clampOffset(offset: Offset, scale: number, drawn: Size, box: Size): Offset {
  const maxX = Math.max(0, (drawn.width * scale - box.width) / 2);
  const maxY = Math.max(0, (drawn.height * scale - box.height) / 2);
  // "+ 0" turns -0 into 0.
  const clamp = (v: number, m: number) => (Number.isFinite(v) ? Math.min(m, Math.max(-m, v)) + 0 : 0);
  return { x: clamp(offset.x, maxX), y: clamp(offset.y, maxY) };
}

/**
 * The zoom and offset after a pinch: `start` is how it was when the two fingers came down, `ratio` the distance
 * between them now over then, and `focal` / `startFocal` their midpoint now and then, from the box's centre. The
 * point under the fingers stays under them while they spread and move.
 */
export function pinch(
  start: { scale: number; offset: Offset },
  ratio: number,
  startFocal: Offset,
  focal: Offset,
  drawn: Size,
  box: Size,
): { scale: number; offset: Offset } {
  const scale = clampZoom(start.scale * ratio);
  const k = scale / start.scale;
  const offset = {
    x: focal.x - (startFocal.x - start.offset.x) * k,
    y: focal.y - (startFocal.y - start.offset.y) * k,
  };
  return { scale, offset: clampOffset(offset, scale, drawn, box) };
}

/** A double tap at `point` (from the box's centre): an enlarged photo goes back whole, a whole one enlarges there. */
export function doubleTap(scale: number, point: Offset, drawn: Size, box: Size): { scale: number; offset: Offset } {
  if (scale > 1.01) return { scale: 1, offset: { x: 0, y: 0 } };
  const s = DOUBLE_TAP_ZOOM;
  return { scale: s, offset: clampOffset({ x: -point.x * (s - 1), y: -point.y * (s - 1) }, s, drawn, box) };
}

/** Whether a one-finger drag that ended at `dy` (down is positive) moving at `vy` closes an unenlarged photo. */
export function swipeCloses(scale: number, dy: number, vy: number): boolean {
  if (scale > 1.01) return false;
  return Math.abs(dy) > DISMISS_DISTANCE || Math.abs(vy) > DISMISS_VELOCITY;
}

/** How see-through the dark backdrop gets while an unenlarged photo is dragged away (1 at rest, 0.3 at most). */
export function backdropFade(dy: number, boxHeight: number): number {
  if (!(boxHeight > 0)) return 1;
  return Math.max(0.3, 1 - Math.abs(dy) / boxHeight);
}
