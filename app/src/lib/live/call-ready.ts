// "Jetonun hazır" (owners, 31 Dec 2026): a streamer called me, I answered and the call was cut because I had no coins
// (or ran out of them). Once I can pay a minute I may tell her "Şimdi müsaitim, arayabilirsin", free, once for that call
// (server/api/one-on-one.mjs readyOf); she calls again herself. The cut call is kept on this phone for a day, so the
// offer still comes when the app was closed meanwhile or the purchase was credited late. Whether it may be sent is
// always the server's answer.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import * as api from '@/lib/api';
import { myServerId, onAccountChange, toLocal } from '@/lib/live';
import type { CallView } from '@/lib/live/one-on-one';

const KEY = 'similarclub:call-cut';
/** As the server's READY_HOURS. */
const KEEP_MS = 24 * 3600_000;

/** `me`: whose call it was (another account on this phone never sees it); `peer`: her id on this phone. */
export type CutCall = { me: string; id: number; peer: string; name: string; avatarUrl: string | null; mode: 'voice' | 'video'; at: number };

/** Read back defensively: null for anything that isn't a cut call of `me` from the last day. */
export function readCut(v: unknown, me: string | null, now: number): CutCall | null {
  const c = v as Partial<CutCall> | null;
  if (!c || typeof c !== 'object' || !me || c.me !== me) return null;
  if (!Number.isSafeInteger(c.id) || typeof c.peer !== 'string' || typeof c.name !== 'string' || typeof c.at !== 'number') return null;
  if (c.mode !== 'voice' && c.mode !== 'video') return null;
  if (now - c.at > KEEP_MS || c.at - now > KEEP_MS) return null;
  return { me, id: c.id as number, peer: c.peer, name: c.name, avatarUrl: typeof c.avatarUrl === 'string' ? c.avatarUrl : null, mode: c.mode, at: c.at };
}
/** A call she made to me that ended for my coins: the only kind the notice is for. */
export const isCut = (c: Pick<CallView, 'kind' | 'incoming' | 'iPay' | 'endReason' | 'status'>) => c.kind === 'call' && c.incoming && c.iPay && c.status === 'ended' && c.endReason === 'coins';

let cut: CutCall | null = null;
/** The account `cut` was read for; undefined before the first read. */
let readFor: string | null | undefined;
/** Calls done with on this phone: told, closed, or refused for good. */
const done = new Set<number>();
/** My balance when the server last said "not enough yet": the same balance isn't asked about again. */
let shortAt: { id: number; coins: number } | null = null;
const listeners = new Set<() => void>();
const set = (c: CutCall | null) => {
  cut = c;
  listeners.forEach((l) => l());
};
async function load() {
  const me = myServerId();
  if (readFor === me) return;
  readFor = me;
  const v = await AsyncStorage.getItem(KEY).catch(() => null);
  if (readFor !== me || cut?.me === me) return;
  let kept: unknown = null;
  try {
    kept = v ? JSON.parse(v) : null;
  } catch {
    // Unreadable: as if none.
  }
  const c = readCut(kept, me, Date.now());
  set(c && !done.has(c.id) ? c : null);
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  const off = onAccountChange(() => void load());
  void load();
  return () => {
    listeners.delete(l);
    off();
  };
};
const mine = () => (cut && cut.me === myServerId() ? cut : null);
export const useCut = () => useSyncExternalStore(subscribe, mine, mine);
export const currentCut = mine;

/** The open call's store saw this call end (lib/live/one-on-one put): kept when it is such a cut. The newest one wins. */
export function noteCut(c: CallView) {
  const me = myServerId();
  if (!me || !isCut(c) || done.has(c.id) || (mine()?.id ?? 0) >= c.id) return;
  readFor = me;
  const next: CutCall = { me, id: c.id, peer: toLocal(c.other.id), name: c.other.name, avatarUrl: c.other.avatarUrl, mode: c.mode, at: Date.now() };
  set(next);
  void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}
/** Done with it: told, closed without telling, or no longer possible. */
export function dropCut(id: number) {
  done.add(id);
  if (cut?.id !== id) return;
  set(null);
  void AsyncStorage.removeItem(KEY).catch(() => {});
}

/** Whether to offer it now, with `coins` on my account. No connection or an older server: not now, and it is kept. */
export async function mayTell(c: CutCall, coins: number): Promise<boolean> {
  if (shortAt?.id === c.id && shortAt.coins === coins) return false;
  try {
    const { state } = await api.apiRequest<{ state?: unknown }>('GET', `/api/calls/ready?call=${c.id}`);
    if (state === 'ready') return true;
    if (state === 'short') shortAt = { id: c.id, coins };
    if (state === 'over' || state === 'sent') dropCut(c.id);
  } catch {
    // Asked again with the next look.
  }
  return false;
}

/** What came of "Haber ver": told, `over` (no longer possible), or a sentence to show; the button stays. */
export type Told = { kind: 'sent' } | { kind: 'over'; text: string } | { kind: 'failed'; text: string };
export async function tellReady(id: number): Promise<Told> {
  try {
    await api.apiRequest('POST', '/api/calls/ready', { id });
    dropCut(id);
    return { kind: 'sent' };
  } catch (e) {
    if (e instanceof api.ApiError && e.status > 0) {
      if (e.data.code === 'ready_over' || e.status === 404) {
        dropCut(id);
        return { kind: 'over', text: e.message };
      }
      return { kind: 'failed', text: e.message };
    }
    return { kind: 'failed', text: 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.' };
  }
}

/**
 * Calls `open` once I may tell her: looked at when the screen is `free` for it, when my coins change and when the app
 * comes back to the front (a purchase in a browser, a sale by a Coins Bank).
 */
export function useReadyOffer(free: boolean, coins: number, open: () => void) {
  const c = useCut();
  const id = c?.id ?? null;
  useEffect(() => {
    if (!free || id === null) return;
    let alive = true;
    let busy = false;
    const look = async () => {
      const now = mine();
      if (busy || !now) return;
      busy = true;
      if ((await mayTell(now, coins)) && alive) open();
      busy = false;
    };
    void look();
    const sub = AppState.addEventListener('change', (s) => void (s === 'active' && look()));
    return () => {
      alive = false;
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [free, id, coins]);
}
