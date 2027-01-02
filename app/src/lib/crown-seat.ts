// Taçlı 1. koltuk (mic index 0), from 14 Dec 2026 (owners: events run while the owner is away or waits on the Balkon;
// the mic is too valuable to stay empty). It is anyone's like the other mics unless the owner keeps it to themself
// (Oda ayarları › "1. koltuk yalnız bana", rules.ownerSeatOnly; server/api/room-rules.mjs micFor). The owner coming
// into the room moves nobody (owner, 1 Jan 2027: it took people off their mic and camera): entryMic. Only their own tap
// on it ("Koltuğuma geç") moves whoever sits there to a free mic (server/api/rooms.mjs ownSeat `bump`).

/** Whether mic 0 is open to someone: always to the owner, to anyone else unless the owner keeps it. */
export const crownOpen = (ownerSeatOnly: boolean | undefined, isOwner: boolean) => isOwner || !ownerSeatOnly;

/**
 * The first free, unlocked mic for someone: mics 2, 3, … first and the crowned mic 1 last, so the owner's mic stays
 * empty as long as another is free; mic 1 only when `crown` (crownOpen). `except`: a mic to count as free (the one
 * the person leaves). -1 when there is none.
 */
export function freeMic(seats: readonly (string | null | undefined)[], locked: readonly number[], crown: boolean, except = -1): number {
  const free = (i: number) => (i === except || !seats[i]) && !locked.includes(i);
  for (let i = 1; i < seats.length; i++) if (free(i)) return i;
  return crown && seats.length > 0 && free(0) ? 0 : -1;
}

/** Where the owner sits on coming into their room: mic 1 when it is empty, else the first free mic; null: the Balkon. */
export function entryMic(seats: readonly (string | null | undefined)[], locked: readonly number[]): number | null {
  if (!seats[0]) return 0;
  const i = freeMic(seats, locked, false);
  return i > 0 ? i : null;
}

/**
 * Where the one on mic 0 goes when the owner takes it (sent to the server as `bump`): the first free mic after the
 * owner's, the one the owner leaves counting as free; null when none is (the server puts them on the Balkon).
 */
export function bumpMic(seats: readonly (string | null | undefined)[], locked: readonly number[], ownerAt: number): number | null {
  const i = freeMic(seats, locked, false, ownerAt);
  return i > 0 ? i : null;
}

/** The room's line when the owner takes mic 1 back from someone (`name`; null: from me), who went to mic `seat`. */
export function crownBumpLine(name: string | null, seat: number | null): string {
  const where = seat === null ? "Balkon'a" : `${seat + 1}. mikrofona`;
  return `👑 Oda sahibi taçlı 1. koltuğa döndü · ${name === null ? `${where} geçtin` : `${name} ${where} geçti`}`;
}
/** The notice on the phone of the one who sat on mic 1. */
export const crownBumpNotice = (seat: number | null) =>
  seat === null ? "1. koltuk oda sahibinin; boş mikrofon olmadığı için Balkon'a geçtin." : `1. koltuk oda sahibinin; seni ${seat + 1}. mikrofona aldık.`;
