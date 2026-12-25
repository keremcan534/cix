// The pure part of the gift and entry videos the server hands out (GET /api/catalog `fx`, server/api/fx.mjs):
// reading the list without trusting it, the name each clip is kept under on the phone, and what to fetch or
// delete. lib/fx-videos does the downloading.

/** dance: a Dans Pisti level's dancers (server/api/dance.mjs). */
export type FxKind = 'gift' | 'entry' | 'dance';
/**
 * One clip: which gift (data/mock GIFTS id), entry effect (COSMETICS `fx`) or floor level plays it, where it is, its size
 * and length. `back`: a gift's clip plays over the room's background, under its mics and chat (Yönetim › Hediyeler's
 * Oynatma katmanı, server `layer: 'back'`); without it, over everything.
 */
export type FxVideo = { kind: FxKind; id: string; url: string; bytes: number; ms: number; back?: true };

const ID = /^[A-Za-z0-9_-]{1,32}$/;
// /api/fx/<name>.mp4 (a clip in server/api/fx) or /api/fx/g/<id>.mp4 (an admin's gift's, server/api/custom-gifts.mjs;
// an older app's filter refuses that one, so it never downloads a clip for a gift it doesn't know).
// g/: an admin's gift (custom-gifts.mjs); s/: an admin's entry effect (shop-items.mjs); r/: a room rocket level's launch (room-rocket.mjs);
// d/: a Dans Pisti level's dancers (dance.mjs); l/: a Şanslı package's (lucky-art.mjs; kind 'gift', the package's id).
const URL_OF = /^\/api\/fx\/(g\/|s\/|r\/|d\/|l\/)?([a-z0-9-]{1,64})\.mp4\?v=([0-9a-f]{6,64})$/;
/** Nothing the server lists is near this; a bigger number is a mistake, not a clip to download. */
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_MS = 60_000;
/** Far over the list (175 clips on 26 Dec 2026): a mistake's limit, not the catalog's. It was 200 up to 1.2.11, and a clip past
 *  it was never fetched and its file deleted; the phone's space is watched in bytes instead (FX_BUDGET). */
const MAX_CLIPS = 5000;

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const whole = (x: unknown, max: number) => (typeof x === 'number' && Number.isSafeInteger(x) && x > 0 && x <= max ? x : 0);

/** The server's list; a malformed entry is left out, a missing list is null (an older server, or an old saved copy). */
export function parseFxList(raw: unknown): FxVideo[] | null {
  if (!Array.isArray(raw)) return null;
  const out: FxVideo[] = [];
  const seen = new Set<string>();
  for (const x of raw.slice(0, MAX_CLIPS)) {
    const o = obj(x);
    const kind = o.kind === 'gift' || o.kind === 'entry' || o.kind === 'dance' ? o.kind : null;
    if (!kind || typeof o.id !== 'string' || !ID.test(o.id) || typeof o.url !== 'string' || !URL_OF.test(o.url)) continue;
    const bytes = whole(o.bytes, MAX_BYTES);
    if (!bytes || seen.has(`${kind}:${o.id}`)) continue;
    seen.add(`${kind}:${o.id}`);
    out.push({ kind, id: o.id, url: o.url, bytes, ms: whole(o.ms, MAX_MS), ...(kind === 'gift' && o.layer === 'back' ? { back: true as const } : {}) });
  }
  return out;
}

/** The file a clip is kept under: its name and its version, so a changed clip is a new file and the old one goes.
 *  An admin's gift's clip starts with g-, an admin's entry effect's with s-, a room rocket's with r-, a floor
 *  level's with d-, a Şanslı package's with l- (no name in server/api/fx does). */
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
