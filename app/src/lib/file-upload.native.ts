// A file on the phone put in the app's storage, without ever holding it in memory (lib/file-upload explains why):
// the native upload (expo-file-system uploadAsync) streams it from disk on a background thread. A picked file that is a
// content:// address (expo-document-picker with copyToCacheDirectory off) is first copied to the app's cache by
// copyAsync, which also runs off the main thread: the picker's own copy ran on it, and a slow or cloud-backed song
// froze the app until Android called it not responding (Play Console, Dec 2026: DocumentPickerModule ANR).
import * as FileSystem from 'expo-file-system/legacy';

import { refusalOf } from '@/lib/api';
import type { LocalFile, Sent, UploadTarget } from '@/lib/file-upload';

export type { LocalFile, Sent, UploadTarget };

let seq = 0;
const ext = (name?: string) => /\.([A-Za-z0-9]{1,5})$/.exec(name ?? '')?.[1]?.toLowerCase() ?? '';

/** A picked file made readable by its address: a content:// one copied to the cache (released after), a file:// one as it is. */
export async function localCopy(uri: string, name?: string): Promise<{ uri: string; release: () => Promise<void> }> {
  if (!uri.startsWith('content:')) return { uri, release: async () => {} };
  const dir = `${FileSystem.cacheDirectory}upload/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const e = ext(name);
  const to = `${dir}${Date.now().toString(36)}-${++seq}${e ? `.${e}` : ''}`;
  const release = () => FileSystem.deleteAsync(to, { idempotent: true }).catch(() => {});
  try {
    await FileSystem.copyAsync({ from: uri, to });
  } catch (err) {
    await release();
    throw err;
  }
  return { uri: to, release };
}

/** Opens a file to send: its size read from the disk, nothing read into memory. Throws when it can't be read. */
export async function openLocal(uri: string): Promise<LocalFile> {
  const copy = await localCopy(uri);
  try {
    const info = await FileSystem.getInfoAsync(copy.uri);
    if (!info.exists || info.isDirectory) throw new Error('no file');
    return { uri: copy.uri, size: info.size ?? 0, type: '', release: copy.release };
  } catch (err) {
    await copy.release();
    throw err;
  }
}

/** A file's size in bytes without copying it (0: the phone doesn't say). Throws when it can't be read. */
export async function sizeOf(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || info.isDirectory) throw new Error('no file');
  return info.size ?? 0;
}

/** PUTs the file to the storage from disk. Throws when the network fails; a refusal comes back as `ok: false`. */
export async function sendFile(file: LocalFile, target: UploadTarget): Promise<Sent> {
  const r = await FileSystem.uploadAsync(target.uploadUrl, file.uri, {
    httpMethod: (target.method ?? 'PUT') as 'PUT',
    headers: target.headers,
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    sessionType: FileSystem.FileSystemSessionType.FOREGROUND,
  });
  const ok = r.status >= 200 && r.status < 300;
  return { ok, status: r.status, refusal: ok ? '' : refusalOf(r.status, r.body ?? '') };
}
