// One song of my phone to the server for its turn in a room (lib/live/song-feeder; server/api/music.mjs 'Geçici kopya'):
// read where it is, its name and size told first, then the file sent straight to the storage. The server keeps that copy
// only while the room needs it. What is wrong with the song itself comes back as a SongProblem.
import * as api from '@/lib/api';
import { songFileUris } from '@/lib/device-songs';
import { openLocal, sendFile, type LocalFile, type Sent, type UploadTarget } from '@/lib/file-upload';
import { keptUri } from '@/lib/kept-songs';
import { TRACK_MAX_BYTES, type LibraryTrack } from '@/lib/live/music';
import type { MySong } from '@/lib/live/my-songs';
import { SongProblem, fileOf, type Copy } from '@/lib/live/song-feeder';

/** The addresses this phone may read the song from, best first. */
export const songUris = ({ src }: MySong): string[] => (src.kind === 'media' ? songFileUris(src) : src.kind === 'file' ? [keptUri(src.name)] : []);

/** Throws when nothing can be read there. */
export async function openSong(uris: string[]): Promise<LocalFile> {
  let why: unknown = new Error('no file');
  for (const uri of uris) {
    try {
      return await openLocal(uri);
    } catch (e) {
      why = e;
    }
  }
  throw why;
}

/** `now`: it is to play at once, so the server says first when I may not. */
export async function sendSong(room: string, song: MySong, now: boolean): Promise<Copy> {
  let file: LocalFile;
  try {
    file = await openSong(songUris(song));
  } catch {
    throw new SongProblem('Şarkı telefonunda bulunamadı. Silinmiş ya da taşınmış olabilir.');
  }
  try {
    if (!file.size || file.size > TRACK_MAX_BYTES) throw new SongProblem('Dosya en fazla 20 MB olabilir.');
    const body = { room, title: song.title, ...(song.artist && { artist: song.artist }), seconds: song.seconds, size: file.size, contentType: song.type, ...(now && { now: true }) };
    let r: UploadTarget & { track: LibraryTrack };
    try {
      r = await api.apiRequest('POST', '/api/music/passing', body);
    } catch (e) {
      // Its name or its kind isn't taken (a phone number in the name…): the same answer every time.
      if (e instanceof api.ApiError && e.status === 400) throw new SongProblem(e.message, true);
      throw e;
    }
    let sent: Sent;
    try {
      sent = await sendFile(file, r);
    } catch {
      throw new Error('Şarkı odaya gönderilemedi. İnternetini kontrol edip tekrar dene.');
    }
    if (!sent.ok) throw new Error(`Şarkı odaya gönderilemedi (${sent.refusal}). Tekrar dene.`);
    return { track: r.track.id, file: fileOf(r.track.url) };
  } finally {
    await file.release();
  }
}
