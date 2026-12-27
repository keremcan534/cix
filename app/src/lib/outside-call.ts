// An outside call (the phone's own, WhatsApp, Telegram…) while a room is open: tells when one is answered and when none goes
// on any more (owners, 27 Dec 2026). A call that only rings, is refused or missed says nothing. No permission is asked:
//  - Android (modules/similar-room-service OutsideCalls): the phone's own call by its audio mode; an app's by its recording
//    in call quality next to ours, as a WhatsApp call has no mode of its own while the room holds the call mode;
//  - iPhone (modules/similar-outside-call): CallKit's list of calls, where WhatsApp, Telegram and FaceTime are too.
// Watched only while a room is open. lib/room-session phoneCall decides what a call does to the room.
import { AppState, Platform } from 'react-native';

import { watchIosCalls } from '../../modules/similar-outside-call';
import { watchAndroidCalls } from '../../modules/similar-room-service';

type Listener = (on: boolean) => void;

export function watchOutsideCalls(tell: Listener) {
  let stopWatch: (() => void) | undefined;
  let last = false;
  const report = (on: boolean) => {
    if (on === last) return;
    last = on;
    tell(on);
  };
  return {
    /** Asked on every change of the session (lib/voice-setup): one watch for all rooms. */
    start() {
      if (stopWatch) return;
      const watch = (Platform.OS === 'ios' ? watchIosCalls : watchAndroidCalls)(report);
      // The phone may put the app to sleep during a call (iPhone): asked again on the way back.
      const sub = AppState.addEventListener('change', (next) => {
        if (next === 'active') watch.look();
      });
      stopWatch = () => {
        sub.remove();
        watch.stop();
      };
    },
    /** No room is open: nothing is watched, and a call going on is no longer the room's business. */
    stop() {
      stopWatch?.();
      stopWatch = undefined;
      report(false);
    },
  };
}
