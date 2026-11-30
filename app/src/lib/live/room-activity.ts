// Dinamik oda sıralaması: about every minute, while this phone is in a server room, it tells the server what it did
// there (lib/room-activity-core: seconds spoken, chat lines, the time since the last touch, whether the app is in the
// background). The server decides with its own settings what counts (server/api/room-rank.mjs). Best effort: a report
// that fails is lost, the next one comes a minute later.
import { AppState } from 'react-native';

import * as api from '@/lib/api';
import { isServerId } from '@/data/mock';
import { liveMode } from '@/lib/live';
import { noteTouch, takeActivity } from '@/lib/room-activity-core';
import { getSession } from '@/lib/room-session';

const EVERY_MS = 60_000;
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
  const s = getSession().session;
  if (!liveMode() || !s || s.status !== 'connected' || !isServerId(s.roomId)) return;
  const a = takeActivity(s.roomId);
  void api.roomActivity(s.roomId, { ...a, background: AppState.currentState !== 'active' }).catch(() => {});
}

let appState: { remove: () => void } | null = null;
/**
 * Starts the reports (once; signed in, live mode). The app going to the background or coming back is reported at
 * once (Mikrofonda AFK, server/api/afk-seat-rules.mjs: a phone in the background may stop reporting, its last word
 * holds); coming back counts as a touch.
 */
export function startRoomActivity() {
  if (timer) return;
  timer = setInterval(tick, EVERY_MS);
  appState = AppState.addEventListener('change', (st) => {
    if (st === 'active') noteTouch();
    tick();
  });
}
export function stopRoomActivity() {
  if (timer) clearInterval(timer);
  timer = null;
  appState?.remove();
  appState = null;
}
