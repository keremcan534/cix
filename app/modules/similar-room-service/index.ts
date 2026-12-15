// Oda sesi arka planda (Android): a foreground service with a "room is open" notification keeps the room's voice and
// the mic running while the app is in the background. Not on iOS (background audio mode, app.json) or the web.
// While it runs and the app is away, the room may float over every app as a bubble (RoomBubble, lib/room-bubble).
import { requireOptionalNativeModule } from 'expo';

type BubbleAction = 'open' | 'leave';
// bubble, canOverlay, overlaySettings and onBubble came with the room bubble (Dec 2026): an older build has none.
const native = requireOptionalNativeModule<{
  start(title: string, text: string): boolean;
  stop(): boolean;
  callMode?(): boolean;
  bubble?(on: boolean, title: string, cover: string | null, mic: string): boolean;
  canOverlay?(): boolean;
  overlaySettings?(): boolean;
  addListener?(event: 'onBubble', listener: (e: { action?: unknown }) => void): { remove(): void };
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
