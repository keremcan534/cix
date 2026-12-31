// iPhone: what the phone's sound does while I am away from the app with my mic on in a room. A WhatsApp voice message
// recorded there is heard in the room, and iPhone tells no app that another one records. Closing the mic on every leave was
// taken back (owners, 31 Dec 2026), so we look for a sign: this writes down each change (modules/similar-outside-call
// SoundTrace) and hands it to the server's log on the way back (server/api/sound-trace.mjs). It changes nothing and never
// takes the sound itself. To be removed once the question is answered.
import { AppState, Platform } from 'react-native';

import * as api from '@/lib/api';
import { liveMode } from '@/lib/live';
import { getSession, micSending } from '@/lib/room-session';
import { traceIosSound } from '../../modules/similar-outside-call';

/** What the server takes (sound-trace.mjs TRACE_MAX). */
export const TEXT_MAX = 2_000;
/** Times away told in one run of the app: a night of music must not fill the log. */
export const TRIPS_MAX = 10;
/** Shorter than this nobody recorded anything. */
export const AWAY_MIN_MS = 4_000;

type Change = { at: number; what: string };
const two = (n: number) => String(n).padStart(2, '0');
const sec = (ms: number) => `+${(Math.max(0, ms) / 1000).toFixed(1)}`;

/** The phone's clock as I left, then the seconds since then before each change. The end is always there. */
export function soundText(from: number, to: number, changes: Change[]): string {
  const d = new Date(from);
  const head = `${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
  const end = `${sec(to - from)} back`;
  let text = head;
  for (const c of changes) {
    const next = `${text} ${sec(c.at - from)} ${c.what.replace(/[^\w .+-]/g, '_')}`;
    if (next.length + end.length + 6 > TEXT_MAX) {
      text += ' more';
      break;
    }
    text = next;
  }
  return `${text} ${end}`;
}

export function watchSoundTrace() {
  if (Platform.OS !== 'ios') return;
  let trips = 0;
  let trip: { from: number; changes: Change[]; stop: () => void } | undefined;
  AppState.addEventListener('change', (next) => {
    if (next === 'background' && !trip && trips < TRIPS_MAX) {
      if (!liveMode() || !micSending(getSession().session)) return;
      const changes: Change[] = [];
      const stop = traceIosSound((at, what) => {
        if (changes.length < 200) changes.push({ at, what });
      });
      if (stop) trip = { from: Date.now(), changes, stop };
    } else if (next === 'active' && trip) {
      const { from, changes, stop } = trip;
      trip = undefined;
      stop();
      const to = Date.now();
      if (to - from < AWAY_MIN_MS) return;
      trips++;
      void api.soundTrace(soundText(from, to, changes)).catch(() => {});
    }
  });
}
