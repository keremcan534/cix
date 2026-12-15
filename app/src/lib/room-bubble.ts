// The room bubble over other apps (Android; owners, Dec 2026: "önde olalım"). While a room is open and the app goes to
// the background, the room floats over every app as a round bubble (modules/similar-room-service RoomBubble): tap, the
// app comes back on the room; ×, the room is left. It needs the "Diğer uygulamaların üzerinde göster" permission: asked
// when the room is first minimized, with a short note, at most once a week; without it everything works as before.
// Ayarlar › "Odayı küçültünce ekranda balon göster" turns it off. iPhone and the web have no such window.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { showAlert } from '@/lib/alert';
import { DEFAULT_PREF, parsePref, shouldAsk, type BubblePref } from '@/lib/room-bubble-rules';
import { bubbleAvailable, canOverlay, openOverlaySettings } from '../../modules/similar-room-service';

const KEY = 'similarclub:roomBubble:v1';

/** This phone can draw the bubble (Android, a build with it). */
export const bubbleSupported = Platform.OS === 'android' && bubbleAvailable;

let pref: BubblePref = DEFAULT_PREF;
let loaded = false;
const listeners = new Set<() => void>();
const tell = (next: BubblePref) => {
  pref = next;
  listeners.forEach((l) => l());
};
const ready = bubbleSupported
  ? AsyncStorage.getItem(KEY)
      .then((raw) => {
        loaded = true;
        tell(parsePref(raw));
      })
      .catch(() => {
        loaded = true;
      })
  : Promise.resolve();

function save(next: BubblePref) {
  tell(next);
  AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

export const getBubblePref = () => pref;
export const useBubblePref = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => pref,
    () => DEFAULT_PREF,
  );

const NOTE =
  'Uygulamadan çıkınca oda ekranında küçük bir balon olarak kalır: dokununca odaya dönersin, × ile odadan çıkarsın. Bunun için telefonun “Diğer uygulamaların üzerinde göster” iznini açman gerekiyor.';

/** Asks once a week at most, while the room is minimized (never by sending the user out of the app unasked). */
export async function askBubbleIfNeeded(now = Date.now()) {
  if (!bubbleSupported) return;
  await ready;
  if (!loaded || !shouldAsk({ supported: bubbleSupported, on: pref.on, granted: canOverlay(), askedAt: pref.askedAt, now })) return;
  save({ ...pref, askedAt: now });
  showAlert('Oda ekranda kalsın mı?', NOTE, [
    { text: 'Şimdi değil', style: 'cancel' },
    { text: 'İzin ver', onPress: () => openOverlaySettings() },
  ]);
}

/** Ayarlar' switch. On without the permission: the note, then the system page. */
export function setBubbleOn(on: boolean) {
  save({ ...pref, on });
  if (!on || canOverlay()) return;
  showAlert('İzin gerekiyor', NOTE, [
    { text: 'Şimdi değil', style: 'cancel' },
    { text: 'İzin ver', onPress: () => openOverlaySettings() },
  ]);
}

export { canOverlay };
