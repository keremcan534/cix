// The phone's own song list (Android's music library). This is the web's (and the Node tests') side: there is no such
// list, so the Kütüphanem view keeps the file picker. Phones use device-songs.native.ts.
import type { DeviceSong } from '@/lib/live/music-import';

/** Whether the app may read the songs: `granted`, or not and whether asking again shows the phone's question. */
export type SongAccess = { granted: boolean; canAskAgain: boolean };

/** Whether this phone has a song list to show (Android only: iPhone's music library gives no files). */
export const deviceSongsSupported = false;

export async function songAccess(_ask: boolean): Promise<SongAccess> {
  return { granted: false, canAskAgain: false };
}

export async function loadDeviceSongs(): Promise<DeviceSong[]> {
  return [];
}

/** The addresses the upload may read the song from, best first. */
export function songFileUris(song: Pick<DeviceSong, 'id' | 'uri'>): string[] {
  return [song.uri];
}
