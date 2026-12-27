// Adding many songs to Kütüphanem at once (components/room/device-songs, the Kütüphanem view of room-music): the pure
// part, so Node tests can load it. Android lists every song on the phone (lib/device-songs: the phone's own music
// library); people tick several and add them in one go, as other voice apps do (owners, 21 Dec 2026: the file picker
// made them walk folder by folder and pick songs one at a time). The server's limits are the same as for one picked
// file (lib/live/music checkTrackFile, uploadTrack): type, 20 MB, 5 s – 20 min, LIBRARY_MAX tracks. Only the import
// is here: nothing about how the room's music plays.
import { audioType, matchTrack, trackName } from '@/lib/live/music';

/** The longest and shortest track the server takes (music.mjs), in seconds. */
export const TRACK_MIN_SECONDS = 5;
export const TRACK_MAX_SECONDS = 1200;

/** A song in the phone's music library (Android MediaStore, through expo-media-library). */
export type DeviceSong = {
  id: string;
  /** The file's name with its extension ("Sezen Aksu - Gülümse.mp3"). */
  filename: string;
  title: string;
  /** '' when the name says none. */
  artist: string;
  /** Its length as the phone's library knows it; 0 when unknown (read from the file at upload then). */
  seconds: number;
  uri: string;
};

/** What the phone's library gives for an audio file (expo-media-library Asset, the fields used). */
export type DeviceAsset = { id: string; filename: string; uri: string; duration: number };

/** A library asset as a song: title and artist from the file's name ("Sanatçı - Parça"), its length rounded. */
export function songOf(a: DeviceAsset): DeviceSong {
  const name = trackName(a.filename);
  const seconds = Number.isFinite(a.duration) && a.duration > 0 ? Math.round(a.duration) : 0;
  return { id: a.id, filename: a.filename, title: name.title, artist: name.artist, seconds, uri: a.uri };
}

/** Songs in A–Z order by title (Turkish letters in their place), the same title by artist. */
export function sortSongs(list: DeviceSong[]): DeviceSong[] {
  // One collator for the whole sort: localeCompare with options makes a new one for every comparison, and a phone with
  // thousands of songs stood still.
  const collator = typeof Intl !== 'undefined' && Intl.Collator ? new Intl.Collator('tr', { sensitivity: 'base' }) : null;
  const c = collator ? collator.compare : (a: string, b: string) => a.localeCompare(b, 'tr', { sensitivity: 'base' });
  return [...list].sort((a, b) => c(a.title, b.title) || c(a.artist, b.artist) || c(a.id, b.id));
}

/** The search field over the phone's songs: every word in the title, the artist or the file's name. */
export const filterSongs = (list: DeviceSong[], query: string) =>
  query.trim() ? list.filter((s) => matchTrack({ title: s.title, artist: s.artist, byName: s.filename }, query)) : list;

/**
 * Why the server would refuse this song before anything is read, or null when it may go: its type by the file's name
 * and its length when the library knows it. The size is checked when the file is opened (uploadTrack).
 */
export function songProblem(s: Pick<DeviceSong, 'filename' | 'seconds'>): string | null {
  if (!audioType(s.filename)) return 'Bu dosya türü çalınamıyor';
  if (s.seconds > 0 && s.seconds < TRACK_MIN_SECONDS) return '5 saniyeden kısa';
  if (s.seconds > TRACK_MAX_SECONDS) return '20 dakikadan uzun';
  return null;
}

/** Turkish letters folded and spaces squeezed, so "ŞARKI  adı" and "şarkı adı" are the same name. */
const fold = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Whether this song is already in my library: the same title and artist (letters folded) and, when both lengths are
 * known, within 2 seconds of each other. A file picked from Dosyalar has no length yet: its name alone decides.
 */
type Named = { title: string; artist?: string; seconds?: number };
export const inLibrary = (s: Named, lib: Named[]) => libraryIndex(lib)(s);
/** The same question for many songs: the library's names are folded once, not again for every song asked. */
export function libraryIndex(lib: Named[]): (s: Named) => boolean {
  const key = (x: Named) => `${fold(x.title)}\n${fold(x.artist ?? '')}`;
  const lengths = new Map<string, number[]>();
  for (const x of lib) {
    const k = key(x);
    const held = lengths.get(k);
    if (held) held.push(x.seconds ?? 0);
    else lengths.set(k, [x.seconds ?? 0]);
  }
  return (s) => !!lengths.get(key(s))?.some((n) => !s.seconds || !n || Math.abs(n - s.seconds) <= 2);
}

/** A song left out of an import and why (shown to the person). */
export type Skipped = { name: string; reason: string };

/**
 * The songs to upload, in the order they were ticked, and those left out: already in the library (or ticked twice),
 * refused by the server's limits, or over the library's room (`left` places).
 */
export function planImport<T extends { title: string; artist?: string; seconds?: number; filename: string }>(
  picked: T[],
  lib: Named[],
  left: number,
): { queue: T[]; skipped: Skipped[] } {
  const queue: T[] = [];
  const skipped: Skipped[] = [];
  const seen: Named[] = [];
  const have = libraryIndex(lib);
  for (const s of picked) {
    const name = s.artist ? `${s.artist} - ${s.title}` : s.title;
    const problem = songProblem({ filename: s.filename, seconds: s.seconds ?? 0 });
    if (problem) skipped.push({ name, reason: problem });
    else if (have(s)) skipped.push({ name, reason: 'Zaten kütüphanende' });
    else if (inLibrary(s, seen)) skipped.push({ name, reason: 'İki kez seçildi' });
    else if (queue.length >= left) skipped.push({ name, reason: 'Kütüphanede yer kalmadı' });
    else {
      queue.push(s);
      seen.push({ title: s.title, artist: s.artist, seconds: s.seconds });
    }
  }
  return { queue, skipped };
}

/**
 * Uploads the queue one song at a time (a phone line is no faster with several at once, and each file is copied to
 * the cache first). A song that fails is noted and the next one goes on. `progress` is told after each song.
 */
export async function runImport<T, R>(
  queue: T[],
  upload: (item: T) => Promise<R>,
  nameOf: (item: T) => string,
  progress?: (done: number, total: number) => void,
): Promise<{ added: R[]; failed: Skipped[] }> {
  const added: R[] = [];
  const failed: Skipped[] = [];
  for (const [i, item] of queue.entries()) {
    try {
      added.push(await upload(item));
    } catch (e) {
      failed.push({ name: nameOf(item), reason: e instanceof Error && e.message ? e.message : 'Yüklenemedi' });
    }
    progress?.(i + 1, queue.length);
  }
  return { added, failed };
}

/** The lines of the report after an import: at most `max` songs by name, then how many more. */
export function importReport(left: Skipped[], max = 5): string {
  const lines = left.slice(0, max).map((x) => `${x.name}: ${x.reason}`);
  if (left.length > max) lines.push(`+${left.length - max} parça daha`);
  return lines.join('\n');
}
