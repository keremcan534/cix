// The phone's own song list: every audio file in Android's music library (MediaStore), read through expo-media-library
// with the "Müzik ve ses" permission only (READ_MEDIA_AUDIO from Android 13, READ_EXTERNAL_STORAGE before; app.json
// asks the module's config plugin for audio alone, and plugins/with-no-media-read keeps photo and video permissions
// out). Only names, lengths and addresses are read here; a file is read when the person adds it (Kütüphanem's import).
// iPhone: the music library hands out no files (Apple Music songs are locked), so Kütüphanem keeps the file picker there.
import { Platform } from 'react-native';
import * as MediaLibrary from 'expo-media-library/legacy';

import { songOf, sortSongs, type DeviceSong } from '@/lib/live/music-import';

export type SongAccess = { granted: boolean; canAskAgain: boolean };

export const deviceSongsSupported = Platform.OS === 'android';

/** Whether the app may read the songs; `ask` shows the phone's question when it still may. */
export async function songAccess(ask: boolean): Promise<SongAccess> {
  if (!deviceSongsSupported) return { granted: false, canAskAgain: false };
  const r = ask ? await MediaLibrary.requestPermissionsAsync(false, ['audio']) : await MediaLibrary.getPermissionsAsync(false, ['audio']);
  return { granted: r.granted, canAskAgain: r.canAskAgain };
}

/** At most this many songs are listed (a phone with more is rare, and the list stays quick). */
const MAX_SONGS = 5000;
const PAGE = 500;

/** Every song on the phone, A–Z. Throws when the library can't be read (no permission). */
export async function loadDeviceSongs(): Promise<DeviceSong[]> {
  if (!deviceSongsSupported) return [];
  const out: DeviceSong[] = [];
  let after: string | undefined;
  for (;;) {
    const page = await MediaLibrary.getAssetsAsync({ mediaType: MediaLibrary.MediaType.audio, first: PAGE, after });
    for (const a of page.assets) out.push(songOf({ id: a.id, filename: a.filename, uri: a.uri, duration: a.duration }));
    if (!page.hasNextPage || out.length >= MAX_SONGS || !page.endCursor) break;
    after = page.endCursor;
  }
  return sortSongs(out.slice(0, MAX_SONGS));
}

/**
 * The addresses the upload may read the song from, best first: its content:// address in Android's audio library (read
 * through the ContentResolver and copied to the cache, as a file picked in Dosyalar is; the library's asset id is the
 * MediaStore id), then the file's own path.
 */
export function songFileUris(song: Pick<DeviceSong, 'id' | 'uri'>): string[] {
  return /^\d+$/.test(song.id) ? [`content://media/external/audio/media/${song.id}`, song.uri] : [song.uri];
}
