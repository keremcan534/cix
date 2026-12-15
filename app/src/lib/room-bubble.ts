// The open room outside the app (owners, Dec 2026: "önde olalım"; "iOS'ta da olsun").
// - Android: while a room is open and the app goes to the background, the room floats over every app as a round bubble
//   (modules/similar-room-service RoomBubble): tap, the app comes back on the room; ×, the room is left. It needs the
//   "Diğer uygulamaların üzerinde göster" permission: asked when the room is first minimized, with a short note, at most
//   once a week; without it everything works as before.
// - iPhone: iOS lets no app draw over the others; its counterpart is a Live Activity (modules/similar-room-activity,
//   targets/room-activity): Dynamic Island and the lock screen show the room and my mic; tap, back to the room
//   (similarclub://oda-balon/<id>, app/+native-intent); "Çık" (iOS 17) leaves it. No permission to ask: on by default,
//   the user can turn Live Activities off in iOS Ayarlar.
// Ayarlar › "Odayı küçültünce ekranda balon göster" turns either off. The web has neither.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { showAlert } from '@/lib/alert';
import { DEFAULT_PREF, parsePref, shouldAsk, type BubblePref } from '@/lib/room-bubble-rules';
import { activitiesEnabled, activityAvailable, onActivityLeave, openActivitySettings, setRoomActivity } from '../../modules/similar-room-activity';
import { bubbleAvailable, canOverlay, onBubble, openOverlaySettings, setRoomBubble } from '../../modules/similar-room-service';

const KEY = 'similarclub:roomBubble:v1';

/** What this phone shows of the room outside the app: the Android bubble, the iPhone Live Activity, or nothing. */
export const bubbleKind: 'bubble' | 'activity' | null =
  Platform.OS === 'android' && bubbleAvailable ? 'bubble' : Platform.OS === 'ios' && activityAvailable ? 'activity' : null;
export const bubbleSupported = bubbleKind !== null;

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

// --- What it shows -------------------------------------------------------------------------------------
export type BubbleState = { on: boolean; roomId: string; title: string; cover: string | null; mic: 'on' | 'off' | 'none' };

// iPhone: the activity starts only while the app is on screen; a start iOS refused is tried again when the app is back.
let wanted: BubbleState | null = null;
let shownKey = '';
const keyOf = (s: BubbleState) => (s.on ? `${s.roomId}\n${s.title}\n${s.mic}` : '');
function applyActivity() {
  const s = wanted;
  if (!s) return;
  const key = keyOf(s);
  if (key === shownKey) return;
  const ok = setRoomActivity(s.on, s.title, s.mic, s.roomId);
  shownKey = ok || !s.on ? key : '';
}
if (bubbleKind === 'activity') {
  AppState.addEventListener('change', (next) => {
    if (next === 'active') applyActivity();
  });
}

/** The room as it is now (RoomHost); `on` false hides the bubble / ends the activity. */
export function showRoomOutside(s: BubbleState) {
  if (bubbleKind === 'bubble') setRoomBubble(s.on, s.title, s.cover, s.mic);
  else if (bubbleKind === 'activity') {
    wanted = s;
    applyActivity();
  }
}

// --- Its taps --------------------------------------------------------------------------------------------
type Action = 'open' | 'leave';
const actionListeners = new Set<(action: Action, roomId?: string) => void>();
const fire = (action: Action, roomId?: string) => actionListeners.forEach((l) => l(action, roomId));
if (bubbleKind === 'bubble') onBubble((a) => fire(a));
if (bubbleKind === 'activity') onActivityLeave(() => fire('leave'));

/** The Live Activity was tapped (app/+native-intent): the room it shows opens full screen. */
export function activityOpened(roomId: string) {
  // After the link is handled, so the app's screens are back first.
  setTimeout(() => fire('open', roomId), 0);
}

/** Tap ('open', with the room for the activity) and × / Çık ('leave'). */
export function onRoomOutside(listener: (action: Action, roomId?: string) => void): () => void {
  actionListeners.add(listener);
  return () => void actionListeners.delete(listener);
}

// --- The permission --------------------------------------------------------------------------------------
const NOTE =
  'Uygulamadan çıkınca oda ekranında küçük bir balon olarak kalır: dokununca odaya dönersin, × ile odadan çıkarsın. Bunun için telefonun “Diğer uygulamaların üzerinde göster” iznini açman gerekiyor.';
const IOS_NOTE =
  'Oda, kilit ekranında ve Dynamic Island’da görünür: dokununca odaya dönersin. Bunun için iPhone Ayarlar’ında Similar Club › Canlı Etkinlikler açık olmalı.';

/** Android: asks once a week at most, while the room is minimized (never by sending the user out of the app unasked). */
export async function askBubbleIfNeeded(now = Date.now()) {
  if (bubbleKind !== 'bubble') return;
  await ready;
  if (!loaded || !shouldAsk({ supported: true, on: pref.on, granted: canOverlay(), askedAt: pref.askedAt, now })) return;
  save({ ...pref, askedAt: now });
  showAlert('Oda ekranda kalsın mı?', NOTE, [
    { text: 'Şimdi değil', style: 'cancel' },
    { text: 'İzin ver', onPress: () => openOverlaySettings() },
  ]);
}

/** Ayarlar' switch. On without the permission: the note, then the system page. */
export function setBubbleOn(on: boolean) {
  save({ ...pref, on });
  if (!on) return;
  if (bubbleKind === 'bubble' && !canOverlay())
    showAlert('İzin gerekiyor', NOTE, [
      { text: 'Şimdi değil', style: 'cancel' },
      { text: 'İzin ver', onPress: () => openOverlaySettings() },
    ]);
  if (bubbleKind === 'activity' && !activitiesEnabled())
    showAlert('Canlı Etkinlikler kapalı', IOS_NOTE, [
      { text: 'Şimdi değil', style: 'cancel' },
      { text: 'Ayarları aç', onPress: () => openActivitySettings() },
    ]);
}

/** Ayarlar' row text for this phone. */
export const BUBBLE_ROW =
  bubbleKind === 'activity'
    ? { title: 'Odayı kilit ekranında göster', subtitle: 'Açık oda, kilit ekranında ve Dynamic Island’da görünür; dokununca odaya dönersin.' }
    : {
        title: 'Odayı küçültünce ekranda balon göster',
        subtitle: 'Uygulamadan çıkınca oda, diğer uygulamaların üstünde küçük bir balon olarak kalır. Telefonun izni gerekir.',
      };
