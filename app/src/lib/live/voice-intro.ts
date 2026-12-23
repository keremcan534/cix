// Ses tanıtımı on the server (server/api/voice-intro.mjs): the phone's recording put in the storage as kind 'voice'
// (an upload address for its size, its bytes PUT there), then saved on my profile; the server reads it back and
// refuses a wrong one with a sentence that says what to do. Taking it off deletes its file there.
import * as api from '@/lib/api';
import { openLocal, sendFile, type LocalFile, type Sent } from '@/lib/file-upload';
import { myFilledOwner, putMyFilled } from '@/lib/live/my-filled';
import { parseVoice, type VoiceIntro } from '@/lib/voice-intro-core';

/** The recorder's file (an AAC .m4a) on my profile; resolves with the clip as the server keeps it. */
export async function saveVoiceIntro(uri: string): Promise<VoiceIntro> {
  const owner = myFilledOwner();
  let file: LocalFile;
  try {
    file = await openLocal(uri);
  } catch {
    throw new Error('Ses kaydı okunamadı. Yeniden kaydet.');
  }
  let target: Awaited<ReturnType<typeof api.uploadUrl>>;
  try {
    if (!file.size) throw new Error('Ses kaydı boş. Yeniden kaydet.');
    target = await api.uploadUrl('voice', 'audio/mp4', file.size);
    let res: Sent;
    try {
      res = await sendFile(file, target);
    } catch {
      throw new Error('Ses kaydı yüklenemedi. İnternetini kontrol edip tekrar dene.');
    }
    if (!res.ok) throw new Error(`Ses kaydı yüklenemedi (${res.refusal}). Tekrar dene.`);
  } finally {
    await file.release();
  }
  const voice = parseVoice(await api.saveVoice(target.publicUrl));
  if (!voice) throw new Error('Ses kaydı kaydedilemedi. Tekrar dene.');
  putMyFilled(owner, { voice: true });
  return voice;
}

/** Takes my clip off my profile. */
export async function removeVoiceIntro(): Promise<null> {
  const owner = myFilledOwner();
  await api.removeVoice();
  putMyFilled(owner, { voice: false });
  return null;
}
