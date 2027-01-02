// Gift and entry videos, downloaded from the server and kept on the phone (server/api/fx.mjs; the list comes with
// the live catalog, lib/live/catalog-live `fx`). They used to be built into the app, which made every APK and every
// over-the-air update bigger with each new gift. Each clip is fetched once into the app's own folder (documents/fx,
// so the system doesn't throw it away under storage pressure the way it empties the cache) and again only when its
// version changes; a clip nothing lists any more is deleted.
//
// Fetching ahead: one clip at a time in the background after the catalog is read, in the list's order (what people see
// most first, server/api/fx-order.mjs), unless Düşük veri modu is on; then (and always for a Dans Pisti level's dancers,
// and past FX_BUDGET) a clip is fetched the first time it's needed. A clip someone needs now has its own lane beside
// the background's: it doesn't wait for the clips in line before it. When the network fails the background line waits
// and goes on from the same clip (fxRetryMs, or at once when the app comes back to the screen, resumeFx).
// A clip that isn't on the phone yet plays the code-drawn effect instead (components/fx/video-fx), so a gift is never
// held up by a download.
import * as FileSystem from 'expo-file-system/legacy';
import { useSyncExternalStore } from 'react';

import { fxFileName, fxRetryMs, planFxSync, type FxKind, type FxVideo } from '@/lib/fx-videos-core';

const BASE = process.env.EXPO_PUBLIC_API_URL ?? '';
const DIR = FileSystem.documentDirectory ? `${FileSystem.documentDirectory}fx/` : null;
/** After a clip came broken (another size, an error from the server) it is not tried again for this long. */
const RETRY_MS = 10 * 60_000;
/** A clip needed now, after its download was cut off. */
const RETRY_NOW_MS = 30_000;
/** One clip the network failed on this many times in a row steps aside for the next ones. */
const TRIES = 3;
/** Fetching ahead stops while the phone has less free room than this. */
const FREE_BYTES = 500 * 1024 * 1024;

// The iPhone's default is its system's background downloader: on some phones it dropped every clip the moment the
// answer began (19 Dec 2026, the server's log), so no gift or entry video ever arrived. The app fetches them itself.
const DOWNLOAD = { sessionType: FileSystem.FileSystemSessionType.FOREGROUND };

/** `back`: plays over the room's background, under its mics and chat; `seat`: over its receivers (lib/fx-videos-core FxVideo);
 *  `open`: the clip that plays over the whole screen before it, when it is on the phone too. */
export type FxMedia = { uri: string; ms: number; back?: true; seat?: { hit?: number }; open?: FxMedia };
export type FxState = { list: FxVideo[]; ready: ReadonlySet<string>; loading: ReadonlySet<string> };

let state: FxState = { list: [], ready: new Set(), loading: new Set() };
/** The list by kind and id: a room asks for a clip as it draws. */
let byKey = new Map<string, FxVideo>();
const listed = (kind: FxKind, id: string) => byKey.get(`${kind}:${id}`);
let prefetch = false;
let scanned = false;
const listeners = new Set<() => void>();
const set = (next: Partial<FxState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** The list, the clips on the phone and the ones downloading now, for a screen (Ayarlar › Hediye ve giriş efektleri). */
export const useFxState = () => useSyncExternalStore(subscribe, () => state, () => state);

/** File name → until when it isn't tried again. */
const failed = new Map<string, number>();
/** Of those, the ones whose download was cut off: tried again by themselves. A broken one waits for the next catalog. */
const cutOff = new Set<string>();
const barred = (name: string) => Date.now() < (failed.get(name) ?? 0);
type Lane = { queue: FxVideo[]; running: boolean };
/** `now`: needed by a gift, an entry or the admins' preview; `later`: fetched ahead. */
const lanes: Record<'now' | 'later', Lane> = { now: { queue: [], running: false }, later: { queue: [], running: false } };
/** The files being written, whichever lane. */
const active = new Set<string>();

const without = (names: Iterable<string>) => {
  const left = new Set(state.loading);
  for (const n of names) left.delete(n);
  return left;
};

/** Puts a clip someone needs now at the head of its own lane, out of the background's line if it waits there. */
function wantNow(v: FxVideo) {
  const name = fxFileName(v);
  if (!DIR || !BASE || !name || state.ready.has(name) || active.has(name) || barred(name)) return;
  const at = lanes.now.queue.findIndex((x) => fxFileName(x) === name);
  if (at === 0) return;
  if (at > 0) lanes.now.queue.splice(at, 1);
  lanes.later.queue = lanes.later.queue.filter((x) => fxFileName(x) !== name);
  lanes.now.queue.unshift(v);
  if (!state.loading.has(name)) set({ loading: new Set(state.loading).add(name) });
  void pump('now');
}

/** The background's line, afresh: what the folder still misses, in the list's order. */
function lineUp(list: FxVideo[]) {
  const old = lanes.later.queue.map(fxFileName);
  lanes.later.queue = list.filter((v) => !barred(fxFileName(v)));
  const loading = without(old);
  for (const v of lanes.later.queue) loading.add(fxFileName(v));
  if (old.length || lanes.later.queue.length) set({ loading });
  if (list.some((v) => cutOff.has(fxFileName(v)) && barred(fxFileName(v)))) lookAgain(RETRY_MS);
  void pump('later');
}

let againTimer: ReturnType<typeof setTimeout> | null = null;
/** Looks at the folder and the list once more after a while (one such look at a time). */
function lookAgain(ms: number) {
  if (againTimer) return;
  againTimer = setTimeout(() => {
    againTimer = null;
    if (prefetch) void sync();
  }, ms);
  (againTimer as { unref?: () => void }).unref?.();
}

let pauseTimer: ReturnType<typeof setTimeout> | null = null;
let paused = false;
let netFails = 0;
const tries = new Map<string, number>();
/** The background's line stands still for a while: the network failed, or the phone is full. */
function pause(ms: number) {
  paused = true;
  if (pauseTimer) clearTimeout(pauseTimer);
  pauseTimer = setTimeout(goOn, ms);
  (pauseTimer as { unref?: () => void }).unref?.();
}
function goOn() {
  if (pauseTimer) clearTimeout(pauseTimer);
  pauseTimer = null;
  paused = false;
  void pump('later');
}
/** The app is on the screen again (components/fx/video-fx): the line goes on without waiting its time out. */
export function resumeFx() {
  if (paused) goOn();
}

/** ok: on the phone; broken: the server answered with something else; cut: the download itself failed (network, disk). */
async function download(v: FxVideo): Promise<'ok' | 'broken' | 'cut'> {
  const name = fxFileName(v);
  const part = `${DIR}${name}.part`;
  let end: 'ok' | 'broken' | 'cut' = 'broken';
  try {
    await FileSystem.makeDirectoryAsync(DIR!, { intermediates: true }).catch(() => {});
    const r = await FileSystem.downloadAsync(`${BASE}${v.url}`, part, DOWNLOAD);
    const info = r.status === 200 ? await FileSystem.getInfoAsync(part) : null;
    // A cut-off download is never played: only a whole file of the listed size becomes the clip.
    if (info?.exists && info.size === v.bytes) {
      await FileSystem.moveAsync({ from: part, to: `${DIR}${name}` });
      end = 'ok';
    }
  } catch {
    end = 'cut';
  }
  if (end !== 'ok') await FileSystem.deleteAsync(part, { idempotent: true }).catch(() => {});
  return end;
}

async function pump(which: 'now' | 'later') {
  const lane = lanes[which];
  if (lane.running || !DIR) return;
  lane.running = true;
  try {
    while (lane.queue.length && !(which === 'later' && paused)) {
      if (which === 'later') {
        const free = await FileSystem.getFreeDiskStorageAsync().catch(() => Infinity);
        if (free < FREE_BYTES) {
          pause(RETRY_MS);
          break;
        }
      }
      // Taken only now: while the room on the phone was looked up the clip may have gone to the other lane.
      const v = lane.queue.shift();
      if (!v) break;
      const name = fxFileName(v);
      active.add(name);
      const end = await download(v);
      active.delete(name);
      if (end === 'ok') {
        netFails = 0;
        tries.delete(name);
        cutOff.delete(name);
        set({ loading: without([name]), ready: new Set(state.ready).add(name) });
        continue;
      }
      const cuts = (tries.get(name) ?? 0) + 1;
      if (end === 'cut') tries.set(name, cuts);
      if (which === 'later' && end === 'cut') {
        // Offline: the same clip goes on when the line does. It used to be marked failed and the next one tried at once,
        // so a minute without network went through the whole line and nothing more came until the app was restarted.
        pause(fxRetryMs(++netFails));
        if (cuts < TRIES) {
          lane.queue.unshift(v);
          continue;
        }
      }
      tries.delete(name);
      failed.set(name, Date.now() + (which === 'now' && end === 'cut' ? RETRY_NOW_MS : RETRY_MS));
      set({ loading: without([name]) });
      if (end === 'cut') {
        cutOff.add(name);
        lookAgain(RETRY_MS);
      } else cutOff.delete(name);
    }
  } finally {
    lane.running = false;
  }
}

let syncing: Promise<void> | null = null;
let again = false;
/** Matches the folder to the list: deletes what's no longer listed, fetches what's missing (when it may fetch ahead). */
function sync(): Promise<void> {
  if (syncing) {
    again = true;
    return syncing;
  }
  syncing = (async () => {
    do {
      again = false;
      if (!DIR) return;
      await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => {});
      const have = await FileSystem.readDirectoryAsync(DIR).catch(() => [] as string[]);
      // Left alone: what is being written and what someone waits for; the background's line is made afresh.
      const busy = new Set([...active, ...lanes.now.queue.map(fxFileName)]);
      const { fetch, drop } = planFxSync(state.list, have, prefetch, busy);
      const dropped = new Set(drop);
      scanned = true;
      set({ ready: new Set(have.filter((n) => !dropped.has(n) && !n.endsWith('.part'))) });
      await Promise.all(drop.map((n) => FileSystem.deleteAsync(`${DIR}${n}`, { idempotent: true }).catch(() => {})));
      lineUp(fetch);
    } while (again);
  })().finally(() => (syncing = null));
  return syncing;
}

/**
 * The clips the server lists now and whether they may be fetched ahead; called by components/fx/video-fx
 * FxVideoSync whenever either changes. Null (no catalog read yet, or an older server) leaves the folder as it is:
 * only a list the server sent may delete a clip.
 */
export function setFxVideos(list: FxVideo[] | null, opts: { prefetch: boolean }) {
  if (!DIR || !BASE) return;
  prefetch = opts.prefetch;
  if (!list) return;
  set({ list });
  byKey = new Map(list.map((v) => [`${v.kind}:${v.id}`, v]));
  void sync();
}

/**
 * The clip a gift or entry effect plays, when it is on the phone: a file address and its length. Null otherwise;
 * a listed clip that isn't here yet starts downloading, so the next one plays it.
 */
export function fxMedia(kind: FxKind, id: string): FxMedia | null {
  const v = listed(kind, id);
  if (!v || !DIR) return null;
  const open = v.opens ? fxMedia('open', id) : null;
  const name = fxFileName(v);
  if (state.ready.has(name)) return { uri: `${DIR}${name}`, ms: v.ms, ...(v.back ? { back: true as const } : {}), ...(v.seat ? { seat: v.seat } : {}), ...(open ? { open } : {}) };
  // Before the first look into the folder the clip may well be there: the look comes first, then the download.
  // Called while a room draws, so the line (and the screens that watch it) changes after that.
  if (scanned) setTimeout(() => wantNow(v), 0);
  return null;
}

/**
 * A gift someone picked in the gift box: its clip comes now, before they send it. Nothing in Düşük veri modu, where a
 * clip comes only when one is played.
 */
export function warmFx(kind: FxKind, id: string) {
  const v = listed(kind, id);
  if (v && prefetch && scanned) wantNow(v);
  if (v?.opens) warmFx('open', id);
}

/**
 * A clip already on the phone, or null; unlike fxMedia it never starts a download. The room's person card loops the
 * person's entry clip only when the room (or fetching ahead) already brought it (components/room/entry-box).
 */
export function fxMediaKept(kind: FxKind, id: string): FxMedia | null {
  const v = listed(kind, id);
  if (!v || !DIR) return null;
  const name = fxFileName(v);
  return state.ready.has(name) ? { uri: `${DIR}${name}`, ms: v.ms } : null;
}

/**
 * Yönetim › Hediyeler's preview of a gift's clip at `url` (this server's /api/fx/… address), which a gift not on the
 * shelves yet has in no list: downloaded once into the cache (never the clip folder, which sync() keeps to the list).
 */
export async function previewFx(url: string, ms: number): Promise<FxMedia | null> {
  const name = fxFileName({ kind: 'gift', id: 'onizleme', url, bytes: 1, ms });
  if (!BASE || !FileSystem.cacheDirectory || !name) return null;
  const dir = `${FileSystem.cacheDirectory}fx-preview/`;
  const file = `${dir}${name}`;
  try {
    if (!(await FileSystem.getInfoAsync(file)).exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      const r = await FileSystem.downloadAsync(`${BASE}${url}`, `${file}.part`, DOWNLOAD);
      if (r.status !== 200) return null;
      await FileSystem.moveAsync({ from: `${file}.part`, to: file });
    }
    return { uri: file, ms };
  } catch {
    return null;
  }
}

/** Downloads one clip now if it's missing (the admins' preview); resolves with it, or null when it couldn't come. */
export async function fetchFxNow(kind: FxKind, id: string): Promise<FxMedia | null> {
  const v = listed(kind, id);
  if (!v || !DIR) return null;
  if (!scanned) await sync();
  const name = fxFileName(v);
  if (!state.ready.has(name)) {
    failed.delete(name);
    wantNow(v);
    await new Promise<void>((done) => {
      const off = subscribe(() => {
        if (!state.loading.has(name)) {
          off();
          done();
        }
      });
      if (!state.loading.has(name)) {
        off();
        done();
      }
    });
  }
  return state.ready.has(name) ? { uri: `${DIR}${name}`, ms: v.ms } : null;
}
