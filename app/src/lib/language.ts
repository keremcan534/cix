// Ayarlar › Dil: keeps the choice on the phone and starts the app again in it. Every screen, list and constant is written
// in one language from the first moment (lib/i18n), so the change is a fresh start and not a redraw.
import { reloadAppAsync } from 'expo';

import { showAlert } from '@/lib/alert';
import { LANG, type Lang } from '@/lib/i18n';
import { chosenLang, keepLang, startLang } from '@/lib/i18n-device';
import { settleSave } from '@/lib/persist';
import { endRoom, getSession } from '@/lib/room-session';

/** 'phone': chosen by the app (lib/i18n-core langOf): the country's, else the phone's language, else English. */
export type LangChoice = Lang | 'phone';

export const langChoice = (): LangChoice => chosenLang() ?? 'phone';

/** Asks, then restarts in the new language; a choice that reads the same as now is only kept. */
export function chooseLang(choice: LangChoice, onKept: () => void) {
  const before = chosenLang();
  const keep = (lang: Lang | null) => {
    try {
      keepLang(lang);
      return true;
    } catch {
      showAlert('Dil değiştirilemedi', 'Telefonun belleğinde yer olmayabilir. Biraz sonra tekrar dene.');
      return false;
    }
  };
  if (!keep(choice === 'phone' ? null : choice)) return;
  if (startLang() === LANG) return onKept();
  const inRoom = !!getSession().session && getSession().session?.status !== 'ended';
  showAlert('Dil değişsin mi?', inRoom ? 'Uygulama yeni dilde yeniden açılır ve odadan çıkarsın.' : 'Uygulama yeni dilde yeniden açılır.', [
    { text: 'Vazgeç', style: 'cancel', onPress: () => void keep(before) },
    { text: 'Değiştir', onPress: () => void restart() },
  ]);
}

async function restart() {
  endRoom('left');
  // What changed in the last seconds is on the disk before everything starts over.
  await settleSave().catch(() => {});
  await reloadAppAsync('language');
}
