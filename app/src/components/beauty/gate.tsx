// Who has Güzellik ve filtre and when: this build has the engine and the staff haven't switched it off (Canlı ayarlar ›
// Kapalı özellikler). BeautyKeeper is mounted once above the screens, so my camera's settings are right before any
// call or room opens it.
import { useEffect, useState } from 'react';

import { beautyAvailable, beautyFor, switchBeauty } from '@/lib/beauty';
import { isOff } from '@/lib/remote-config';
import { useRemoteConfig } from '@/lib/remote-control';
import { useApp } from '@/store';

/** Whether to show the buttons that open the panel: one that changes nothing is worse than none. */
export function useBeautyOffered() {
  const [here] = useState(beautyAvailable);
  return !isOff(useRemoteConfig(), 'beauty') && here;
}

export function BeautyKeeper() {
  const on = !isOff(useRemoteConfig(), 'beauty');
  const woman = useApp().me.gender === 'Kadın';
  useEffect(() => switchBeauty(on), [on]);
  useEffect(() => beautyFor(woman), [woman]);
  return null;
}
