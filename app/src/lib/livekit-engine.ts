// Real voice engine on LiveKit (docs/SUNUCU.md). The web build uses the browser's WebRTC (voice-setup.web.ts);
// the phone build uses @livekit/react-native's WebRTC (voice-setup.ts), which plays remote voices by itself and
// needs its audio session started while in a room.
//
// The AudioEngine calls are synchronous while joining is not: connect() updates the counters at once and joins
// in the background (token from our API, then the room). Every async step checks that the room is
// still the current one, so leaving or switching rooms mid-join never leaves a second connection open.
import { AppState, Platform } from 'react-native';
import { ConnectionState, DisconnectReason, Room, RoomEvent, Track, VideoPresets, VideoQuality, type LocalAudioTrack, type LocalTrack, type LocalVideoTrack, type Participant } from 'livekit-client';

import type { AudioEngine, DjMode, EngineStats, RoomCamera } from '@/lib/audio-engine';
import type { TrackRef } from '@/lib/call-media';
import { createCameraHold } from '@/lib/camera-hold';
import { bindLink, decodeSignal, encodeSignal, parseSeat, parseServerClosed, reportPeers, reportRoomMeta, reportServerSeat, reportSignal, type PeerSignal } from '@/lib/live/room-bus';
import { listenToVoices, type BeatTrack } from '@/lib/live/beat-voice';
import { camPull, onCamFocus, reportCams } from '@/lib/live/room-cams';
import { MAX_PEER_PACKET } from '@/lib/live/peer-budget';
import { parseVia } from '@/lib/follow-room';
import { djKbps, reportDj, type DjStop } from '@/lib/live/dj-live';
import { reportLevel } from '@/lib/live/voice-level';
import { seatHeal } from '@/lib/live/seat-claims';
import { levelChanges } from '@/lib/live/pace';
import type { EngineEvent } from '@/lib/room-session';
import { setAiDenoise, setPhoneNoiseSuppressor } from '../../modules/similar-denoise';
import { preferDjInput } from '../../modules/similar-dj-input';
import { micDenied } from '@/lib/mic-denied';
import { MIC_BACK_MS, holdSender, micAgainMs, micHeld, senderHeld, type MicSender } from '@/lib/mic-yield';
import { TWO_CONNECTIONS } from '@/lib/voice-connection';

export type LiveKitConfig = {
  /** wss:// address of the LiveKit server. */
  url: string;
  /** Access token for a LiveKit room name, from our API (signed-in users only). */
  getToken: (room: string) => Promise<string>;
  onError?: (message: string) => void;
  /** The room's real state for the session (room-session engineEvent): joined, dropped, refused, mic blocked. */
  onEvent?: (roomId: string, e: EngineEvent) => void;
  /** Web: remote voices need hidden <audio> elements. Native plays them without any. */
  attachAudio?: boolean;
  /** Native: start / stop the phone's audio session around a room. */
  onRoomOpen?: () => Promise<void> | void;
  onRoomClosed?: () => Promise<void> | void;
  /** Native: my camera is about to open (its effects go on it, lib/camera-effects). */
  onCamera?: () => void;
  /** Android: a camera of the phone was let go, and still is free a moment later (modules/similar-room-service RoomCamera). */
  onCameraFree?: (listener: (front: boolean, still: boolean) => void) => void;
  /** Native: the room's audio keeps going in the background right now (Android foreground service, webrtc-globals). */
  backgroundAudio?: () => boolean;
  /** Native: my mic track is on (the background service then keeps the mic going too). */
  onMicStarted?: () => void;
  /**
   * Native: while the app is in the background the mic is let go for other apps (lib/mic-yield). Tells when another app
   * starts and stops recording, until the returned stop.
   */
  shareMic?: (listener: (others: boolean) => void) => () => void;
  /** Native: tells when the phone couldn't open the mic, or it stopped by itself (Android). */
  onMicFailed?: (listener: () => void) => void;
  /** Native: a voice message was recorded while the room was open; the phone's audio is set for the room again before its mic opens. */
  onRecorded?: () => Promise<void> | void;
  /** Web: the browser records a stereo input in stereo (a phone's voice engine records mono). DJ modu sends it so. */
  stereoCapture?: boolean;
};

/** A `dj` attribute "" that reaches me this soon after DJ modu went on is the server's older write, not a stop. */
const DJ_SETTLE_MS = 3_000;

/** What the phone tells of its camera this soon after I opened, closed or turned it is my own doing. */
const CAM_OWN_MS = 2_000;
/** Opened again this many times in a row, each within CAM_FINE_MS of the last: no more until I am back in the app. */
const CAM_AGAINS = 4;
const CAM_FINE_MS = 15_000;

/** A mic that failed this long after its last failure had worked in between. */
const MIC_FINE_MS = 20_000;

/** How long a leaving phone waits for its "bye" to go out before it closes the voice connection (room-bus 'bye'). */
const BYE_WAIT_MS = 400;
/** A join still waiting for its token after this long is given up for a new one (reconnect). */
const JOIN_STUCK_MS = 20_000;
/** How long the mic the voice server has may differ from the one the room shows before it is put right (micCheck). */
const MIC_HEAL_MS = 4_000;
/** The room screen's people at most this often (snapshotSoon). */
const SNAPSHOT_MS = 100;
/** How long my mic and my `seat` attribute may differ before this phone follows the server (lib/live/seat-claims seatHeal). */
const SEAT_HEAL_MS = 4_000;
/** LiveKit room names allow what the token service allows: letters, digits, _ and -. */
const roomName = (roomId: string) => `oda-${roomId}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
/** A participant's join time (LiveKit's, whole seconds of the voice server's clock) in ms; 0 when there is none. */
const joinedMs = (d: Date | undefined) => {
  const t = d?.getTime() ?? 0;
  return Number.isFinite(t) && t > 0 ? t : 0;
};

export function createLiveKitEngine(cfg: LiveKitConfig): AudioEngine {
  const s: EngineStats = { roomId: null, connects: 0, reconnects: 0, disconnects: 0, concurrent: 0, maxConcurrent: 0, publishing: false, publishStarts: 0, route: 'speaker' };
  let room: Room | null = null;
  // The mic I sit on, shown to the other phones as my `seat` attribute (lib/live/room-bus); set again after a reconnect.
  let seat: number | null = null;
  // My camera, wanted by the room screen (a camera seat of a Video layout); put on again after a reconnect.
  let camera = false;
  /** How it is to go out, and how the published one does. */
  let cam: RoomCamera = { size: 360, front: true };
  let sent = cam;
  let turning = false;
  /** When I last opened, closed or turned it: what the phone tells right after is my own doing. */
  let camAt = 0;
  /** Another app has my camera: no picture goes out until it is free, or I am back in the app. */
  let camTaken = false;
  // How often in a row it was opened again, and when last.
  let agains = 0;
  let againAt = 0;
  // My own `seat` writes the server hasn't echoed yet: their echo is not the owner or an admin moving me.
  let pendingSeats: { v: string; at: number }[] = [];
  const fail = (what: string, e: unknown) => cfg.onError?.(`${what}: ${e instanceof Error ? e.message : String(e)}`);
  // The mic is always captured with noise suppression, echo cancellation and gain control, as in a phone call. On
  // Android that is the phone's own voice processing where it has one (often several mics; LiveKit's default since
  // Android 10), WebRTC's otherwise. "Gürültü Engelleme" adds the AI cleaning on top (modules/similar-denoise, DeepFilterNet
  // on Android): it is switched on the live mic, so a change takes no new mic track. The phone's own suppressor stays on
  // whatever the switch says.
  let denoise = true;
  const CAPTURE = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  // "Ham mikrofon" (singing): no noise suppression, echo cancellation or gain control at all, no AI cleaning and,
  // where the phone lets it, its own noise suppressor off too (at once on a mic that records; one opened later is
  // captured without it). The mic in use is captured again with it at once.
  let raw = false;
  const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  // DJ modu (lib/live/dj-live, server/api/dj-live.mjs): a mixer through the mic, sent as it is (RAW), at music quality,
  // from the input the DJ picked; on the web in stereo. It always comes with a new mic track (publish options are set
  // when a track is published), and it ends by itself when I leave the mic, the server clears my `dj` attribute or
  // I leave the room.
  // Telefon sesi (dj.phone, lib/phone-sound) shares only the track's quality and those ends: the phone's sound is mixed in
  // after the voice's processing (modules/similar-phone-sound), so the mic is captured and cleaned as without it.
  let dj: DjMode | null = null;
  let djSince = 0;
  /** A mixer is on the mic: no voice processing. Not with Telefon sesi. */
  const mixer = () => !!dj && !dj.phone;
  const capture = () => {
    if (!dj || dj.phone) return raw ? RAW : CAPTURE;
    return { ...RAW, ...(cfg.stereoCapture ? { channelCount: 2 } : {}), ...(dj.deviceId ? { deviceId: dj.deviceId } : {}) };
  };
  const publishing = () =>
    dj ? { audioPreset: { maxBitrate: djKbps(dj.kbps) * 1000 }, dtx: false, red: false, ...(cfg.stereoCapture ? { forceStereo: true } : {}) } : undefined;
  const voiceProcessing = () => {
    setAiDenoise(denoise && !raw && !mixer());
    setPhoneNoiseSuppressor(!raw && !mixer());
  };
  let restarting: Promise<void> = Promise.resolve();
  // "Konuşma sesi", or 0 while "Oda sesi" is off (lib/room-session): every remote voice plays at this volume, new ones too.
  let volume = 1;
  // At 0 the voice is switched off too, not only turned down: a phone that resets its volume by itself (a new
  // connection, back from the background) still plays nothing.
  const playAt = (track: unknown) => {
    const t = track as { setVolume?: (v: number) => void; mediaStreamTrack?: { enabled: boolean }; isMuted?: boolean } | undefined;
    if (!t) return;
    t.setVolume?.(volume);
    const on = volume > 0 && !t.isMuted;
    if (t.mediaStreamTrack && t.mediaStreamTrack.enabled !== on) t.mediaStreamTrack.enabled = on;
  };
  // At 0 the voice server also stops sending the voice to this phone (nobody else is affected): the phone's own volume
  // and switch can land on an old track of the same voice, or the voice can have no track here at all, and it was heard
  // with "Oda sesi" off (owners, Android 1.2.6, 19 Dec 2026). Said again when already off: a connection that came back
  // may have forgotten it.
  const playPub = (pub: unknown) => {
    const p = pub as { track?: unknown; isEnabled?: boolean; setEnabled?: (on: boolean) => void; emitTrackUpdate?: () => void };
    const on = volume > 0;
    if (p.isEnabled !== on) p.setEnabled?.(on);
    else if (!on) p.emitTrackUpdate?.();
    playAt(p.track);
  };
  const applyVolume = (r: Room) => r.remoteParticipants.forEach((p) => p.audioTrackPublications.forEach(playPub));
  /** Only for the room still current: a late answer from a room we already left says nothing. */
  const tell = (r: Room, e: EngineEvent) => {
    if (room === r && s.roomId) cfg.onEvent?.(s.roomId, e);
  };

  /** The server's say on mic and chat (voice token, and live changes when a mute starts or ends). */
  const grant = (r: Room) => {
    const p = r.localParticipant.permissions;
    return { canPublish: p?.canPublish !== false, canChat: p?.canPublishData !== false };
  };
  // iPhone: the phone's voice engine is one for the whole app, and a mic turned off in the room just left (or on the way
  // out of it) stayed off in it: in the next room the mic sent nothing until it was turned off and on again by hand
  // (owners, 16 Dec 2026). The first time my mic starts in a room, it is turned off and on once here, as the hand did.
  const woken = new WeakSet<Room>();
  const wakeMic = async (r: Room) => {
    if (Platform.OS !== 'ios' || woken.has(r)) return;
    const track = r.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    if (!track || room !== r) return;
    woken.add(r);
    try {
      await track.mute();
      if (room === r && s.publishing) await track.unmute();
    } catch (e) {
      fail('Mikrofon', e);
    }
  };
  // The phone's microphone for other apps while ours is in the background (lib/mic-yield).
  let away = false;
  let others = false;
  let call = false;
  let recording = false;
  let micBack: ReturnType<typeof setTimeout> | undefined;
  let unwatchMics: (() => void) | undefined;
  const micSender = (r: Room) => r.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.sender as MicSender | undefined;
  const micHeldNext = (sender: MicSender) => micHeld({ platform: Platform.OS, away, want: s.publishing, others, call, recording }, senderHeld(sender));
  // One change after another, each by what is wanted when its turn comes.
  let holding: Promise<void> = Promise.resolve();
  const syncHold = (r: Room) => {
    if (!cfg.shareMic) return holding;
    holding = holding
      .then(async () => {
        const sender = room === r ? micSender(r) : undefined;
        if (!sender) return;
        const was = senderHeld(sender);
        await holdSender(sender, micHeldNext(sender));
        // Turned on while it was let go (setMic): it opens now that the phone records for the room again.
        if (!was && senderHeld(sender) && room === r && s.publishing) setMic(r, true);
      })
      .catch((e) => {
        fail('Mikrofon', e);
        if (s.publishing) micLater(r);
      });
    return holding;
  };
  // My mic didn't open (the phone refused it, or it couldn't be sent), though the room shows it on: tried
  // again until it opens or is no longer wanted. Never while the app is away (owners, 30 Dec 2026): it waits for the way
  // back, or a mic would open behind the user's back.
  let again: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let failedAt = 0;
  let waiting = false;
  const micAgain = (r: Room) => {
    waiting = false;
    if (room !== r || !s.publishing) return;
    if (away) return void (waiting = true);
    holding = holding
      .then(async () => {
        if (room !== r || !s.publishing || away) return;
        const sender = micSender(r);
        if (sender && senderHeld(sender)) {
          await holdSender(sender, false);
          await holdSender(sender, micHeldNext(sender));
        }
        // Never sent, muted or still let go: opened as a tap on the mic would.
        if (!sender || !senderHeld(sender) || micMuted(r)) setMic(r, true);
      })
      .catch((e) => {
        fail('Mikrofon', e);
        micLater(r);
      });
  };
  const micLater = (r: Room) => {
    if (room !== r || again) return;
    // The last try worked for a while: a new trouble.
    if (Date.now() - failedAt > MIC_FINE_MS) tries = 0;
    failedAt = Date.now();
    again = setTimeout(() => {
      again = undefined;
      micAgain(r);
    }, micAgainMs(tries++));
  };
  cfg.onMicFailed?.(() => room && micLater(room));
  const micMuted = (r: Room) => r.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.isMuted;
  /**
   * What is sent against what the room shows (owners, 30 Dec 2026): a mic shown on that isn't sent opens, and one shown off
   * that is still sent is turned off, whichever way they came apart. Nothing opens while the app is away or in a call.
   */
  let micDiffSince = 0;
  const micCheck = (r: Room) => {
    if (r.state !== ConnectionState.Connected) return void (micDiffSince = 0);
    const track = r.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    const sender = track?.sender as MicSender | undefined;
    const closed = !track || track.isMuted === true || (!!sender && !!cfg.shareMic && !senderHeld(sender));
    const open = !!track && track.isMuted === false;
    if (s.publishing ? !closed || away || call || !grant(r).canPublish : !open) return void (micDiffSince = 0);
    micDiffSince ||= Date.now();
    if (Date.now() - micDiffSince < MIC_HEAL_MS) return;
    micDiffSince = 0;
    setMic(r, s.publishing);
  };
  const stopWatching = () => {
    unwatchMics?.();
    unwatchMics = undefined;
    clearTimeout(micBack);
    others = false;
  };
  const setAway = (next: boolean) => {
    if (next === away) return;
    away = next;
    stopWatching();
    const r = room;
    if (!r) return;
    if (!away && waiting) micAgain(r);
    if (away)
      unwatchMics = cfg.shareMic?.((on) => {
        clearTimeout(micBack);
        const set = () => {
          others = on;
          if (room) void syncHold(room);
        };
        if (on) set();
        else micBack = setTimeout(set, MIC_BACK_MS);
      });
    void syncHold(r);
  };
  if (cfg.shareMic) AppState.addEventListener('change', (next) => {
    if (next === 'active') setAway(false);
    else if (next === 'background') setAway(true);
  });

  const setMic = (r: Room, on: boolean) => {
    if (r.state !== ConnectionState.Connected) return;
    // Voice muted by the server: asking LiveKit would only fail (and read as a missing phone permission).
    if (on && !grant(r).canPublish) return;
    // Let go in the background: the mic opens once the phone records for the room again (syncHold), if it is still wanted
    // by then: at once, or when the other app's recording ends. Opened before that, the phone's WebRTC would record in
    // spite of the hold, and silence the other app.
    const sender = on && cfg.shareMic ? micSender(r) : undefined;
    if (sender && !senderHeld(sender)) void syncHold(r);
    else sendMic(r, on);
  };
  const sendMic = (r: Room, on: boolean) => {
    if (r.state !== ConnectionState.Connected) return;
    r.localParticipant.setMicrophoneEnabled(on, on ? capture() : undefined, on ? publishing() : undefined).then(() => {
      // A mic turned off while away is let go; one published anew (a reconnect) records until told otherwise.
      if (away) void syncHold(r);
      if (!on) return;
      cfg.onMicStarted?.();
      void wakeMic(r);
    }, (e) => {
      // The phone said no to the microphone: the session shows "Mikrofon izni yok" and keeps the room playing.
      // The phone's WebRTC rejects with a plain object ({ name: 'SecurityError', message: 'Permission denied.' }), not an Error.
      if (micDenied(e)) tell(r, { type: 'mic_denied' });
      else {
        fail('Mikrofon', e);
        if (on && s.publishing) micLater(r);
      }
    });
  };

  // Live cameras in the room, mine as 'me', for the stage's camera seats (lib/live/room-cams).
  const showCams = (r: Room) => {
    if (room !== r) return;
    const m = new Map<string, TrackRef>();
    const add = (id: string, p: Participant) => {
      const pub = p.getTrackPublication(Track.Source.Camera);
      if (pub?.track && !pub.isMuted) m.set(id, { participant: p, publication: pub, source: Track.Source.Camera });
    };
    add('me', r.localParticipant);
    camHold.again();
    r.remoteParticipants.forEach((p) => add(p.identity, p));
    reportCams(m);
    // Each in the picture its tile needs, the small one when there are many (lib/live/room-cams). The sound isn't touched.
    r.remoteParticipants.forEach((p) => {
      const pub = p.getTrackPublication(Track.Source.Camera);
      const quality = { low: VideoQuality.LOW, medium: VideoQuality.MEDIUM, high: VideoQuality.HIGH }[camPull(m.size, p.identity)];
      if (pub?.isSubscribed && pub.videoQuality !== quality) pub.setVideoQuality(quality);
    });
  };
  onCamFocus(() => room && showCams(room));
  const shot = (c: RoomCamera) => ({
    facingMode: c.front ? ('user' as const) : ('environment' as const),
    resolution: { 360: VideoPresets.h360, 540: VideoPresets.h540, 720: VideoPresets.h720 }[c.size].resolution,
  });
  /** "Kamerayı çevir" while it is on: the same track from the other side, so the others keep its picture. */
  const turnCam = (r: Room) => {
    const track = r.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
    if (!track || turning) return;
    turning = true;
    camAt = Date.now();
    sent = cam;
    track
      .restartTrack(shot(sent))
      .catch((e) => fail('Kamera', e))
      .then(() => {
        turning = false;
        camAt = Date.now();
        // Turned off, or the room left, while it was starting: it must not stay on.
        if (!camera || room !== r) return track.mediaStreamTrack.stop();
        if (sent.front !== cam.front) turnCam(r);
      });
  };
  const camHold = createCameraHold(
    () => room?.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined,
    (e) => fail('Kamera', e),
  );
  const setCam = (r: Room, on: boolean) => {
    if (r.state !== ConnectionState.Connected) return;
    // A voice mute takes everything I send away, the camera too.
    if (on && !grant(r).canPublish) return;
    if (on) cfg.onCamera?.();
    camTaken = false;
    camAt = Date.now();
    const me = r.localParticipant;
    // LiveKit only unmutes a camera published before, as it was: another size or side is published anew.
    const old = on && (sent.size !== cam.size || sent.front !== cam.front) ? me.getTrackPublication(Track.Source.Camera)?.track : undefined;
    if (on) sent = cam;
    const open = () => me.setCameraEnabled(on, on ? shot(sent) : undefined);
    // Turned off, or the room left, while the old one went: it stays off.
    (old ? me.unpublishTrack(old as LocalTrack).then(() => (camera && room === r ? open() : undefined)) : open()).then(
      () => {
        camAt = Date.now();
        showCams(r);
      },
      (e) => fail('Kamera', e),
    );
  };
  // Another app took my camera (a WhatsApp video call; owners, 1 Jan 2027). The voice engine says nothing and would leave my
  // last picture frozen on the others' phones: it goes off for them, while the room goes on wanting it, and is opened anew
  // once the phone's camera is free. Nobody leaves the room or their seat for it.
  cfg.onCameraFree?.((front, still) => {
    const r = room;
    if (!r || !camera || turning || front !== sent.front) return;
    const pub = r.localParticipant.getTrackPublication(Track.Source.Camera);
    // One that never went out (the server refused it, the phone couldn't open it) was not taken from me.
    if (!pub?.track) return;
    if (still) {
      // A camera that won't stay open isn't opened for ever: a few times, then back in the app.
      if (Date.now() - againAt > CAM_FINE_MS) agains = 0;
      if (++agains > CAM_AGAINS) return;
      againAt = Date.now();
      return camAgain(r);
    }
    if (camTaken || pub.isMuted || Date.now() - camAt < CAM_OWN_MS) return;
    camTaken = true;
    r.localParticipant.setCameraEnabled(false).then(() => showCams(r), (e) => fail('Kamera', e));
  });
  /** Closed first: LiveKit opens a camera again only when it had turned it off. */
  const camAgain = (r: Room) => {
    camTaken = true;
    r.localParticipant.setCameraEnabled(false).then(
      () => void (camera && room === r && camTaken && setCam(r, true)),
      (e) => fail('Kamera', e),
    );
  };
  // Back in the app, which the phone prefers to one behind it.
  if (cfg.onCameraFree) AppState.addEventListener('change', (next) => {
    if (next === 'active' && camTaken && camera && room) camAgain(room);
  });

  // Rooms holding the phone's audio session. A left room closes only after its disconnect finishes, which can be
  // after the next room opened the session: the session stops when the last room lets go, not on every close.
  const audioRooms = new Set<Room>();
  const releaseAudio = (r: Room) => {
    if (audioRooms.delete(r) && audioRooms.size === 0) void cfg.onRoomClosed?.();
  };

  // One join at a time: a retry of the session's while one still waits for its token would come in as a second me, and the
  // voice server throws the first out. One that is stuck gives way to the retry, and says nothing any more.
  let joinTurn = 0;
  let joiningSince = 0;
  async function join(roomId: string, r: Room) {
    const turn = ++joinTurn;
    const current = () => room === r && turn === joinTurn;
    joiningSince = Date.now();
    // The mic of a connection that closed for good went with it: the next one is a first mic again (wakeMic).
    woken.delete(r);
    try {
      // All at once, not one after another (owners, 29 Nov 2026: a faster join): the entry token from our server, the
      // phone's audio session, and the voice server's address warmed up (DNS, TLS) while the token comes. A room left
      // meanwhile lets the audio go with its disconnect (releaseAudio), as before.
      audioRooms.add(r);
      const opening = Promise.resolve(cfg.onRoomOpen?.());
      void r.prepareConnection(cfg.url).catch(() => {});
      const token = await cfg.getToken(roomName(roomId));
      if (!current()) return;
      await opening;
      if (!current()) return;
      await r.connect(cfg.url, token);
      if (room !== r) return void r.disconnect();
      if (!current()) return;
      // Those already on a mic when I come in give no TrackPublished: turned off before the join, they are told here.
      if (volume === 0) applyVolume(r);
      // The AI denoise goes into the mic's path once the voice engine has started (Android; no-op elsewhere).
      // Not in "Ham mikrofon": it used to come back on for singers at every room they joined (güncelleme 6).
      setAiDenoise(denoise && !raw && !mixer());
      // Browsers block sound until a user gesture; opening a room is one, so this usually succeeds at once.
      await r.startAudio().catch(() => {});
      if (s.publishing) setMic(r, true);
      if (camera) setCam(r, true);
      if (seat !== null) pushSeat(r);
      snapshot(r);
      showCams(r);
      if (s.roomId) reportRoomMeta(s.roomId, r.metadata);
      tell(r, { type: 'connected' });
      tell(r, { type: 'grant', ...grant(r) });
    } catch (e) {
      if (!current()) return;
      fail('Ses bağlantısı', e);
      // Our API refused the token for good: closed or unknown room (410, 404), banned or wrong password (403).
      const status = (e as { status?: unknown } | null)?.status;
      if (status === 403 || status === 404 || status === 410) {
        tell(r, { type: 'failed', final: true, reason: status === 403 ? 'kicked' : 'server', message: e instanceof Error ? e.message : 'Odaya girilemedi' });
      } else {
        tell(r, { type: 'failed', final: false, message: 'Ses bağlantısı kurulamadı' });
      }
    } finally {
      if (turn === joinTurn) joiningSince = 0;
    }
  }

  const pushSeat = (r: Room) => {
    if (r.state !== ConnectionState.Connected) return;
    const v = seat === null ? '' : String(seat);
    pendingSeats = [...pendingSeats.filter((p) => Date.now() - p.at < 10_000), { v, at: Date.now() }].slice(-10);
    r.localParticipant.setAttributes({ seat: v }).catch((e) => fail('Koltuk', e));
  };
  /**
   * My `seat` attribute changed and this phone didn't write it: the owner or an admin moved me or took me off
   * (server/api/rooms.mjs POST /api/rooms/seat). The room screen follows; it isn't written back.
   */
  const seatFromServer = (r: Room, changed: Record<string, string>) => {
    if (room !== r || !s.roomId || r.state !== ConnectionState.Connected || !('seat' in changed)) return;
    const v = changed.seat;
    pendingSeats = pendingSeats.filter((p) => Date.now() - p.at < 10_000);
    const i = pendingSeats.findIndex((p) => p.v === v);
    if (i >= 0) return void pendingSeats.splice(0, i + 1);
    const next = parseSeat(v);
    if (next === seat) return;
    seat = next;
    reportServerSeat(s.roomId, next);
    if (next === null) stopDj('seat');
  };
  /**
   * This phone's mic against the voice server's: a write of the server's this phone missed (two on one mic, the server
   * kept the other: server/api/seat-settle.mjs) is followed a few seconds later, so it never sits where no one sees it.
   */
  let seatDiffSince = 0;
  const seatCheck = (r: Room) => {
    if (room !== r || !s.roomId || r.state !== ConnectionState.Connected) return void (seatDiffSince = 0);
    const there = parseSeat(r.localParticipant.attributes?.seat);
    const lastWrite = pendingSeats.reduce((m, p) => Math.max(m, p.at), 0);
    const h = seatHeal(seat, there, { since: seatDiffSince, lastWrite, now: Date.now(), graceMs: SEAT_HEAL_MS });
    seatDiffSince = h.since;
    if (h.act === 'push') return pushSeat(r);
    if (h.act !== 'adopt') return;
    seat = there;
    pendingSeats = [];
    reportServerSeat(s.roomId, there);
    if (there === null) stopDj('seat');
  };
  /** My `dj` attribute cleared by the server (taken off the room's DJs): DJ modu stops here too. */
  const djFromServer = (r: Room, changed: Record<string, string>) => {
    if (room !== r || !dj || !('dj' in changed) || changed.dj === (dj.phone ? 'phone' : '1') || Date.now() - djSince < DJ_SETTLE_MS) return;
    stopDj('server');
  };
  /** Everyone else in the room for the room screen (lib/live/room-bus). */
  const snapshot = (r: Room) => {
    if (room !== r || !s.roomId) return;
    const peers = [...r.remoteParticipants.values()].map((p) => ({
      identity: p.identity,
      name: p.name || 'Üye',
      seat: parseSeat(p.attributes?.seat),
      speaking: p.isSpeaking,
      micOn: p.isMicrophoneEnabled,
      joinedAt: joinedMs(p.joinedAt),
      via: parseVia(p.attributes?.via),
      dj: p.attributes?.dj === '1',
      phone: p.attributes?.dj === 'phone',
    }));
    // My own join time is the voice server's once connected; before that LiveKit would make one up from this phone's clock.
    reportPeers(s.roomId, peers, r.localParticipant.isSpeaking, r.state === ConnectionState.Connected ? joinedMs(r.localParticipant.joinedAt) : 0);
    seatCheck(r);
  };
  /**
   * The same, at most every SNAPSHOT_MS: a modified app rewriting its name or attributes in a loop would otherwise
   * redraw the room on every phone for each change. Talking rings follow a tenth of a second later at most.
   */
  let snapTimer: ReturnType<typeof setTimeout> | null = null;
  const snapshotSoon = () => {
    if (snapTimer) return;
    snapTimer = setTimeout(() => {
      snapTimer = null;
      // The room connected now (one left meanwhile has nothing left to show).
      if (room) snapshot(room);
    }, SNAPSHOT_MS);
  };
  // The Sahne dancers' beat (lib/live/beat): whoever is heard now, the loudest first; read only when a dance starts.
  listenToVoices(() => {
    if (!room) return [];
    return [...room.remoteParticipants.values(), room.localParticipant]
      .flatMap((p) => [...p.audioTrackPublications.values()].filter((t) => t.track && !t.isMuted).map((t) => ({ p, track: t.track! })))
      .sort((a, b) => b.p.audioLevel - a.p.audioLevel)
      .map(({ track }): BeatTrack => ({ id: track.mediaStreamTrack.id, pc: (track.mediaStreamTrack as { _peerConnectionId?: number })._peerConnectionId ?? -1 }));
  });
  // A quiet room lists no one new for a long time: my mic is checked against the server's anyway.
  setInterval(() => {
    if (!room) return;
    seatCheck(room);
    micCheck(room);
  }, 2_000);
  bindLink({
    setSeat(next) {
      if (next === seat) return;
      seat = next;
      if (room) pushSeat(room);
      if (next === null) stopDj('seat');
    },
    send(msg: PeerSignal) {
      if (room?.state !== ConnectionState.Connected) return false;
      // An aim is one of many: a lost one is not sent again, and one that can't go (muted in the chat) is no error.
      const aim = msg.t === 'aim';
      room.localParticipant.publishData(encodeSignal(msg), { reliable: !aim }).catch((e) => !aim && fail('Mesaj', e));
      return true;
    },
  });

  function newRoom() {
    const r = new Room({ ...TWO_CONNECTIONS, dynacast: true, audioCaptureDefaults: capture() });
    const update = () => snapshotSoon();
    [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.ParticipantAttributesChanged, RoomEvent.ParticipantNameChanged, RoomEvent.ActiveSpeakersChanged, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished, RoomEvent.Reconnected].forEach((ev) => r.on(ev, update));
    const cams = () => showCams(r);
    [RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ParticipantDisconnected].forEach((ev) => r.on(ev, cams));
    r.on(RoomEvent.Reconnected, () => {
      // A mic tap during the drop couldn't reach the connection: what the screen shows is what is sent.
      setMic(r, s.publishing);
      // The phone's audio may restart with the connection: the voices play again at the chosen volume (0 while
      // "Oda sesi" is off), not at full.
      applyVolume(r);
      if (seat !== null) pushSeat(r);
      tell(r, { type: 'connected' });
    });
    // How loud each speaker is, for the ring around their seat (lib/live/voice-level); the others go quiet. Only the
    // talking and those just quieted move (lib/live/pace levelChanges): a busy room's silent listeners start no
    // animation, and in the background (the room's keep-alive keeps JS running) nothing moves at all.
    const lastLevel = new Map<string, number>();
    r.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      if (room !== r) return;
      const loud = new Map(speakers.map((p) => [p === r.localParticipant ? 'me' : p.identity, p.audioLevel]));
      for (const [uid, level] of levelChanges(lastLevel, loud, AppState.currentState === 'active')) {
        reportLevel(uid, level);
        if (level > 0) lastLevel.set(uid, level);
        else lastLevel.delete(uid);
      }
    });
    // Someone who left on purpose (the voice server says so) walked out, even when their "bye" never got out before
    // their connection closed: their "odadan ayrıldı" now, not RETURN_MS later as for a dropped connection
    // (lib/room-entrance). Before the people's next list (snapshotSoon), so that list writes it.
    r.on(RoomEvent.ParticipantDisconnected, (p, reason?: DisconnectReason) => {
      if (room === r && s.roomId && reason === DisconnectReason.CLIENT_INITIATED) reportSignal(s.roomId, p.identity, { t: 'bye' });
    });
    r.on(RoomEvent.Reconnecting, () => tell(r, { type: 'lost' }));
    r.on(RoomEvent.ParticipantAttributesChanged, (changed, participant) => {
      if (participant !== r.localParticipant) return;
      seatFromServer(r, changed);
      djFromServer(r, changed);
    });
    // Locked mics live in the room's metadata, written only by the server (server/api/rooms.mjs).
    r.on(RoomEvent.RoomMetadataChanged, (metadata) => {
      if (room === r && s.roomId) reportRoomMeta(s.roomId, metadata);
    });
    // A mute starting or ending changes our permissions on the live connection (server/api/sanctions.mjs).
    r.on(RoomEvent.ParticipantPermissionsChanged, (_prev, participant) => {
      if (participant !== r.localParticipant) return;
      const g = grant(r);
      tell(r, { type: 'grant', ...g });
      if (g.canPublish && s.publishing) setMic(r, true);
      if (g.canPublish && camera) setCam(r, true);
    });
    // Our own leave sets `room` to null first, so this only reports drops we didn't ask for.
    r.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
      if (reason === DisconnectReason.PARTICIPANT_REMOVED) tell(r, { type: 'removed', reason: 'kicked' });
      else if (reason === DisconnectReason.ROOM_DELETED) tell(r, { type: 'removed', reason: 'server' });
      else if (reason === DisconnectReason.DUPLICATE_IDENTITY) tell(r, { type: 'failed', final: true, reason: 'server', message: 'Bu hesapla başka bir cihazdan odaya girildi' });
      else tell(r, { type: 'lost' });
    });
    // No participant = the server sent it (a paid gift's announcement); room-bus decides what each may say.
    r.on(RoomEvent.DataReceived, (payload, participant) => {
      if (room !== r || !s.roomId) return;
      // Another phone's packet bigger than any the app sends: a modified app's, never read (lib/live/peer-budget).
      if (participant && payload.byteLength > MAX_PEER_PACKET) return;
      const raw = decodeSignal(payload);
      // The room closed for lack of staff (server/api/room-autoclose.mjs): the session ends with the server's reason,
      // just before the voice room ends under it.
      const closed = participant ? null : parseServerClosed(raw);
      if (closed) return tell(r, { type: 'removed', reason: 'server', title: closed.title, body: closed.body });
      reportSignal(s.roomId, participant ? participant.identity : null, raw);
    });
    // A new voice starts at the volume I chose (the phone build plays it without an element).
    r.on(RoomEvent.TrackSubscribed, (track, pub) => {
      if (track.kind !== Track.Kind.Audio) return;
      playAt(track);
      playPub(pub);
    });
    // Someone takes a mic while the sound is off: the server is told before their voice has a track here.
    r.on(RoomEvent.TrackPublished, (pub) => {
      if (pub.kind === Track.Kind.Audio) playPub(pub);
    });
    // A voice that comes back (unmuted, or the phone's audio restarted after the background) plays at the chosen
    // volume again, not at full: owners, 18 Dec 2026 ("Oda sesi" off, back from the background, the voices were heard).
    r.on(RoomEvent.TrackUnmuted, (pub) => {
      if (pub.kind === Track.Kind.Audio && pub !== r.localParticipant.getTrackPublication(Track.Source.Microphone)) playPub(pub);
    });
    if (cfg.attachAudio === false) return r;
    // Remote voices play through hidden <audio> elements, removed when the track goes away.
    r.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio) return;
      const el = track.attach();
      playAt(track);
      el.style.display = 'none';
      document.body.appendChild(el);
    });
    r.on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()));
    return r;
  }

  /**
   * A new mic track with DJ modu's capture and publish options (or a voice's again): the one sent now is unpublished
   * and, while I am on the mic, published again. One after another with the raw switch's restarts.
   */
  function remic() {
    const r = room;
    if (!r) return;
    restarting = restarting
      .then(async () => {
        if (room !== r || r.state !== ConnectionState.Connected) return;
        const track = r.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
        if (track) await r.localParticipant.unpublishTrack(track, true);
        // Said again now the old mic is closed: the next one opens from the picked input.
        voiceProcessing();
        preferDjInput(dj?.nativeInput ?? -1);
        if (room === r && s.publishing) setMic(r, true);
      })
      .catch((e) => fail('Mikrofon', e));
  }
  /** DJ modu off: asked (why null) or by itself (left the mic, the server, the room). The other phones' bar goes too. */
  function stopDj(why: DjStop | null) {
    if (!dj) return;
    const phone = dj.phone;
    dj = null;
    preferDjInput(-1);
    voiceProcessing();
    reportDj({ on: false, kbps: 0, stopped: why, ...(phone ? { phone } : {}) });
    const r = room;
    if (r?.state === ConnectionState.Connected) r.localParticipant.setAttributes({ dj: '' }).catch((e) => fail('DJ modu', e));
    remic();
  }

  const engine: AudioEngine = {
    name: 'LiveKit (gerçek ses)',
    capabilities: {
      realAudio: true,
      // Read when the app goes to the background (room-session onAppState): off, the room pauses until it is back.
      get backgroundAudio() {
        return cfg.backgroundAudio?.() ?? false;
      },
      reportsState: true,
    },
    connect(roomId) {
      if (s.roomId === roomId) return;
      if (s.roomId) engine.disconnect();
      s.roomId = roomId;
      s.connects++;
      s.concurrent++;
      s.maxConcurrent = Math.max(s.maxConcurrent, s.concurrent);
      room = newRoom();
      void join(roomId, room);
    },
    reconnect() {
      if (!room || !s.roomId || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false;
      s.reconnects++;
      // LiveKit retries a dropped transport by itself; only a fully closed room needs a new join.
      const r = room;
      if (r.state === ConnectionState.Disconnected) {
        if (!joiningSince || Date.now() - joiningSince > JOIN_STUCK_MS) void join(s.roomId, r);
      } else if (r.state === ConnectionState.Connected) {
        // Our API's connection dropped, the voices' didn't: nothing else would tell the session, and my mic stayed off.
        void Promise.resolve().then(() => r.state === ConnectionState.Connected && !joiningSince && tell(r, { type: 'connected' }));
      }
      return true;
    },
    disconnect(bye = false) {
      if (!s.roomId) return;
      const r = room;
      room = null;
      stopWatching();
      clearTimeout(again);
      again = undefined;
      waiting = false;
      tries = 0;
      micDiffSince = 0;
      s.publishing = false;
      s.roomId = null;
      seat = null;
      camera = false;
      pendingSeats = [];
      if (dj) {
        const phone = dj.phone;
        dj = null;
        preferDjInput(-1);
        voiceProcessing();
        reportDj({ on: false, kbps: 0, stopped: 'room', ...(phone ? { phone } : {}) });
      }
      reportPeers(null, []);
      reportCams(new Map());
      s.concurrent--;
      s.disconnects++;
      if (r) {
        if (cfg.attachAudio !== false) r.remoteParticipants.forEach((p) => p.audioTrackPublications.forEach((pub) => pub.track?.detach().forEach((el) => el.remove())));
        // Leaving on purpose: "bye" to the other phones first (room-bus), at most a moment's wait, then close.
        const said =
          bye && r.state === ConnectionState.Connected
            ? Promise.race([r.localParticipant.publishData(encodeSignal({ t: 'bye' }), { reliable: true }).catch(() => {}), new Promise((done) => setTimeout(done, BYE_WAIT_MS))])
            : Promise.resolve();
        void said.then(() => r.disconnect()).finally(() => releaseAudio(r));
      }
    },
    setPublishing(on) {
      if (!s.roomId) on = false;
      if (on === s.publishing) return;
      if (on) s.publishStarts++;
      s.publishing = on;
      if (room) setMic(room, on);
    },
    setCamera(on, next = { size: 360, front: true }) {
      if (!s.roomId) on = false;
      const was = cam;
      cam = next;
      if (on && camera && was.size === next.size) {
        if (was.front !== next.front && room) turnCam(room);
        return;
      }
      if (on === camera && !on) return;
      camera = on;
      if (room) setCam(room, on);
    },
    setCameraTaken(on) {
      camHold.set(on);
    },
    voicesDue() {
      const r = room;
      if (!r || !s.roomId || volume === 0 || r.state !== ConnectionState.Connected) return false;
      return [...r.remoteParticipants.values()].some((p) => [...p.audioTrackPublications.values()].some((pub) => !!pub.track && !pub.isMuted));
    },
    rejoin() {
      const old = room;
      const roomId = s.roomId;
      if (!old || !roomId || old.state !== ConnectionState.Connected) return;
      s.reconnects++;
      const next = newRoom();
      room = next;
      // Held for the new one before the old one lets go, so the phone's audio isn't given back in between.
      audioRooms.add(next);
      // The old one first: with its last voice gone, WebRTC starts the engine for the first voice of the new one.
      void old
        .disconnect()
        .catch(() => {})
        .finally(() => {
          releaseAudio(old);
          if (room === next) void join(roomId, next);
        });
    },
    setPlaybackVolume(v) {
      volume = v;
      if (room) applyVolume(room);
    },
    setNoiseSuppression(on) {
      // The AI denoise cleans what the phone's own suppression leaves (fans, traffic, keyboards), at once.
      denoise = on;
      setAiDenoise(on && !raw && !mixer());
    },
    setDjMode(next) {
      if (!next) return stopDj(null);
      if (!s.roomId || seat === null) return;
      const was = dj;
      dj = { kbps: djKbps(next.kbps), ...(next.nativeInput !== undefined ? { nativeInput: next.nativeInput } : {}), ...(next.deviceId ? { deviceId: next.deviceId } : {}), ...(next.phone ? { phone: next.phone } : {}) };
      if (!was || was.phone !== dj.phone) djSince = Date.now();
      if (was && was.kbps === dj.kbps && was.nativeInput === dj.nativeInput && was.deviceId === dj.deviceId && was.phone === dj.phone) return;
      preferDjInput(dj.nativeInput ?? -1);
      voiceProcessing();
      reportDj({ on: true, kbps: dj.kbps, stopped: null, ...(dj.phone ? { phone: dj.phone } : {}) });
      remic();
    },
    setRawMic(on) {
      if (raw === on) return;
      raw = on;
      voiceProcessing();
      // In DJ modu the mic is sent without processing anyway.
      if (mixer()) return;
      const r = room;
      const track = r?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
      if (!r || !track) return;
      // One capture after another: two quick switches never race over the mic.
      restarting = restarting.then(() => (room === r ? track.restartTrack(capture()) : undefined)).catch((e) => fail('Mikrofon', e));
    },
    setOutsideCall(on) {
      if (on === call) return;
      call = on;
      if (room) void syncHold(room);
    },
    setRecording(on) {
      if (on === recording) return holding;
      recording = on;
      if (!on && room) holding = holding.then(() => cfg.onRecorded?.()).catch((e) => fail('Mikrofon', e));
      return room ? syncHold(room) : holding;
    },
    setRoute(route) {
      // The system picks the output device; the route is kept for the session's state only.
      s.route = route;
    },
    stats: () => ({ ...s }),
  };
  return engine;
}
