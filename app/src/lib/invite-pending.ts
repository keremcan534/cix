// The davet bağlantısı code this phone is holding (lib/invite-link): saved when a link opens the app or, once per
// install, read from Google Play's install referrer; used by sign-up (a friend's code) and by
// components/invite-link-join (an agency code). Kept on the phone a month.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { type InviteLink, type PendingInvite, inviteOfReferrer, pendingOf } from '@/lib/invite-link';

const KEY = 'invite.pending';
const REFERRER_READ = 'invite.referrerRead';

let current: PendingInvite | null | undefined;
const listeners = new Set<(p: PendingInvite | null) => void>();

function set(p: PendingInvite | null) {
  current = p;
  for (const fn of listeners) fn(p);
}

/** Keeps a code that just came (a newer one wins). */
export function savePendingInvite(inv: InviteLink) {
  const p = { ...inv, at: Date.now() };
  set(p);
  AsyncStorage.setItem(KEY, JSON.stringify(p)).catch(() => {});
}

export async function pendingInvite(): Promise<PendingInvite | null> {
  if (current === undefined) {
    const raw = await AsyncStorage.getItem(KEY).catch(() => null);
    // A link may have come in while the phone was reading.
    if (current === undefined) current = pendingOf(raw);
  }
  return current;
}

export function clearPendingInvite() {
  set(null);
  AsyncStorage.removeItem(KEY).catch(() => {});
}

/**
 * Tries a kept code again: a "Kadın" account's agency code waits for her face check (woman_verify_needed), and the
 * check's success (lib/live/verify) or the app coming back to the front hands it to components/invite-link-join.
 */
export function retryPendingInvite() {
  void pendingInvite().then((p) => p && set(p));
}

/** Hears every code that comes in (and its clearing). */
export function onPendingInvite(fn: (p: PendingInvite | null) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/**
 * Once per install on Android: the code Google Play passed with the install (the site page sends people to Play
 * with `referrer=kod=KOD`). An app opened by a link first keeps that link's code.
 */
export async function readInstallReferrer() {
  if (Platform.OS !== 'android') return;
  try {
    if (await AsyncStorage.getItem(REFERRER_READ)) return;
    // Loaded here only: lib/live/verify also uses this file, and nothing else in it needs the native module.
    const Application = await import('expo-application');
    const inv = inviteOfReferrer(await Application.getInstallReferrerAsync());
    await AsyncStorage.setItem(REFERRER_READ, '1');
    if (inv && !(await pendingInvite())) savePendingInvite(inv);
  } catch {
    // Play services missing or busy: nothing to read; the person types the code.
  }
}
