// A song shared to the app on iPhone ("Paylaş › Similar Club" in WhatsApp, Dosyalar, Safari; owners, 22 Dec 2026): Apple's
// music library gives no files to apps, so an iPhone has no list to tick songs in as Android does (lib/device-songs).
// app.json names the audio types the app opens (CFBundleDocumentTypes); iOS then copies the shared file into the app's
// Inbox folder and opens the app with its file:// address, which app/+native-intent hands to lib/shared-song. This file is
// the pure part, so Node tests can load it.
import { trackName } from '@/lib/live/music';
import { importReport, type Skipped } from '@/lib/live/music-import';

/** A file iOS put in the app's Inbox: where it is and its name with the extension. */
export type SharedSong = { uri: string; name: string };

/** The file an address that opened the app points to, or null when it is a link and not a file. */
export function sharedSongOf(path: string): SharedSong | null {
  if (!/^file:\/\//i.test(path)) return null;
  const last = path.split(/[?#]/)[0].split('/').pop() ?? '';
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // A stray % in the name: as it came.
  }
  // iOS writes "ş" as "s" and its mark apart; the library compares and shows whole letters.
  name = name.normalize('NFC').trim();
  return name ? { uri: path, name } : null;
}

/** Whether the file is iOS's own copy for us: only such a file is deleted once it is in the library. */
export const isInboxCopy = (uri: string) => /(^|[/-])Inbox\//.test(uri);

/**
 * What an address that opens the app adds to the songs waiting. The same address comes twice when the app is started by it
 * (as the first address and as an event), and again when the router reads the first address later; a song shared once
 * more has the same address too, but comes to a running app (`initial` false) after the first one is done.
 */
export function songToTake(path: string, initial: boolean, seen: ReadonlySet<string>, open: ReadonlySet<string>): SharedSong | null {
  const song = sharedSongOf(path);
  if (!song || open.has(song.uri) || (initial && seen.has(song.uri))) return null;
  return song;
}

export const songLabel = (filename: string) => {
  const n = trackName(filename);
  return n.artist ? `${n.artist} - ${n.title}` : n.title;
};

/** What the person reads once the shared songs are done: `added` by file name, `left` those that were not. */
export function sharedReport(added: string[], left: Skipped[]): { title: string; text: string } {
  if (!added.length) return { title: 'Şarkı eklenmedi', text: importReport(left) };
  const where = 'Odada müzik penceresinden “Müzik ekle”ye dokununca Kütüphanem’de görürsün.';
  if (added.length === 1 && !left.length) return { title: 'Kütüphanene eklendi', text: `${songLabel(added[0])}\n\n${where}` };
  return { title: `${added.length} şarkı kütüphanene eklendi`, text: left.length ? `Eklenmeyenler:\n${importReport(left)}` : where };
}
