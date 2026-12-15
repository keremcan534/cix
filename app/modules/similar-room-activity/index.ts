// The room's Live Activity (iPhone): Dynamic Island and the lock screen show the open room (targets/room-activity).
// Not on Android (the room bubble, modules/similar-room-service) or the web; a build without it has no module.
import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule<{
  update(on: boolean, title: string, mic: string, roomId: string): boolean;
  enabled(): boolean;
  openSettings(): boolean;
  addListener(event: 'onActivity', listener: (e: { action?: unknown }) => void): { remove(): void };
}>('SimilarRoomActivity');

/** This build can show the room as a Live Activity. */
export const activityAvailable = !!native;

/** Starts, updates or (on false) ends it; false when iOS refused (Live Activities off, or the app away at the start). */
export function setRoomActivity(on: boolean, title: string, mic: 'on' | 'off' | 'none', roomId: string): boolean {
  try {
    return native?.update(on, title, mic, roomId) ?? false;
  } catch {
    return false;
  }
}

/** The user allows Live Activities for the app (iOS Ayarlar › Similar Club). */
export function activitiesEnabled(): boolean {
  try {
    return native?.enabled() ?? false;
  } catch {
    return false;
  }
}

export function openActivitySettings(): boolean {
  try {
    return native?.openSettings() ?? false;
  } catch {
    return false;
  }
}

/** The activity's "Çık". */
export function onActivityLeave(listener: () => void): () => void {
  try {
    const sub = native?.addListener('onActivity', (e) => {
      if (e?.action === 'leave') listener();
    });
    return () => sub?.remove();
  } catch {
    return () => {};
  }
}
