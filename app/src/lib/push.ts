// Push notifications in a live build (server/api/push.mjs): calls ring, messages, gifts and follows arrive while
// the app is closed. This phone's Firebase token goes to the server, which sends through Firebase Cloud
// Messaging. It needs the Firebase file in the build (preview.yml writes it from the GOOGLE_SERVICES_JSON secret)
// and the server's Firebase key (FCM_SERVICE_ACCOUNT); without the file the token can't be read. Permission is asked
// either way: from Android 13 the "room is open" notification of a running room needs it too.
//
// Calls use their own Android channel (highest importance, the phone's ringtone sound), so a call shows on top
// and rings; a tap opens the app, where the incoming call card (components/incoming-call) answers it. Coin top-ups
// have theirs too, "Jeton yükleme", ringing with the cash sound (lib/coin-sound; the server sends them on it, push.mjs).
import { router } from '@/lib/router';
import { AppState, Platform } from 'react-native';

import * as api from '@/lib/api';
import { onAccountChange } from '@/lib/live';
import { isCoinNotice } from '@/lib/coin-notice';
import { quietInApp } from '@/lib/open-chat';
import { pushTarget } from '@/lib/push-target';

type Notifications = typeof import('expo-notifications');
type Sub = { remove: () => void };

let started: Promise<void> | null = null;
let token: string | null = null;
const subs: Sub[] = [];
/** Bumped when the account changes: a start still under way for the one before adds nothing. */
let run = 0;

// Another account on this phone, or none (signed out, the session ended, the account deleted): the next sign-in
// registers this phone again, for whoever it is then (the server moves the token to them). Nothing is sent here: the
// session that could say so may be gone already, and the server stops pushing to an ended session's token. The token
// is kept for stopPush, which "Çıkış yap" runs right after the store has forgotten the account.
onAccountChange(() => {
  run += 1;
  for (const s of subs.splice(0)) s.remove();
  started = null;
});

const open = (data: Record<string, unknown> | undefined) => {
  const to = pushTarget(data);
  if (to) router.push(to);
};

/** After a live sign-in: reads this phone's token, sends it to the server and listens for taps. Once per sign-in. */
export function startPush(): Promise<void> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return Promise.resolve();
  const mine = run;
  started ??= (async () => {
    const N: Notifications = await import('expo-notifications');
    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync('calls', {
        name: 'Aramalar',
        importance: N.AndroidImportance.MAX,
        sound: 'default',
        vibrationPattern: [0, 600, 400, 600],
        lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
      });
      await N.setNotificationChannelAsync('default', { name: 'Bildirimler', importance: N.AndroidImportance.HIGH, sound: 'default' });
      // A channel's sound can't change once made: this one is new, with the cash sound (app.json's notification
      // sounds put kasa.wav in the app).
      await N.setNotificationChannelAsync('coins', { name: 'Jeton yükleme', importance: N.AndroidImportance.HIGH, sound: 'kasa.wav', vibrationPattern: [0, 90, 70, 90] });
    }
    // While the app is open, what the app itself tells (a message, a follower, a ringing call) shows no banner and makes
    // no sound; what nothing in it tells (a payout, a security notice) still shows (lib/open-chat quietInApp). A coin top-up's shows silently: the app plays the cash sound itself, once with the live
    // line's news of the same top-up (lib/coin-sound).
    N.setNotificationHandler({
      handleNotification: async (n) => {
        const data = n.request.content.data;
        if (isCoinNotice(data)) {
          // Loaded here, not at the top: the player module (expo-audio) only when a top-up comes in.
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          (require('@/lib/coin-sound') as typeof import('@/lib/coin-sound')).playCoinSound();
          return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false };
        }
        const show = AppState.currentState !== 'active' || !quietInApp(data);
        return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
      },
    });
    if (mine !== run) return;
    // Taps first, before the permission question, the token and the server: on a weak network those take long or fail,
    // and the message or call that was tapped would open the home page only.
    for (const s of subs.splice(0)) s.remove();
    subs.push(N.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data)));
    // The tap that opened the app from closed.
    const first = N.getLastNotificationResponse();
    if (first) {
      open(first.notification.request.content.data);
      // Once: signing in again later doesn't open it a second time.
      N.clearLastNotificationResponse();
    }
    const perm = await N.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) await N.requestPermissionsAsync();
    let device: string;
    try {
      device = String((await N.getDevicePushTokenAsync()).data);
    } catch {
      // No Firebase file in this build (or no Play services): push stays off, quietly.
      if (mine === run) started = null;
      return;
    }
    if (mine !== run) return;
    await send(device);
    if (mine !== run) return;
    subs.push(N.addPushTokenListener((t) => void send(String(t.data))));
  })().catch((e) => {
    if (mine === run) started = null;
    console.warn('[bildirim]', e instanceof Error ? e.message : String(e));
  });
  return started;
}

async function send(t: string) {
  token = t;
  // iPhone's device token is Apple's (APNs), not Firebase's: the server sends it straight to Apple. Registered as
  // 'fcm' it was posted to Firebase, which can't deliver to it, so iPhones got no notification at all.
  await api.registerPush(t, Platform.OS === 'ios' ? 'ios' : 'android', Platform.OS === 'ios' ? 'apns' : 'fcm');
}

/** Before signing out: this phone stops getting the account's notifications. Best effort. */
export async function stopPush() {
  run += 1;
  for (const s of subs.splice(0)) s.remove();
  const t = token;
  token = null;
  started = null;
  if (t) await api.unregisterPush(t).catch(() => {});
}
