// Songs kept in the app's own folder (lib/live/my-songs, source 'file'). This is the web's (and the Node tests') side: a
// picked file's address is all there is. Phones use kept-songs.native.ts.

/** Keeps a picked or shared file; answers its name for `keptUri`. */
export async function keepSong(uri: string, _filename: string): Promise<string> {
  return uri;
}
export const keptUri = (name: string) => name;
export async function dropSong(_name: string): Promise<void> {}
