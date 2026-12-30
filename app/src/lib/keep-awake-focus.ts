// The screen stays on while one of these screens is in front (owners, 14 Dec 2026: messages too, like a room): a tab
// stays mounted behind the others, so it is the focus, not the mount, that holds the screen on. Leaving the screen
// lets the phone's own sleep time count again. Each screen holds its own tag, so the room's ('oda') is not touched.
import { useFocusEffect } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';

import { createScreenHold } from '@/lib/screen-hold';
import { keepScreen } from '../../modules/similar-call-audio';

// The web and builds without our own switch: expo's, asked once, as before.
const TAG = 'similar';
const screen = createScreenHold({
  set: (on, again) => {
    if (keepScreen(on) || again) return;
    (on ? activateKeepAwakeAsync(TAG) : deactivateKeepAwake(TAG)).catch(() => {});
  },
  active: () => AppState.currentState === 'active',
});
AppState.addEventListener('change', (next) => {
  if (next === 'active') screen.look();
});

/** For as long as the component is mounted, whatever screen is in front (a room, minimized too). */
export function useKeepScreenOn(tag: string) {
  useEffect(() => {
    screen.hold(tag);
    return () => screen.release(tag);
  }, [tag]);
}

/** `on`: only while it is true (a video call, not a voice one held to the ear). */
export function useKeepAwakeWhileFocused(tag: string, on = true) {
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      screen.hold(tag);
      return () => screen.release(tag);
    }, [tag, on]),
  );
}
