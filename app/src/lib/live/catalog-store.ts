// The catalog's copy on the phone, whatever its length (lib/live/catalog-live). Android's storage reads a row through a
// 2 MB window: a longer row can be written but never read again, and the app would start every time as if it had no copy.
// The copy is 186 KB today and grows with the shop, so past CHUNK characters it is kept in several rows.
export type Store = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

/** Characters a row holds; a letter takes up to three bytes there. */
export const CHUNK = 300_000;
const HEAD = /^#parca:(\d{1,3}):(\w+)$/;
const partKey = (key: string, i: number) => `${key}:${i}`;

/** Rows a copy left behind when it needed more of them than the new one does. */
async function drop(store: Store, key: string, from: number, to: number) {
  for (let i = from; i < to; i++) await store.removeItem(partKey(key, i));
}
const partsOf = (head: string | null) => Number(HEAD.exec(head ?? '')?.[1] ?? 0);

export async function saveLong(store: Store, key: string, text: string, stamp = Date.now().toString(36)): Promise<void> {
  const before = partsOf(await store.getItem(key));
  const n = text.length > CHUNK ? Math.ceil(text.length / CHUNK) : 0;
  // Each row says which copy it is of: one written only halfway (the app was closed) is no copy, not a mix of two.
  for (let i = 0; i < n; i++) await store.setItem(partKey(key, i), `${stamp}|${text.slice(i * CHUNK, (i + 1) * CHUNK)}`);
  await store.setItem(key, n ? `#parca:${n}:${stamp}` : text);
  await drop(store, key, n, before);
}

export async function readLong(store: Store, key: string): Promise<string | null> {
  const head = await store.getItem(key);
  const m = HEAD.exec(head ?? '');
  if (!m) return head;
  let out = '';
  for (let i = 0; i < Number(m[1]); i++) {
    const part = await store.getItem(partKey(key, i));
    if (!part?.startsWith(`${m[2]}|`)) return null;
    out += part.slice(m[2].length + 1);
  }
  return out;
}
