// Yakındakiler on this phone: lib/live/nearby-core with the real server, the phone's place and what it remembers; and
// "Uzaklığımı gizle", kept on the server (server/api/nearby.mjs) and free for everyone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { showAlert } from '@/lib/alert';
import * as api from '@/lib/api';
import { liveMode, message, myServerId, onAccountChange } from '@/lib/live';
import { createNearby } from '@/lib/live/nearby-core';
import { phonePlace } from '@/lib/phone-place';

const KEY = 'similarclub:nearby:sent';
export const nearby = createNearby({
  phone: phonePlace,
  server: { send: api.sendNearPlace, forget: api.forgetNearPlace },
  mark: { get: () => AsyncStorage.getItem(KEY), set: (id) => (id ? AsyncStorage.setItem(KEY, id) : AsyncStorage.removeItem(KEY)) },
  me: myServerId,
});
onAccountChange(() => nearby.reset());
export const useNearbyPlace = () => useSyncExternalStore(nearby.subscribe, nearby.place, nearby.place);

/** "Uzaklığımı gizle": null until read (or from a server without it: no switch). It moves at once and goes back if refused. */
export function useHiddenDistance(): [boolean | null, (v: boolean) => void] {
  const [hidden, setHidden] = useState<boolean | null>(null);
  useEffect(() => {
    if (!liveMode()) return;
    let on = true;
    api.myNearby().then(
      (r) => on && typeof r.hidden === 'boolean' && setHidden(r.hidden),
      () => {},
    );
    return () => void (on = false);
  }, []);
  const set = (v: boolean) => {
    setHidden(v);
    api.hideNearDistance(v).catch((e) => {
      setHidden(!v);
      showAlert('Kaydedilemedi', message(e));
    });
  };
  return [hidden, set];
}
