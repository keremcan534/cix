// Cameras of a server room's camera seats (görüntülü yuva, the Video layouts): the LiveKit engine
// (lib/livekit-engine) reports whose camera is live, by LiveKit identity ('me' for this phone), and the stage draws
// them (components/room/camera-stage). No LiveKit import here, so Node tests can load it.
import { useSyncExternalStore } from 'react';

import type { TrackRef } from '@/lib/call-media';

let cams: ReadonlyMap<string, TrackRef> = new Map();
// Who has which camera track: the same list again redraws nothing.
let key = '';
const listeners = new Set<() => void>();

export function reportCams(next: Map<string, TrackRef>) {
  const k = [...next].map(([id, t]) => `${id}:${t.publication.trackSid}`).join(',');
  if (k === key) return;
  key = k;
  cams = next;
  listeners.forEach((l) => l());
}

/**
 * From this many live cameras on, each phone takes the small picture (180p) of the others: their tiles are narrow then
 * (three or four to a row), and twelve full ones would heat the phone and eat its data.
 */
export const SMALL_CAMS_FROM = 7;
export const smallCams = (live: number) => live >= SMALL_CAMS_FROM;

/** The picture of another's camera this phone asks for: small (180p), medium (360p) or as it is sent. */
export type CamPull = 'low' | 'medium' | 'high';
// The person this phone enlarged, by LiveKit identity, and who asks for the pictures anew.
let focus: string | null = null;
let onFocus: () => void = () => {};
export const onCamFocus = (f: () => void) => void (onFocus = f);
export function focusCam(id: string | null) {
  if (id === focus) return;
  focus = id;
  onFocus();
}
/**
 * Up to three cameras fill half the stage each: as sent. Four to six: the medium one is as sharp as their tiles. Someone
 * enlarged comes as sent, and the others, small pictures beside them, small: less data than the whole stage.
 */
export const camPull = (live: number, id: string): CamPull => (focus && cams.has(focus) ? (id === focus ? 'high' : 'low') : smallCams(live) ? 'low' : live > 3 ? 'medium' : 'high');

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** My camera is on a camera seat now. */
export const roomCameraOn = () => cams.has('me');
export const useRoomCams = () => useSyncExternalStore(subscribe, () => cams, () => cams);
