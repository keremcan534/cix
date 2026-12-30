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

let deny: (() => string | undefined) | undefined;
/**
 * "Aramada değilim" on the room's banner (owners, 30 Dec 2026: another app held the mic, the room took it for a call and
 * someone in it could neither hear nor speak). The room opens at once; what looked like a call is none until it is over, a
 * call after that is told as ever. Gives what had looked like a call, for the server's log (undefined: there was none). Android's module keeps what isn't one, on iPhone it is the call that goes on now.
 */
export const notOnCall = () => deny?.();

export function watchOutsideCalls(tell: Listener) {
  let stopWatch: (() => void) | undefined;
  let last = false;
  // iPhone asks again on every return to the app: the denied call is still in its list.
  let denied = false;
  let why = '';
  const report = (on: boolean) => {
    if (on === last) return;
    last = on;
    tell(on);
  };
  return {
    /** Asked on every change of the session (lib/voice-setup): one watch for all rooms. */
    start() {
      if (stopWatch) return;
      const watch: ReturnType<typeof watchAndroidCalls> =
        Platform.OS === 'ios'
          ? watchIosCalls((on) => {
              if (!on) denied = false;
              if (!denied) report(on);
            })
          : watchAndroidCalls((on, what) => {
              if (on) why = what ?? '';
              report(on);
            });
      deny = () => {
        if (!last) return undefined;
        if (watch.notCall) watch.notCall();
        else denied = true;
        report(false);
        return `${Platform.OS} ${why}`.trim();
      };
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
      deny = undefined;
      denied = false;
      report(false);
    },
  };
}
