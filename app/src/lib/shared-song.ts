// The songs shared to the app that wait to go into Kütüphanem (lib/shared-song-core): kept in memory from the moment the
// address opens the app until components/shared-songs, mounted while signed in, takes them. Signed out, they wait for the
// sign-in. Also tells an open Kütüphanem (components/room/room-music) which track has just come in.
import type { LibraryTrack } from '@/lib/live/music';
import { songToTake, type SharedSong } from '@/lib/shared-song-core';

let waiting: SharedSong[] = [];
/** Every address taken in this run, and those not finished yet. */
const seen = new Set<string>();
const open = new Set<string>();
const listeners = new Set<() => void>();
const libraries = new Set<(t: LibraryTrack) => void>();

/** Called for every address that opens the app. True: it was a file, and no screen is opened for it. */
export function songOpened(path: string, initial: boolean): boolean {
  const song = songToTake(path, initial, seen, open);
  if (!song) return /^file:/i.test(path);
  seen.add(song.uri);
  open.add(song.uri);
  waiting.push(song);
  listeners.forEach((l) => l());
  return true;
}

/** The songs waiting now; they are the caller's from here on, until `songDone`. */
export function takeSharedSongs(): SharedSong[] {
  const all = waiting;
  waiting = [];
  return all;
}
export const songDone = (s: SharedSong) => void open.delete(s.uri);

export function onSharedSongs(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export const libraryAdded = (t: LibraryTrack) => libraries.forEach((l) => l(t));
/** Hears each track that a shared song became. */
export function onLibraryAdded(fn: (t: LibraryTrack) => void) {
  libraries.add(fn);
  return () => void libraries.delete(fn);
}
