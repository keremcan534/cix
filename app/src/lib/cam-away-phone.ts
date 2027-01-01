// lib/cam-away on this phone: what its module tells (may the camera run in the background, is the phone locked), and the
// room's answer. Android: modules/similar-room-service (RoomCamera.kt). iPhone: lib/cam-away-ios.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { camAwayOn, camStays } from '@/lib/cam-away';
import { watchIosCamera } from '@/lib/cam-away-ios';
import { roomCameraOn, useRoomCams } from '@/lib/live/room-cams';
import { onRoomCameraOff, setRoomCameraNote, watchAndroidCamera } from '../../modules/similar-room-service';

/** `held`: the phone lets the room's camera run in the background now. `locked`: see lib/cam-away. */
export type CamPhone = { held: boolean; locked: boolean };
type Watch = (tell: (now: CamPhone) => void) => () => void;

const NOTHING: CamPhone = { held: false, locked: false };
let now = NOTHING;
const listeners = new Set<() => void>();
const tell = (next: CamPhone) => {
  if (next.held === now.held && next.locked === now.locked) return;
  now = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Each platform's watch: from the call until the returned stop, tells at once and on every change. */
const WATCH: Record<string, Watch | undefined> = { android: watchAndroidCamera, ios: watchIosCamera };

/** Called while my camera is wanted, with the app in front: Android lets a camera service begin only then. */
export function holdCamera(): () => void {
  const watch = camAwayOn(Platform.OS) ? WATCH[Platform.OS] : undefined;
  if (!watch) return () => {};
  const stop = watch(tell);
  return () => {
    stop();
    tell(NOTHING);
  };
}

/** My room camera is on now (lib/cam-away). `wanted`, `away` and `outsideCall` as there. */
export function useCamAway(wanted: boolean, away: boolean, outsideCall: boolean): boolean {
  const phone = useSyncExternalStore(subscribe, () => now, () => NOTHING);
  useEffect(() => (wanted ? holdCamera() : undefined), [wanted]);
  const [live, setLive] = useState(false);
  const next = camStays({ supported: phone.held, wanted, away, locked: phone.locked, outsideCall, live });
  // Kept for the next answer, in the same render.
  if (next !== live) setLive(next);
  // The room's notification says so only while the others really see me.
  useRoomCams();
  const seen = next && roomCameraOn();
  useEffect(() => {
    setRoomCameraNote(seen);
  }, [seen]);
  useEffect(() => () => setRoomCameraNote(false), []);
  return next;
}

/** "Kamerayı kapat" on the room's notification. */
export const onCameraOffOutside = onRoomCameraOff;
