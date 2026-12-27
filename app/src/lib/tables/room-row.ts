// Masa açıkken odanın ilk mikrofon sırası (owners, 27 Dec 2026): with a table open the room's first row of mics stays in
// sight over it, so the people on them are seen talking and sending emoji, and someone watching can sit there. Ludo and
// Fiske lie in the room under its header and that row; Okey, Pişti and Batak have it inside their own window, under the
// bar. Pure: the sizes, for the unit tests.
import { gridCols, nameLine, PK_LINE } from '@/lib/seat-fit';

/** Room above the faces for a frame's crown. */
const TOP = 8;
/** A phone this short (without its bars) keeps smaller faces, so the board stays large enough to play on. */
const SHORT = 700;

export type RoomRow = { /** The mics shown: 1 to this. */ mics: number; slot: number; face: number; top: number; height: number };

/** `mics`: how many the room has; `boss`: the Patron seat has someone, who stands in the row too. */
export function roomRow(mics: number, width: number, tall: number, boss = false): RoomRow {
  // One row whatever the count: a big room's full row, never more than eight faces beside each other.
  const shown = Math.min(mics, Math.max(4, Math.min(8, gridCols(mics))));
  const slot = Math.floor(Math.min(width, 640) / (shown + (boss ? 1 : 0)));
  const short = tall < SHORT;
  const face = Math.min(short ? 34 : 44, slot - 12);
  // The points line under the names (a PK) is left out on a short phone.
  return { mics: shown, slot, face, top: TOP, height: TOP + face + 4 + nameLine(face) + (short ? 0 : PK_LINE) };
}

/** The chat's room under a table lying in the room: a short phone gives a part of it to the board. */
export const chatUnder = (tall: number) => (tall < SHORT ? 124 : 140);
