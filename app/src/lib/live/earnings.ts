// Gelir and the wallet history in live mode, read straight from the server:
//   GET /api/wallet/earnings → the withdrawable and locked totals (summed by the server over every lock, not only
//                              the 100 it lists) and the locks that open soonest, with their channel and length;
//   GET /api/ledger          → the account's latest wallet rows, with the server's refs and the sender of a gift.
// The screens show these numbers as they are; nothing here changes a balance. Without a server address the hooks
// stay idle and the screens keep the store's demo data.
import { useIsFocused } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { serverUserKnown } from '@/data/mock';
import { giftById } from '@/lib/live/catalog-live';
import { fromServerLock, type DiamondLock } from '@/lib/diamond-locks';
import { parseEarnVerify, type EarnVerify } from '@/lib/earn-verify';
import { toLedgerEntry, type LedgerEntry, type RawLedgerRow } from '@/lib/ledger-view';
import { liveMode, loadProfile, message, myServerId, onAccountChange, onEarningsRead, rememberUser, toLocal } from '@/lib/live';
import { everyWhileActive } from '@/lib/live/while-active';

type Load = 'idle' | 'loading' | 'ready' | 'error';
export type LiveEarnings = {
  status: Load;
  error: string | null;
  diamonds: number;
  withdrawable: number;
  locked: number;
  /** Soonest first; at most the server's page (100). The totals above count every lock. */
  locks: DiamondLock[];
  /** My earnings wait (or will wait) for my gender check; null: nothing to say. */
  verify: EarnVerify | null;
};
export type LiveLedger = { status: Load; error: string | null; rows: LedgerEntry[] };

const NO_EARNINGS: LiveEarnings = { status: 'idle', error: null, diamonds: 0, withdrawable: 0, locked: 0, locks: [], verify: null };
const NO_LEDGER: LiveLedger = { status: 'idle', error: null, rows: [] };
let earnings = NO_EARNINGS;
let ledger = NO_LEDGER;
/** Bumped when a sender's name arrives, so rows that showed "Üye" re-render with it. */
let names = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
// Another account on this phone (or none) starts from nothing: never the last one's balance, locks or wallet rows,
// not even while its own read is under way or after it failed.
onAccountChange(() => {
  earnings = NO_EARNINGS;
  ledger = NO_LEDGER;
  names += 1;
  emit();
});

const giftOf = (id: string) => giftById(id);

const numbersOf = (e: LiveEarnings) => JSON.stringify([e.diamonds, e.withdrawable, e.locked, e.locks, e.verify]);
/** The server's answer for the account signed in now; the screens are woken only when something in it changed. */
function take(r: api.ServerEarnings) {
  r.locks.forEach((l) => l.from && rememberUser(l.from));
  const next: LiveEarnings = {
    status: 'ready',
    error: null,
    diamonds: r.diamonds,
    withdrawable: r.withdrawable,
    locked: r.locked,
    // Sender ids as the rest of the app names people (toLocal), so the lock row opens the right profile.
    locks: r.locks
      .map((l) => fromServerLock(l, giftOf))
      .map((x) => (x.fromId ? { ...x, fromId: toLocal(x.fromId) } : x))
      .sort((a, b) => a.unlockAt - b.unlockAt),
    verify: parseEarnVerify(r.verify),
  };
  if (earnings.status === 'ready' && earnings.error === null && numbersOf(earnings) === numbersOf(next)) return;
  earnings = next;
  emit();
}
// lib/live's own reads (a diamond moved, LiveSync, Çevir): Gelir shows them without reading again.
onEarningsRead(take);

/** The server's totals and locks. A failed read keeps the last good numbers and says why. */
export async function loadEarnings(): Promise<LiveEarnings> {
  const owner = myServerId();
  // Numbers already shown stay as they are while they are read again: nothing to draw for that.
  const status = earnings.status === 'ready' ? 'ready' : 'loading';
  if (status !== earnings.status || earnings.error !== null) {
    earnings = { ...earnings, status, error: null };
    emit();
  }
  try {
    const r = await api.earnings();
    // Asked before the sign-in of a cold start was done: read again as mine.
    if (owner === null && myServerId()) return loadEarnings();
    // Signed in as someone else meanwhile: this answer was theirs.
    if (owner !== myServerId()) return earnings;
    take(r);
  } catch (e) {
    if (owner !== null && owner !== myServerId()) return earnings;
    earnings = { ...earnings, status: earnings.status === 'ready' ? 'ready' : 'error', error: message(e) };
    emit();
  }
  return earnings;
}

/** Senders the phone hasn't met yet: their names, a few at a time (the ledger only carries their id). */
async function learnNames(rows: LedgerEntry[]) {
  const me = myServerId();
  const unknown = [...new Set(rows.map((r) => r.counterparty).filter((id): id is string => !!id && id !== me && !serverUserKnown(id)))].slice(0, 10);
  if (!unknown.length) return;
  await Promise.all(unknown.map((id) => loadProfile(id).catch(() => null)));
  names += 1;
  emit();
}

/** The latest wallet rows (the server sends the newest 50). */
export async function loadLedger(): Promise<LiveLedger> {
  const owner = myServerId();
  ledger = { ...ledger, status: ledger.status === 'ready' ? 'ready' : 'loading', error: null };
  emit();
  try {
    const r = await api.apiRequest<{ rows: RawLedgerRow[] }>('GET', '/api/ledger');
    // Asked before the sign-in of a cold start was done: read again as mine (nothing else reads this list on its own).
    if (owner === null && myServerId()) return loadLedger();
    if (owner !== myServerId()) return ledger;
    ledger = { status: 'ready', error: null, rows: r.rows.map(toLedgerEntry) };
    void learnNames(ledger.rows);
  } catch (e) {
    if (owner !== null && owner !== myServerId()) return ledger;
    ledger = { ...ledger, status: ledger.status === 'ready' ? 'ready' : 'error', error: message(e) };
  }
  emit();
  return ledger;
}

/** How many rows GET /api/ledger sends at most. */
export const LEDGER_PAGE = 50;

/**
 * Gelir's numbers from the server, read when the screen comes to the front and every 30 seconds while it is there and
 * the app is on screen (lib/live/while-active): not behind another screen, nor in the background while a room keeps
 * the app running. A diamond that moves is read by lib/live (refreshEarnings), whose answer comes here as well. Idle
 * outside live mode.
 */
export function useLiveEarnings(): LiveEarnings & { reload: () => void } {
  const s = useSyncExternalStore(subscribe, () => earnings, () => earnings);
  const focused = useIsFocused();
  useEffect(() => {
    if (!liveMode() || !focused) return;
    void loadEarnings();
    return everyWhileActive(() => void loadEarnings(), 30_000);
  }, [focused]);
  return { ...s, reload: () => void loadEarnings() };
}

/** The server's wallet rows, read when the screen opens (and with `reload`). Idle outside live mode. */
export function useLiveLedger(active = true): LiveLedger & { names: number; reload: () => void } {
  const s = useSyncExternalStore(subscribe, () => ledger, () => ledger);
  const n = useSyncExternalStore(subscribe, () => names, () => names);
  useEffect(() => {
    if (!liveMode() || !active) return;
    void loadLedger();
  }, [active]);
  return { ...s, names: n, reload: () => void loadLedger() };
}
