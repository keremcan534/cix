// Where a 1v1 call sounds: the ear, the speaker or a headset (owners, 27 Dec 2026: a voice call answered came out of
// the speaker by itself, "yanımda birileri olsa herkes duyacaktı"). Pure, so tests can read it; lib/webrtc-globals and
// lib/call-media apply it.
//
// Rooms and calls share the voice engine's audio, set for a room: the speaker first. A call sets its own order while it
// lasts and gives the room's back when it ends:
// - 'ear': Bluetooth, a wired headset, then the earpiece. A voice call starts here.
// - 'open': the room's own order, Bluetooth, a wired headset, then the speaker. A video call (held in front) starts here.
// - 'speaker': the speaker, whatever is connected: I pressed the button.
import { IOS_AUDIO_POLICY, type IosAudioPolicy } from '@/lib/ios-audio-policy';

export type OutputMode = 'ear' | 'open' | 'speaker';
/** Where the sound comes out now, as the phone says; null: not known (yet). */
export type CallRoute = 'earpiece' | 'speaker' | 'headset' | 'bluetooth';

/** How often an open call looks where its sound is (a headset put in or taken out). */
export const ROUTE_MS = 1_000;

export const startOutput = (video: boolean): OutputMode => (video ? 'open' : 'ear');

/** The speaker button: off when the sound is on the speaker, on otherwise. */
export const pressSpeaker = (route: CallRoute | null): OutputMode => (route === 'speaker' ? 'ear' : 'speaker');

/** The screen goes dark at the ear only in a voice call that sounds in the earpiece. */
export const nearEar = (video: boolean, route: CallRoute | null) => !video && route === 'earpiece';

/** iPhone drops the chosen speaker when the session is set again (the mic off and on): it is chosen again then. */
export const needsSpeakerAgain = (mode: OutputMode, route: CallRoute | null) => mode === 'speaker' && route === 'earpiece';

/** iPhone: the room's policy without the speaker. 'voiceChat' is 'videoChat' at the ear: the same echo cancellation. */
export function earPolicy(): IosAudioPolicy {
  const ear = (c: IosAudioPolicy['recording']): IosAudioPolicy['recording'] => ({
    ...c,
    audioCategoryOptions: c.audioCategoryOptions.filter((o) => o !== 'defaultToSpeaker'),
    audioMode: c.audioMode === 'videoChat' ? 'voiceChat' : c.audioMode,
  });
  const p = IOS_AUDIO_POLICY;
  return { ...p, recording: ear(p.recording), recordingWithoutVoiceProcessing: ear(p.recordingWithoutVoiceProcessing), playout: ear(p.playout) };
}
