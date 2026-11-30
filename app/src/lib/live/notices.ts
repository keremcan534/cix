// Live mode (lib/live): Bildirimler on the server (server/api/notices.mjs; parsing and rows in lib/notices-core). The
// Bildirimler screen reads its pages here and marks rows read; the bell on Ana Sayfa and Anlar shows the server's unread
// count (useNoticeState), read again on signing in, every minute, on coming back to the app, and soon after the live
// line says a notice was kept for me (its event carries notice: true). The types my Bildirim tercihleri mute go with
// every read (setMutedTypes), so the count and the list agree. Without a server address nothing here runs.
import { useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { parseNoticePage, parseUnread, type NoticePage } from '@/lib/notices-core';

export type NoticeState = {
  /** The server's unread count (muted types left out); 0 before the first read. */
  unread: number;
  /** Goes up each time the server has a new notice for me: an open list reads its first page again. */
  news: number;
};

let state: NoticeState = { unread: 0, news: 0 };
const listeners = new Set<() => void>();
function set(next: Partial<NoticeState>) {
  if ((next.unread ?? state.unread) === state.unread && (next.news ?? state.news) === state.news) return;
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const noticeState = () => state;
export function useNoticeState(): NoticeState {
  return useSyncExternalStore(subscribe, noticeState, noticeState);
}

let muted: string[] = [];
/** The types my Bildirim tercihleri mute (lib/notices-core mutedTypes); a change reads the count again. */
export function setMutedTypes(types: string[]) {
  if (types.join(',') === muted.join(',')) return;
  muted = [...types];
  set({ news: state.news + 1 });
  void refreshNoticeCount();
}
const hideQuery = () => (muted.length ? `&hide=${encodeURIComponent(muted.join(','))}` : '');

/** A page of my notices, newest first; `before`: the id of the last one shown. Takes the unread count along. */
export async function noticePage(before?: number, limit = 30): Promise<NoticePage> {
  const page = parseNoticePage(await api.apiRequest<unknown>('GET', `/api/notices?limit=${limit}${before ? `&before=${before}` : ''}${hideQuery()}`));
  set({ unread: page.unread });
  return page;
}

/** Marks these notices read, or all of them; resolves the new count (null when the answer had none). */
export async function markNoticesRead(ids: number[] | 'all'): Promise<number | null> {
  if (ids !== 'all' && !ids.length) return state.unread;
  const n = parseUnread(await api.apiRequest<unknown>('POST', '/api/notices/read', ids === 'all' ? { all: true, hide: muted } : { ids, hide: muted }));
  if (n !== null) set({ unread: n });
  return n;
}

/** Reads the unread count again (best effort: a failed read keeps the last one). */
export const refreshNoticeCount = () => noticePage(undefined, 1).then(
  () => {},
  () => {},
);

let soon: ReturnType<typeof setTimeout> | null = null;
/**
 * The live line said a notice was kept for me. The server tells the line first and writes the row right after, so
 * the count and an open list are read again a moment later (several at once: one read).
 */
export function noticeHeard() {
  if (soon) return;
  soon = setTimeout(() => {
    soon = null;
    set({ news: state.news + 1 });
    void refreshNoticeCount();
  }, 1200);
}

/** Signing out: the next account starts from nothing. */
export function resetNotices() {
  if (soon) clearTimeout(soon);
  soon = null;
  set({ unread: 0, news: state.news + 1 });
}
