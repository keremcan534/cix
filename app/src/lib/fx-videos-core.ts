// The pure part of the gift and entry videos the server hands out (GET /api/catalog `fx`, server/api/fx.mjs):
// reading the list without trusting it, the name each clip is kept under on the phone, and what to fetch or
// delete. lib/fx-videos does the downloading.

/** dance: a Dans Pisti level's dancers (server/api/dance.mjs). open: a gift's opening video, over the whole screen before its own over its
 *  receivers (Açılış videosu; the gift's entry carries it, `open`, and its id is the gift's). */
export type FxKind = 'gift' | 'entry' | 'dance' | 'open';
/**
 * One clip: which gift (data/mock GIFTS id), entry effect (COSMETICS `fx`) or floor level plays it, where it is, its size
 * and length. `back`: a gift's clip plays over the room's background, under its mics and chat (Yönetim › Hediyeler's
 * Oynatma katmanı, server `layer: 'back'`); without it, over everything. `seat`: a gift's clip plays small over its
 * receivers' photos (Nerede oynasın, server `at: 'seat'`; lib/seat-fx), `hit` ms into it the gift hits (none: a guess).
 */
export type FxVideo = { kind: FxKind; id: string; url: string; bytes: number; ms: number; back?: true; seat?: { hit?: number }; /** A gift over its receivers with an opening video (its own clip, kind 'open'). */ opens?: true };

const ID = /^[A-Za-z0-9_-]{1,32}$/;
// /api/fx/<name>.mp4 (a clip in server/api/fx) or /api/fx/g/<id>.mp4 (an admin's gift's, server/api/custom-gifts.mjs;
// an older app's filter refuses that one, so it never downloads a clip for a gift it doesn't know).
// g/: an admin's gift (custom-gifts.mjs); s/: an admin's entry effect (shop-items.mjs); r/: a room rocket level's launch (room-rocket.mjs);
// d/: a Dans Pisti level's dancers (dance.mjs); l/: a Şanslı package's (lucky-art.mjs; kind 'gift', the package's id); o/: a gift's opening (custom-gifts.mjs).
const URL_OF = /^\/api\/fx\/(g\/|s\/|r\/|d\/|l\/|o\/)?([a-z0-9-]{1,64})\.mp4\?v=([0-9a-f]{6,64})$/;
/** Nothing the server lists is near this; a bigger number is a mistake, not a clip to download. */
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_MS = 60_000;
/** Far over the list (175 clips on 26 Dec 2026): a mistake's limit, not the catalog's. It was 200 up to 1.2.11, and a clip past
 *  it was never fetched and its file deleted; the phone's space is watched in bytes instead (FX_BUDGET). */
const MAX_CLIPS = 5000;

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const whole = (x: unknown, max: number) => (typeof x === 'number' && Number.isSafeInteger(x) && x > 0 && x <= max ? x : 0);

/** A gift's opening clip, or null when it isn't one. */
function openOf(id: unknown, o: Record<string, unknown>): FxVideo | null {
  const bytes = whole(o.bytes, MAX_BYTES);
  if (!bytes || typeof id !== 'string' || !ID.test(id) || typeof o.url !== 'string' || !URL_OF.test(o.url)) return null;
  return { kind: 'open', id, url: o.url, bytes, ms: whole(o.ms, MAX_MS) };
}

/** The server's list; a malformed entry is left out, a missing list is null (an older server, or an old saved copy). */
export function parseFxList(raw: unknown): FxVideo[] | null {
  if (!Array.isArray(raw)) return null;
  const out: FxVideo[] = [];
  const seen = new Set<string>();
  for (const x of raw.slice(0, MAX_CLIPS)) {
    const o = obj(x);
    // As saved on the phone the openings are entries of their own; the server puts them in their gift's.
    if (o.kind === 'open') {
      const v = openOf(o.id, o);
      if (v && !seen.has(`open:${v.id}`)) (seen.add(`open:${v.id}`), out.push(v));
      continue;
    }
    const kind = o.kind === 'gift' || o.kind === 'entry' || o.kind === 'dance' ? o.kind : null;
    if (!kind || typeof o.id !== 'string' || !ID.test(o.id) || typeof o.url !== 'string' || !URL_OF.test(o.url)) continue;
    const bytes = whole(o.bytes, MAX_BYTES);
    if (!bytes || seen.has(`${kind}:${o.id}`)) continue;
    seen.add(`${kind}:${o.id}`);
    // `back`, `seat` and `opens` are this list's own words: the copy saved on the phone is read again at the next start.
    const was = o.seat && typeof o.seat === 'object' ? obj(o.seat) : null;
    const seat = kind === 'gift' && (o.at === 'seat' || !!was);
    const hit = seat ? whole(was ? was.hit : o.hit, MAX_MS) : 0;
    const open = seat ? openOf(o.id, obj(o.open)) : null;
    out.push({ kind, id: o.id, url: o.url, bytes, ms: whole(o.ms, MAX_MS), ...(kind === 'gift' && (o.layer === 'back' || o.back === true) ? { back: true as const } : {}), ...(seat ? { seat: hit ? { hit } : {} } : {}), ...(open || (seat && o.opens === true) ? { opens: true as const } : {}) });
    if (open && !seen.has(`open:${o.id}`)) (seen.add(`open:${o.id}`), out.push(open));
  }
  return out;
}

/** The file a clip is kept under: its name and its version, so a changed clip is a new file and the old one goes.
 *  An admin's gift's clip starts with g-, an admin's entry effect's with s-, a room rocket's with r-, a floor
 *  level's with d-, a Şanslı package's with l-, a gift's opening with o- (no name in server/api/fx does). */
export function fxFileName(v: FxVideo): string {
  const m = URL_OF.exec(v.url);
  return m ? `${m[1] ? `${m[1][0]}-` : ''}${m[2]}-${m[3]}.mp4` : '';
}

/**
 * How much of the phone the clips may take. `ahead`: fetched before anyone needs them, from the head of the list, which
 * the server orders by what people see most (server/api/fx-order.mjs); the whole list was 492 MB on 26 Dec 2026, so today
 * that is all of it. The others come the first time they are needed. `keep`: past this the clips lowest in the list go.
 */
export type FxBudget = { ahead: number; keep: number };
export const FX_BUDGET: FxBudget = { ahead: 600 * 1024 * 1024, keep: 900 * 1024 * 1024 };

/**
 * What to do with the phone's clip folder: the listed clips not there yet (only when it may fetch ahead, and only as
 * much as the budget has room for; otherwise each one comes the first time it is needed; a floor's dancers always do:
 * most people never stand on one) and the files nothing lists any more, half downloads included, with what is over the
 * budget. Files being written now (`busy`) are left alone. A file two entries share is fetched once.
 */
export function planFxSync(list: FxVideo[], have: string[], prefetch: boolean, busy: ReadonlySet<string> = new Set(), budget: FxBudget = FX_BUDGET): { fetch: FxVideo[]; drop: string[] } {
  const want = new Map<string, FxVideo>();
  for (const v of list) {
    const name = fxFileName(v);
    if (name && !want.has(name)) want.set(name, v);
  }
  const there = new Set(have);
  const drop = have.filter((n) => !want.has(n) && !busy.has(n.replace(/\.part$/, '')));
  const fetch: FxVideo[] = [];
  let kept = 0;
  let ahead = 0;
  for (const [name, v] of want) {
    if (there.has(name)) {
      kept += v.bytes;
      if (kept > budget.keep && !busy.has(name)) drop.push(name);
    }
    if (v.kind === 'dance') continue;
    ahead += v.bytes;
    if (prefetch && ahead <= budget.ahead && !there.has(name) && !busy.has(name)) fetch.push(v);
  }
  return { fetch, drop };
}

/** How long to wait before the next try after the network failed `times` times in a row: 30 s, doubling up to 5 minutes. */
export const fxRetryMs = (times: number) => Math.min(30_000 * 2 ** Math.max(0, times - 1), 5 * 60_000);

/** How long a clip may take before the next effect comes anyway: its length and a margin, 8 s when unknown. */
export const fxSafetyMs = (ms: number) => (ms > 0 ? Math.min(ms + 3000, MAX_MS) : 8000);
