// The phone's microphone, let go for other apps while ours is in the background (owners, 18 Dec 2026: in a room, a
// WhatsApp voice note or a video recorded in another app had no sound). Pure, so tests can read it; lib/livekit-engine
// applies it.
//
// Turning my mic off only mutes it: WebRTC may go on recording (and throw the sound away) until the room is left
// (Android's of Dec 2026 stops by itself).
// Android silences every other app's recording while the app that holds the call mode (MODE_IN_COMMUNICATION, the
// room's echo cancellation needs it) records, whatever that app does with the sound. So the recording itself has to
// stop. It does when nothing is sent: the mic's sender is made inactive, and active again later; the room, its voices
// and the published mic stay as they are. A mic turned on while it is let go waits for that: Android's WebRTC starts to
// record whenever a mic is opened, let go or not (seen on a release build, 19 Dec 2026).
//
// - Away with my mic off: the recording stops. It starts again when I next turn the mic on, not before.
// - Away with my mic on: it keeps sending. Once another app records (Android tells us: modules/similar-room-service
//   watchMics), ours stops until that one ends, or until our app is back on screen; off and on again meanwhile (the
//   room bubble) doesn't take it back sooner.
// - iPhone never says that another app records, so the room hears that recording too. Turning the mic off whenever the app
//   is left was tried and taken back (owners, 31 Dec 2026): leaving the app alone never closes the mic.
// - On screen nothing changes: the mic is ours, and off/on stays instant.
// - An outside call goes on (lib/outside-call, 27 Dec 2026): the recording stops, on screen or not, until it is over; else
//   whoever I talk to on WhatsApp could hear nothing. An app's call is one only while ours is away (30 Dec 2026).
// - I record a voice message in our app while in a room (lib/room-take, 1 Jan 2027): the recording for the room stops until
//   it is over, on both phones, so the message has the microphone to itself.
// - The phone couldn't open the mic, or it stopped by itself (Android): let go and taken again until
//   it opens, only on screen.

export type MicHold = {
  platform: string;
  /** The app is in the background. */
  away: boolean;
  /** My mic is on in the room (the screen shows it so). */
  want: boolean;
  /** Another app records now (Android only; always false elsewhere). */
  others: boolean;
  /** A phone or WhatsApp call goes on. iPhone hands the mic to the call itself. */
  call?: boolean;
  /** A voice message of mine is being recorded in our app. */
  recording?: boolean;
};

/** Another app's recording ended: ours starts again this much later (a second voice note often follows at once). */
export const MIC_BACK_MS = 1_000;

/** A mic that didn't open is tried again after this long: 1, 2, 4, then every 8 seconds. */
export const micAgainMs = (tries: number) => Math.min(1_000 * 2 ** tries, 8_000);

/** Whether the phone should record for the room now; `now`: whether it does. */
export function micHeld({ platform, away, want, others, call, recording }: MicHold, now: boolean): boolean {
  if (recording) return false;
  if (call && platform === 'android') return false;
  // Off: let go in the background; on screen it is left as it is (let go stays let go until the mic is turned on).
  if (!want) return away ? false : now;
  if (!away) return true;
  // iPhone refuses to start a recording from the background: one that stopped waits for the app to be back.
  if (platform === 'ios') return now;
  return !others;
}

type Encoding = { active?: boolean };
/** The part of a WebRTC sender this needs (RTCRtpSender). */
export type MicSender = { getParameters(): { encodings?: Encoding[] }; setParameters(p: never): Promise<unknown> };

/** Whether this sender records now (no encodings: not set up yet, it will). */
export const senderHeld = (sender: MicSender) => sender.getParameters().encodings?.[0]?.active !== false;

/** Makes the sender record or not. The phone's WebRTC hands out its own copy: put back when the change fails. */
export async function holdSender(sender: MicSender, on: boolean): Promise<void> {
  const p = sender.getParameters();
  const e = p.encodings?.[0];
  if (!e || (e.active !== false) === on) return;
  const was = e.active;
  e.active = on;
  try {
    await sender.setParameters(p as never);
  } catch (err) {
    e.active = was;
    throw err;
  }
}
