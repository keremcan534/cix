// Oda sesi arka planda (Android): a foreground service with a "room is open" notification keeps the room's voice and
// the mic running while the app is in the background. Not on iOS (background audio mode, app.json) or the web.
// While it runs and the app is away, the room may float over every app as a bubble (RoomBubble, lib/room-bubble).
import { requireOptionalNativeModule } from 'expo';

type BubbleAction = 'open' | 'leave';
// bubble, canOverlay, overlaySettings and onBubble came with the room bubble (Dec 2026): an older build has none.
// watchMics and onOtherMic came later in Dec 2026 (lib/mic-yield), watchCalls and onOutsideCall after them (lib/outside-call),
// watchSounds and onOtherSound on 30 Dec 2026 (lib/other-sound).
const native = requireOptionalNativeModule<{
  start(title: string, text: string): boolean;
  stop(): boolean;
  callMode?(): boolean;
  bubble?(on: boolean, title: string, cover: string | null, mic: string): boolean;
  canOverlay?(): boolean;
  overlaySettings?(): boolean;
  watchMics?(on: boolean): boolean;
  watchCalls?(on: boolean): boolean;
  watchSounds?(on: boolean): boolean;
  ownMusic?(on: boolean): boolean;
  batterySaving?(): boolean;
  appSettings?(): boolean;
  addListener?(event: 'onBubble' | 'onOtherMic' | 'onOutsideCall' | 'onOtherSound', listener: (e: { action?: unknown; on?: unknown }) => void): { remove(): void };
}>('SimilarRoomService');

/** This build can keep a room's audio going in the background. */
export const roomServiceAvailable = !!native;

/** Start while the app is on screen (Android allows a mic service only then); true once it runs. */
export function startRoomService(title: string, text: string): boolean {
  try {
    return native?.start(title, text) ?? false;
  } catch {
    return false;
  }
}

export function stopRoomService() {
  try {
    native?.stop();
  } catch {
    // Already stopped.
  }
}

/**
 * A room or a call is open: back to the phone's call mode (echo cancellation) if something left it in normal mode
 * (lib/android-call-mode). True when it was put back; false on builds without it.
 */
export function restoreCallMode(): boolean {
  try {
    return native?.callMode?.() ?? false;
  } catch {
    return false;
  }
}

/** This build can float the room over other apps (Android, newer builds). */
export const bubbleAvailable = typeof native?.bubble === 'function';

/** What the bubble shows; `on` false hides it. Shown only while the room's service runs and the app is away. */
export function setRoomBubble(on: boolean, title: string, cover: string | null, mic: 'on' | 'off' | 'none') {
  try {
    native?.bubble?.(on, title, cover, mic);
  } catch {
    // An older build: no bubble.
  }
}

/** The "Diğer uygulamaların üzerinde göster" permission. */
export function canOverlay(): boolean {
  try {
    return native?.canOverlay?.() ?? false;
  } catch {
    return false;
  }
}

/** Opens the system page where the user grants it; false when the phone has none. */
export function openOverlaySettings(): boolean {
  try {
    return native?.overlaySettings?.() ?? false;
  } catch {
    return false;
  }
}

/** The phone saves battery on this app, so it may stop it in the background; false on builds that can't tell. */
export function batterySaving(): boolean {
  try {
    return native?.batterySaving?.() ?? false;
  } catch {
    return false;
  }
}

/** Opens the phone's own page of this app (Pil is on it); false when it didn't open. */
export function openAppSettings(): boolean {
  try {
    return native?.appSettings?.() ?? false;
  } catch {
    return false;
  }
}

/** The bubble's tap ('open') and × ('leave'). */
export function onBubble(listener: (action: BubbleAction) => void): () => void {
  try {
    const sub = native?.addListener?.('onBubble', (e) => {
      if (e?.action === 'open' || e?.action === 'leave') listener(e.action);
    });
    return () => sub?.remove();
  } catch {
    return () => {};
  }
}

/**
 * Another app records the microphone (true) or none does any more (false), from now until the returned stop. Nothing is
 * reported on builds without it, on iPhone and on the web.
 */
export function watchOtherMics(listener: (on: boolean) => void): () => void {
  if (typeof native?.watchMics !== 'function') return () => {};
  try {
    const sub = native.addListener?.('onOtherMic', (e) => listener(e?.on === true));
    native.watchMics(true);
    return () => {
      sub?.remove();
      try {
        native.watchMics?.(false);
      } catch {
        // Already gone.
      }
    };
  } catch {
    return () => {};
  }
}

/**
 * Another app plays something short, a WhatsApp voice message (true), or it is over (false), from now until the returned
 * stop. Nothing is reported on builds without it, on iPhone, on the web and before Android 8.
 */
export function watchOtherSounds(listener: (on: boolean) => void): () => void {
  if (typeof native?.watchSounds !== 'function') return () => {};
  try {
    const sub = native.addListener?.('onOtherSound', (e) => listener(e?.on === true));
    native.watchSounds(true);
    return () => {
      sub?.remove();
      try {
        native.watchSounds?.(false);
      } catch {
        // Already gone.
      }
    };
  } catch {
    return () => {};
  }
}

/** The room's own music plays on this phone: beside another app's mic it is no sign of a game (OutsideCalls). */
export function tellOwnMusic(on: boolean) {
  try {
    native?.ownMusic?.(on);
  } catch {
    // An older build: not asked there.
  }
}

/**
 * A phone call or another app's call was answered (true) or none goes on any more (false), until `stop` (lib/outside-call).
 * Nothing is told on builds without it. `look` does nothing here: the app stays awake in a room, so no change is missed.
 */
export function watchAndroidCalls(listener: (on: boolean) => void): { look(): void; stop(): void } {
  const none = { look: () => {}, stop: () => {} };
  if (typeof native?.watchCalls !== 'function') return none;
  try {
    const sub = native.addListener?.('onOutsideCall', (e) => listener(e?.on === true));
    native.watchCalls(true);
    return {
      look: () => {},
      stop: () => {
        sub?.remove();
        try {
          native.watchCalls?.(false);
        } catch {
          // Already gone.
        }
      },
    };
  } catch {
    return none;
  }
}
