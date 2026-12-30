// Yükleme kaynağı on this phone: the rules (lib/install-source-core) with Google Play's install referrer and our own
// server behind them. Android alone: Apple passes nothing of the kind, and on the web there is no install.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import * as api from '@/lib/api';
import { createInstallSource } from '@/lib/install-source-core';
import { liveMode, myServerId, onAccountChange } from '@/lib/live';

const source = createInstallSource({
  // Loaded here only, as lib/invite-pending does.
  referrer: async () => (await import('expo-application')).getInstallReferrerAsync(),
  send: api.sendInstallSource,
  me: async () => myServerId(),
  get: (k) => AsyncStorage.getItem(k),
  set: (k, v) => AsyncStorage.setItem(k, v),
  remove: (k) => AsyncStorage.removeItem(k),
});
const on = () => Platform.OS === 'android' && liveMode();

/** After every sign-in (lib/live/account). */
export const noteNewMember = (user: unknown, isNew: unknown) => void (on() && source.signedIn(user, isNew));

/** At launch (app/_layout): what couldn't be sent goes once the account is signed in again. */
export function watchInstallSource() {
  if (on()) onAccountChange(() => void source.flush());
}
