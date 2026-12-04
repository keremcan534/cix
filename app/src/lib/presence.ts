// Whether a real person is online, as the server says it (Dec 2026): each conversation of GET /api/conversations
// carries `user.online` and `user.lastSeenAt`, and the newest page of a thread `peer: { online, lastSeenAt }`
// (server/api/messages.mjs, privacy.mjs presenceOf: as far as they and I show it, never across a block). Mesajlar's
// green dot and "Çevrimiçi" filter, a chat's header and the room's Mesajlar sheet read it from here instead of what
// Keşfet or a follow list last said. An older server sends neither field: nothing changes then.
// Pure parsing plus a version the screens subscribe to, so a change on the 15-second poll (or an open chat's few
// seconds) redraws them.
import { useSyncExternalStore } from 'react';

import { ago } from '@/lib/admin-format';

export type Presence = { online: boolean; lastSeenAt: string | null };

/** The server's presence, or null when it sent none or something malformed (then what was known stays). */
export function parsePresence(x: unknown): Presence | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as { online?: unknown; lastSeenAt?: unknown };
  if (typeof o.online !== 'boolean') return null;
  const at = typeof o.lastSeenAt === 'string' && !Number.isNaN(new Date(o.lastSeenAt).getTime()) ? o.lastSeenAt : null;
  // Online has no "last seen"; a hidden one stays hidden.
  return { online: o.online, lastSeenAt: o.online ? null : at };
}

/** The fields of a User (data/mock) this sets: "Son görülme" as text where it is shown, none when hidden. */
export const presenceFields = (p: Presence, now = new Date()) => ({ online: p.online, lastSeen: p.lastSeenAt ? ago(p.lastSeenAt, now) || undefined : undefined });

const known = new Map<string, string>();
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Notes `id`'s presence; true (and the screens redraw) when it changed since the last time. */
export function notePresence(id: string, p: Presence): boolean {
  const key = `${p.online}|${p.lastSeenAt ?? ''}`;
  if (known.get(id) === key) return false;
  known.set(id, key);
  version++;
  listeners.forEach((l) => l());
  return true;
}

/** Forgets every noted presence (signing out). */
export function forgetPresence() {
  known.clear();
  version++;
  listeners.forEach((l) => l());
}

/** Redraws the calling screen whenever someone's presence changes (the value itself is read through userById). */
export const usePresenceVersion = () => useSyncExternalStore(subscribe, () => version, () => version);
