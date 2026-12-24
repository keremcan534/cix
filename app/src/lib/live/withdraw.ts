// Para çekme in live mode: requests go to the server (server/api withdraw.mjs), which holds the diamonds at
// once and gives them back on a cancel or a rejection. The balance after each step is the server's answer; the
// history is the server's list. Without a server address the store's demo withdrawals are used instead.
import { useIsFocused } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { applyServerUser, expectReturn, liveMode, myServerId, onAccountChange, once } from '@/lib/live';
import { loadPayoneer, notePayoneer, payoneerReadStarts } from '@/lib/live/payoneer';
import { everyWhileActive } from '@/lib/live/while-active';
import { parsePayoneerField, type PayoneerState } from '@/lib/payoneer-rules';
import { parseCashOut, type CashOut, type WithdrawMethod, type WithdrawStatus } from '@/lib/withdraw-rules';

export type ServerWithdrawal = {
  id: number;
  diamonds: number;
  usd: number;
  method: WithdrawMethod;
  holder: string;
  account: string;
  status: WithdrawStatus;
  statusLabel: string;
  /** Pending, and staff have started paying it: it can no longer be cancelled (an older server doesn't say). */
  processing?: boolean;
  /** Pending, and staff are looking at it. */
  underReview?: boolean;
  note: string;
  createdAt: string;
  decidedAt: string | null;
};
type Rules = { minDiamonds: number; maxDiamonds: number; weeklyDiamonds: number; weekUsed: number };
type ListAnswer = { withdrawals: ServerWithdrawal[]; withdrawable: number; locked: number; rules: Rules; cashOut?: unknown; payoneer?: unknown };
/** `payoneer`: whether Payoneer is offered and my link (lib/payoneer-rules); null from an older server, which sends none. */
export type WithdrawState = { list: ServerWithdrawal[]; withdrawable: number; locked: number; rules: Rules | null; loaded: boolean; cashOut: CashOut | null; payoneer: PayoneerState | null };

const EMPTY: WithdrawState = { list: [], withdrawable: 0, locked: 0, rules: null, loaded: false, cashOut: null, payoneer: null };
let state = EMPTY;
const listeners = new Set<() => void>();
const set = (patch: Partial<WithdrawState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** One request in the list, replacing the old copy. */
const put = (w: ServerWithdrawal) => set({ list: [w, ...state.list.filter((x) => x.id !== w.id)].sort((a, b) => b.id - a.id) });

/**
 * Reads my requests and what can be withdrawn now. A request that was pending and is now rejected gave its
 * diamonds back: the wallet is told, so the next balance shows them as returned, not as a gift.
 */
export async function loadWithdrawals() {
  const owner = myServerId();
  const at = payoneerReadStarts();
  const r = await api.apiRequest<ListAnswer>('GET', '/api/wallet/withdrawals');
  // Signed in as someone else meanwhile: this list was theirs.
  if (owner !== myServerId()) return r;
  const wasPending = new Set(state.list.filter((w) => w.status === 'pending').map((w) => w.id));
  const back = r.withdrawals.filter((w) => w.status === 'rejected' && wasPending.has(w.id)).reduce((s, w) => s + w.diamonds, 0);
  if (back) expectReturn(back);
  const payoneer = parsePayoneerField(r.payoneer);
  const next: WithdrawState = { list: r.withdrawals, withdrawable: r.withdrawable, locked: r.locked, rules: r.rules, loaded: true, cashOut: parseCashOut(r.cashOut), payoneer };
  // Para çek's Payoneer choice reads lib/live/payoneer: the same state, newer than its last read.
  if (payoneer) notePayoneer(at, payoneer);
  // The same answer again (every 30 s while a screen shows it): the screens aren't woken for it.
  if (!(state.loaded && snapshot(state) === snapshot(next))) set(next);
  return r;
}
const snapshot = (w: WithdrawState) => JSON.stringify([w.list, w.withdrawable, w.locked, w.rules, w.cashOut, w.payoneer]);

let checked = false;
// Another account on this phone (or none) starts from nothing: never the last one's balance, requests or bank details.
onAccountChange(() => {
  checked = false;
  set(EMPTY);
});
/**
 * For the live sync, before it reads the balance: my requests once after the start, then only while one is
 * pending (the owner's decision is the only change the server makes on its own).
 */
export async function settleWithdrawals() {
  if (checked && !state.list.some((w) => w.status === 'pending')) return;
  await loadWithdrawals();
  // Only once it was read: a failed first read left a pending request unknown, and its rejection looked like a gift.
  checked = true;
}

/**
 * My requests, re-read when a screen that shows them comes to the front and every 30 seconds while it is there and
 * the app is on screen (lib/live/while-active).
 */
export function useServerWithdrawals(): WithdrawState {
  const s = useSyncExternalStore(subscribe, () => state, () => state);
  const focused = useIsFocused();
  useEffect(() => {
    if (!liveMode() || !focused) return;
    const tick = () => void loadWithdrawals().catch(() => {});
    tick();
    return everyWhileActive(tick, 30_000);
  }, [focused]);
  return s;
}

export type WithdrawRequest = { diamonds: number; method: WithdrawMethod; holder: string; account: string };

/**
 * A new request. The diamonds leave the balance now (the server's answer reaches the wallet). Payoneer: no holder or
 * account is typed (the server takes them from my link); refused because the link isn't usable (any more), the
 * Payoneer state is read again so the screen shows why.
 */
export async function liveWithdraw(w: WithdrawRequest) {
  const payoneer = w.method === 'payoneer';
  const details = payoneer ? {} : { holder: w.holder.trim(), account: w.account.trim() };
  const body = { diamonds: w.diamonds, method: w.method, details };
  const r = await once(`withdraw:${w.diamonds}:${w.method}:${payoneer ? '' : w.account.trim()}`, (ref) =>
    api.apiRequest<{ user: api.ServerUser; replay: boolean; withdrawal: ServerWithdrawal }>('POST', '/api/wallet/withdraw', { ...body, ref }),
  ).catch((e: unknown) => {
    if (payoneer && e instanceof api.ApiError && (e.data.code === 'payoneer_not_ready' || e.data.code === 'payoneer_off')) void loadPayoneer().catch(() => {});
    throw e;
  });
  applyServerUser(r, 'Para çekme talebi');
  put(r.withdrawal);
  void loadWithdrawals().catch(() => {});
  return r.withdrawal;
}

export type JetonBank = { id: string; name: string; avatarUrl: string | null };
export type DiamondSale = { id: number; coins: number; diamonds: number | null; valueTl: number | null; to: { id: string; name: string | null }; createdAt: string };

/** The active Coins Bank accounts (server jeton.mjs GET /api/jeton/banks). */
export const loadBanks = () => api.apiRequest<{ banks: JetonBank[] }>('GET', '/api/jeton/banks').then((r) => r.banks);

/**
 * Para çek → Coins Bank: the diamonds go to the chosen Coins Bank at once (server POST sell-diamonds); it
 * pays their value in TL outside the app and gets coins for them. Only unlocked diamonds can go.
 */
export async function sellToBank(bank: string, diamonds: number) {
  const r = await once(`sell:${bank}:${diamonds}`, (ref) =>
    api.apiRequest<{ user: api.ServerUser; replay: boolean; transfer: DiamondSale }>('POST', '/api/jeton/sell-diamonds', { bank, diamonds, ref }),
  );
  applyServerUser(r, "Coins Bank'a aktarıldı");
  void loadWithdrawals().catch(() => {});
  return r.transfer;
}

/** Cancels a pending request; its diamonds come back. */
export async function cancelWithdraw(id: number) {
  const r = await api.apiRequest<{ user: api.ServerUser; withdrawal: ServerWithdrawal }>('POST', '/api/wallet/withdrawals/cancel', { id });
  applyServerUser(r, 'Para çekme iptali');
  put(r.withdrawal);
  void loadWithdrawals().catch(() => {});
  return r.withdrawal;
}
