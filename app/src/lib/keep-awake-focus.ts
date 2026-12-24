// The screen stays on while one of these screens is in front (owners, 14 Dec 2026: messages too, like a room): a tab
// stays mounted behind the others, so it is the focus, not the mount, that holds the screen on. Leaving the screen
// lets the phone's own sleep time count again. Each screen holds its own tag, so the room's ('oda') is not touched.
import { useFocusEffect } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback } from 'react';

/** `on`: only while it is true (a video call, not a voice one held to the ear). */
export function useKeepAwakeWhileFocused(tag: string, on = true) {
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      activateKeepAwakeAsync(tag).catch(() => {});
      return () => void deactivateKeepAwake(tag).catch(() => {});
    }, [tag, on]),
  );
}
