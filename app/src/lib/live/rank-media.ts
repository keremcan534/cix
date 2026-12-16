// Live mode: Rütbe görselleri (server/api/rank-media.mjs, room-decor.mjs). The phone picks a short video or GIF, puts
// it in the app's storage as it is ('animsrc'; the server reads it back, checks it, makes the small animated WebP and
// deletes it) and asks the server to use it. The server decides everything: whether my Rütbe gives it, the limits,
// what others see. The answers are read defensively (lib/rank-media).
import * as ImagePicker from 'expo-image-picker';

import * as api from '@/lib/api';
import { openLocal, sendFile, type LocalFile, type Sent } from '@/lib/file-upload';
import { focusStore } from '@/lib/live/focus-store';
import { loadLooks } from '@/lib/live/looks';
import { liveMode, myServerId } from '@/lib/live';
import { parseAnimatedAvatar, sourceType, type AnimatedAvatar, type MediaLimits } from '@/lib/rank-media';

/** A video or GIF the picker returned. */
export type PickedSource = { uri: string; mimeType?: string | null; duration?: number | null };

/**
 * Opens the gallery for a short video or a GIF (trimmed to `limits.maxSeconds` where the phone offers it). Resolves
 * with it, or null when nothing was picked.
 */
export async function pickMovingSource(limits: MediaLimits): Promise<PickedSource | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos', 'images'], allowsEditing: true, videoMaxDuration: limits.maxSeconds, quality: 1 });
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  return { uri: a.uri, mimeType: a.mimeType ?? null, duration: a.duration ?? null };
}

/** The picked file put in the storage as it is (kind 'animsrc'); resolves with its address. Throws a sentence. */
export async function putMovingSource(src: PickedSource): Promise<string> {
  // Through lib/file-upload: on a phone the file is streamed from disk, never held in memory (Play OOM, Dec 2026).
  let file: LocalFile;
  try {
    file = await openLocal(src.uri);
  } catch {
    throw new Error('Dosya okunamadı. Başka bir video ya da GIF seç.');
  }
  try {
    const type = sourceType(src.uri, src.mimeType ?? file.type);
    if (!type) throw new Error('Bu dosya kullanılamaz. Kısa bir video (MP4, MOV) ya da GIF seç.');
    const target = await api.uploadUrl('animsrc', type, file.size);
    let res: Sent;
    try {
      res = await sendFile(file, target);
    } catch {
      throw new Error('Dosya yüklenemedi. İnternetini kontrol edip tekrar dene.');
    }
    if (!res.ok) throw new Error(`Dosya yüklenemedi (${res.refusal}). Tekrar dene.`);
    return target.publicUrl;
  } finally {
    await file.release();
  }
}

const mine = focusStore(async () => parseAnimatedAvatar(await api.animatedAvatar()));
/** My animated photo as the server has it (null until read, and always without a server). */
export const useMyAnimatedAvatar = (on = true) => mine.useData(on);
export const refreshMyAnimatedAvatar = mine.refresh;

const after = (v: AnimatedAvatar | null) => {
  if (v) mine.put(v);
  // The rooms I'm in hear it from the server; my own look is read again here too.
  const me = myServerId();
  if (me) void loadLooks([me], Date.now());
  return v;
};

/** Uploads the picked video or GIF and makes it my animated photo; resolves with the answer. Throws the server's sentence. */
export async function setMyAnimatedAvatar(src: PickedSource): Promise<AnimatedAvatar | null> {
  if (!liveMode()) return null;
  const url = await putMovingSource(src);
  return after(parseAnimatedAvatar(await api.setAnimatedAvatar(url)));
}

/** Takes my animated photo off (the still one stays). */
export async function removeMyAnimatedAvatar(): Promise<void> {
  if (!liveMode()) return;
  await api.removeAnimatedAvatar();
  after(null);
  await mine.refresh();
}
