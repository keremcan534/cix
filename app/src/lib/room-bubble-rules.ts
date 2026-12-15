// The room bubble over other apps (Android, modules/similar-room-service RoomBubble): the pure rules, tested in
// tests/room-bubble.test.ts. lib/room-bubble keeps the setting and talks to the module.

/** After "Şimdi değil" (or a trip to the settings that came back without the permission), asked again after this. */
export const ASK_AGAIN_MS = 7 * 24 * 60 * 60_000;

export type BubblePref = { on: boolean; askedAt: number };
export const DEFAULT_PREF: BubblePref = { on: true, askedAt: 0 };

/** Anything but the shape lib/room-bubble writes (an older build, a damaged value) is the default. */
export function parsePref(raw: string | null | undefined): BubblePref {
  if (!raw) return DEFAULT_PREF;
  try {
    const v = JSON.parse(raw) as Partial<BubblePref> | null;
    const on = typeof v?.on === 'boolean' ? v.on : DEFAULT_PREF.on;
    const askedAt = typeof v?.askedAt === 'number' && Number.isFinite(v.askedAt) && v.askedAt >= 0 ? v.askedAt : 0;
    return { on, askedAt };
  } catch {
    return DEFAULT_PREF;
  }
}

/**
 * The permission is asked when the room is first minimized: on a phone that can draw the bubble, with the setting on,
 * without the permission, and not again within a week of the last ask.
 */
export function shouldAsk(a: { supported: boolean; on: boolean; granted: boolean; askedAt: number; now: number }): boolean {
  if (!a.supported || !a.on || a.granted) return false;
  return a.askedAt <= 0 || a.now - a.askedAt >= ASK_AGAIN_MS || a.now < a.askedAt;
}

/** The user's mic as the bubble shows it: on a mic and sending, on a mic and off, or not on a mic. */
export function bubbleMic(s: { seated: boolean; micWant: boolean }, sending: boolean): 'on' | 'off' | 'none' {
  if (!s.seated) return 'none';
  return s.micWant && sending ? 'on' : 'off';
}

/** The bubble draws only a web picture of the cover; a bundled or local one leaves its own dark face. */
export function bubbleCover(uri: string | undefined | null): string | null {
  return uri && /^https?:\/\//.test(uri) ? uri : null;
}

/**
 * The room a tap on the iPhone Live Activity opens: similarclub://oda-balon/<id> (targets/room-activity), as the full
 * address or its path; null for any other address.
 */
export function activityRoomOfPath(path: string): string | null {
  const m = /^(?:similarclub:\/\/|\/)?oda-balon\/([A-Za-z0-9_-]{1,64})\/?(?:[?#].*)?$/.exec(path);
  return m ? m[1] : null;
}
