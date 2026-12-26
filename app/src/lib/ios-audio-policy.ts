// iPhone's audio session for voice rooms and calls (owners, 13 Dec 2026: "arka planda ses gitmiyor, gelmiyor" and "ilk
// girişte mik'i kapat aç yapmayınca ses açılmıyor"). Pure, so tests can read it; lib/webrtc-globals applies it.
//
// @livekit/react-native configures the session from the voice engine's state. Its default puts a listener in the
// 'playback' category and switches to 'playAndRecord' only when the mic first starts, while the engine is already
// playing the room; and our own sounds (expo-audio: entry music, room music, game sounds) set the category on the
// session behind WebRTC's back. The first mic of a room then went out silent on iPhone until it was turned off and on
// (the second start found the session as it should be). Here the session is 'playAndRecord' from the moment the room
// plays, so the mic's first start only turns the input on, and lib/audio-mode leaves the session alone while a room
// or a call holds it. Speaker by default, mixed with other apps' sound, Bluetooth and AirPlay allowed.
//
// The app keeps sounding in the background through the 'audio' background mode (app.json ios.infoPlist
// UIBackgroundModes): iOS lets an app whose audio session is playing and recording run on, so the room's voices and
// my mic go on while the app is away, as Android's room service does.

type Category = 'playAndRecord';
type Mode = 'default' | 'videoChat' | 'voiceChat';
type Option = 'mixWithOthers' | 'allowBluetooth' | 'allowBluetoothA2DP' | 'allowAirPlay' | 'defaultToSpeaker';
type Config = { audioCategory: Category; audioCategoryOptions: Option[]; audioMode: Mode };

/** Listening only: Bluetooth stays in its music profile (A2DP), the sound on the speaker. */
const LISTEN: Option[] = ['mixWithOthers', 'allowBluetoothA2DP', 'allowAirPlay', 'defaultToSpeaker'];
/** With the mic: a Bluetooth headset's mic may be used too (HFP), as in LiveKit's own speaker preset. */
const TALK: Option[] = ['mixWithOthers', 'allowBluetooth', 'allowBluetoothA2DP', 'allowAirPlay', 'defaultToSpeaker'];

/** setupIOSAudioManagement's static policy (IOSAudioSessionPolicy). */
export type IosAudioPolicy = { recording: Config; recordingWithoutVoiceProcessing: Config; playout: Config; deactivateOnStop: boolean };
export const IOS_AUDIO_POLICY: IosAudioPolicy = {
  // Apple's voice processing (echo cancellation) on: LiveKit's speaker preset.
  recording: { audioCategory: 'playAndRecord', audioCategoryOptions: TALK, audioMode: 'videoChat' },
  // Without it the call-tuned mode would play the room quieter: the default mode keeps the media volume.
  recordingWithoutVoiceProcessing: { audioCategory: 'playAndRecord', audioCategoryOptions: TALK, audioMode: 'default' },
  playout: { audioCategory: 'playAndRecord', audioCategoryOptions: LISTEN, audioMode: 'default' },
  deactivateOnStop: true,
};

/**
 * Whether the room's sound and my mic keep going with the app in the background right now: on Android while the room
 * service runs, on iPhone while a room or a call holds the audio (the background mode keeps it going).
 */
export const backgroundAudioNow = (platform: string, held: number, service: boolean) => service || (platform === 'ios' && held > 0);

/**
 * Whether our own sounds (expo-audio: table tiles and cards, entry and room music, voice intros) may set the phone's
 * audio mode now (lib/audio-mode). Android: once, at start-up. iPhone: not while a room or a call holds the voice
 * engine's audio; setting the category behind WebRTC's back there turned off the call's voice processing, and the
 * room's voices stopped both ways the moment the first sound played (owners, 14 Dec 2026: at the okey table).
 */
export const ownSoundsMaySetMode = (platform: string, held: number, alreadySet: boolean) => !(alreadySet && platform === 'android') && !(platform === 'ios' && held > 0);

/** Rooms and calls holding the voice engine's audio now (lib/webrtc-globals): lib/audio-mode leaves iPhone's session to it. */
const holders = new Set<string>();
export const voiceAudio = {
  hold: (who: string) => holders.add(who).size,
  release: (who: string) => (holders.delete(who) ? holders.size : -1),
  held: () => holders.size,
  has: (who: string) => holders.has(who),
};
