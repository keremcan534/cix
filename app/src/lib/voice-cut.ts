// The phone stopped a voice recording for good (lib/voice-take): says so, and reports how it went. iPhone's own reason was
// never seen (30 Dec 2026), so the report carries what there is: how much was recorded and how often it was begun.
import { showAlert } from '@/lib/alert';
import { reportError } from '@/lib/reporting';
import type { TakeEnd } from '@/lib/voice-take';

/** The app was left in the middle of a recording made in a room (lib/room-take useLeaveInRoom). */
export const tellLeft = () => showAlert('Kayıt yarıda kesildi', 'Uygulamadan çıktığın için ses kaydı durdu, hiçbir şey gönderilmedi. Yeniden kaydet.');

export function tellCut(where: 'dm' | 'family' | 'intro', end: TakeEnd) {
  reportError(new Error('voice-cut'), { where, heard_ms: String(end.ms), held_ms: String(end.heldMs), tries: String(end.tries) });
  showAlert('Kayıt yarıda kesildi', 'Telefon ses kaydını durdurdu, hiçbir şey gönderilmedi. Yeniden kaydet.');
}
