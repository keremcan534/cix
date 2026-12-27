// The voice and video of one 1v1 call (lib/live/one-on-one): a LiveKit room `call-<id>` with only the two people
// in it, joined with the token the server gives for that call. Separate from the voice room engine
// (livekit-engine): a call that starts holds the voice room this phone is in (room-session holdForCall: I stay in
// it on the Balkon and its voices go quiet), so the two never play at once; when the call ends the room plays again.
//
// One call at a time, held in a module-level store (useCallMedia). Every async step checks the room is still
// the current one, so hanging up mid-join never leaves a connection open.
import { ConnectionState, Room, RoomEvent, Track, type LocalVideoTrack, type Participant, type RemoteTrack, type TrackPublication } from 'livekit-client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { nearEar, pressSpeaker, ROUTE_MS, startOutput, type CallRoute, type OutputMode } from '@/lib/call-output';
import { beginCall, endCall } from '@/lib/media';
import { holdForCall } from '@/lib/room-session';
import { videoEffects } from '../../modules/similar-beauty';
import { darkAtEar } from '../../modules/similar-call-audio';
import { TWO_CONNECTIONS } from '@/lib/voice-connection';
import { endOutput, ensureWebRtc, holdAudio, leaveOutput, micStarted, outputRoute, playRemote, releaseAudio, setOutput } from '@/lib/webrtc-globals';

/** What a video view shows (the shape of @livekit/components-react's TrackReference). */
export type TrackRef = { participant: Participant; publication: TrackPublication; source: Track.Source };
export type CallMediaState = {
  callId: number | null;
  status: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';
  /** The other person is in the room (their phone joined). */
  peerHere: boolean;
  remoteVideo: TrackRef | null;
  localVideo: TrackRef | null;
  micOn: boolean;
  camOn: boolean;
  front: boolean;
  /** Where the call sounds (lib/call-output); null: not known. */
  route: CallRoute | null;
  error: string | null;
};
const IDLE: CallMediaState = { callId: null, status: 'idle', peerHere: false, remoteVideo: null, localVideo: null, micOn: true, camOn: true, front: true, route: null, error: null };

let state = IDLE;
const listeners = new Set<() => void>();
const patch = (p: Partial<CallMediaState>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useCallMedia = () => useSyncExternalStore(subscribe, () => state, () => state);

const URL = process.env.EXPO_PUBLIC_LIVEKIT_URL ?? '';
const CAPTURE = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

let room: Room | null = null;
let output: OutputMode = 'open';
let watch: ReturnType<typeof setInterval> | undefined;
let videoCall = false;
/** Looks where the call sounds now: the speaker button and the dark screen at the ear follow it. */
function readRoute() {
  const route = outputRoute(output);
  if (route !== state.route) patch({ route });
  darkAtEar(nearEar(videoCall, route));
}
function watchRoute(on: boolean) {
  if (watch !== undefined) clearInterval(watch);
  watch = on ? setInterval(readRoute, ROUTE_MS) : undefined;
  if (!on) darkAtEar(false);
}
// Remote voices this phone plays (web needs an element each; a phone plays them by itself).
const playing = new Map<string, () => void>();

const camRef = (r: Room): TrackRef | null => {
  const pub = r.localParticipant.getTrackPublication(Track.Source.Camera);
  return pub?.track && !pub.isMuted ? { participant: r.localParticipant, publication: pub, source: Track.Source.Camera } : null;
};
const remoteCam = (r: Room): TrackRef | null => {
  for (const p of r.remoteParticipants.values()) {
    const pub = p.getTrackPublication(Track.Source.Camera);
    if (pub?.track && !pub.isMuted) return { participant: p, publication: pub, source: Track.Source.Camera };
  }
  return null;
};
const refresh = (r: Room) => room === r && patch({ peerHere: r.remoteParticipants.size > 0, remoteVideo: remoteCam(r), localVideo: camRef(r) });

/**
 * Joins the call's room. `peer` is the other person's id on this phone (lib/media keeps the mic and camera for the
 * call, so a room screen underneath doesn't take them).
 */
export async function joinCallMedia(callId: number, token: string, video: boolean, peer: string) {
  const again = !!room && state.callId === callId;
  if (again && state.status !== 'failed') return;
  // A connection that failed is made again as the call was: a mic I muted or a camera I turned off stays off.
  const mine = again ? { micOn: state.micOn, camOn: state.camOn, front: state.front } : { micOn: true, camOn: video, front: true };
  leaveCallMedia(again);
  if (!again) output = startOutput(video);
  videoCall = video;
  if (!URL) return patch({ ...IDLE, callId, status: 'failed', error: 'Arama sunucusu ayarlı değil' });
  // A voice room I'm in stays: I go to its Balkon and its voices go quiet until the call ends (room-session).
  holdForCall(true);
  ensureWebRtc();
  effectsOnNewCameras();
  endCall();
  beginCall({ kind: 'direct', mode: video ? 'video' : 'voice', peerId: peer });
  const r = new Room({ ...TWO_CONNECTIONS, adaptiveStream: true, dynacast: true });
  room = r;
  patch({ ...IDLE, callId, status: 'connecting', ...mine });
  r.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
    if (track.kind === Track.Kind.Audio && track.sid) playing.set(track.sid, playRemote(track));
    refresh(r);
  })
    .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      if (track.sid) playing.get(track.sid)?.();
      if (track.sid) playing.delete(track.sid);
      refresh(r);
    })
    .on(RoomEvent.TrackMuted, () => refresh(r))
    .on(RoomEvent.TrackUnmuted, () => refresh(r))
    .on(RoomEvent.LocalTrackPublished, () => refresh(r))
    .on(RoomEvent.LocalTrackUnpublished, () => refresh(r))
    .on(RoomEvent.ParticipantConnected, () => refresh(r))
    .on(RoomEvent.ParticipantDisconnected, () => refresh(r))
    .on(RoomEvent.Reconnecting, () => room === r && patch({ status: 'reconnecting' }))
    .on(RoomEvent.Reconnected, () => room === r && patch({ status: 'connected' }))
    .on(RoomEvent.Disconnected, () => room === r && patch({ status: 'failed', error: 'Görüşme bağlantısı koptu' }));
  try {
    // Chosen before the sound starts: a voice call is never heard on the speaker, not even its first word.
    await setOutput(output);
    if (room !== r) return;
    await holdAudio('call');
    if (room !== r) return;
    watchRoute(true);
    await r.connect(URL, token);
    if (room !== r) return void r.disconnect();
    await r.startAudio().catch(() => {});
    patch({ status: 'connected' });
    if (mine.micOn) await r.localParticipant.setMicrophoneEnabled(true, CAPTURE).then(micStarted, () => room === r && patch({ micOn: false, error: 'Mikrofon izni yok' }));
    if (video && mine.camOn) await r.localParticipant.setCameraEnabled(true, { facingMode: mine.front ? 'user' : 'environment' }).catch(() => room === r && patch({ camOn: false, error: 'Kamera izni yok' }));
    if (video) beautify(r);
    refresh(r);
  } catch (e) {
    if (room !== r) return;
    patch({ status: 'failed', error: e instanceof Error ? e.message : 'Görüşmeye bağlanılamadı' });
  }
}

/**
 * My camera's effects (modules/similar-beauty): the beauty filter, then the mask, each at what the call screen sets,
 * which is off (the frames pass untouched) unless it is mine to use. Without the mask (an APK from before it) only
 * the filter, as before. They go on a camera track of the call the moment getUserMedia hands it over (camera on,
 * turned back on, flipped), before LiveKit sends a frame of it: put on after the track is out, its first frames could
 * leave without the mask. beautify puts them on a camera track that came another way, after every new one.
 */
type CameraTrack = { kind?: string; _setVideoEffects?: (names: string[]) => void };
const withEffects = new WeakSet<object>();
function setEffects(media: CameraTrack | undefined) {
  if (!media || media.kind !== 'video' || withEffects.has(media)) return;
  const names = videoEffects();
  if (!names) return;
  try {
    media._setVideoEffects?.(names);
    withEffects.add(media);
  } catch {
    // An older WebRTC build without video effects: the camera goes as it is.
  }
}

type GetUserMedia = (constraints: unknown) => Promise<{ getVideoTracks?: () => CameraTrack[] }>;
let camerasWatched = false;
/** Once, after the WebRTC globals are in: the cameras getUserMedia opens during a call get the effects at once. */
function effectsOnNewCameras() {
  if (camerasWatched || !videoEffects()) return;
  const devices = (globalThis.navigator as unknown as { mediaDevices?: { getUserMedia?: GetUserMedia } } | undefined)?.mediaDevices;
  const getUserMedia = devices?.getUserMedia;
  if (!devices || !getUserMedia) return;
  camerasWatched = true;
  devices.getUserMedia = async (constraints) => {
    const stream = await getUserMedia.call(devices, constraints);
    // A call's camera only: a voice room's camera goes its own way.
    if (room && state.camOn) {
      try {
        stream.getVideoTracks?.().forEach((t) => setEffects(t));
      } catch {
        // beautify puts them on after.
      }
    }
    return stream;
  };
}

function beautify(r: Room) {
  if (room !== r) return;
  const track = r.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
  setEffects(track?.mediaStreamTrack as unknown as CameraTrack | undefined);
}

/** The call whose room this phone is in or joining now, else null: a screen leaves only its own call's media. */
export const callMediaId = () => (room ? state.callId : null);

/** How long before the next try to join: 2 s, then a little longer each time. */
export const rejoinMs = (tries: number) => Math.min(2_000 * (tries + 1), 10_000);
/**
 * A live call's join tried again: its token didn't come (`missed`, told by who asked for it) or its connection failed
 * or dropped for good. The minutes go on meanwhile, so a call must not stay silent. `turn` changes when it is time.
 */
export function useRejoin(id: number | null, live: boolean) {
  const failed = useSyncExternalStore(subscribe, () => !!room && state.callId === id && state.status === 'failed', () => false);
  const here = useSyncExternalStore(subscribe, () => state.callId === id && state.status === 'connected', () => false);
  const [turn, setTurn] = useState(0);
  const [missed, setMissed] = useState<number | null>(null);
  const tries = useRef(0);
  const bad = live && (failed || missed === turn);
  useEffect(() => {
    if (here) tries.current = 0;
  }, [here]);
  useEffect(() => {
    if (!bad) return;
    const t = setTimeout(() => setTurn((n) => n + 1), rejoinMs(tries.current));
    tries.current += 1;
    return () => clearTimeout(t);
  }, [bad, turn]);
  return { turn, missed: () => setMissed(turn) };
}

/** Leaves the call's room (hung up, ended, or the screen closed). `again`: only to join the same call anew. */
export function leaveCallMedia(again = false) {
  const r = room;
  if (!r) return;
  room = null;
  // The room I stayed in plays again.
  if (!again) holdForCall(false);
  playing.forEach((stop) => stop());
  playing.clear();
  watchRoute(false);
  if (!again) leaveOutput();
  // A call joined meanwhile (the same one again, or the next match) has the phone's audio now: it isn't taken from it.
  void r.disconnect().finally(() => {
    if (room === null) void releaseAudio('call').finally(() => void (room === null && endOutput()));
  });
  endCall();
  patch(IDLE);
}

/** The speaker button. */
export function pressCallSpeaker() {
  const r = room;
  if (!r) return;
  output = pressSpeaker(state.route);
  // The button answers at once; the next look says where the sound really went.
  void setOutput(output, state.micOn).finally(() => setTimeout(() => room === r && readRoute(), 300));
}

export function setCallMic(on: boolean) {
  const r = room;
  if (!r || r.state !== ConnectionState.Connected) return;
  patch({ micOn: on });
  void r.localParticipant.setMicrophoneEnabled(on, on ? CAPTURE : undefined).catch(() => room === r && patch({ micOn: !on }));
}
export function setCallCamera(on: boolean) {
  const r = room;
  if (!r || r.state !== ConnectionState.Connected) return;
  patch({ camOn: on });
  void r.localParticipant
    .setCameraEnabled(on, on ? { facingMode: state.front ? 'user' : 'environment' } : undefined)
    .then(() => (on && beautify(r), refresh(r)))
    .catch(() => room === r && patch({ camOn: !on }));
}
/** Front or back camera. */
export function flipCallCamera() {
  const r = room;
  const track = r?.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
  if (!r || !track) return;
  const front = !state.front;
  patch({ front });
  void track
    .restartTrack({ facingMode: front ? 'user' : 'environment' })
    .then(() => (beautify(r), refresh(r)))
    .catch(() => room === r && patch({ front: !front }));
}
