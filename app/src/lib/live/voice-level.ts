// How loud each person on a mic is right now (0 silent … 1 loud), for the ring around their seat: it grows and glows
// with their voice instead of beating at a fixed pace. In a server room the voice connection reports the levels
// (lib/livekit-engine, LiveKit's active speakers); the demo's rooms make up a voice-like flicker (components/room/parts).
// The values move on the native side, so a speaking ring never redraws the room.
import { Animated, Easing, Platform } from 'react-native';

const NATIVE = Platform.OS !== 'web';
const values = new Map<string, Animated.Value>();
let fed = false;
/** How long a ring takes to reach a newly reported level (ms). */
export const LEVEL_MS = 160;
/** Where each value is going, and who wants to be told (a Skia wave moves its own copy: listening to the native value
 *  itself brought every frame of every speaker's ring to the JS thread). */
const going = new WeakMap<Animated.Value, number>();
const watchers = new WeakMap<Animated.Value, Set<(to: number) => void>>();

/** Calls `tell` with the level `v` is at and with each one it sets out for, until the returned function is called. */
export function watchLevel(v: Animated.Value, tell: (to: number) => void) {
  const all = watchers.get(v) ?? new Set();
  watchers.set(v, all);
  all.add(tell);
  tell(going.get(v) ?? 0);
  return () => void all.delete(tell);
}

/** One value per person (their local id: 'me' for me), shared by every seat that draws them. */
export function voiceLevel(uid: string) {
  let v = values.get(uid);
  if (!v) values.set(uid, (v = new Animated.Value(0)));
  return v;
}

/** Whether each person's ring shows (0 hidden … 1 shown), one per person like the levels. */
const talks = new Map<string, Animated.Value>();
const talkTo = new Map<string, number>();
/** How long a ring takes to show or hide when its person starts or stops talking (ms). */
export const TALK_FADE_MS = 140;

/** The ring's opacity for a person: 1 while they talk, 0 otherwise (reportTalking moves it). */
export function talkValue(uid: string) {
  let v = talks.get(uid);
  if (!v) talks.set(uid, (v = new Animated.Value(talkTo.get(uid) ?? 0)));
  return v;
}

/**
 * Someone started or stopped talking (lib/live/talkers). Their ring fades in or out on the native side: a seat keeps its
 * ring drawn for a while after its person goes quiet (lib/live/talkers useRingShown), so a pause between two sentences
 * shows and hides it without drawing the seat in React. Like the levels, the fade's end draws nothing in React.
 */
export function reportTalking(uid: string, on: boolean) {
  const to = on ? 1 : 0;
  if ((talkTo.get(uid) ?? 0) === to) return;
  talkTo.set(uid, to);
  Animated.timing(talkValue(uid), { toValue: to, duration: TALK_FADE_MS, useNativeDriver: NATIVE }).start(undefined, NATIVE);
}

/** Whether real levels arrive (a server room's voice connection): otherwise a seat makes up the flicker. */
export const levelsLive = () => fed;

/**
 * A new level for a person. Quiet voices still move the ring (the square root lifts them), and the ring eases to the
 * new level, so the steps between reports (a few a second) don't show.
 */
export function reportLevel(uid: string, level: number) {
  fed = true;
  const to = Math.min(1, Math.sqrt(Math.max(0, level)) * 1.3);
  const v = voiceLevel(uid);
  // A silent one stays silent: no animation to nowhere (several a second for everyone who has ever spoken).
  if (to === 0 && going.get(v) === 0) return;
  going.set(v, to);
  // Started as a loop's step (`start`'s second argument): a native animation that ends or is cut short otherwise makes
  // React Native draw every view of the ring again in React, to put the end value in its own copy of the screen. That
  // is a React commit (and native copies of the whole path to the root) per speaker per level report: several a second
  // per talker in a busy room. The view already shows the end value; the JS value is still brought up to date, so a
  // ring drawn again for another reason starts from where it is.
  Animated.timing(v, { toValue: to, duration: LEVEL_MS, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }).start(undefined, NATIVE);
  watchers.get(v)?.forEach((tell) => tell(to));
}
