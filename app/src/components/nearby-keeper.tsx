// Mounted once above the screens: when Yakındakileri göster, the phone's location permission or the whole feature is
// turned off, the approximate place the server kept is deleted (lib/live/nearby-core keep). Looks on start, on coming
// back to the app and when the setting changes; a try that failed is made again the next time.
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { liveMode, onAccountChange } from '@/lib/live';
import { nearby } from '@/lib/live/nearby';
import { isOff } from '@/lib/remote-config';
import { useRemoteConfig } from '@/lib/remote-control';
import { useApp } from '@/store';

export function NearbyKeeper() {
  const off = isOff(useRemoteConfig(), 'nearby');
  const wanted = useApp().settings.cityDiscovery && !off;
  useEffect(() => {
    if (!liveMode()) return;
    const look = () => void nearby.keep(wanted).catch(() => {});
    look();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && look());
    const account = onAccountChange(look);
    return () => (sub.remove(), account());
  }, [wanted]);
  return null;
}
