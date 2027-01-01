// A voice recording of ours (private, family and agency chat, voice intro) while a room is open. Owners, 1 Jan 2027: press to
// record and the room's mic goes off, the message is recorded, and the mic is on again after it; nobody leaves the room or
// their mic for it (until then recording in a room was refused). For as long as it records the room is silent on this phone
// and the phone records nothing for the room (lib/room-session voiceTake), so neither gets into the other. However the
// recording ends, the room is given back the moment it stops: the upload isn't waited for.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { getSession, voiceTake } from '@/lib/room-session';
import { createTake, type Take, type TakeRecorder } from '@/lib/voice-take';

/** The room's mic is normally let go in a moment; a voice engine that doesn't answer never keeps a message from being recorded. */
const FREE_MS = 1_000;
let seq = 0;

/** lib/voice-take's recording, with the room out of its way. `ready`: the phone's audio mode (lib/audio-mode mixForTake). */
export function createRoomTake(rec: TakeRecorder, ready: () => void | Promise<void>, now?: () => number): Take {
  const who = `take${++seq}`;
  let lent = false;
  const giveBack = () => {
    if (!lent) return;
    lent = false;
    void voiceTake(false, who);
  };
  const take = createTake(rec, ready, now);
  return {
    async start() {
      lent = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([voiceTake(true, who), new Promise((done) => (timer = setTimeout(done, FREE_MS)))]).catch(() => {});
      clearTimeout(timer);
      try {
        await take.start();
      } catch (e) {
        giveBack();
        throw e;
      }
    },
    look: take.look,
    async stop() {
      try {
        return await take.stop();
      } finally {
        giveBack();
      }
    },
  };
}

/**
 * Leaving the app in the middle of a recording made in a room drops it (`drop`), so the room hears me again while I am away:
 * leaving the app never closes the room's mic. Already at 'inactive': an iPhone in the background refuses to start the mic.
 */
export function useLeaveInRoom(recording: boolean, drop: () => void) {
  const latest = useRef(drop);
  useEffect(() => {
    latest.current = drop;
  });
  useEffect(() => {
    if (!recording) return;
    const look = (next: string | null | undefined) => {
      const room = getSession().session;
      if (next !== 'active' && room && room.status !== 'ended') latest.current();
    };
    const sub = AppState.addEventListener('change', look);
    // Left while it was getting ready.
    look(AppState.currentState);
    return () => sub.remove();
  }, [recording]);
}
