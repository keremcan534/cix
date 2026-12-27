// A file on the phone put in the app's storage (an upload address from api.uploadUrl, the file PUT there).
// This is the web's (and the Node tests') way: the file read as bytes (api.readFile) and sent with fetch. Phones use
// file-upload.native.ts, which never holds the file in memory: on Android, Expo's fetch keeps a whole body twice
// (its queue and the buffer it hands over), and a 20 MB song read that way ran phones out of memory (Play Console,
// Dec 2026: expo.modules.fetch.ResponseSink.finalize and okio.Segment OutOfMemoryError).
import * as api from '@/lib/api';

/** A file ready to send: its address (a file the app may read), size in bytes and the type the phone gave it ('' when unknown). */
export type LocalFile = { uri: string; size: number; type: string; data?: ArrayBuffer; release: () => Promise<void> };
/** Where it goes: api.uploadUrl's answer. */
export type UploadTarget = { uploadUrl: string; method?: string; headers: Record<string, string> };
/** The storage's answer: `refusal` is api.refusalOf's "403 AccessDenied" when it said no. */
export type Sent = { ok: boolean; status: number; refusal: string };

/** A picked file made readable by its address (on a phone a content:// file is copied to the cache first). Web: as it is. */
export async function localCopy(uri: string, _name?: string): Promise<{ uri: string; release: () => Promise<void> }> {
  return { uri, release: async () => {} };
}

/** Opens a file to send. Throws when it can't be read. */
export async function openLocal(uri: string): Promise<LocalFile> {
  const f = await api.readFile(uri);
  return { uri, size: f.data.byteLength, type: f.type, data: f.data, release: async () => {} };
}

/** A file's size in bytes. Throws when it can't be read. */
export const sizeOf = async (uri: string): Promise<number> => (await api.readFile(uri)).data.byteLength;

/** PUTs the file to the storage. Throws when the network fails; a refusal comes back as `ok: false`. */
export async function sendFile(file: LocalFile, target: UploadTarget): Promise<Sent> {
  const res = await fetch(target.uploadUrl, { method: target.method ?? 'PUT', headers: target.headers, body: file.data });
  return { ok: res.ok, status: res.status, refusal: res.ok ? '' : await api.storageRefusal(res) };
}
