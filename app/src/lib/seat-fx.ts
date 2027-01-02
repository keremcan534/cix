// A gift whose video plays over its receiver (Yönetim › Hediyeler › Nerede oynasın: Alıcının üstü; server fx `at: 'seat'`):
// small, over the photo of each receiver on a mic, all at once. Owners, 2 Jan 2027: up to four receivers each get one;
// more, and the video plays once in the middle of the screen as every gift's does, so a phone never runs many at a time.
// Pure: components/fx/seat-video draws it, the room's stage (components/room/room-air) says who got it and where they sit.

/** The most receivers whose photos each get the video; over this it plays once in the middle. */
export const SEAT_FX_MAX = 4;
/** The video's width over the face's (the owners' pick: 150 on a 52 dp face). */
const FACE_TIMES = 150 / 52;
const MIN_WIDTH = 96;
const MAX_WIDTH = 220;
/** When a gift hits if the panel doesn't say: this far into its video. */
const HIT_AT = 0.73;

export type Box = { x: number; y: number; w: number; h: number };

/** When in its video (ms) a gift hits: the panel's time while the video is that long, else the guess. */
export const hitAt = (ms: number, hit?: number) => (hit && hit > 0 && (ms <= 0 || hit <= ms) ? hit : Math.round(Math.max(0, ms) * HIT_AT));

/** Where the video goes for a face on the screen: its middle on the face's. `aspect`: the video's height over its width. */
export function seatClip(face: Box, aspect = 16 / 9): { left: number; top: number; width: number; height: number } {
  const width = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.min(face.w, face.h) * FACE_TIMES)));
  const height = Math.round(width * aspect);
  return { left: Math.round(face.x + face.w / 2 - width / 2), top: Math.round(face.y + face.h / 2 - height / 2), width, height };
}

/**
 * The faces a send's video plays over: each receiver's who is on a mic (`faces`: null for one who isn't), or null: once
 * in the middle (more than SEAT_FX_MAX receivers, or none of them on a mic).
 */
export function seatFaces(to: readonly string[], faces: readonly (Box | null)[]): { uid: string; face: Box }[] | null {
  if (!to.length || to.length > SEAT_FX_MAX) return null;
  const on = to.flatMap((uid, i) => (faces[i] ? [{ uid, face: faces[i] as Box }] : []));
  return on.length ? on : null;
}
