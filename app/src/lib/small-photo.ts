// A person's photo or a room's cover drawn small (a list, a mic, a chat line) is asked for small: the server keeps a
// 320 px copy of it (server/api/thumbs.mjs), about a fifth of the bytes and of the work of the whole one. Only addresses
// of those two kinds on a server change; any other, and anything drawn larger, stays as it is. An older server sends the
// whole photo for the same address.
const SMALL_PX = 320;
const STORED = /^https?:\/\/[^/?#]+\/api\/media\/f\/(avatar|roomcover)\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,80}\.(jpg|png|webp)$/;

/** `uri` for a box `dp` wide and high at most, on a screen of `density` pixels a dp. */
export function smallPhoto(uri: string, dp: number | undefined, density: number): string {
  if (!dp || !(dp > 0) || dp * density > SMALL_PX || !STORED.test(uri)) return uri;
  return `${uri}?w=${SMALL_PX}`;
}
