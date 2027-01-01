// The voice and video of one 1v1 call (lib/live/one-on-one): a LiveKit room `call-<id>` with only the two people
// in it, joined with the token the server gives for that call. Separate from the voice room engine
// (livekit-engine): a call that starts holds the voice room this phone is in (room-session holdForCall: I stay in
// it on the Balkon and its voices go quiet), so the two never play at once; when the call ends the room plays again.
//
// One call at a time, held in a module-level store (useCallMedia). Every async step checks the room is still
// the current one, so hanging up mid-join never leaves a connection open.
import { ConnectionState, Room, RoomEvent, Track, VideoPreset, type LocalVideoTrack, type Participant, type RemoteTrack, type TrackPublication } from 'livekit-client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { callCamera, effectsOnNewCameras, setEffects, type CameraTrack } from '@/lib/camera-effects';
import { nearEar, pressSpeaker, ROUTE_MS, startOutput, type CallRoute, type OutputMode } from '@/lib/call-output';
import { cameraQuality, hdRefused, onCallQuality } from '@/lib/call-quality';
import { CAMERA, cameraGaveHd, readGot, readSent, type CallQuality, type Mark, type Reading } from '@/lib/call-quality-core';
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

// My camera goes at the quality I chose (lib/call-quality). `openAt`: what the track in the room was made with; null
// while there is none.
let openAt: CallQuality | null = null;
let reopening = false;
// Asked for each time the camera opens or turns: a turn that names no size falls back to 720p.
const capture = (q: CallQuality, front: boolean) => ({ facingMode: front ? ('user' as const) : ('environment' as const), resolution: { width: CAMERA[q].width, height: CAMERA[q].height, frameRate: CAMERA[q].fps } });
const publish = (q: CallQuality) => ({
  videoEncoding: { maxBitrate: CAMERA[q].kbps * 1000, maxFramerate: CAMERA[q].fps },
  videoSimulcastLayers: CAMERA[q].layers.map((l) => new VideoPreset(l.width, l.height, l.kbps * 1000, l.fps)),
});
const myCamera = (r: Room) => r.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
async function openCamera(r: Room) {
  // A track that is only paused comes back as it was made.
  const q = openAt ?? cameraQuality();
  await r.localParticipant.setCameraEnabled(true, capture(q, state.front), publish(q));
  if (room !== r) return;
  openAt = q;
  // A camera without 1080p opened smaller: it goes as 720p, not with 1080p's data.
  if (q === 'hd' && !cameraGaveHd(myCamera(r)?.mediaStreamTrack.getSettings() ?? {})) hdRefused();
}
/** How a published camera is sent from now on; the room reads it again when the camera turns or the connection is made anew. */
function sendAs(r: Room, track: LocalVideoTrack, q: CallQuality) {
  const pub = r.localParticipant.getTrackPublication(Track.Source.Camera);
  track.publishOptions = { ...track.publishOptions, ...publish(q) };
  if (pub) pub.options = { ...pub.options, ...publish(q) };
}
/** The library leaves out layers that are off at that moment; a weak line would then get the old quality's small ones. */
async function setLayers(track: LocalVideoTrack, q: CallQuality) {
  const sender = track.sender;
  if (!sender) return;
  const { width, height } = track.mediaStreamTrack.getSettings();
  const side = width && height ? Math.min(width, height) : CAMERA[q].height;
  const sizes = [...CAMERA[q].layers, CAMERA[q]];
  const set = () => {
    const params = sender.getParameters();
    if (params.encodings?.length !== sizes.length) return;
    params.encodings.forEach((e, i) => {
      e.scaleResolutionDownBy = Math.max(1, side / sizes[i].height);
      e.maxBitrate = sizes[i].kbps * 1000;
      e.maxFramerate = sizes[i].fps;
    });
    return sender.setParameters(params);
  };
  // The library may have set its own in between: once more with the fresh ones.
  await Promise.resolve(set()).catch(() => Promise.resolve(set()).catch(() => {}));
}
/** The camera starts again in place, at `q` and to the side `front` says: the other side keeps the same track. */
async function turn(r: Room, track: LocalVideoTrack, q: CallQuality, front: boolean) {
  sendAs(r, track, q);
  try {
    await track.restartTrack(capture(q, front));
  } catch (e) {
    if (openAt) sendAs(r, track, openAt);
    throw e;
  }
  // Left, or turned off while it was starting: it must not stay on.
  if (room !== r || !state.camOn) track.mediaStreamTrack.stop();
  if (room !== r) return;
  openAt = q;
  await setLayers(track, q);
  if (room === r && q === 'hd' && !cameraGaveHd(track.mediaStreamTrack.getSettings())) hdRefused();
}
/** The choice changed. Not by publishing anew: the other side stayed black (two browsers, 1 Jan 2027). */
async function followQuality() {
  const r = room;
  if (!r || reopening || openAt === null || openAt === cameraQuality()) return;
  reopening = true;
  const track = myCamera(r);
  try {
    if (track && state.camOn) await turn(r, track, cameraQuality(), state.front);
    else {
      // A camera that is off stays off; it opens at the new quality when I turn it on.
      openAt = null;
      if (track) await r.localParticipant.unpublishTrack(track, true);
    }
  } catch {
    // Not tried again by itself: the button shows the camera off, and turning it on opens it as 720p.
    if (room === r && track && openAt) {
      patch({ camOn: false });
      hdRefused();
      await r.localParticipant.setCameraEnabled(false).catch(() => {});
    }
  } finally {
    reopening = false;
  }
  beautify(r);
  refresh(r);
  void followQuality();
}
onCallQuality(() => void followQuality());

/** Both pictures as they go now (components/call-quality-sheet): read from WebRTC, kept and sent nowhere. */
export type CallReading = { sent: Reading; got: Reading; marks: { sent: Mark | null; got: Mark | null } };
export async function readCallVideo(was: CallReading | null): Promise<CallReading | null> {
  const r = room;
  if (!r) return null;
  type Report = { values: () => Iterable<Record<string, unknown>> } | undefined;
  const mine = myCamera(r);
  const theirs = remoteCam(r)?.publication.track as RemoteTrack | undefined;
  const [a, b] = await Promise.all([mine?.sender?.getStats(), theirs?.receiver?.getStats()].map((x) => Promise.resolve(x as Promise<Report> | undefined).catch(() => undefined)));
  if (room !== r) return null;
  const sent = readSent(a?.values() ?? [], was?.marks.sent ?? null);
  const got = readGot(b?.values() ?? [], was?.marks.got ?? null);
  return { sent: sent.reading, got: got.reading, marks: { sent: sent.mark, got: got.mark } };
}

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
  openAt = null;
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
    // Hung up meanwhile: the mic and the camera must not open for a call that is over.
    if (room !== r) return;
    patch({ status: 'connected' });
    if (mine.micOn) await r.localParticipant.setMicrophoneEnabled(true, CAPTURE).then(micStarted, () => room === r && patch({ micOn: false, error: 'Mikrofon izni yok' }));
    if (room !== r) return;
    if (video && mine.camOn) await openCamera(r).catch(() => room === r && patch({ camOn: false, error: 'Kamera izni yok' }));
    if (video) beautify(r);
    refresh(r);
    void followQuality();
  } catch (e) {
    if (room !== r) return;
    patch({ status: 'failed', error: e instanceof Error ? e.message : 'Görüşmeye bağlanılamadı' });
  }
}

/**
 * My camera's effects in a call (modules/similar-beauty): the beauty and the filter, then the mask, each at what the
 * screens set. lib/camera-effects puts them on the moment a camera opens; beautify puts them on a camera track that
 * came another way, after every new one. Without the mask (iPhone, an APK from before it) only the first.
 */
callCamera(() => (room && state.camOn ? videoEffects() : null));

function beautify(r: Room) {
  if (room !== r) return;
  const track = r.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
  setEffects(track?.mediaStreamTrack as unknown as CameraTrack | undefined, videoEffects());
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
  void (on ? openCamera(r) : r.localParticipant.setCameraEnabled(false))
    .then(() => (on && beautify(r), refresh(r)))
    .catch(() => room === r && patch({ camOn: !on }));
}
/** My camera is on in a video call now. */
export const callCameraOn = () => !!room && videoCall && state.camOn;
/** Front or back camera. */
export function flipCallCamera() {
  const r = room;
  const track = r && myCamera(r);
  if (!r || !track || reopening) return;
  const front = !state.front;
  patch({ front });
  void turn(r, track, openAt ?? cameraQuality(), front)
    .then(() => (beautify(r), refresh(r)))
    .catch(() => room === r && patch({ front: !front }));
}
