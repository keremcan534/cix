// Android: the room's service keeps the app awake in the background, but a phone that saves battery on the app may still
// stop it or cut its internet, and only the user can lift that (owners, 30 Dec 2026). Told once a room really stayed
// without its connection while the app was away, on the way back, at most once a week; the button opens the phone's own
// page of the app, never by itself. No Play permission is asked for it. iPhone has no such setting (lib/stay-awake).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { showAlert } from '@/lib/alert';
import { BEAT_MS, askBattery, frozenFor, lostAwayFor, type Lost } from '@/lib/room-battery-rules';
import { getSession, watchSession } from '@/lib/room-session';
import { batterySaving, openAppSettings } from '../../modules/similar-room-service';

const KEY = 'similarclub:roomBattery:v1';
const NONE: Lost = { since: null, longest: 0 };

export function watchRoomBattery() {
  if (Platform.OS !== 'android') return;
  let lost = NONE;
  let wasAway = false;
  let beat = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;
  watchSession(() => {
    const s = getSession().session;
    if (!s || s.status === 'ended') {
      clearInterval(timer);
      timer = undefined;
      wasAway = false;
      return void (lost = NONE);
    }
    if (!timer) {
      beat = Date.now();
      timer = setInterval(() => {
        // Late: the phone had stopped the app. The way back may come after this beat.
        if (wasAway) lost = { ...lost, longest: Math.max(lost.longest, frozenFor(beat, Date.now())) };
        beat = Date.now();
      }, BEAT_MS);
    }
    const away = s.appState === 'background';
    if (wasAway && !away) lost = { ...lost, longest: Math.max(lost.longest, frozenFor(beat, Date.now())) };
    wasAway = away;
    lost = lostAwayFor(lost, { away, lost: s.status === 'reconnecting' || s.status === 'disconnected' }, Date.now());
    if (away || lost.longest === 0) return;
    const { longest } = lost;
    lost = NONE;
    void ask(longest);
  });
}

async function ask(longest: number) {
  try {
    const askedAt = Number(await AsyncStorage.getItem(KEY)) || 0;
    const now = Date.now();
    if (!askBattery({ saving: batterySaving(), longest, askedAt, now })) return;
    await AsyncStorage.setItem(KEY, String(now));
  } catch {
    return;
  }
  showAlert('Oda arka planda koptu', 'Telefonun pil tasarrufu uygulamayı durdurmuş olabilir. Ayarlarda Pil’e girip “Kısıtlama yok”u seçersen oda arka planda açık kalır.', [
    { text: 'Şimdi değil', style: 'cancel' },
    { text: 'Ayarları aç', onPress: () => void openAppSettings() },
  ]);
}
