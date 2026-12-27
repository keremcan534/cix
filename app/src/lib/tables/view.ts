// Oyun masası (server/api/tables.mjs): the room's free game table as this phone sees it. Everything the server sends is
// read here defensively: a game or a shape this version doesn't know counts as no table, never as a crash. Pure, so the
// tests read it without the app.

export type GameId = 'okey' | 'pisti' | 'batak' | 'ludo' | 'fiske';
export const GAME_IDS: readonly GameId[] = ['okey', 'pisti', 'batak', 'ludo', 'fiske'];
export const GAME_NAME: Record<GameId, string> = { okey: 'Okey', pisti: 'Pişti', batak: 'Batak', ludo: 'Ludo', fiske: 'Fiske' };
/** The games that lie in the room's upper part instead of taking the whole screen (owners, 22 Dec 2026). */
export const liesInRoom = (game: GameId) => game === 'ludo' || game === 'fiske';

/** What the whole room knows of its table. */
export type TableBrief = { game: GameId; status: 'waiting' | 'playing' | 'over'; seats: number; people: number; openedBy: string | null };
export type TableSeat = { id: string | null; name: string; avatarUrl: string | null; bot: boolean };

export type OkeyPub = {
  indicator: number;
  pile: number;
  phase: 'draw' | 'discard' | 'over';
  counts: number[];
  discards: number[][];
  last: { seat: number; draw?: 'pile' | 'side'; tile?: number; discard?: number } | null;
  finish: { seat: number; kind: 'sets' | 'pairs'; okey: boolean; points: number; melds: number[][] } | null;
};
export type OkeyMine = { hand: number[]; drew: number | null; win: number | null };
export type PistiPub = {
  pile: number[];
  pileCount: number;
  hidden: number;
  deck: number;
  counts: number[];
  taken: number[];
  pisti: number[];
  last: { seat: number; card: number; took: number; pisti: number } | null;
  round: number;
  result: { cards: number[]; most: number[]; pisti: number[]; count: number[]; total: number[] } | null;
};
export type PistiMine = { hand: number[] };
export type TrickCard = { seat: number; card: number };
export type BatakPub = {
  phase: 'bid' | 'trump' | 'play' | 'over';
  dealer: number;
  bids: (number | null)[];
  bid: number;
  bidder: number;
  trump: number;
  trick: TrickCard[];
  tricks: number[];
  last: { no: number; trick: TrickCard[]; winner: number } | null;
  counts: number[];
  result: { points: number[]; made: boolean } | null;
};
export type BatakMine = { hand: number[]; legal: number[] };

type Base = {
  room: string;
  version: number;
  status: 'waiting' | 'playing' | 'over';
  turn: number;
  hand: number;
  scores: number[];
  /** The match is over, not only the hand. */
  done: boolean;
  winners: number[];
  /** null: free (before the first hand). */
  seats: (TableSeat | null)[];
  openedBy: string | null;
  mySeat: number;
  turnMs: number;
  /** When the turn of a person, or the wait for the next hand, ends on this phone's clock; null: no clock. */
  endsAt: number | null;
};
export type OkeyTable = Base & { game: 'okey'; hands: number; pub: OkeyPub | null; mine: OkeyMine | null };
export type PistiTable = Base & { game: 'pisti'; to: number; pub: PistiPub | null; mine: PistiMine | null };
export type BatakTable = Base & { game: 'batak'; hands: number; pub: BatakPub | null; mine: BatakMine | null };
/** What a throw or a move did: the piece went `from` → `to`, over the rocket square `via` when it flew. */
export type LudoEvent = {
  n: number;
  seat: number;
  die: number;
  /** The die was thrown in this event (false: a piece chosen after it). */
  rolled: boolean;
  piece: number | null;
  from: number | null;
  via: number | null;
  to: number | null;
  captured: { seat: number; piece: number; from: number }[];
  note: 'none' | 'sixes' | null;
};
export type LudoPub = { colors: number[]; pieces: number[][]; phase: 'roll' | 'move'; die: number | null; movable: number[]; n: number; last: LudoEvent | null };
/** `pieces`: how many each has; `rockets`: how many squares fly a piece. Nothing is hidden in Ludo, so there is no view of one's own. */
export type LudoTable = Base & { game: 'ludo'; pieces: number; rockets: 4 | 8; pub: LudoPub | null; mine: null };
/**
 * A Fiske shot as the server worked it out: `x`, `a`, `p` where the striker stood on `seat`'s own line, its direction and
 * power; `ways` each moving disc's marks [ms, x, y, …], between which it slows by `slow` units/s a second; `sunk` [disc, ms,
 * pocket]; `hits` [ms, 0 piece or 1 edge, 1–9 how loud]; `back` [piece, x, y] what came back to the middle after it.
 * `auto`: a bot's shot, whose aim is shown first. `run`: the pieces sunk in this turn so far.
 */
export type FiskeEvent = {
  n: number;
  seat: number;
  x: number;
  a: number;
  p: number;
  auto: boolean;
  ms: number;
  slow: number;
  ways: [number, number[]][];
  sunk: number[][];
  hits: number[][];
  back: number[][];
  note: 'red' | 'cover' | 'redBack' | 'foul' | 'early' | null;
  run: number;
};
/** `light`: the side (seat % 2) with the light pieces; `at`: pieces 0–8 light, 9–17 dark, 18 red, null in a pocket. */
export type FiskePub = { light: number; at: ([number, number] | null)[]; red: { team: number | null; wait: boolean; back: number }; n: number; last: FiskeEvent | null };
export type FiskeTable = Base & { game: 'fiske'; pub: FiskePub | null; mine: null };
export type GameTable = OkeyTable | PistiTable | BatakTable | LudoTable | FiskeTable;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const ints = (v: unknown, lo: number, hi: number, max = 110): number[] | null =>
  Array.isArray(v) && v.length <= max && v.every((x) => int(x, lo, hi)) ? (v as number[]) : null;
const id = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null);
const STATUSES = ['waiting', 'playing', 'over'] as const;
const statusOf = (v: unknown) => STATUSES.find((s) => s === v) ?? null;
const gameOf = (v: unknown) => GAME_IDS.find((g) => g === v) ?? null;

export function parseBrief(raw: unknown): TableBrief | null {
  const b = obj(raw);
  const game = gameOf(b?.game);
  const status = statusOf(b?.status);
  if (!b || !game || !status) return null;
  return { game, status, seats: int(b.seats, 2, 8) ? b.seats : 4, people: int(b.people, 0, 8) ? b.people : 0, openedBy: id(b.openedBy) };
}

const TILE = 105;
const CARD = 51;
function okeyPub(p: Obj, n: number): OkeyPub | null {
  const counts = ints(p.counts, 0, 15);
  const phase = (['draw', 'discard', 'over'] as const).find((x) => x === p.phase);
  if (!int(p.indicator, 0, TILE) || !int(p.pile, 0, 106) || !phase || counts?.length !== n) return null;
  const discards = Array.isArray(p.discards) ? p.discards.map((d) => ints(d, 0, TILE)) : [];
  if (discards.length !== n || discards.some((d) => !d)) return null;
  const l = obj(p.last);
  const last: OkeyPub['last'] = l && int(l.seat, 0, n - 1) ? { seat: l.seat } : null;
  if (last && l) {
    if (l.draw === 'pile' || l.draw === 'side') last.draw = l.draw;
    if (int(l.tile, 0, TILE)) last.tile = l.tile;
    if (int(l.discard, 0, TILE)) last.discard = l.discard;
  }
  const f = obj(p.finish);
  const melds = f && Array.isArray(f.melds) ? f.melds.map((m) => ints(m, 0, TILE)) : null;
  const finish: OkeyPub['finish'] =
    f && int(f.seat, 0, n - 1) && (f.kind === 'sets' || f.kind === 'pairs')
      ? { seat: f.seat, kind: f.kind, okey: f.okey === true, points: int(f.points, 0, 99) ? f.points : 2, melds: melds && melds.every((m) => m) ? (melds as number[][]) : [] }
      : null;
  return { indicator: p.indicator, pile: p.pile, phase, counts, discards: discards as number[][], last, finish };
}

function pistiPub(p: Obj, n: number): PistiPub | null {
  const pile = ints(p.pile, 0, CARD);
  const counts = ints(p.counts, 0, 4);
  const taken = ints(p.taken, 0, 52);
  const pisti = ints(p.pisti, 0, 9_999);
  if (!pile || counts?.length !== n || taken?.length !== 2 || pisti?.length !== 2) return null;
  const l = obj(p.last);
  const last = l && int(l.seat, 0, n - 1) && int(l.card, 0, CARD) ? { seat: l.seat, card: l.card, took: int(l.took, 0, 52) ? l.took : 0, pisti: int(l.pisti, 0, 20) ? l.pisti : 0 } : null;
  const r = obj(p.result);
  const two = (v: unknown) => {
    const x = ints(v, 0, 9_999);
    return x?.length === 2 ? x : [0, 0];
  };
  return {
    pile,
    pileCount: int(p.pileCount, 0, 52) ? p.pileCount : pile.length,
    hidden: int(p.hidden, 0, 3) ? p.hidden : 0,
    deck: int(p.deck, 0, 52) ? p.deck : 0,
    counts,
    taken,
    pisti,
    last,
    round: int(p.round, 1, 99) ? p.round : 1,
    result: r ? { cards: two(r.cards), most: two(r.most), pisti: two(r.pisti), count: two(r.count), total: two(r.total) } : null,
  };
}

function trickOf(v: unknown, n: number): TrickCard[] | null {
  if (!Array.isArray(v) || v.length > 4) return null;
  const out: TrickCard[] = [];
  for (const raw of v) {
    const x = obj(raw);
    if (!x || !int(x.seat, 0, n - 1) || !int(x.card, 0, CARD)) return null;
    out.push({ seat: x.seat, card: x.card });
  }
  return out;
}
function batakPub(p: Obj, n: number): BatakPub | null {
  const phase = (['bid', 'trump', 'play', 'over'] as const).find((x) => x === p.phase);
  const trick = trickOf(p.trick, n);
  const tricks = ints(p.tricks, 0, 13);
  const counts = ints(p.counts, 0, 13);
  const bids = Array.isArray(p.bids) && p.bids.length === n && p.bids.every((x) => x === null || int(x, 0, 13)) ? (p.bids as (number | null)[]) : null;
  if (!phase || !trick || tricks?.length !== n || counts?.length !== n || !bids) return null;
  const l = obj(p.last);
  const lastTrick = l ? trickOf(l.trick, n) : null;
  const last = l && lastTrick?.length === n && int(l.no, 1, 13) && int(l.winner, 0, n - 1) ? { no: l.no, trick: lastTrick, winner: l.winner } : null;
  const r = obj(p.result);
  const points = r ? ints(r.points, -13, 13) : null;
  return {
    phase,
    dealer: int(p.dealer, 0, n - 1) ? p.dealer : 0,
    bids,
    bid: int(p.bid, 0, 13) ? p.bid : 0,
    bidder: int(p.bidder, 0, n - 1) ? p.bidder : -1,
    trump: int(p.trump, 0, 3) ? p.trump : -1,
    trick,
    tricks,
    last,
    counts,
    result: r && points?.length === n ? { points, made: r.made === true } : null,
  };
}

/** A step: −1 in base, 0–50 on the loop, 51–55 in the home column, 56 home. */
const STEP = [-1, 56] as const;
function ludoEvent(v: unknown, n: number, count: number): LudoEvent | null {
  const e = obj(v);
  if (!e || !int(e.n, 1, 1e6) || !int(e.seat, 0, n - 1) || !int(e.die, 1, 6)) return null;
  const base = { n: e.n, seat: e.seat, die: e.die, rolled: e.rolled === true, note: (['none', 'sixes'] as const).find((x) => x === e.note) ?? null };
  const captured = Array.isArray(e.captured) ? e.captured.map(obj).flatMap((c) => (c && int(c.seat, 0, n - 1) && int(c.piece, 0, count - 1) && int(c.from, ...STEP) ? [{ seat: c.seat, piece: c.piece, from: c.from }] : [])) : [];
  if (int(e.piece, 0, count - 1) && int(e.from, ...STEP) && int(e.to, ...STEP)) return { ...base, piece: e.piece, from: e.from, via: int(e.via, 0, 50) ? e.via : null, to: e.to, captured };
  return { ...base, piece: null, from: null, via: null, to: null, captured: [] };
}
function ludoPub(p: Obj, n: number, count: number): LudoPub | null {
  const colors = ints(p.colors, 0, 3, 4);
  const phase = (['roll', 'move'] as const).find((x) => x === p.phase);
  const pieces = Array.isArray(p.pieces) ? p.pieces.map((x) => ints(x, ...STEP, 4)) : [];
  if (!phase || colors?.length !== n || new Set(colors).size !== n || pieces.length !== n || pieces.some((x) => x?.length !== count)) return null;
  return {
    colors,
    pieces: pieces as number[][],
    phase,
    die: int(p.die, 1, 6) ? p.die : null,
    movable: ints(p.movable, 0, count - 1, 4) ?? [],
    n: int(p.n, 0, 1e6) ? p.n : 0,
    last: ludoEvent(p.last, n, count),
  };
}

const FISKE = { pieces: 19, side: 1000, ms: 10_000 } as const;
const real = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const spot = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length === 2 && v.every((x) => real(x, 0, FISKE.side)) ? (v as [number, number]) : null);
/** Rows of `width` whole numbers, the first one a disc's number under `of`. */
const rows = (v: unknown, width: number, of: number): number[][] | null => (Array.isArray(v) && v.length <= 40 && v.every((r) => Array.isArray(r) && r.length === width && r.every((x) => real(x, 0, FISKE.ms)) && (of === 0 || int(r[0], 0, of - 1))) ? (v as number[][]) : null);
/** null as well for a shot that can't be drawn: the board is right without it. */
function fiskeEvent(v: unknown, n: number): FiskeEvent | null {
  const e = obj(v);
  if (!e || !int(e.n, 1, 1e6) || !int(e.seat, 0, n - 1) || !real(e.x, 0, FISKE.side) || !real(e.a, -360, 360) || !real(e.p, 0, 100) || !int(e.ms, 0, FISKE.ms) || !real(e.slow, 1, 1e5)) return null;
  const discs = FISKE.pieces + 1;
  const ways = Array.isArray(e.ways) && e.ways.length <= discs ? e.ways : null;
  const good = ways?.every((w) => {
    if (!Array.isArray(w) || w.length !== 2 || !int(w[0], 0, discs - 1) || !Array.isArray(w[1])) return false;
    const m = w[1] as unknown[];
    return m.length >= 3 && m.length <= 600 && m.length % 3 === 0 && m.every((x, k) => (k % 3 ? real(x, 0, FISKE.side) : real(x, k ? (m[k - 3] as number) : 0, FISKE.ms)));
  });
  const [sunk, hits, back] = [rows(e.sunk, 3, discs), rows(e.hits, 3, 0), rows(e.back, 3, FISKE.pieces)];
  if (!good || !sunk || !hits || !back || sunk.some((s) => s[2] > 3)) return null;
  return {
    n: e.n,
    seat: e.seat,
    x: e.x,
    a: e.a,
    p: e.p,
    auto: e.auto === true,
    ms: e.ms,
    slow: e.slow,
    ways: ways as FiskeEvent['ways'],
    sunk,
    hits,
    back,
    note: (['red', 'cover', 'redBack', 'foul', 'early'] as const).find((x) => x === e.note) ?? null,
    run: int(e.run, 0, FISKE.pieces) ? e.run : 0,
  };
}
function fiskePub(p: Obj, n: number): FiskePub | null {
  if (!int(p.light, 0, 1) || !Array.isArray(p.at) || p.at.length !== FISKE.pieces) return null;
  const at = p.at.map((x) => (x === null ? null : (spot(x) ?? undefined)));
  if (at.includes(undefined)) return null;
  const r = obj(p.red) ?? {};
  return {
    light: p.light,
    at: at as FiskePub['at'],
    red: { team: int(r.team, 0, 1) ? r.team : null, wait: r.wait === true, back: int(r.back, 0, 99) ? r.back : 0 },
    n: int(p.n, 0, 1e6) ? p.n : 0,
    last: fiskeEvent(p.last, n),
  };
}

/** The server's table, or null when this version can't draw it. `now`: this phone's clock. */
export function parseTable(raw: unknown, now: number): GameTable | null {
  const t = obj(raw);
  const game = gameOf(t?.game);
  const status = statusOf(t?.status);
  if (!t || !game || !status || typeof t.room !== 'string' || !int(t.version, 0, Number.MAX_SAFE_INTEGER) || !Array.isArray(t.seats)) return null;
  const n = t.seats.length;
  if (n < 2 || n > 4 || (n !== 4 && (n !== 2 || (game !== 'pisti' && !liesInRoom(game))))) return null;
  const seats = t.seats.map((s, i): TableSeat | null => {
    const o = obj(s);
    if (!o) return null;
    const name = typeof o.name === 'string' && o.name ? o.name.slice(0, 40) : null;
    if (o.bot === true) return { id: null, name: name ?? `Bot ${i + 1}`, avatarUrl: null, bot: true };
    const who = id(o.id);
    if (!who) return null;
    return { id: who, name: name ?? 'Üye', avatarUrl: typeof o.avatarUrl === 'string' && /^https?:\/\//.test(o.avatarUrl) ? o.avatarUrl : null, bot: false };
  });
  const scores = ints(t.scores, -9_999, 9_999);
  const opts = obj(t.opts) ?? {};
  const left = typeof t.leftMs === 'number' && Number.isFinite(t.leftMs) && t.leftMs >= 0 ? t.leftMs : null;
  const base: Base = {
    room: t.room,
    version: t.version,
    status,
    turn: int(t.turn, 0, n - 1) ? t.turn : 0,
    hand: int(t.hand, 0, 999) ? t.hand : 0,
    scores: scores?.length === n ? scores : Array<number>(n).fill(0),
    done: t.done === true,
    winners: ints(t.winners, 0, n - 1, n) ?? [],
    seats,
    openedBy: id(t.openedBy),
    mySeat: int(t.mySeat, 0, n - 1) ? t.mySeat : -1,
    turnMs: int(t.turnMs, 500, 600_000) ? t.turnMs : 20_000,
    endsAt: left === null ? null : now + Math.min(left, 600_000),
  };
  const p = obj(t.pub);
  const m = obj(t.mine);
  const hands = int(opts.hands, 1, 99) ? opts.hands : 5;
  if (game === 'okey') {
    const pub = p ? okeyPub(p, n) : null;
    if (p && !pub) return null;
    const hand = m && ints(m.hand, 0, TILE, 15);
    return { ...base, game, hands, pub, mine: m && hand ? { hand, drew: int(m.drew, 0, TILE) ? m.drew : null, win: int(m.win, 0, TILE) ? m.win : null } : null };
  }
  if (game === 'pisti') {
    const pub = p ? pistiPub(p, n) : null;
    if (p && !pub) return null;
    const hand = m && ints(m.hand, 0, CARD, 4);
    return { ...base, game, to: int(opts.to, 0, 999) ? opts.to : 51, pub, mine: hand ? { hand } : null };
  }
  if (game === 'ludo') {
    const pieces = opts.pieces === 2 ? 2 : 4;
    const pub = p ? ludoPub(p, n, pieces) : null;
    return p && !pub ? null : { ...base, game, pieces, rockets: opts.rockets === 4 ? 4 : 8, pub, mine: null };
  }
  if (game === 'fiske') {
    const pub = p ? fiskePub(p, n) : null;
    return p && !pub ? null : { ...base, game, pub, mine: null };
  }
  const pub = p ? batakPub(p, n) : null;
  if (p && !pub) return null;
  const hand = m && ints(m.hand, 0, CARD, 13);
  return { ...base, game, hands, pub, mine: m && hand ? { hand, legal: ints(m.legal, 0, CARD, 13) ?? [] } : null };
}

/** The server's packet (type 'gtable'): the room's brief (null: the table is gone), or my own view. */
export type TablePacket = { version: number; brief?: TableBrief | null; table?: GameTable };
export function parsePacket(raw: unknown, now: number): TablePacket | null {
  const p = obj(raw);
  if (!p || p.type !== 'gtable' || !int(p.version, 0, Number.MAX_SAFE_INTEGER)) return null;
  if ('table' in p) {
    const table = parseTable(p.table, now);
    return table ? { version: p.version, table } : null;
  }
  return 'brief' in p ? { version: p.version, brief: parseBrief(p.brief) } : null;
}

/**
 * Whether `next` is news to a phone holding `cur`: an older one never is, nor the same version again for the same seat (a
 * move's answer after its packet, the open screen's read every 25 s): that used to draw the whole table again.
 */
export function isNews(cur: GameTable | null, curVersion: number, next: GameTable): boolean {
  if (next.version < curVersion) return false;
  return !(cur && next.version === cur.version && next.mySeat === cur.mySeat && next.status === cur.status);
}

/** Whether the board a phone holds (`t`) is the brief's table: another game, or one waiting for players again, isn't. */
export const isSameTable = (t: GameTable | null, b: TableBrief) => !!t && t.game === b.game && (b.status !== 'waiting' || t.status === 'waiting');

/**
 * The key the hand's result waits on (components/tables/screen): set when this phone first sees the hand over, kept
 * while it stays over. Someone sitting down or getting up then makes a new version, which used to put the result away
 * and show it again (its spring, a winner's gold rain); another hand gets a key of its own.
 */
export function resultKey(prev: string | null, t: Pick<GameTable, 'status' | 'hand' | 'version'> | null): string | null {
  if (t?.status !== 'over') return null;
  return prev?.startsWith(`${t.hand}-`) ? prev : `${t.hand}-${t.version}`;
}

/**
 * `run`, one call at a time: a call made before the last one answered is not made and answers false at once. The
 * table's moves go through it: a second tap before the answer (the Okey pile twice, a card after a card) reached the
 * server after the turn had moved on and came back refused, as a red error, although the first move went through.
 */
export function oneAtATime<A extends unknown[]>(run: (...a: A) => Promise<boolean>): (...a: A) => Promise<boolean> {
  let busy = false;
  return async (...a: A) => {
    if (busy) return false;
    busy = true;
    try {
      return await run(...a);
    } finally {
      busy = false;
    }
  };
}

export const isMyTurn = (t: GameTable) => t.status === 'playing' && t.mySeat >= 0 && t.turn === t.mySeat;

/** Whoever opened it, the room's staff, or the first one seated once the opener has left: may start and close. */
export function mayHost(t: GameTable, me: string | null, staff: boolean): boolean {
  if (staff) return true;
  if (!me) return false;
  if (t.openedBy === me) return true;
  const seated = t.seats.flatMap((s) => (s?.id ? [s.id] : []));
  return seated[0] === me && !seated.includes(t.openedBy ?? '');
}

/**
 * Where seat `seat` sits on my screen of `n` seats: I am at the bottom (a watcher sees seat 0 there), the next one to
 * play on my right, as at a real table.
 */
export type Place = 'bottom' | 'right' | 'top' | 'left';
const AROUND: readonly Place[] = ['bottom', 'right', 'top', 'left'];
export function placeOf(seat: number, mySeat: number, n: number): Place {
  const off = (seat - Math.max(0, mySeat) + n) % n;
  return n === 2 ? (off === 0 ? 'bottom' : 'top') : AROUND[off];
}
/** The seat at `place` on my screen, or −1. */
export function seatAt(place: Place, mySeat: number, n: number): number {
  for (let s = 0; s < n; s++) if (placeOf(s, mySeat, n) === place) return s;
  return -1;
}

/** The match's rule under the game's name: "2. el / 5", "51 puana", "Tek el", "Hızlı, 2 pul". */
export function matchText(t: GameTable): string {
  if (t.game === 'pisti') return t.to ? `${t.to} puana` : 'Tek el';
  if (t.game === 'ludo') return t.pieces === 4 ? 'Klasik, 4 pul' : 'Hızlı, 2 pul';
  if (t.game === 'fiske') return t.seats.length === 4 ? '4 kişi, eşli' : '2 kişi';
  return t.hand ? `${t.hand}. el / ${t.hands}` : `${t.hands} el`;
}
/** "−5" with a real minus sign. */
export const signed = (n: number) => (n < 0 ? `−${-n}` : `${n}`);
