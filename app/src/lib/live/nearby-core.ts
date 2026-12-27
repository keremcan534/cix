// Yakındakiler by the phone's approximate place, without the phone and the server (lib/live/nearby gives it both, the
// tests give it their own). What it promises: the place is read only when the person opens Yakındakiler with the setting
// on and the permission given; and once either is gone, what the server kept is deleted, again and again until it is.
import type { Cell } from '@/lib/near-cell';

/** 'ask': the phone can still show its question; 'denied': only the phone's settings can change it. */
export type PlacePermission = 'granted' | 'ask' | 'denied';
export type PhonePlace = {
  permission: () => Promise<PlacePermission>;
  ask: () => Promise<PlacePermission>;
  /** The middle of the cell the phone is in; null when it can't tell (its location switch is off, no answer). */
  cell: () => Promise<Cell | null>;
};
export type NearbyServer = {
  send: (cell: Cell) => Promise<{ located: boolean }>;
  forget: () => Promise<unknown>;
};
/** Which account's place the server may still have, kept on the phone across restarts. */
export type SentMark = { get: () => Promise<string | null>; set: (id: string | null) => Promise<void> };

/** How the list stands: 'finding' while the phone looks; 'on' by the phone; the rest by the city, and why. */
export type NearbyPlace = 'finding' | 'on' | 'ask' | 'denied' | 'none';

/** Sent again after this long, so someone who moves is found where they are. */
export const RESEND_MS = 30 * 60_000;

export function createNearby(d: { phone: PhonePlace; server: NearbyServer; mark: SentMark; me: () => string | null; now?: () => number }) {
  const now = d.now ?? Date.now;
  let place: NearbyPlace = 'finding';
  let sent: { id: string; at: number } | null = null;
  let run = 0;
  let asking = false;
  const listeners = new Set<() => void>();
  const put = (p: NearbyPlace) => {
    if (p === place) return;
    place = p;
    listeners.forEach((l) => l());
  };

  /** With the permission as `p` says: reads the place and sends it. Resolves true when the list should be read again. */
  async function look(p: PlacePermission, mine: number): Promise<boolean> {
    const id = d.me();
    if (mine !== run || !id) return false;
    if (p !== 'granted') return put(p), false;
    if (sent?.id === id && now() - sent.at < RESEND_MS) return put('on'), false;
    if (place !== 'on') put('finding');
    const cell = await d.phone.cell().catch(() => null);
    if (mine !== run || d.me() !== id) return false;
    if (!cell) return put('none'), false;
    try {
      // Marked first: an answer that is lost still leaves a place to delete.
      await d.mark.set(id);
      const r = await d.server.send(cell);
      if (mine !== run || d.me() !== id) return false;
      if (r.located) sent = { id, at: now() };
      put(r.located ? 'on' : 'none');
      return r.located;
    } catch {
      if (mine === run) put('none');
      return false;
    }
  }

  return {
    place: () => place,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    /** The tab came to the front (or the app did, on it): never asks. */
    async open() {
      // The phone's question is up, or just closed (that brings the app to the front too): its answer decides.
      if (asking) return false;
      const mine = ++run;
      return look(await d.phone.permission().catch(() => 'denied' as const), mine);
    },
    /** "Devam et" / "Konumu aç": the phone's question. */
    async ask() {
      const mine = ++run;
      asking = true;
      const p = await d.phone.ask().catch(() => 'denied' as const);
      asking = false;
      return look(p, mine);
    },
    /** On start, on coming back and when the setting changes: with no right to the place any more, the server's goes. */
    async keep(wanted: boolean) {
      const id = d.me();
      if (!id || (await d.mark.get()) !== id) return;
      if (wanted && (await d.phone.permission().catch(() => 'granted' as const)) === 'granted') return;
      ++run;
      sent = null;
      put('ask');
      await d.server.forget();
      await d.mark.set(null);
    },
    /** Another account on this phone. */
    reset() {
      ++run;
      sent = null;
      put('finding');
    },
  };
}
