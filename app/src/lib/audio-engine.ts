// The seam between the room session and the voice service. The session (lib/room-session) only talks to
// an AudioEngine, so the simulated engine below can be swapped for a real one (LiveKit or Agora, which need a
// development build and their own config plugins) without touching the session or any screen.
//
// Rules every engine keeps:
//  - at most one room connection at a time (connecting to another room drops the old one first);
//  - connect() to the room already connected does nothing (expanding or minimizing never reconnects);
//  - reconnect() restores the same room's transport, it is not a new join;
//  - the microphone track is published only while setPublishing(true).

/** How my camera is sent: its lines (data/room-layouts cameraSize) and which side of the phone it looks from. */
export type RoomCamera = { size: 360 | 540 | 720; front: boolean };

export type AudioRoute = 'speaker' | 'bluetooth';
/**
 * DJ modu (lib/live/dj-live): the mic sent without any voice processing at `kbps`, from a picked input: `nativeInput`
 * (Android, modules/similar-dj-input) or `deviceId` (the browser's).
 * `phone`: Telefon sesi (lib/phone-sound) instead of a mixer: what other apps play here is mixed into the mic's track on
 * the phone, after the voice's processing. The mic itself keeps its own settings; only the track's quality is `kbps`.
 */
export type DjMode = { kbps: number; nativeInput?: number; deviceId?: string; phone?: true };
export type EngineCapabilities = {
  /** Plays and captures real audio. The prototype engine doesn't. */
  realAudio: boolean;
  /** Keeps audio running while the app is in the background (iOS background audio, Android foreground service). */
  backgroundAudio: boolean;
  /**
   * Tells the session itself when the room is really joined, dropped or refused (room-session engineEvent).
   * Without it (the simulated engine) the session counts a join or a reconnect as done at once.
   */
  reportsState?: boolean;
};
export type EngineStats = {
  roomId: string | null;
  connects: number;
  reconnects: number;
  disconnects: number;
  /** Open connections right now (must never exceed 1). */
  concurrent: number;
  maxConcurrent: number;
  publishing: boolean;
  /** Times the mic track started being published. */
  publishStarts: number;
  route: AudioRoute;
};
export interface AudioEngine {
  readonly name: string;
  readonly capabilities: EngineCapabilities;
  connect(roomId: string): void;
  /** Re-establish the current room's transport after a drop; false when the network isn't back yet. */
  reconnect(): boolean;
  /** `bye`: the user left on purpose ("Odadan çık", another room): the other phones are told first (room-bus 'bye'). */
  disconnect(bye?: boolean): void;
  setPublishing(on: boolean): void;
  setRoute(route: AudioRoute): void;
  /** A phone or WhatsApp call goes on: the phone doesn't record for the room until it is over (lib/outside-call). */
  setOutsideCall?(on: boolean): void;
  /** I record a voice message: the phone records nothing for the room meanwhile. Resolves once the phone's mic is free (lib/room-take). */
  setRecording?(on: boolean): Promise<void>;
  /** "Gürültü Engelleme": the AI cleaning on the live mic, on top of the always-on noise suppression (engines without a real mic skip it). */
  setNoiseSuppression?(on: boolean): void;
  /** "Ham mikrofon": no voice processing at all (no noise suppression, echo cancellation or gain control), for singing. */
  setRawMic?(on: boolean): void;
  /** DJ modu on (only while on a mic in a room; the server allowed it first) or off. Engines without a real mic skip it. */
  setDjMode?(dj: DjMode | null): void;
  /** How loud the other people in the room play on this phone, 0 (room sound off) to 1. */
  setPlaybackVolume?(volume: number): void;
  /** My camera in a Video layout's camera seat (görüntülü yuva); engines without real media skip it. */
  setCamera?(on: boolean, camera?: RoomCamera): void;
  /** iPhone holds my camera back, or gives it back (lib/camera-hold): it stays on, its picture waits. */
  setCameraTaken?(on: boolean): void;
  /** Someone's voice comes to this phone now and is to be heard (lib/ios-voice-watch). */
  voicesDue?(): boolean;
  /** Joins the voice room anew, my mic, camera and seat as they are: only when its sound died on this phone. */
  rejoin?(): void;
  stats(): EngineStats;
}

/** Prototype engine: no sound, but the same connection rules and counters, so the session logic is testable. */
export function createSimulatedEngine(networkUp: () => boolean): AudioEngine {
  const s: EngineStats = { roomId: null, connects: 0, reconnects: 0, disconnects: 0, concurrent: 0, maxConcurrent: 0, publishing: false, publishStarts: 0, route: 'speaker' };
  const engine: AudioEngine = {
    name: 'Simülasyon (gerçek ses yok)',
    capabilities: { realAudio: false, backgroundAudio: false },
    connect(roomId) {
      if (s.roomId === roomId) return;
      if (s.roomId) engine.disconnect();
      s.roomId = roomId;
      s.connects++;
      s.concurrent++;
      s.maxConcurrent = Math.max(s.maxConcurrent, s.concurrent);
    },
    reconnect() {
      if (!s.roomId || !networkUp()) return false;
      s.reconnects++;
      return true;
    },
    disconnect() {
      if (!s.roomId) return;
      s.publishing = false;
      s.roomId = null;
      s.concurrent--;
      s.disconnects++;
    },
    setPublishing(on) {
      if (!s.roomId) on = false;
      if (on && !s.publishing) s.publishStarts++;
      s.publishing = on;
    },
    setRoute(route) {
      s.route = route;
    },
    stats: () => ({ ...s }),
  };
  return engine;
}
