// Plays my own list (lib/live/my-songs: shortcuts to songs on this phone) in a room. The room plays one list on one clock,
// kept by the server, and every phone in it plays the same file (components/room/room-music); this only sees that the
// song or two of mine that come next are there in time. It sends the file (lib/live/send-song: the server keeps that
// copy just while the room needs it) and tells the server what comes after what plays now ('ahead').
//
// It runs while I am in the room, whether or not the music window is open: on each change of the room's music and of my
// list, and when a file has arrived; not on timers, which Android stops while the app is in the background (they only
// bring a retry sooner). It goes on (`on`) from my song starting until my list ends, I stop the music, or someone above
// me stops it or starts a song over mine: then it leaves the room alone until I press play again.
//
// Everything outside comes in through `Deps`, so Node tests can run it.
import { ApiError } from '@/lib/api';
import { nowPlaying, type LibraryTrack, type MusicAction, type QueueTrack, type RoomMusic } from '@/lib/live/music';
import { withListed, withNext, withRoom, withTracks, withoutSongs, type MySong, type SongStore } from '@/lib/live/my-songs';

/** Songs of mine kept ready after the one that plays. */
export const AHEAD = 2;
/** The song can't be played (its file is gone, too big, refused): said on its row, and the next one's turn comes. */
export class SongProblem extends Error {
  /** The server refused it for what it is: it is never sent again. */
  readonly refused: boolean;
  constructor(message: string, refused = false) {
    super(message);
    this.refused = refused;
  }
}
/** A song's copy at the server: its track there and its file's name, which tells its row on the room's list. */
export type Copy = { track: string; file: string };
export const fileOf = (url: string) => url.split(/[?#]/)[0].split('/').pop() ?? '';

/** The server drops a copy 15 minutes after a room last needed it (music.mjs PASSING_KEEP_MS). */
const COPY_KEEP_MS = 12 * 60_000;
/** A song of mine that goes this long before its end was stopped by someone; later, it just ended. */
const EARLY_MS = 2_000;
/** After a change of mine the room's older news may still come in: nothing is concluded from it this long. */
const SETTLE_MS = 1_500;
const RETRY_MS = [5_000, 10_000, 20_000, 30_000];
/** The same rows are asked for again after this long at the soonest, when the room's list doesn't show them. */
const AGAIN_MS = 10_000;
/** Copies remembered over a restart of the app. */
const COPIES_KEPT = 12;

export type Deps = {
  /** My server id. */
  me: string;
  room: string;
  store: SongStore;
  /** Server time (ms), as the room's clock. */
  now: () => number;
  /** The room's music as the server has it. */
  read: () => Promise<RoomMusic>;
  act: (body: MusicAction) => Promise<RoomMusic>;
  /** The server's library: older apps' uploads. */
  tracks: () => Promise<LibraryTrack[]>;
  /** Sends the song's file; `now`: it is to play at once. Throws SongProblem for the song itself. */
  send: (song: MySong, now: boolean) => Promise<Copy>;
  /** The copies' own place on the phone. */
  recall: () => Promise<string | null>;
  remember: (v: string) => void;
  after: (ms: number, fn: () => void) => () => void;
};
/** What the window shows of it. */
export type FeederView = {
  /** The song I asked for, while its file goes. */
  preparing: string | null;
  /** Songs that couldn't be played, and why. */
  bad: Readonly<Record<string, string>>;
};
const statusOf = (e: unknown) => (e instanceof ApiError ? e.status : 0);

export class SongFeeder {
  private readonly d: Deps;
  /** My songs. */
  readonly store: SongStore;
  private view: FeederView = { preparing: null, bad: {} };
  private readonly listeners = new Set<() => void>();
  private music: RoomMusic | null = null;
  private opened = 0;
  private closed = true;
  /** The lists, the copies and the room's rows from before are known: rows of mine may be replaced. */
  private ready = false;
  private on = false;
  /** My song that plays or played last, and the songs that came after it (one of them is next when it leaves the list). */
  private cur: string | null = null;
  private tail: string[] = [];
  private last: { key: string; mine: boolean; ends: number | null } | null = null;
  private quiet = 0;
  private retryAt = 0;
  private fails = 0;
  private placing = false;
  /** The rows asked for last, and when. */
  private asked = { what: '', at: 0 };
  private readonly copies = new Map<string, Copy & { at: number }>();
  private readonly sending = new Map<string, Promise<Copy>>();
  private cancel: (() => void) | null = null;
  private off: (() => void) | null = null;

  constructor(d: Deps) {
    this.d = d;
    this.store = d.store;
  }

  readonly get = () => this.view;
  readonly subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  private show(v: Partial<FeederView>) {
    this.view = { ...this.view, ...v };
    this.listeners.forEach((l) => l());
  }

  // --- In and out of the room -------------------------------------------------------------------------------------
  open() {
    if (!this.closed) return;
    this.closed = false;
    const n = ++this.opened;
    this.off = this.d.store.on(() => this.sync());
    void this.begin(n);
  }
  close() {
    this.closed = true;
    this.on = false;
    this.last = null;
    this.off?.();
    this.cancel?.();
    this.off = this.cancel = null;
    if (this.view.preparing) this.show({ preparing: null });
  }
  private async begin(n: number) {
    const here = () => !this.closed && n === this.opened;
    try {
      await this.d.store.load();
      if (!this.copies.size) this.recalled(await this.d.recall().catch(() => null));
      // Older apps' uploads are in the library too; a list made with them in this room goes on as mine.
      const [tracks, music] = await Promise.all([this.d.tracks(), this.d.read()]);
      if (!here()) return;
      await this.d.store.change((s) => withTracks(s, tracks));
      const rows = music.list.filter((t) => this.mine(t) && t.bpm === undefined);
      await this.d.store.change((s) => withRoom(s, this.d.room, rows.map((t) => this.songAt(t)).filter((x): x is string => !!x)));
      if (!here()) return;
      this.ready = true;
      this.music ??= music;
      this.sync();
    } catch {
      // No connection: my rows there are not touched until they are known.
      if (here()) this.d.after(RETRY_MS[1], () => here() && void this.begin(n));
    }
  }
  private recalled(raw: string | null) {
    try {
      const all = JSON.parse(raw ?? '{}') as Record<string, { track?: unknown; file?: unknown; at?: unknown }>;
      for (const [id, c] of Object.entries(all))
        if (typeof c?.track === 'string' && typeof c.file === 'string' && typeof c.at === 'number') this.copies.set(id, { track: c.track, file: c.file, at: c.at });
    } catch {
      // Junk: the files are sent again.
    }
  }
  private keep(id: string, c: Copy) {
    this.copies.delete(id);
    this.copies.set(id, { ...c, at: this.d.now() });
    for (const old of [...this.copies.keys()].slice(0, -COPIES_KEPT)) this.copies.delete(old);
    this.d.remember(JSON.stringify(Object.fromEntries(this.copies)));
  }

  // --- What plays -------------------------------------------------------------------------------------------------
  private readonly mine = (t: QueueTrack) => t.by === this.d.me;
  /** The room's music changed (its metadata, or an answer of the server). */
  hear(m: RoomMusic | null) {
    this.music = m;
    this.sync();
  }
  /** The song of my list a row plays; null when it isn't one. */
  songAt(row: QueueTrack | null | undefined): string | null {
    if (!row || !this.mine(row)) return null;
    const file = fileOf(row.url);
    for (const [id, c] of this.copies) if (c.file === file) return id;
    return this.d.store.get().library.find((x) => x.src.kind === 'track' && fileOf(x.src.url) === file)?.id ?? null;
  }
  private playing() {
    const np = nowPlaying(this.music, this.d.now());
    return np ? { ...np, song: this.songAt(np.track) } : null;
  }
  /** What plays and when it ends by itself (null: not while it is paused or goes round). */
  private seen(np: ReturnType<SongFeeder['playing']>) {
    if (!np) return null;
    const goes = np.paused || this.music?.repeat === 'one';
    return { key: np.track.key, mine: this.mine(np.track), ends: goes ? null : this.d.now() + (np.track.seconds - np.position) * 1000 };
  }
  /** The rows after the playing one; all of them when nothing plays. */
  private waiting(key: string | null) {
    const list = this.music?.list ?? [];
    return list.slice(list.findIndex((t) => t.key === key) + 1);
  }
  private copyOf(song: MySong): Copy | null {
    if (song.src.kind === 'track') return { track: song.src.id, file: fileOf(song.src.url) };
    const c = this.copies.get(song.id);
    return c && this.d.now() - c.at < COPY_KEEP_MS ? c : null;
  }
  /** The songs that come after `cur` on my list, those that can't be played left out; round to its top with repeat. */
  private next(n: number, back = false): MySong[] {
    const { list } = this.d.store.get();
    let at = this.cur ? list.indexOf(this.cur) : -1;
    let from = at + 1;
    if (at < 0) {
      const t = this.tail.find((id) => list.includes(id));
      from = at = t === undefined ? list.length : list.indexOf(t);
    }
    const [before, after] = [list.slice(0, at), list.slice(from)];
    const around = this.music?.repeat === 'all';
    const ids = back ? [...before.reverse(), ...(around ? after.reverse() : [])] : [...after, ...(around ? before : [])];
    return ids.map((id) => this.d.store.song(id)).filter((x): x is MySong => !!x && !x.refused && !(x.id in this.view.bad)).slice(0, n);
  }
  /** The song "sıradaki" on my list now, for the window's arrow. */
  nextId = () => this.next(1)[0]?.id ?? null;

  private sync() {
    if (this.closed || !this.d.store.loaded) return;
    const now = this.d.now();
    if (now < this.quiet) return this.wake(this.quiet - now);
    const np = this.playing();
    const row = np?.track ?? null;
    const last = this.last;
    // Mine was cut short and none of mine follows: stopped, or played over, by someone who may.
    if (last?.mine && last.key !== row?.key && !np?.song && (last.ends === null || now < last.ends - EARLY_MS)) this.on = false;
    this.last = this.seen(np);
    if (np?.song) {
      this.on = true;
      this.cur = np.song;
    }
    const { list } = this.d.store.get();
    const at = this.cur ? list.indexOf(this.cur) : -1;
    if (at >= 0) this.tail = list.slice(at + 1);
    // The server counts a copy as needed while its row plays or waits.
    for (const t of np ? [np.track, ...this.waiting(np.track.key)] : []) {
      const c = this.copies.get(this.songAt(t) ?? '');
      if (c) c.at = now;
    }
    if (this.on && !this.view.preparing) this.feed(row);
  }
  private feed(row: QueueTrack | null) {
    const want = this.next(AHEAD);
    // The list has played to its end.
    if (!want.length && !row) return void (this.on = false);
    const now = this.d.now();
    if (now < this.retryAt) return this.wake(this.retryAt - now);
    const gap = want.findIndex((x) => !this.copyOf(x));
    this.place(row, want, gap < 0 ? want : want.slice(0, gap));
    const missing = want[gap];
    if (missing && !this.sending.size)
      this.upload(missing, false).then(
        () => {
          this.fails = 0;
          this.sync();
        },
        (e) => this.failed(e, missing.id),
      );
  }
  /** Tells the server which rows of mine follow what plays, when they aren't those already. */
  private place(row: QueueTrack | null, want: MySong[], sent: MySong[]) {
    if (!this.ready || this.placing) return;
    const { list } = this.d.store.get();
    const have = this.waiting(row?.key ?? null).filter((t) => this.mine(t) && t.bpm === undefined).map((t) => this.songAt(t));
    const gone = have.some((id) => !id || !list.includes(id));
    // Until the right one has arrived, another song of my list may wait there: better than silence.
    const wrong = sent.length > 0 && (sent.some((x, i) => have[i] !== x.id) || have.slice(0, want.length).some((id, i) => id !== want[i].id));
    // Sent earlier, and now past my list's end (its last song was tapped): they don't play again after it.
    const follow = have.length > want.length && sent.length === want.length ? this.next(have.length) : null;
    const extra = !!follow && have.some((id, i) => id !== follow[i]?.id);
    if (!gone && !wrong && !extra && (row || !sent.length)) return;
    const what = [row?.key, ...sent.map((x) => x.id)].join();
    const rest = what === this.asked.what ? this.asked.at + AGAIN_MS - this.d.now() : 0;
    if (rest > 0) return this.wake(rest);
    this.asked = { what, at: this.d.now() };
    this.placing = true;
    this.d
      .act({ action: 'ahead', tracks: sent.map((x) => this.copyOf(x)!.track), ...(!row && { start: true as const }) })
      .then(
        (m) => {
          this.placing = false;
          this.fails = 0;
          for (const x of sent) if (this.copies.has(x.id)) this.copies.get(x.id)!.at = this.d.now();
          this.hear(m);
        },
        (e) => {
          this.placing = false;
          this.asked.what = '';
          // The server has let go of a copy: sent again.
          if (statusOf(e) === 404) sent.forEach((x) => this.copies.delete(x.id));
          this.failed(e, null);
        },
      );
  }
  private failed(e: unknown, song: string | null) {
    if (this.closed) return;
    if (e instanceof SongProblem && song) {
      this.mark(song, e);
      return this.sync();
    }
    // No longer one of the people who play here.
    if (statusOf(e) === 403 || statusOf(e) === 410) return void (this.on = false);
    this.retryAt = this.d.now() + RETRY_MS[Math.min(this.fails++, RETRY_MS.length - 1)];
    this.sync();
  }
  private mark(id: string, e: SongProblem) {
    this.show({ bad: { ...this.view.bad, [id]: e.message } });
    if (e.refused) void this.d.store.change((s) => ({ ...s, library: s.library.map((x) => (x.id === id ? { ...x, refused: e.message } : x)) })).catch(() => {});
  }
  private wake(ms: number) {
    this.cancel?.();
    this.cancel = this.d.after(ms + 10, () => {
      this.cancel = null;
      this.sync();
    });
  }
  /** The song's file to the server, once however many ask for it. */
  private upload(song: MySong, now: boolean): Promise<Copy> {
    const going = this.sending.get(song.id);
    if (going) return going;
    const p = this.d.send(song, now).then((c) => {
      this.keep(song.id, c);
      return c;
    });
    this.sending.set(song.id, p);
    const done = () => void this.sending.delete(song.id);
    p.then(done, done);
    return p;
  }

  // --- What I do --------------------------------------------------------------------------------------------------
  /** A change of mine to the room's music. */
  async act(body: MusicAction): Promise<RoomMusic> {
    // What comes in until the answer is from before it, or is it.
    this.quiet = this.d.now() + 30_000;
    try {
      const m = await this.d.act(body);
      this.music = m;
      const np = this.playing();
      this.last = this.seen(np);
      if (np?.song) this.cur = np.song;
      this.quiet = this.d.now() + SETTLE_MS;
      return m;
    } catch (e) {
      this.quiet = 0;
      throw e;
    } finally {
      this.sync();
    }
  }
  /** This song now, from its start. Throws with the sentence to show. */
  async play(id: string): Promise<RoomMusic | null> {
    const song = this.d.store.song(id);
    if (!song) return null;
    if (song.refused) throw new SongProblem(song.refused);
    if (this.view.preparing === id) return null;
    const { [id]: _, ...bad } = this.view.bad;
    this.show({ preparing: id, bad });
    // Another tap meanwhile, or the room left: that one counts.
    const wanted = () => !this.closed && this.view.preparing === id;
    try {
      for (let again = false; ; again = true) {
        const copy = this.copyOf(song) ?? (await this.upload(song, true));
        if (!wanted()) return null;
        try {
          const m = await this.act({ action: 'play', track: copy.track });
          if (!wanted()) return m;
          this.on = true;
          this.cur = id;
          this.fails = this.retryAt = 0;
          return m;
        } catch (e) {
          if (statusOf(e) !== 404 || again || song.src.kind === 'track') throw e;
          this.copies.delete(id);
        }
      }
    } catch (e) {
      if (e instanceof SongProblem) this.mark(id, e);
      if (!wanted()) return null;
      throw e;
    } finally {
      if (this.view.preparing === id) {
        this.show({ preparing: null });
        this.sync();
      }
    }
  }
  /** ▶ and ⏮ while nothing plays: my first / last song. */
  async start(from: 'first' | 'last') {
    const { list } = this.d.store.get();
    const id = from === 'first' ? list[0] : list[list.length - 1];
    return id ? this.play(id) : null;
  }
  async skip() {
    const np = this.playing();
    const [next] = np && !np.song ? [] : this.next(1);
    const [after] = this.waiting(np?.track.key ?? null);
    // On the room's list already (mine or someone else's): at once.
    if (!next || (np && after && (!this.mine(after) || this.songAt(after) === next.id))) return this.act({ action: 'skip' });
    return this.play(next.id);
  }
  async prev() {
    const np = this.playing();
    const [before] = np?.song && np.position <= 3 ? this.next(1, true) : [];
    return before ? this.play(before.id) : this.act({ action: 'prev' });
  }
  /** The music stops for everyone; my list stays. */
  stop() {
    this.halt();
    return this.act({ action: 'stop' });
  }
  private halt() {
    this.on = false;
    if (this.view.preparing) this.show({ preparing: null });
  }
  /** Kütüphanem's picks at the end of my list; the first of them plays when nothing does. */
  async add(ids: string[]) {
    await this.d.store.change((s) => withListed(s, ids));
    const np = this.playing();
    if (!np) return this.play(ids[0]);
    if (!this.on) {
      // Someone else's music plays: mine comes after it.
      this.on = true;
      this.cur = null;
      this.tail = ids;
    }
    this.sync();
    return null;
  }
  async top(id: string) {
    const np = this.playing();
    await this.d.store.change((s) => withNext(s, id, np?.song ?? null));
  }
  async remove(id: string) {
    const np = this.playing();
    await this.d.store.change((s) => ({ ...s, list: s.list.filter((x) => x !== id) }));
    return np?.song === id ? this.act({ action: 'remove', key: np.track.key }) : null;
  }
  async clear() {
    await this.d.store.change((s) => ({ ...s, list: [] }));
    this.halt();
    this.cur = null;
    this.tail = [];
    return this.music?.list.some(this.mine) ? this.act({ action: 'clear', mine: true }) : null;
  }
  /** Out of Kütüphanem (its files are the caller's to delete): off the room too. */
  async forget(ids: string[]) {
    const np = this.playing();
    await this.d.store.change((s) => withoutSongs(s, ids));
    if (np?.song && ids.includes(np.song)) await this.act({ action: 'remove', key: np.track.key });
  }
}
