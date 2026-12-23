// Kazanç Detayları's reads (GET /api/ledger/diamonds, GET /api/ledger/gifts): a period and a filter at a time, the next page as the
// list is scrolled. What was read stays while the person goes between periods, filters and one gift's page, so going back shows it at
// once; it is read again when the screen comes to the front. Without a server the same answers come from the demo's records.
// Read only: nothing here changes a balance.
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { appendRows, demoGifts, demoPage, refreshRows, toRow, type Filter, type GiftsPage, type Period, type PeriodPage, type Row, type RowsPage } from '@/lib/diamond-ledger';
import { liveMode, message, myServerId, onAccountChange, rememberUser, toLocal } from '@/lib/live';

/** `gift`: one gift's rows. `source`: the rows one line of Gelir kaynakları adds up (its key, with kind 'all'). */
export type RowsQuery = { period: Period; day: string; kind: Filter; gift?: string; source?: string };
/** status 'loading' or 'error' only while there is nothing to show; `refreshing` and `error` tell about a read behind what is shown. */
export type RowsState = { status: 'loading' | 'ready' | 'error'; error: string | null; refreshing: boolean; page: PeriodPage | null; rows: Row[]; next: number | null; more: 'idle' | 'loading' | 'error' };
export type GiftsState = { status: 'loading' | 'ready' | 'error'; error: string | null; refreshing: boolean; page: GiftsPage | null };
export type LatestState = { status: 'loading' | 'ready' | 'error'; rows: Row[] };

const NO_ROWS: RowsState = { status: 'loading', error: null, refreshing: false, page: null, rows: [], next: null, more: 'idle' };
const NO_GIFTS: GiftsState = { status: 'loading', error: null, refreshing: false, page: null };
const NO_LATEST: LatestState = { status: 'loading', rows: [] };
/** Read periods and filters kept; the one read longest ago goes first. */
const KEEP = 24;
const rowsBy = new Map<string, RowsState>();
const giftsBy = new Map<string, GiftsState>();
let latest = NO_LATEST;
/** What a period is made of, whichever filter it was read with (the filter changes the rows, not this): the header doesn't blink. */
export type Frame = Pick<PeriodPage, 'kinds' | 'first' | 'today'>;
const frames = new Map<string, Frame>();
/** The last one read: the filters to show while another period is on its way. */
let lastFrame: Frame | null = null;
const frameKey = (q: { period: Period; day: string }) => `${q.period} ${q.day}`;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** Bumped when the account changes: an answer that was asked for by the one before is dropped. */
let account = 0;
onAccountChange(() => {
  account += 1;
  rowsBy.clear();
  giftsBy.clear();
  latest = NO_LATEST;
  frames.clear();
  lastFrame = null;
  emit();
});

function put<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  map.set(key, value);
  while (map.size > KEEP) map.delete(map.keys().next().value!);
  emit();
}
const query = (o: Record<string, string | number | undefined>) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
    .join('&');
const keyOf = (q: RowsQuery) => query({ period: q.period, date: q.day, kind: q.kind, gift: q.gift, source: q.source });

/** The people of an answer are known to the app from here on, and its rows name them as the rest of the app does. */
function known<T extends RowsPage>(p: T): Row[] {
  p.people.forEach((x) => rememberUser(x));
  return p.rows.map((r) => toRow({ ...r, from: r.from && toLocal(r.from) }));
}

/** Reads the first page of a period; what is on screen stays until the answer is in. */
export async function loadRows(q: RowsQuery): Promise<void> {
  const key = keyOf(q);
  const asked = account;
  const had = rowsBy.get(key) ?? NO_ROWS;
  put(rowsBy, key, { ...had, status: had.page ? 'ready' : 'loading', error: null, refreshing: true });
  try {
    const page = await api.apiRequest<PeriodPage>('GET', `/api/ledger/diamonds?${key}`);
    if (asked !== account || !myServerId()) return;
    const first = known(page);
    if (q.gift === undefined && q.source === undefined) {
      lastFrame = { kinds: page.kinds, first: page.first, today: page.today };
      frames.delete(frameKey(q));
      frames.set(frameKey(q), lastFrame);
      if (frames.size > KEEP) frames.delete(frames.keys().next().value!);
    }
    const now = rowsBy.get(key) ?? NO_ROWS;
    // Pages read before stay under the new top; a list that no longer meets it starts over.
    const kept = refreshRows(now.rows, first) ?? first;
    const next = kept.length > first.length ? now.next : page.next;
    put(rowsBy, key, {
      status: 'ready',
      error: null,
      refreshing: false,
      page: { ...page, senders: page.senders?.map((s) => ({ ...s, id: toLocal(s.id) })) },
      rows: kept,
      next,
      more: next === now.next ? now.more : 'idle',
    });
  } catch (e) {
    if (asked !== account) return;
    const now = rowsBy.get(key) ?? NO_ROWS;
    put(rowsBy, key, { ...now, status: now.page ? 'ready' : 'error', error: message(e), refreshing: false });
  }
}

/** The page after the last row on screen. */
export async function loadMore(q: RowsQuery): Promise<void> {
  const key = keyOf(q);
  const had = rowsBy.get(key);
  if (!had?.next || had.more === 'loading') return;
  const asked = account;
  const from = had.next;
  put(rowsBy, key, { ...had, more: 'loading' });
  try {
    const page = await api.apiRequest<RowsPage>('GET', `/api/ledger/diamonds?${key}&before=${from}`);
    const now = rowsBy.get(key);
    // The list started over meanwhile: this page is not the one after it.
    if (asked !== account || !now || now.next !== from) return;
    put(rowsBy, key, { ...now, rows: appendRows(now.rows, known(page)), next: page.next, more: 'idle' });
  } catch {
    const now = rowsBy.get(key);
    if (asked === account && now && now.next === from) put(rowsBy, key, { ...now, more: 'error' });
  }
}

const giftsKey = (q: { period: Period; day: string; kind: Filter }) => query({ period: q.period, date: q.day, kind: q.kind });
export async function loadGifts(q: { period: Period; day: string; kind: Filter }): Promise<void> {
  const key = giftsKey(q);
  const asked = account;
  const had = giftsBy.get(key) ?? NO_GIFTS;
  put(giftsBy, key, { ...had, status: had.page ? 'ready' : 'loading', error: null, refreshing: true });
  try {
    const page = await api.apiRequest<GiftsPage>('GET', `/api/ledger/gifts?${key}`);
    if (asked !== account || !myServerId()) return;
    page.people.forEach((x) => rememberUser(x));
    const gifts = page.gifts.map((g) => ({ ...g, senders: g.senders.map((s) => ({ ...s, id: toLocal(s.id) })) }));
    put(giftsBy, key, { status: 'ready', error: null, refreshing: false, page: { ...page, gifts } });
  } catch (e) {
    if (asked !== account) return;
    const now = giftsBy.get(key) ?? NO_GIFTS;
    put(giftsBy, key, { ...now, status: now.page ? 'ready' : 'error', error: message(e), refreshing: false });
  }
}

/** Gelir's few newest earnings. */
export const LATEST = 12;
export async function loadLatest(): Promise<void> {
  const asked = account;
  if (latest.status === 'error') {
    latest = NO_LATEST;
    emit();
  }
  try {
    const page = await api.apiRequest<RowsPage>('GET', `/api/ledger/diamonds?kind=in&limit=${LATEST}`);
    if (asked !== account || !myServerId()) return;
    latest = { status: 'ready', rows: known(page) };
  } catch {
    if (asked !== account) return;
    latest = { status: latest.status === 'ready' ? 'ready' : 'error', rows: latest.rows };
  }
  emit();
}

/**
 * Whose records are read. A screen opened as the app starts asks before the account is known, and that answer is dropped (above): with
 * this among an effect's dependencies it is asked again once the account is known.
 */
const useAccount = () => useSyncExternalStore(onAccountChange, myServerId, myServerId);

/** A period's rows. `demo`: the phone's own records, shown when there is no server. */
export function useDiamondRows(q: RowsQuery, demo: Row[], today: string) {
  const live = liveMode();
  const focused = useIsFocused();
  const { period, day, kind, gift, source } = q;
  const me = useAccount();
  const key = keyOf(q);
  const state = () => rowsBy.get(key) ?? NO_ROWS;
  const s = useSyncExternalStore(subscribe, state, state);
  const frameNow = (): Frame | null => frames.get(frameKey(q)) ?? null;
  const frame = useSyncExternalStore(subscribe, frameNow, frameNow);
  const last = useSyncExternalStore(subscribe, () => lastFrame, () => lastFrame);
  useEffect(() => {
    if (live && focused) void loadRows({ period, day, kind, gift, source });
  }, [live, focused, me, period, day, kind, gift, source]);
  const reload = useCallback(() => (live ? loadRows({ period, day, kind, gift, source }) : Promise.resolve()), [live, period, day, kind, gift, source]);
  const more = useCallback(() => void (live && loadMore({ period, day, kind, gift, source })), [live, period, day, kind, gift, source]);
  if (live) return { ...s, frame: frame ?? s.page, last, reload, loadMore: more };
  const page = demoPage(demo, q, today);
  return { ...NO_ROWS, status: 'ready' as const, page, rows: page.rows.map(toRow), frame: page as Frame, last: page as Frame, reload, loadMore: more };
}

/** A period's gifts, one line per gift; idle while `active` is false. */
export function useDiamondGifts(q: { period: Period; day: string; kind: Filter }, active: boolean, demo: Row[], today: string) {
  const live = liveMode();
  const focused = useIsFocused();
  const { period, day, kind } = q;
  const me = useAccount();
  const key = giftsKey(q);
  const state = () => giftsBy.get(key) ?? NO_GIFTS;
  const s = useSyncExternalStore(subscribe, state, state);
  useEffect(() => {
    if (live && focused && active) void loadGifts({ period, day, kind });
  }, [live, focused, me, active, period, day, kind]);
  const reload = useCallback(() => (live ? loadGifts({ period, day, kind }) : Promise.resolve()), [live, period, day, kind]);
  if (live) return { ...s, reload };
  return { ...NO_GIFTS, status: 'ready' as const, page: demoGifts(demo, q, today), reload };
}

/** Gelir's newest earnings, read when the screen comes to the front. Idle outside live mode. */
export function useLatestDiamonds() {
  const s = useSyncExternalStore(subscribe, () => latest, () => latest);
  const focused = useIsFocused();
  const me = useAccount();
  useEffect(() => {
    if (liveMode() && focused) void loadLatest();
  }, [focused, me]);
  return { ...s, reload: () => void loadLatest() };
}
