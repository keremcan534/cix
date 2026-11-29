// Dinamik oda sıralaması (server/api/room-rank.mjs): what this phone did in its room since the last report, which the
// server counts for the room's place in the list (it can't hear the rooms, and their chat goes phone to phone). Pure,
// for node --test: lib/live/room-activity sends it about every minute.
//   - talk: the seconds I was speaking (the voice connection's "speaking" for me, lib/live/room-bus reportPeers);
//   - chats: the chat lines I sent;
//   - the last touch on the screen: the server decides from it, with its own setting, whether I am AFK.

let talkMs = 0;
let speakingSince: number | null = null;
let room: string | null = null;
let chats = 0;
let lastTouch = Date.now();

/** The voice connection says whether I am speaking in `roomId` now (null: no room). */
export function noteSpeaking(roomId: string | null, on: boolean, now = Date.now()) {
  if (roomId !== room) {
    // Another room (or none): what was counted belonged to the last one, which is gone.
    room = roomId;
    talkMs = 0;
    chats = 0;
    speakingSince = null;
  }
  if (on && speakingSince === null) speakingSince = now;
  if (!on && speakingSince !== null) {
    talkMs += now - speakingSince;
    speakingSince = null;
  }
}
/** I sent a chat line in the room. */
export const noteChat = () => void (chats += 1);
/** A touch anywhere on the screen. */
export const noteTouch = (now = Date.now()) => void (lastTouch = now);

/** What to report for `roomId` now, and the counts start again. Talk only for the room it was counted in. */
export function takeActivity(roomId: string, now = Date.now()): { talkSec: number; chats: number; idleSec: number } {
  if (speakingSince !== null) {
    talkMs += now - speakingSince;
    speakingSince = now;
  }
  const same = roomId === room;
  const out = { talkSec: same ? Math.min(3600, Math.round(talkMs / 1000)) : 0, chats: same ? chats : 0, idleSec: Math.max(0, Math.round((now - lastTouch) / 1000)) };
  talkMs = 0;
  chats = 0;
  return out;
}
