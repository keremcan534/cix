// Live mode (lib/live): music in the rooms (server/api/music.mjs). The owner, the room's admins and its DJs play songs
// of their own phone there (lib/live/my-songs keeps the list, lib/live/song-feeder plays it). Everyone in the room hears
// the same point of the same track: the server keeps the room's rows, which one plays and when it started (the room
// metadata `music`, lib/live/room-bus), and each phone plays the file itself at the position the server's clock gives
// (nowPlaying). Only lib/api and lib/sanction-time are used, so Node tests can load this; the sheet and the player are in
// components/room/room-music.
import * as api from '@/lib/api';
import { raw } from '@/lib/i18n';
import { LIST_MAX, parseMusic, type MusicRepeat, type QueueTrack, type RoomMusic } from '@/lib/live/room-bus';
import { serverNow, setServerNow } from '@/lib/sanction-time';

export type { MusicRepeat, QueueTrack, RoomMusic };
export { LIST_MAX };
/** A track the server keeps for me: one an app from before lib/live/my-songs uploaded (`artist` '' when none). */
export type LibraryTrack = { id: string; title: string; artist?: string; url: string; seconds: number; createdAt: string };
/** A file the picker returned (expo-document-picker asset). */
export type PickedAudio = { uri: string; name: string; size?: number | null; mimeType?: string | null };
/**
 * What the owner, admins and DJs do to the room's music (server/api/music.mjs): add tracks to the room's list; ahead:
 * my rows other than the playing one become these; play one now; a row now (jump), next (top) or off the list
 * (remove); next, previous, pause, resume; the repeat mode; stop (the music stops, the list stays: "Kapat"); clear (the
 * list empties too);
 * volume: how loud the music is for everyone in the room (0–100);
 * dance: a ready-made song (lib/live/dance) now, round and round, and the room's Dans Pisti with it.
 */
export type MusicAction =
  | { action: 'add'; tracks: string[] }
  | { action: 'ahead'; tracks: string[]; start?: true }
  | { action: 'play' | 'add' | 'dance'; track: string }
  | { action: 'jump' | 'top' | 'remove'; key: string }
  | { action: 'skip' | 'prev' | 'pause' | 'resume' | 'stop' }
  | { action: 'clear'; mine: true }
  | { action: 'repeat'; mode: MusicRepeat }
  | { action: 'volume'; level: number };

/** The server's limit (media.mjs). */
export const TRACK_MAX_BYTES = 20 * 1024 * 1024;
export const NO_MUSIC: RoomMusic = { tracks: [], startedAt: null, pausedAt: null, repeat: 'off', list: [] };

/** How loud the music is in the room (0–1). */
export const roomLevelOf = (m: RoomMusic | null) => m?.volume ?? 1;
/**
 * How loud the music's player plays (0–1): `volume` is this phone's slider, `room` the room's level. The ear hears
 * loudness, not amplitude: squared, half way on a slider sounds about half as loud.
 *
 * iPhone (owners, 26 Dec 2026: the same song is quieter there than on Android): Apple's echo cancelling turns down every
 * sound outside the voice engine while the mic side runs; the voice library asks for the least of it already, and it goes
 * only with the echo cancelling itself. So this phone's slider climbs faster there (0.65, where it starts: about twice
 * the amplitude), full stays full. The room's level keeps its curve, so "kıs" lowers the music by as much as elsewhere.
 */
export function playerVolume(volume: number, room: number, platform: string) {
  const own = platform === 'ios' ? 1 - (1 - volume) ** 2 : volume ** 2;
  return own * room ** 2;
}
/** The bar's "kıs" button: low enough to talk over (0–100 of the room's level), about a third as loud. */
export const TALK_LEVEL = 35;
/** What a tap on it asks for: down to TALK_LEVEL, or back to where it was (`before`, 0–100; everything when unknown). */
export function lowerTap(level: number, before: number | null): number {
  return Math.round(level * 100) > TALK_LEVEL ? TALK_LEVEL : before !== null && before > TALK_LEVEL ? before : 100;
}

/**
 * What plays at `now` (server ms): the track the room's clock is in and how far into it (seconds), or null when
 * nothing does. A track that has played through stays first in the metadata until the server next writes it, so
 * the clock is walked through the tracks rather than trusting tracks[0]: round and round with repeat one (a single
 * track) and all (the whole list). `lap` counts the rounds, so the player starts a track again that comes round.
 */
export function nowPlaying(m: RoomMusic | null, now: number) {
  if (!m || !m.tracks.length || m.startedAt === null) return null;
  const paused = m.pausedAt !== null;
  let at = Math.max(0, (m.pausedAt ?? now) - m.startedAt);
  const tracks = m.repeat === 'one' ? m.tracks.slice(0, 1) : m.tracks;
  let lap = 0;
  if (m.repeat !== 'off') {
    const round = tracks.reduce((n, t) => n + t.seconds * 1000, 0);
    lap = Math.floor(at / round);
    at -= lap * round;
  }
  for (let i = 0; i < tracks.length; i++) {
    const len = tracks[i].seconds * 1000;
    if (at < len) return { index: i, track: tracks[i], position: at / 1000, paused, lap };
    at -= len;
  }
  return null;
}
export type NowPlaying = NonNullable<ReturnType<typeof nowPlaying>>;

/**
 * When the room's player reads the clock again (ms): just after the track ends, else within 10 s (the player is put
 * back on the room's point then). Never each second: every read draws the whole room again, and the music bar and the
 * sheet count the seconds themselves. `away`: the app is in the background and the music silent here: there is no player to
 * put back and nothing to see, so only the track's end is waited for; null: nothing to wait for.
 */
export function clockReadIn(np: NowPlaying | null): number;
export function clockReadIn(np: NowPlaying | null, away: boolean): number | null;
export function clockReadIn(np: NowPlaying | null, away = false) {
  const left = np && !np.paused ? (np.track.seconds - np.position) * 1000 : Infinity;
  if (away) return left === Infinity ? null : Math.max(250, left + 60);
  return Math.max(250, Math.min(10_000, left + 60));
}

/** The repeat button: off → all → one → off. */
export const nextRepeat = (r: MusicRepeat): MusicRepeat => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off');
export const REPEAT_LABEL: Record<MusicRepeat, string> = { off: 'Tekrar kapalı', all: 'Liste tekrarlanıyor', one: 'Parça tekrarlanıyor' };

// The types media.mjs takes; a picker that says nothing (or something odd) is read by the file's extension.
const TYPES = new Set(['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/ogg', 'audio/flac', 'audio/wav', 'audio/x-wav']);
const BY_EXT: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav' };
/** The file's type for the upload, or null when the server would refuse it. */
export function audioType(name: string, picked?: string | null): string | null {
  const p = picked?.toLowerCase();
  if (p && TYPES.has(p)) return p;
  const ext = name.split('?')[0].split('.').pop()?.toLowerCase() ?? '';
  return BY_EXT[ext] ?? null;
}

const bareName = (name: string) =>
  name
    .replace(/\.[A-Za-z0-9]{2,5}$/, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
/** "gece_mavisi-01.mp3" → "gece mavisi-01": the file's name without its extension, at most 80 characters. */
export const trackTitle = (name: string) => (bareName(name) || raw('Parça')).slice(0, 80);

/**
 * "Sezen Aksu - Gülümse.mp3" → { artist: 'Sezen Aksu', title: 'Gülümse' }: music files are mostly named
 * "Sanatçı - Parça". A name without " - " is all title.
 */
export function trackName(name: string): { title: string; artist: string } {
  const m = /^(.+?) [-–—] (.+)$/.exec(bareName(name));
  if (!m || m[1].length > 80) return { title: trackTitle(name), artist: '' };
  return { title: m[2].slice(0, 80), artist: m[1] };
}

/** "3:05" */
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Turkish letters folded, so "ŞARKI" finds "şarkı" and "i" finds "İ". */
const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
/** The search field: every word in the title, the artist or who added it. */
export function matchTrack(t: { title: string; artist?: string; byName?: string }, query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([t.title, t.artist, t.byName].filter(Boolean).join(' '));
  return words.every((w) => hay.includes(w));
}

/** What older apps uploaded for me. */
export const myMusic = () => api.apiRequest<{ tracks: LibraryTrack[] }>('GET', '/api/music').then((r) => r.tracks);
/** Deletes one of them there, and off every room list it is on. */
export const removeTrack = (id: string) => api.apiRequest<{ removed: true }>('POST', '/api/music/remove', { id });

/**
 * The checks a picked file passes before anything is read or copied (its type by name or the picker's type, its size
 * when the picker knows it). Throws with the sentence to show.
 */
export function checkTrackFile(a: PickedAudio): string {
  const type = audioType(a.name, a.mimeType);
  if (!type) throw new Error('Bu dosya çalınamıyor. MP3, M4A, AAC, OGG, FLAC ya da WAV seç.');
  if (a.size && a.size > TRACK_MAX_BYTES) throw new Error('Dosya en fazla 20 MB olabilir.');
  return type;
}

/** The room's music now and whether I may play there; also sets the server clock the position is read on. */
export async function roomMusicGet(room: string) {
  const r = await api.apiRequest<{ music: unknown; canPlay: boolean; serverNow: string }>('GET', `/api/rooms/music?room=${encodeURIComponent(room)}`);
  setServerNow(r.serverNow);
  return { music: parseMusic(r.music) ?? NO_MUSIC, canPlay: r.canPlay === true };
}

/** Owner, admins and DJs: a change to the room's music (MusicAction). Answers the music now. */
export async function roomMusicAction(room: string, body: MusicAction) {
  const r = await api.apiRequest<{ music: unknown; serverNow: string }>('POST', '/api/rooms/music', { room, ...body });
  setServerNow(r.serverNow);
  return parseMusic(r.music) ?? NO_MUSIC;
}

/** What plays in the room right now on the server's clock. */
export const playingNow = (m: RoomMusic | null) => nowPlaying(m, serverNow());
