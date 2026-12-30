// Dinamik oda sıralaması: about every minute, while this phone is in a server room, it tells the server what it did
// there (lib/room-activity-core: seconds spoken, chat lines, the time since the last touch, whether the app is in the
// background). The server decides with its own settings what counts (server/api/room-rank.mjs). Best effort: a report
// that fails is lost, the next one comes a minute later.
// An outside call (lib/room-session phoneCall) is told at once when it is answered and when it is over, so the server
// keeps the person's mic and room meanwhile (server/api/call-hold.mjs, owners, 27 Dec 2026).
import { AppState } from 'react-native';

import * as api from '@/lib/api';
import { isServerId } from '@/data/mock';
import { liveMode } from '@/lib/live';
import { noteTouch, takeActivity } from '@/lib/room-activity-core';
import { getSession, watchSession } from '@/lib/room-session';

const EVERY_MS = 60_000;
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
  const s = getSession().session;
  // During an outside call also while the connection is down: that is when the server's word is needed.
  const onCall = s?.interruption === 'phone_call';
  if (!liveMode() || !s || s.status === 'ended' || (s.status !== 'connected' && !onCall) || !isServerId(s.roomId)) return;
  const a = takeActivity(s.roomId);
  void api.roomActivity(s.roomId, { ...a, background: AppState.currentState !== 'active', onCall }).catch(() => {});
}

/** "Aramada değilim" on the room's banner: what the phone had taken for a call goes to the server's log, as only the phone knows it. */
export function tellNotOnCall(why: string) {
  const s = getSession().session;
  if (!liveMode() || !s || s.status === 'ended' || !isServerId(s.roomId)) return;
  void api.roomActivity(s.roomId, { talkSec: 0, chats: 0, idleSec: 0, background: false, onCall: false, notCall: why }).catch(() => {});
}

/** The room whose server was told that I am on an outside call. */
let callRoom: string | null = null;
function followCall() {
  const s = getSession().session;
  const now = s && s.status !== 'ended' && s.interruption === 'phone_call' ? s.roomId : null;
  if (now === callRoom) return;
  const before = callRoom;
  callRoom = now;
  // Left the room during the call: nothing is kept there for me.
  if (before && before !== s?.roomId && liveMode() && isServerId(before)) {
    void api.roomActivity(before, { talkSec: 0, chats: 0, idleSec: 0, background: AppState.currentState !== 'active', onCall: false }).catch(() => {});
  }
  // The call was the user's own doing: the time without a touch starts at its end.
  if (before && !now) noteTouch();
  if (s && (now || before === s.roomId)) tick();
}

let stopFollow: (() => void) | null = null;
let appState: { remove: () => void } | null = null;
/**
 * Starts the reports (once; signed in, live mode). The app going to the background or coming back is reported at
 * once (Mikrofonda AFK, server/api/afk-seat-rules.mjs: a phone in the background may stop reporting, its last word
 * holds); coming back counts as a touch.
 */
export function startRoomActivity() {
  if (timer) return;
  timer = setInterval(tick, EVERY_MS);
  stopFollow = watchSession(followCall);
  appState = AppState.addEventListener('change', (st) => {
    if (st === 'active') noteTouch();
    tick();
  });
}
export function stopRoomActivity() {
  if (timer) clearInterval(timer);
  timer = null;
  stopFollow?.();
  stopFollow = null;
  callRoom = null;
  appState?.remove();
  appState = null;
}
