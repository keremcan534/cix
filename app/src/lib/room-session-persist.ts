// The live room the user was in, kept on the device so a restart after the OS ended the app can offer a
// safe reconnect. Only the room id, title and "Oda sesi" (off or on) are stored: nothing about the voice connection
// is assumed to have survived, and the mic always starts off after a restart.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'similarclub:room-session:v1';
/** Older than this, the room has most likely moved on; no recovery is offered. */
export const RECOVERY_MAX_AGE_MS = 30 * 60_000;

export type SavedRoom = { roomId: string; title: string; at: number; soundOff?: boolean };

let checked: SavedRoom | null | undefined;
/**
 * The saved room as read at startup (undefined until the read finished). Read synchronously when a room
 * opens, so opening the same room right after a restart (a deep link, a reload) still counts as a restart.
 */
export const savedAtStart = () => checked;

export async function loadSavedRoom(now = Date.now()): Promise<SavedRoom | null> {
  const saved = await readSaved(now);
  if (checked === undefined) checked = saved;
  return saved;
}
async function readSaved(now: number): Promise<SavedRoom | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<SavedRoom> | null;
    const { roomId, title, at } = saved ?? {};
    // Anything but the shape this file writes (an older build, a damaged value) is dropped, never shown.
    const valid = typeof roomId === 'string' && roomId !== '' && typeof title === 'string' && typeof at === 'number';
    if (!valid || !(now - at <= RECOVERY_MAX_AGE_MS)) {
      await AsyncStorage.removeItem(KEY);
      return null;
    }
    return { roomId, title, at, ...(saved?.soundOff === true ? { soundOff: true } : null) };
  } catch {
    return null;
  }
}

/** Called by the session on start, when the app goes to the background, and with null when the session ends. */
export function saveRoom(room: { roomId: string; title: string; soundOff?: boolean } | null) {
  // A session started or ended in this run: the startup record no longer describes a restart.
  checked = null;
  const write = room ? AsyncStorage.setItem(KEY, JSON.stringify({ ...room, at: Date.now() })) : AsyncStorage.removeItem(KEY);
  write.catch(() => {});
}

// The rooms left with "Oda sesi" off on this phone (lib/room-session): unlike the room above they never expire.
const SOUND_KEY = 'similarclub:room-sound-off:v2';
export async function loadRoomSoundOff(): Promise<string[]> {
  try {
    const v: unknown = JSON.parse((await AsyncStorage.getItem(SOUND_KEY)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function saveRoomSoundOff(rooms: string[]) {
  (rooms.length ? AsyncStorage.setItem(SOUND_KEY, JSON.stringify(rooms)) : AsyncStorage.removeItem(SOUND_KEY)).catch(() => {});
}

// Read once as early as possible (module load), before any room screen can open.
loadSavedRoom().catch(() => {});
