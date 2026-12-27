// Songs kept in the app's own folder (lib/live/my-songs, source 'file'): one picked in Dosyalar or shared to the app on
// iPhone. The phone lets the app read those only for a moment, so a shortcut to them would open nothing the next day; the
// copy leaves with the song. Android's song list needs none (lib/device-songs reads the song where it is).
import * as FileSystem from 'expo-file-system/legacy';

const dir = () => `${FileSystem.documentDirectory}songs/`;
let seq = 0;

/** Keeps a picked or shared file; answers its name for `keptUri`: iPhone moves the app's folder with each update. */
export async function keepSong(uri: string, filename: string): Promise<string> {
  await FileSystem.makeDirectoryAsync(dir(), { intermediates: true }).catch(() => {});
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(filename)?.[1]?.toLowerCase();
  const name = `${Date.now().toString(36)}-${++seq}${ext ? `.${ext}` : ''}`;
  try {
    // Off the main thread, as lib/file-upload localCopy.
    await FileSystem.copyAsync({ from: uri, to: dir() + name });
  } catch (e) {
    await dropSong(name);
    throw e;
  }
  return name;
}
export const keptUri = (name: string) => dir() + name;
export const dropSong = (name: string): Promise<void> => FileSystem.deleteAsync(keptUri(name), { idempotent: true }).catch(() => {});
