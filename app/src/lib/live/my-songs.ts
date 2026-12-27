// My songs on this phone (owners, 26 Dec 2026: "200 olsun liste, sadece telefondaki şarkıyı çalması için kısayol gibi"):
// Kütüphanem and Çalma listesi of the music window (components/room/room-music). Both are shortcuts kept on the phone, one
// pair for each account; the songs stay where they are, and nothing on the server grows with them. A song leaves the lists
// only when the person takes it out: not when it has played, the room closes or the app starts again. When a song's turn
// comes near in a room, lib/live/song-feeder sends its file there for as long as the room needs it.
//
// A song is one of Android's music library (its id there), a file kept in the app's own folder (picked from Dosyalar or
// shared to the app on iPhone: the address the phone gives for those is gone a moment later), or a track uploaded to the
// server by an app from before this list. Only AsyncStorage and React are used, so Node tests can load this.
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { LibraryTrack } from '@/lib/live/music';

/** Songs in Kütüphanem, and so on the list. */
export const SONGS_MAX = 200;
export type SongSource =
  /** Android's music library: its id, and the file's path as the library gave it. */
  | { kind: 'media'; id: string; uri: string }
  /** A copy in the app's own folder, by its name there (lib/kept-songs). */
  | { kind: 'file'; name: string }
  /** An older app's upload: played from the server's copy. */
  | { kind: 'track'; id: string; url: string };
export type MySong = {
  id: string;
  title: string;
  /** '' when none. */
  artist: string;
  seconds: number;
  /** The file's type (audio/mpeg…); '' for an older app's upload. */
  type: string;
  src: SongSource;
  /** Why the server doesn't take it (a phone number in its name…): said on its row, and never sent again. */
  refused?: string;
};
export type MySongs = {
  /** Kütüphanem, the newest first. */
  library: MySong[];
  /** Çalma listesi: ids of the library's songs in the order they play. */
  list: string[];
  /** Rooms whose list from before this one was taken over. */
  rooms: string[];
};
export const NO_SONGS: MySongs = { library: [], list: [], rooms: [] };
const ROOMS_MAX = 100;

const text = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : null);
function parseSource(raw: unknown): SongSource | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const [id, uri, name, url] = [text(o.id, 100), text(o.uri, 2000), text(o.name, 200), text(o.url, 500)];
  if (o.kind === 'media' && id && uri) return { kind: 'media', id, uri };
  if (o.kind === 'file' && name) return { kind: 'file', name };
  if (o.kind === 'track' && id && url) return { kind: 'track', id, url };
  return null;
}
/** Whatever was stored → the lists; an odd song is left out, not the rest with it. */
export function parseSongs(raw: unknown): MySongs {
  if (!raw || typeof raw !== 'object') return NO_SONGS;
  const o = raw as Record<string, unknown>;
  const library: MySong[] = [];
  const ids = new Set<string>();
  for (const x of (Array.isArray(o.library) ? o.library : []) as Record<string, unknown>[]) {
    const src = parseSource(x?.src);
    const [id, title] = [text(x?.id, 120), text(x?.title, 80)];
    if (!src || !id || !title || ids.has(id)) continue;
    ids.add(id);
    const refused = text(x.refused, 300);
    library.push({ id, title, artist: text(x.artist, 80) ?? '', seconds: Number.isFinite(x.seconds) ? (x.seconds as number) : 0, type: text(x.type, 60) ?? '', src, ...(refused && { refused }) });
  }
  const strings = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((k): k is string => typeof k === 'string'))];
  return { library, list: strings(o.list).filter((id) => ids.has(id)), rooms: strings(o.rooms).slice(-ROOMS_MAX) };
}

/** New songs on top of the library, as many as there is room for; one that is there already stays as it is. */
export function withAdded(s: MySongs, songs: MySong[]): MySongs {
  const have = new Set(s.library.map((x) => x.id));
  const fresh = songs.filter((x) => !have.has(x.id) && !!have.add(x.id)).slice(0, Math.max(0, SONGS_MAX - s.library.length));
  return fresh.length ? { ...s, library: [...fresh, ...s.library] } : s;
}
const trackId = (id: string) => `t${id}`;
/** The server's library (older apps' uploads) as it is now: new ones at the end, those deleted there gone. */
export function withTracks(s: MySongs, tracks: LibraryTrack[]): MySongs {
  const now = new Set(tracks.map((t) => trackId(t.id)));
  const kept = s.library.filter((x) => x.src.kind !== 'track' || now.has(x.id));
  const have = new Set(kept.map((x) => x.id));
  const fresh = tracks
    .filter((t) => !have.has(trackId(t.id)))
    .map((t): MySong => ({ id: trackId(t.id), title: t.title, artist: t.artist ?? '', seconds: t.seconds, type: '', src: { kind: 'track', id: t.id, url: t.url } }));
  if (!fresh.length && kept.length === s.library.length) return s;
  const library = [...kept, ...fresh];
  const ids = new Set(library.map((x) => x.id));
  return { ...s, library, list: s.list.filter((id) => ids.has(id)) };
}
/** Out of the library, and so off the list. */
export const withoutSongs = (s: MySongs, ids: string[]): MySongs => ({ ...s, library: s.library.filter((x) => !ids.includes(x.id)), list: s.list.filter((id) => !ids.includes(id)) });
/** At the end of the list, each song once: one that is there keeps its place. */
export function withListed(s: MySongs, ids: string[]): MySongs {
  const known = new Set(s.library.map((x) => x.id));
  const fresh = [...new Set(ids)].filter((id) => known.has(id) && !s.list.includes(id));
  return fresh.length ? { ...s, list: [...s.list, ...fresh] } : s;
}
/** "Öne al": right after song `after`, or first when that isn't on the list. */
export function withNext(s: MySongs, id: string, after: string | null): MySongs {
  if (!s.list.includes(id) || id === after) return s;
  const list = s.list.filter((x) => x !== id);
  list.splice(after ? list.indexOf(after) + 1 : 0, 0, id);
  return { ...s, list };
}
/** A room's list from before this one (`ids`: my rows there, in order) goes on mine, once for each room. */
export const withRoom = (s: MySongs, room: string, ids: string[]): MySongs =>
  s.rooms.includes(room) ? s : { ...withListed(s, ids), rooms: [...s.rooms, room].slice(-ROOMS_MAX) };

/** One account's songs: read from the phone once, written after each change. */
export class SongStore {
  private data = NO_SONGS;
  private reading: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly key: string;
  /** Whether the phone's copy has been read (until then the lists look empty). */
  loaded = false;
  constructor(uid: string) {
    this.key = `similarclub:songs:v1:${uid}`;
  }
  readonly get = () => this.data;
  readonly on = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  /** Throws when the phone's storage can't be read: nothing is written over it then, and the next call reads again. */
  load(): Promise<void> {
    this.reading ??= AsyncStorage.getItem(this.key)
      .then((raw) => {
        let stored: unknown = null;
        try {
          stored = raw === null ? null : JSON.parse(raw);
        } catch {
          // Junk: as a phone without songs.
        }
        this.data = parseSongs(stored);
        this.loaded = true;
        this.listeners.forEach((l) => l());
      })
      .catch((e) => {
        this.reading = null;
        throw e;
      });
    return this.reading;
  }
  /** A change made on what the phone holds; answers the lists after it. */
  async change(fn: (s: MySongs) => MySongs): Promise<MySongs> {
    await this.load();
    const next = fn(this.data);
    if (next !== this.data) {
      this.data = next;
      this.listeners.forEach((l) => l());
      await AsyncStorage.setItem(this.key, JSON.stringify(next));
    }
    return this.data;
  }
  song(id: string) {
    return this.data.library.find((x) => x.id === id) ?? null;
  }
}
const stores = new Map<string, SongStore>();
export function songStore(uid: string): SongStore {
  let s = stores.get(uid);
  if (!s) stores.set(uid, (s = new SongStore(uid)));
  return s;
}
