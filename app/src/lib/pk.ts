// PK module. Three ways to play:
//   - room / solo  ("Normal PK", default): everyone on a mic competes alone; a gift scores for its recipient.
//                  The room keeps its normal mic layout and there are no teams.
//   - room / team  ("Takım PK"): one room split into Red and Blue; a gift scores for the recipient and their team.
//   - cross        (always team): two rooms against each other; every valid gift in a room scores for that room.
// A room PK starts with any number of people on the mics (none too), and whoever takes a mic while it runs joins it
// (joinRoomPk): in Takım PK on the team with fewer people, unless the starter left them out.
//
// This file plays the PK server: it owns the clock (endAt), the team draw, the score, idempotent gift records,
// the result and the crown relations. Clients only render. It reads who is on a mic from the presence server
// (lib/room-presence) and never changes seats, microphones or room membership.
import { useSyncExternalStore } from 'react';

import type { ServerCrossPk, ServerPk } from '@/lib/api';

import { GIFTS, ROOMS, roomById, userById } from '@/data/mock';
import { compactFit } from '@/lib/compact';
import { liveBuild } from '@/lib/live-flag';
import { micUsersOf, onMicNow, roleOf } from '@/lib/room-presence';

export const PK_DURATIONS = [15, 30, 60, 120] as const;
export type PkDuration = (typeof PK_DURATIONS)[number];
export type PkKind = 'room' | 'cross';
export type PkMode = 'solo' | 'team';
export type PkStatus = 'invite' | 'prep' | 'active' | 'done' | 'cancelled';
export type TeamId = 'red' | 'blue';

export type PkConfig = {
  version: number;
  /** Normal (individual) room PK. */
  soloPkEnabled: boolean;
  roomPkEnabled: boolean;
  crossPkEnabled: boolean;
  durations: Record<PkDuration, boolean>;
  /** People a team holds; a team may start empty (latecomers fill it). */
  teamMax: number;
  inviteTimeoutSec: number;
  prepSeconds: number;
  teamNames: Record<TeamId, string>;
  teamColors: Record<TeamId, string>;
  /** PK points per gift id; gifts not listed score 1 point per coin. 0 = gift doesn't score. */
  giftPoints: Record<string, number>;
  /** Users or rooms not allowed to start/join PKs. */
  restricted: string[];
};

export type PkTeam = { id: TeamId; name: string; color: string; roomId: string; members: string[]; score: number };
export type RecordStatus = 'Doğrulandı' | 'Reddedildi' | 'İade edildi';
/** `count`: gifts this record stands for (a server PK sends one record per sender → recipient); 1 when missing. */
export type PkRecord = { txId: string; teamId?: TeamId; senderId: string; recipientId: string; giftId: string; coins: number; points: number; at: number; status: RecordStatus; note?: string; count?: number };
/** One "who crowned whom" relation: the sum of one sender's valid gifts to one crowned person. */
export type PkCrown = { senderId: string; recipientId: string; points: number; gifts: number; /** share of the crowned person's points */ share: number; /** this crowned person's biggest contributor */ top: boolean };
export type PkResultData = {
  /** Team modes: the winning team, or 'tie'. Normal PK: null. */
  winner: TeamId | 'tie' | null;
  /** Normal PK: people with the top score (one = clear winner, several = tie, none = nobody scored). */
  winners: string[];
  red: number;
  blue: number;
  /** Team: score gap. Normal PK: gap between first and second. */
  diff: number;
  validGifts: number;
  ranking: { userId: string; points: number; teamId?: TeamId }[];
  crowned: string[];
  crowns: PkCrown[];
  /** Why nobody was crowned (tie, no points). */
  noCrown?: string;
  /**
   * "Taç Kazandıranlar" (güncelleme 6): the two people the crown screen shows. En Çok Atış Yapan sent the most PK
   * points in valid gifts, En Çok Atışı Alan received the most; both over the whole PK (every team). Null when no
   * valid gift was sent.
   */
  awards?: PkAwards;
};
/** One award: the person, their PK points (sent or received) and how many gifts those were. */
export type PkAward = { userId: string; points: number; gifts: number };
export type PkAwards = { topSender: PkAward | null; topRecipient: PkAward | null };
export type PkSession = {
  id: string;
  kind: PkKind;
  mode: PkMode;
  status: PkStatus;
  roomId: string; // the room that started it
  opponentRoomId?: string;
  durationMin: PkDuration;
  configVersion: number;
  /** Scoring frozen at start: config changes never affect a running PK. */
  giftPoints: Record<string, number>;
  /** Team modes only; in Normal PK both teams stay empty and unused. */
  teams: [PkTeam, PkTeam];
  /** Normal PK: everyone competing (mic users at start, then everyone who took a mic since). */
  participants: string[];
  /** Takım PK: on a mic at the start but left out of both teams by the starter; they don't join later. */
  out?: string[];
  /** PK points received per person (valid gifts only). Cross-room PK keys them per room: see `pointKey`. */
  points: Record<string, number>;
  createdAt: number;
  requestId?: string;
  inviteExpiresAt?: number;
  startAt?: number;
  endAt?: number;
  records: PkRecord[];
  result?: PkResultData;
  cancelReason?: string;
};
export type PkAudit = { id: string; at: string; actor: string; action: string; target: string; note?: string };
/** Server-side random team draw, shown to the starter before the PK starts; the start uses it as is. */
export type TeamDraft = { id: string; roomId: string; red: string[]; blue: string[]; out: string[]; at: number };

const DEFAULT_CONFIG: PkConfig = {
  version: 1,
  soloPkEnabled: true,
  roomPkEnabled: true,
  crossPkEnabled: true,
  durations: { 15: true, 30: true, 60: true, 120: true },
  teamMax: 8,
  inviteTimeoutSec: 60,
  prepSeconds: 5,
  teamNames: { red: 'Kırmızı Takım', blue: 'Mavi Takım' },
  teamColors: { red: '#FF6576', blue: '#3B82F6' },
  giftPoints: {},
  restricted: [],
};

/** Demo switch for the opponent room's answer to a cross-room invite. */
export type InviteScenario = 'accept' | 'decline' | 'timeout';

type State = { config: PkConfig; sessions: PkSession[]; audit: PkAudit[]; duplicates: number; mismatches: string[]; scenario: InviteScenario; seen: string[] };
const initial = (): State => ({ config: DEFAULT_CONFIG, sessions: [], audit: [], duplicates: 0, mismatches: [], scenario: 'accept', seen: [] });
let state: State = initial();
const listeners = new Set<() => void>();
const emit = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const getPk = () => state;
export function usePk() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getPk,
    getPk,
  );
}

const rid = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const clock = () => `${new Date().toLocaleDateString('tr-TR')} ${new Date().toTimeString().slice(0, 5)}`;
const log = (actor: string, action: string, target: string, note?: string) => emit({ audit: [{ id: rid(), at: clock(), actor, action, target, note }, ...state.audit].slice(0, 300) });
const put = (s: PkSession) => emit({ sessions: [s, ...state.sessions.filter((x) => x.id !== s.id)] });
const byId = (id: string) => state.sessions.find((s) => s.id === id);
const timers = new Map<string, ReturnType<typeof setTimeout>[]>();
const later = (pkId: string, ms: number, fn: () => void) => timers.set(pkId, [...(timers.get(pkId) ?? []), setTimeout(fn, ms)]);
const stop = (pkId: string) => {
  timers.get(pkId)?.forEach(clearTimeout);
  timers.delete(pkId);
};
const drafts = new Map<string, TeamDraft>();
const nameOf = (uid: string) => (uid === 'me' ? 'Sen' : userById(uid).name);

export const pointsFor = (giftPoints: Record<string, number>, giftId: string, coins: number) => (giftId in giftPoints ? giftPoints[giftId] : coins);
const OPEN: PkStatus[] = ['invite', 'prep', 'active'];
/** One active PK per room (spec §4, first-release rule). */
export const pkOfRoom = (roomId: string) => state.sessions.find((s) => OPEN.includes(s.status) && (s.roomId === roomId || s.opponentRoomId === roomId));
export const lastPkOfRoom = (roomId: string) => state.sessions.find((s) => s.roomId === roomId || s.opponentRoomId === roomId);
export const teamOf = (pk: PkSession, uid: string) => pk.teams.find((t) => t.members.includes(uid));
/** In a room PK: competing (Normal PK) or on a team (Takım PK). */
export const inRoomPk = (pk: PkSession, uid: string) => (pk.mode === 'solo' ? pk.participants.includes(uid) : !!teamOf(pk, uid));
/**
 * The team someone who takes a mic during a Takım PK joins: the one with fewer people, either one when even (the
 * start's own draw rule), while it has room; null when both are full. The server (server/api/pk.mjs) picks the same.
 */
export function latecomerTeam(red: number, blue: number, max: number, rnd = Math.random): TeamId | null {
  if (red >= max && blue >= max) return null;
  if (red !== blue) return red < blue ? 'red' : 'blue';
  return rnd() < 0.5 ? 'red' : 'blue';
}
/** Per-person points key. Across rooms the same person may receive gifts in both rooms; those stay apart. */
export const pointKey = (pk: Pick<PkSession, 'kind'>, roomId: string, uid: string) => (pk.kind === 'cross' ? `${roomId}|${uid}` : uid);
/** Points a person received in this PK, as seen from one room. */
export const pkPointsFor = (pk: PkSession, roomId: string, uid: string) => pk.points[pointKey(pk, roomId, uid)] ?? 0;
export const modeLabel = (pk: Pick<PkSession, 'kind' | 'mode'>) => (pk.kind === 'cross' ? 'Odalar arası PK' : pk.mode === 'solo' ? 'Normal PK' : 'Takım PK');

// --- Admin ---------------------------------------------------------------------------------------
export function updateConfig(patch: Partial<PkConfig>, actor = 'Sen (yönetici)') {
  emit({ config: { ...state.config, ...patch, version: state.config.version + 1 } });
  log(actor, 'PK ayarı değişti', Object.keys(patch).join(', '), `sürüm ${state.config.version}`);
}
export const setInviteScenario = (scenario: InviteScenario) => emit({ scenario });
/** Result card / crown screen dismissed by this viewer (client-side only). Keys: `<pkId>` and `<pkId>:crowns`. */
export const markPkSeen = (key: string) => !state.seen.includes(key) && emit({ seen: [...state.seen, key] });

// --- Start ---------------------------------------------------------------------------------------
export type StartResult = { ok: true; pk: PkSession } | { ok: false; reason: string };
function checkStart(kind: PkKind, mode: PkMode, roomId: string, starterId: string, durationMin: number): string | null {
  const c = state.config;
  // A live build runs every PK on the server (lib/live/pk; server/api/pk.mjs and pk-cross.mjs), never here: a PK
  // started on this phone would be seen by nobody else.
  if (liveBuild()) return 'PK şu an kapalı.';
  if (kind === 'room' && mode === 'solo' && !c.soloPkEnabled) return 'Normal PK şu an kapalı.';
  if (kind === 'room' && mode === 'team' && !c.roomPkEnabled) return 'Oda içi takım PK şu an kapalı.';
  if (kind === 'cross' && !c.crossPkEnabled) return 'Odalar arası takım PK şu an kapalı.';
  if (!PK_DURATIONS.includes(durationMin as PkDuration) || !c.durations[durationMin as PkDuration]) return 'Bu süre seçilemez. İzinli süreler: 15, 30, 60, 120 dakika.';
  if (c.restricted.includes(starterId) || c.restricted.includes(roomId)) return 'PK başlatma bu kullanıcı veya oda için kısıtlandı.';
  if (roleOf(roomId, starterId) === 'member') return 'PK’yı oda sahibi veya yöneticiler başlatabilir.';
  if (pkOfRoom(roomId)) return 'Bu odada zaten devam eden bir PK var.';
  return null;
}

const teams = (redRoom: string, blueRoom: string, red: string[], blue: string[]): [PkTeam, PkTeam] => [
  { id: 'red', name: state.config.teamNames.red, color: state.config.teamColors.red, roomId: redRoom, members: red, score: 0 },
  { id: 'blue', name: state.config.teamNames.blue, color: state.config.teamColors.blue, roomId: blueRoom, members: blue, score: 0 },
];

function shuffle<T>(arr: T[]) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/**
 * Random teams from the people on a mic right now (server side), however many they are (none too: people who take a
 * mic later fill the teams). Sizes differ by at most one; with more people than both teams can hold, the extra ones
 * stay out of this PK. Calling it again reshuffles.
 */
export function drawTeams(roomId: string, starterId: string): { ok: true; draft: TeamDraft } | { ok: false; reason: string } {
  if (roleOf(roomId, starterId) === 'member') return { ok: false, reason: 'Takımları oda sahibi veya yöneticiler oluşturabilir.' };
  return drawTeamsFrom(roomId, micUsersOf(roomId));
}
/** The same draw from a given list (a server room: the people its screen shows on a mic; the server checks them). */
export function drawTeamsFrom(roomId: string, onMic: string[]): { ok: true; draft: TeamDraft } {
  const { teamMax } = state.config;
  const pool = shuffle(onMic);
  const take = pool.slice(0, teamMax * 2);
  const redSize = take.length % 2 === 0 ? take.length / 2 : Math.floor(take.length / 2) + (Math.random() < 0.5 ? 1 : 0);
  const draft: TeamDraft = { id: `TD-${rid()}`, roomId, red: take.slice(0, redSize), blue: take.slice(redSize), out: pool.slice(take.length), at: Date.now() };
  drafts.set(draft.id, draft);
  return { ok: true, draft };
}

export type StartOpts = { roomId: string; starterId: string; durationMin: number; requestId?: string } & (
  | { mode: 'solo' }
  | { mode: 'team'; draftId: string }
  | { mode: 'team'; red: string[]; blue: string[] }
);
/**
 * Room PK, with any number of people on the mics (none too). Normal: everyone on a mic competes. Team: from a server
 * draw (draftId) or a manual split, both validated against the people on a mic now; the people on a mic it leaves out
 * (past the teams' size, or not picked) stay out. Whoever takes a mic later joins (joinRoomPk). A repeated request
 * (same requestId, e.g. a retry after a dropped connection) returns the PK it already started.
 */
export function startRoomPk(opts: StartOpts): StartResult {
  const { roomId, starterId, durationMin, requestId } = opts;
  const again = requestId ? state.sessions.find((s) => s.requestId === requestId) : undefined;
  if (again) return { ok: true, pk: again };
  const err = checkStart('room', opts.mode, roomId, starterId, durationMin);
  if (err) return { ok: false, reason: err };
  const onMic = micUsersOf(roomId);
  let red: string[] = [];
  let blue: string[] = [];
  let participants: string[] = [];
  let out: string[] | undefined;
  if (opts.mode === 'solo') participants = onMic;
  else {
    if ('draftId' in opts) {
      const d = drafts.get(opts.draftId);
      if (!d || d.roomId !== roomId) return { ok: false, reason: 'Takım dağılımı bulunamadı. Takımları yeniden oluştur.' };
      red = d.red;
      blue = d.blue;
      out = d.out;
    } else {
      red = [...new Set(opts.red)];
      blue = [...new Set(opts.blue)];
      out = onMic.filter((u) => !red.includes(u) && !blue.includes(u));
    }
    const { teamMax } = state.config;
    if (red.some((u) => blue.includes(u))) return { ok: false, reason: 'Bir kişi iki takımda birden olamaz.' };
    const gone = [...red, ...blue].filter((u) => !onMic.includes(u));
    if (gone.length) return { ok: false, reason: `${gone.map(nameOf).join(', ')} artık mikrofonda değil. Takımları yeniden oluştur.` };
    if (red.length > teamMax || blue.length > teamMax) return { ok: false, reason: `Bir takımda en fazla ${teamMax} kişi olabilir.` };
    if ('draftId' in opts) drafts.delete(opts.draftId);
  }
  const pk: PkSession = {
    id: `PK-${rid()}`,
    kind: 'room',
    mode: opts.mode,
    status: 'prep',
    roomId,
    durationMin: durationMin as PkDuration,
    configVersion: state.config.version,
    giftPoints: { ...state.config.giftPoints },
    teams: teams(roomId, roomId, red, blue),
    participants,
    ...(out ? { out } : {}),
    points: {},
    createdAt: Date.now(),
    requestId,
    records: [],
  };
  put(pk);
  log(nameOf(starterId), opts.mode === 'solo' ? 'Normal PK başlattı' : 'Oda içi takım PK başlattı', roomTitle(roomId), `${durationMin} dk · ${opts.mode === 'solo' ? `${participants.length} kişi` : `${red.length}v${blue.length}`}`);
  begin(pk.id);
  return { ok: true, pk };
}

/**
 * Someone on a mic while the room's PK runs (or prepares) joins it, as their phone asks the server to: Normal PK, one
 * more competitor; Takım PK, the team latecomerTeam picks. Nothing changes for someone already in it, someone the
 * starter left out, or when both teams are full. `changed`: they joined now.
 */
export function joinRoomPk(roomId: string, uid: string, rnd = Math.random): { ok: true; changed: boolean } | { ok: false; reason: string } {
  const pk = pkOfRoom(roomId);
  if (!pk || pk.kind !== 'room' || (pk.status !== 'prep' && pk.status !== 'active')) return { ok: false, reason: 'Odada devam eden PK yok.' };
  if (inRoomPk(pk, uid) || pk.out?.includes(uid)) return { ok: true, changed: false };
  if (!onMicNow(roomId, uid)) return { ok: false, reason: 'PK’ya katılmak için mikrofonda olmalısın.' };
  if (pk.mode === 'solo') {
    put({ ...pk, participants: [...pk.participants, uid] });
    return { ok: true, changed: true };
  }
  const team = latecomerTeam(pk.teams[0].members.length, pk.teams[1].members.length, state.config.teamMax, rnd);
  if (!team) return { ok: true, changed: false };
  put({ ...pk, teams: pk.teams.map((t) => (t.id === team ? { ...t, members: [...t.members, uid] } : t)) as [PkTeam, PkTeam] });
  return { ok: true, changed: true };
}

/** Cross-room PK: an invite the other room's manager must accept within the timeout. */
export function inviteCrossPk(roomId: string, starterId: string, opponentRoomId: string, durationMin: number): StartResult {
  const err = checkStart('cross', 'team', roomId, starterId, durationMin);
  if (err) return { ok: false, reason: err };
  if (opponentRoomId === roomId) return { ok: false, reason: 'Odanı kendine davet edemezsin.' };
  if (pkOfRoom(opponentRoomId)) return { ok: false, reason: `${roomTitle(opponentRoomId)} şu an başka bir PK’da.` };
  if (state.config.restricted.includes(opponentRoomId)) return { ok: false, reason: 'Bu oda PK davetlerine kapalı.' };
  const pk: PkSession = {
    id: `PK-${rid()}`,
    kind: 'cross',
    mode: 'team',
    status: 'invite',
    roomId,
    opponentRoomId,
    durationMin: durationMin as PkDuration,
    configVersion: state.config.version,
    giftPoints: { ...state.config.giftPoints },
    teams: teams(roomId, opponentRoomId, [], []),
    participants: [],
    points: {},
    createdAt: Date.now(),
    inviteExpiresAt: Date.now() + state.config.inviteTimeoutSec * 1000,
    records: [],
  };
  put(pk);
  log(nameOf(starterId), 'Odalar arası PK daveti', roomTitle(opponentRoomId), `${durationMin} dk`);
  // The other room's manager answers (simulated); no answer = timeout.
  const scenario = state.scenario;
  if (scenario === 'timeout') later(pk.id, state.config.inviteTimeoutSec * 1000, () => expireInvite(pk.id));
  else later(pk.id, 2500, () => answerInvite(pk.id, scenario === 'accept'));
  return { ok: true, pk };
}

export function answerInvite(pkId: string, accept: boolean) {
  const pk = byId(pkId);
  if (!pk || pk.status !== 'invite') return;
  if (!accept) {
    stop(pkId);
    put({ ...pk, status: 'cancelled', cancelReason: `${roomTitle(pk.opponentRoomId!)} daveti reddetti. PK başlamadı.` });
    log(roomTitle(pk.opponentRoomId!), 'PK davetini reddetti', roomTitle(pk.roomId));
    return;
  }
  log(roomTitle(pk.opponentRoomId!), 'PK davetini kabul etti', roomTitle(pk.roomId));
  begin(pkId);
}
function expireInvite(pkId: string) {
  const pk = byId(pkId);
  if (!pk || pk.status !== 'invite') return;
  put({ ...pk, status: 'cancelled', cancelReason: 'Rakip oda zamanında yanıt vermedi. PK başlamadı.' });
  log('Sistem', 'PK daveti zaman aşımı', roomTitle(pk.opponentRoomId!));
}

/** Prep countdown, then active; the end time is set here, once, by the server. */
function begin(pkId: string) {
  const pk = byId(pkId);
  if (!pk) return;
  const startAt = Date.now() + state.config.prepSeconds * 1000;
  const endAt = startAt + pk.durationMin * 60_000;
  put({ ...pk, status: 'prep', startAt, endAt, inviteExpiresAt: undefined });
  later(pkId, startAt - Date.now(), () => {
    const cur = byId(pkId);
    if (cur?.status === 'prep') put({ ...cur, status: 'active' });
    if (cur?.kind === 'cross') simulateOpponentRoom(pkId);
  });
  later(pkId, endAt - Date.now(), () => finalize(pkId));
}

// --- Scoring -------------------------------------------------------------------------------------
export type RecordResult = { ok: true; points: number; teamId?: TeamId } | { ok: false; reason: string; duplicate?: boolean };
/**
 * Called by the gift service after the coins were taken successfully. Idempotent per txId.
 * Only gifts inside the active window score. Who scores is decided here, never by the client:
 *  - cross: the team of the room the gift was sent in;
 *  - room: the recipient, who must be on a mic at that moment (and, in Takım PK, on a team).
 * A gift that doesn't score is kept as a rejected record with the reason.
 */
export function recordGift(roomId: string, txId: string, senderId: string, recipientId: string, giftId: string, coins: number): RecordResult {
  let pk = pkOfRoom(roomId);
  if (!pk) return { ok: false, reason: 'Odada aktif PK yok.' };
  if (pk.records.some((r) => r.txId === txId)) {
    emit({ duplicates: state.duplicates + 1 });
    log('Sistem', 'Tekrar eden hediye işlemi reddedildi', pk.id, txId);
    return { ok: false, reason: 'Bu işlem zaten sayıldı.', duplicate: true };
  }
  const now = Date.now();
  if (pk.status !== 'active' || !pk.startAt || !pk.endAt || now < pk.startAt || now >= pk.endAt) return { ok: false, reason: 'PK aktif değil; bu hediye skora eklenmez.' };
  const base = { txId, senderId, recipientId, giftId, coins, at: now };
  const reject = (reason: string, teamId?: TeamId): RecordResult => {
    const cur = pkOfRoom(roomId)!;
    put({ ...cur, records: [...cur.records, { ...base, teamId, points: 0, status: 'Reddedildi', note: reason }] });
    return { ok: false, reason };
  };
  let teamId: TeamId | undefined;
  if (pk.kind === 'cross') teamId = pk.teams.find((t) => t.roomId === roomId)!.id;
  else {
    if (!onMicNow(roomId, recipientId)) return reject('Hediyeyi alan kişi o anda mikrofonda değildi; PK puanı yazılmaz.');
    // Took a mic after the start and isn't in it yet: joins it now, as their phone would have asked.
    if (joinRoomPk(roomId, recipientId).ok) pk = pkOfRoom(roomId)!;
    if (pk.mode === 'team') {
      teamId = teamOf(pk, recipientId)?.id;
      if (!teamId) return reject('Hediyeyi alan kişi bir takımda değil; skora eklenmez.');
    }
  }
  const points = pointsFor(pk.giftPoints, giftId, coins);
  if (points <= 0) return reject('Bu hediye PK puanı kazandırmıyor', teamId);
  const rec: PkRecord = { ...base, teamId, points, status: 'Doğrulandı' };
  const t = pk.teams.map((x) => (x.id === teamId ? { ...x, score: x.score + points } : x)) as [PkTeam, PkTeam];
  const key = pointKey(pk, roomId, recipientId);
  put({ ...pk, teams: t, points: { ...pk.points, [key]: (pk.points[key] ?? 0) + points }, records: [...pk.records, rec] });
  return { ok: true, points, teamId };
}

/** The coins were taken but the PK record failed: kept for reconciliation (spec §6 last rule). */
export function reportMismatch(txId: string, note: string) {
  emit({ mismatches: [`${clock()} · ${txId} · ${note}`, ...state.mismatches].slice(0, 100) });
}

/**
 * A scored gift was refunded or reversed by the payment side. While the PK is running its points are taken
 * back from the person and the team. After the result is final it never changes; the reversal is kept for
 * reconciliation instead. A cancelled PK has no points to change.
 */
export function revokeGift(txId: string, reason: string, actor = 'Ödeme sistemi'): { ok: true; changed: boolean } | { ok: false; reason: string } {
  const pk = state.sessions.find((s) => s.records.some((r) => r.txId === txId));
  const rec = pk?.records.find((r) => r.txId === txId);
  if (!pk || !rec) return { ok: false, reason: 'Bu işlem hiçbir PK’da sayılmadı.' };
  if (rec.status !== 'Doğrulandı') return { ok: false, reason: 'Bu işlem zaten puan getirmiyor.' };
  if (pk.status === 'done' || pk.status === 'cancelled') {
    reportMismatch(txId, `PK ${pk.status === 'done' ? 'sonuçlandıktan' : 'iptal edildikten'} sonra iade: ${reason}. Sonuç değişmedi.`);
    log(actor, 'Sonuç sonrası iade kaydı', pk.id, txId);
    return { ok: true, changed: false };
  }
  const records = pk.records.map((r) => (r.txId === txId ? { ...r, status: 'İade edildi' as const, note: reason } : r));
  const t = pk.teams.map((x) => (x.id === rec.teamId ? { ...x, score: x.score - rec.points } : x)) as [PkTeam, PkTeam];
  const key = pointKey(pk, pk.teams.find((x) => x.id === rec.teamId)?.roomId ?? pk.roomId, rec.recipientId);
  put({ ...pk, records, teams: t, points: { ...pk.points, [key]: (pk.points[key] ?? 0) - rec.points } });
  log(actor, 'Hediye iadesi PK puanından düşüldü', pk.id, `${txId} · -${rec.points}`);
  return { ok: true, changed: true };
}

function simulateOpponentRoom(pkId: string) {
  if (liveBuild()) return; // never invent the other room's gifts in live mode
  const tick = () => {
    const pk = byId(pkId);
    if (!pk || pk.status !== 'active') return;
    const room = pk.opponentRoomId!;
    const g = GIFTS[Math.floor(Math.random() * 6)];
    const sender = ['u2', 'u4', 'u6', 'u8', 'u10', 'u12'][Math.floor(Math.random() * 6)];
    if (Math.random() < 0.6) recordGift(room, `OPP-${rid()}`, sender, roomById(room)?.hostId ?? 'u1', g.id, g.price);
    later(pkId, 3500, tick);
  };
  later(pkId, 2000, tick);
}

// --- Result --------------------------------------------------------------------------------------
/**
 * Crown rule ("Taç Kazandıranlar"):
 *  - The crown goes only to a clear winning side: in Normal PK the single person with the top score; in Takım
 *    PK the winning team's members who received points; across rooms the people in the winning room who
 *    received points. A tie, or a PK where nobody scored, gives no crown.
 *  - Someone "crowned" a person when they sent that person at least one valid gift (verified, not refunded)
 *    during the PK. The contribution is the PK points of those gifts.
 *  - Several senders: one relation per sender → crowned person, sorted by contribution; each crowned
 *    person's biggest contributor (all of them when tied) is marked as the top one.
 */
export function computeCrowns(pk: PkSession, winner: TeamId | 'tie' | null, winners: string[]): Pick<PkResultData, 'crowned' | 'crowns' | 'noCrown'> {
  const valid = pk.records.filter((r) => r.status === 'Doğrulandı');
  if (!valid.length) return { crowned: [], crowns: [], noCrown: 'Bu PK’da geçerli hediye olmadığı için taç verilmedi.' };
  let onWinningSide: (r: PkRecord) => boolean;
  if (pk.mode === 'solo') {
    if (winners.length !== 1) return { crowned: [], crowns: [], noCrown: 'Birinciler berabere kaldığı için taç verilmedi.' };
    onWinningSide = (r) => r.recipientId === winners[0];
  } else {
    if (winner === 'tie' || !winner) return { crowned: [], crowns: [], noCrown: 'Takımlar berabere kaldığı için taç verilmedi.' };
    onWinningSide = (r) => r.teamId === winner;
  }
  const pairs = new Map<string, PkCrown>();
  const received: Record<string, number> = {};
  valid.filter(onWinningSide).forEach((r) => {
    const key = `${r.senderId}→${r.recipientId}`;
    const c = pairs.get(key) ?? { senderId: r.senderId, recipientId: r.recipientId, points: 0, gifts: 0, share: 0, top: false };
    pairs.set(key, { ...c, points: c.points + r.points, gifts: c.gifts + (r.count ?? 1) });
    received[r.recipientId] = (received[r.recipientId] ?? 0) + r.points;
  });
  const crowns = [...pairs.values()].map((c) => ({ ...c, share: received[c.recipientId] ? c.points / received[c.recipientId] : 0 }));
  const best: Record<string, number> = {};
  crowns.forEach((c) => (best[c.recipientId] = Math.max(best[c.recipientId] ?? 0, c.points)));
  const crowned = Object.keys(received).sort((a, b) => received[b] - received[a]);
  return {
    crowned,
    crowns: crowns.map((c) => ({ ...c, top: c.points === best[c.recipientId] })).sort((a, b) => crowned.indexOf(a.recipientId) - crowned.indexOf(b.recipientId) || b.points - a.points),
  };
}

/**
 * En Çok Atış Yapan and En Çok Atışı Alan: the biggest sender and the biggest recipient of valid gifts over the whole PK,
 * by PK points. A tie goes to more gifts, then to the lower id, so every phone names the same person from the same rows.
 */
export function computeAwards(pk: Pick<PkSession, 'records'>): PkAwards {
  const sent = new Map<string, PkAward>();
  const got = new Map<string, PkAward>();
  const add = (m: Map<string, PkAward>, userId: string, points: number, gifts: number) => {
    const a = m.get(userId) ?? { userId, points: 0, gifts: 0 };
    m.set(userId, { userId, points: a.points + points, gifts: a.gifts + gifts });
  };
  pk.records
    .filter((r) => r.status === 'Doğrulandı' && r.points > 0)
    .forEach((r) => {
      add(sent, r.senderId, r.points, r.count ?? 1);
      add(got, r.recipientId, r.points, r.count ?? 1);
    });
  const best = (m: Map<string, PkAward>) => [...m.values()].sort((a, b) => b.points - a.points || b.gifts - a.gifts || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0))[0] ?? null;
  return { topSender: best(sent), topRecipient: best(got) };
}

/** The final result from the server's records; the same for every viewer. */
export function computeResult(pk: PkSession): PkResultData {
  const [red, blue] = pk.teams;
  const validGifts = pk.records.filter((r) => r.status === 'Doğrulandı').reduce((n, r) => n + (r.count ?? 1), 0);
  if (pk.mode === 'solo') {
    const ids = [...new Set([...pk.participants, ...Object.keys(pk.points)])];
    const ranking = ids.map((userId) => ({ userId, points: pk.points[userId] ?? 0 })).sort((a, b) => b.points - a.points);
    const top = ranking[0]?.points ?? 0;
    const winners = top > 0 ? ranking.filter((r) => r.points === top).map((r) => r.userId) : [];
    const diff = winners.length === 1 ? top - (ranking[1]?.points ?? 0) : 0;
    return { winner: null, winners, red: 0, blue: 0, diff, validGifts, ranking, ...computeCrowns(pk, null, winners), awards: computeAwards(pk) };
  }
  const winner: TeamId | 'tie' = red.score === blue.score ? 'tie' : red.score > blue.score ? 'red' : 'blue';
  if (pk.kind === 'cross') {
    // One entry per person per room: keys are `<room>|<user>`.
    const ranking = Object.entries(pk.points)
      .map(([key, points]) => {
        const [roomId, userId] = key.split('|');
        return { userId, points, teamId: pk.teams.find((t) => t.roomId === roomId)?.id };
      })
      .sort((a, b) => b.points - a.points);
    return { winner, winners: [], red: red.score, blue: blue.score, diff: Math.abs(red.score - blue.score), validGifts, ranking, ...computeCrowns(pk, winner, []), awards: computeAwards(pk) };
  }
  const teamByUser: Record<string, TeamId> = {};
  pk.teams.forEach((t) => t.members.forEach((m) => (teamByUser[m] = t.id)));
  pk.records.forEach((r) => r.teamId && (teamByUser[r.recipientId] ??= r.teamId));
  const ids = [...new Set([...pk.teams.flatMap((t) => t.members), ...Object.keys(pk.points)])];
  const ranking = ids.map((userId) => ({ userId, points: pk.points[userId] ?? 0, teamId: teamByUser[userId] })).sort((a, b) => b.points - a.points);
  return { winner, winners: [], red: red.score, blue: blue.score, diff: Math.abs(red.score - blue.score), validGifts, ranking, ...computeCrowns(pk, winner, []), awards: computeAwards(pk) };
}

/** Runs once per PK: only an active PK can be finalized, and the result is written in the same step. */
function finalize(pkId: string) {
  const pk = byId(pkId);
  if (!pk || pk.status !== 'active') return;
  stop(pkId);
  const result = computeResult(pk);
  put({ ...pk, status: 'done', result });
  log('Sistem', 'PK tamamlandı', pk.id, pk.mode === 'solo' ? `kazanan: ${result.winners.map(nameOf).join(', ') || 'yok'}` : `${result.red} - ${result.blue}`);
}

/** Test/admin: end now through the same server path (no client-decided result). */
export function finishNow(pkId: string, actor = 'Sen (yönetici)') {
  const pk = byId(pkId);
  if (!pk || pk.status !== 'active') return;
  log(actor, 'Süreyi bitirdi (test)', pk.id);
  put({ ...pk, endAt: Date.now() });
  finalize(pkId);
}

/**
 * Cancel by a moderator or because a room closed. Policy: no winner; points are void; gifts already
 * delivered stay delivered (recipients received them) and are not refunded.
 */
export function cancelPk(pkId: string, reason: string, actor = 'Sen (moderatör)') {
  const pk = byId(pkId);
  if (!pk || !OPEN.includes(pk.status)) return;
  stop(pkId);
  put({ ...pk, status: 'cancelled', cancelReason: reason });
  log(actor, 'PK iptal edildi', pk.id, reason);
}

// --- Server PK (live mode) -----------------------------------------------------------------------
/**
 * A PK from the server (server/api/pk.mjs) as a session of this store, so the boards, result and crowns draw it
 * like any other. `toLocal` maps server ids (mine → 'me'); `skew` is the server's clock minus this phone's. The
 * server sends points per sender → recipient: one verified record each, `count` gifts. Every phone gets the same
 * rows, so computeResult gives everyone the same result.
 */
export function serverPkSession(v: ServerPk, toLocal: (id: string) => string, skew: number, now = Date.now()): PkSession {
  const startAt = Date.parse(v.startAt) - skew;
  const endAt = Date.parse(v.endAt) - skew;
  const records: PkRecord[] = v.pairs.map((p) => ({
    txId: `${p.from}>${p.to}`,
    teamId: p.team ?? undefined,
    senderId: toLocal(p.from),
    recipientId: toLocal(p.to),
    giftId: '',
    coins: p.points,
    points: p.points,
    at: startAt,
    status: 'Doğrulandı',
    count: p.gifts,
  }));
  const points: Record<string, number> = {};
  records.forEach((r) => (points[r.recipientId] = (points[r.recipientId] ?? 0) + r.points));
  const score = (id: TeamId) => records.filter((r) => r.teamId === id).reduce((n, r) => n + r.points, 0);
  const [red, blue] = teams(v.room, v.room, v.red.map(toLocal), v.blue.map(toLocal));
  const status: PkStatus = v.status === 'cancelled' ? 'cancelled' : v.status === 'done' ? 'done' : now < startAt ? 'prep' : 'active';
  const pk: PkSession = {
    id: `SPK-${v.id}`,
    kind: 'room',
    mode: v.mode,
    status,
    roomId: v.room,
    durationMin: v.durationMin as PkDuration,
    configVersion: 0,
    giftPoints: {},
    teams: [{ ...red, score: score('red') }, { ...blue, score: score('blue') }],
    participants: v.mode === 'solo' ? v.participants.map(toLocal) : [],
    ...(v.mode === 'team' && v.out?.length ? { out: v.out.map(toLocal) } : {}),
    points,
    createdAt: startAt,
    startAt,
    endAt,
    records,
    ...(status === 'cancelled' ? { cancelReason: 'Oda yönetimi PK’yı iptal etti.' } : {}),
  };
  return status === 'done' ? { ...pk, result: computeResult(pk) } : pk;
}

/** The server's answer for one room: its PK replaces the one held for that room (null: it has none now). */
export function applyServerPk(roomId: string, pk: PkSession | null) {
  const held = state.sessions.filter((x) => x.id.startsWith('SPK-') && x.roomId === roomId);
  if (pk ? held.length === 1 && JSON.stringify(held[0]) === JSON.stringify(pk) : !held.length) return;
  emit({ sessions: [...(pk ? [pk] : []), ...state.sessions.filter((x) => !held.includes(x) && x.id !== pk?.id)] });
}

/**
 * Odalar arası PK from the server (server/api/pk-cross.mjs) as a session of this store: the inviting room is Red,
 * the invited one Blue, each room's score its own gifts. Points per person are kept per room (`pointKey`). The
 * rooms must already be known (lib/live roomOf) for their names. `skew` as in serverPkSession.
 */
export function serverCrossSession(v: ServerCrossPk, toLocal: (id: string) => string, skew: number, now = Date.now()): PkSession {
  const at = (iso: string | null) => (iso ? Date.parse(iso) - skew : undefined);
  const red = v.red.room?.id ?? '';
  const blue = v.blue.room?.id ?? '';
  const startAt = at(v.startAt);
  const createdAt = at(v.createdAt) ?? now;
  const records: PkRecord[] = v.pairs.map((p) => ({
    txId: `${p.side}:${p.from}>${p.to}`,
    teamId: p.side,
    senderId: toLocal(p.from),
    recipientId: toLocal(p.to),
    giftId: '',
    coins: p.points,
    points: p.points,
    at: startAt ?? createdAt,
    status: 'Doğrulandı',
    count: p.gifts,
  }));
  const points: Record<string, number> = {};
  records.forEach((r) => {
    const key = `${r.teamId === 'red' ? red : blue}|${r.recipientId}`;
    points[key] = (points[key] ?? 0) + r.points;
  });
  const [r, b] = teams(red, blue, [], []);
  const status: PkStatus = v.status === 'invite' ? 'invite' : v.status === 'active' ? (startAt !== undefined && now < startAt ? 'prep' : 'active') : v.status === 'done' ? 'done' : 'cancelled';
  const by = v.endedRoom ? roomTitle(v.endedRoom) : 'Oda yönetimi';
  const cancelReason =
    v.status === 'declined'
      ? `${roomTitle(blue)} daveti reddetti. PK başlamadı.`
      : v.status === 'expired'
        ? 'Rakip oda zamanında yanıt vermedi. PK başlamadı.'
        : v.status !== 'cancelled'
          ? undefined
          : v.reason === 'room_closed'
            ? `${by} kapandı; PK ${v.startAt ? 'bitti' : 'başlamadı'}.`
            : v.startAt
              ? `${by} PK’yı erken bitirdi.`
              : `${by} daveti geri aldı. PK başlamadı.`;
  const pk: PkSession = {
    id: `XPK-${v.id}`,
    kind: 'cross',
    mode: 'team',
    status,
    roomId: red,
    opponentRoomId: blue,
    durationMin: v.durationMin as PkDuration,
    configVersion: 0,
    giftPoints: {},
    teams: [
      { ...r, score: v.red.score },
      { ...b, score: v.blue.score },
    ],
    participants: [],
    points,
    createdAt,
    records,
    ...(status === 'invite' ? { inviteExpiresAt: at(v.inviteExpiresAt) } : {}),
    ...(startAt !== undefined ? { startAt, endAt: at(v.endAt) } : {}),
    ...(cancelReason ? { cancelReason } : {}),
  };
  return status === 'done' ? { ...pk, result: computeResult(pk) } : pk;
}

/** The server's cross-room PK for one room replaces the one held for it (null: none); newest first, by start. */
export function applyServerCrossPk(roomId: string, pk: PkSession | null) {
  const held = state.sessions.filter((x) => x.id.startsWith('XPK-') && (x.roomId === roomId || x.opponentRoomId === roomId));
  if (pk ? held.length === 1 && JSON.stringify(held[0]) === JSON.stringify(pk) : !held.length) return;
  const rest = state.sessions.filter((x) => !held.includes(x) && x.id !== pk?.id);
  // Sorted, so the room's newest PK of either kind (Oda içi or this) is the one the room screen shows last.
  emit({ sessions: (pk ? [pk, ...rest] : rest).sort((a, b) => b.createdAt - a.createdAt) });
}

export const roomTitle = (id: string) => (id === 'yeni' ? 'Benim Odam' : (roomById(id)?.title ?? id));
/** Demo rooms to invite; none in live mode, where the server lists them (lib/live/pk useCrossPkRooms). */
export const invitableRooms = (roomId: string) => (liveBuild() ? [] : ROOMS.filter((r) => r.id !== roomId && !pkOfRoom(r.id)));

/** Biggest supporters by PK points, for one team or (Normal PK) one recipient or the whole PK. */
export function topSupporters(pk: PkSession, filter?: { teamId?: TeamId; recipientId?: string }, n = 3) {
  const totals: Record<string, number> = {};
  pk.records
    .filter((r) => r.status === 'Doğrulandı' && (!filter?.teamId || r.teamId === filter.teamId) && (!filter?.recipientId || r.recipientId === filter.recipientId))
    .forEach((r) => (totals[r.senderId] = (totals[r.senderId] ?? 0) + r.points));
  return Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
}
/** Normal PK live ranking. */
export const liveRanking = (pk: PkSession) =>
  [...new Set([...pk.participants, ...Object.keys(pk.points)])].map((userId) => ({ userId, points: pk.points[userId] ?? 0 })).sort((a, b) => b.points - a.points);

// --- Points pill under a seat --------------------------------------------------------------------
/** Between the gift icon and the number. */
export const PILL_GAP = 2;
/**
 * A generous width per character (em) of the pill's face, Plus Jakarta Sans ExtraBold: its digits are 0.6 em, '.' 0.41,
 * 'k' 0.55, 'm' 0.85. Counting every character this wide leaves the number room on every phone; the text also shrinks
 * itself rather than ever being cut (an earlier pill measured to the pixel showed "61.9…" on a phone).
 */
export const CHAR_EM = 0.66;

export type PkPillBox = {
  /** The pill's own width: fixed for the seat, whatever the score, so nothing moves as the points grow. */
  width: number;
  /** Its height (the line the stage keeps under every name is lib/seat-fit PK_LINE). */
  height: number;
  /** Text size and side padding. */
  size: number;
  pad: number;
  /** Whether the gift icon goes before the number. */
  icon: boolean;
  /** How many characters the number may have (lib/compact compactFit). */
  chars: number;
};

/**
 * The points' text size: fixed, on every seat and phone (Güncelleme 7, madde 13: on some phones the number shrank until
 * it couldn't be read). It doesn't grow with the phone's text size either (the seats and their points line don't), and
 * it never shrinks to fit: the pill picks a short enough form instead.
 */
export const PK_TEXT = 12;

/**
 * The points pill under a seat `slot` px wide. It is as wide as the seat allows (up to 72 px) and keeps that width: a
 * growing score never widens it, never pushes the seats apart and never gets cut. The number is always the short form
 * (61.9k, 1.25m) in PK_TEXT: as many decimals as fit, else none. The gift icon comes only where five characters
 * (61.9k) still fit beside it. A narrow pill keeps less side padding, so even the narrowest seat holds four (169k); eight
 * across on a 320 px phone (37 px) it takes the seat's whole width.
 */
export function pkPillBox(slot: number): PkPillBox {
  const width = Math.max(30, Math.min(72, slot < 40 ? Math.min(Math.floor(slot), 36) : Math.floor(slot) - 4));
  const size = PK_TEXT;
  const pad = width >= 60 ? 5 : width >= 44 ? 3 : 1;
  const per = CHAR_EM * size;
  const inner = width - 2 - 2 * pad;
  const icon = inner - size - PILL_GAP >= 5 * per;
  const chars = Math.max(3, Math.floor((icon ? inner - size - PILL_GAP : inner) / per));
  // As tall as the points line under the name (lib/seat-fit PK_LINE, 15 px).
  return { width, height: 15, size, pad, icon, chars };
}
/** The score as the pill shows it: 940, 61.99k (or 61.9k, 61k where fewer characters fit), 1.25m. */
export const pkPointsText = (value: number, chars: number) => compactFit(Math.max(0, value), chars);

/** `#rrggbb` of `tint` at `alpha` laid over the solid `base`: a see-through colour made solid. */
export function tintOver(base: string, tint: string, alpha: number): string {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [a, b] = [rgb(base), rgb(tint)];
  return `#${a.map((c, i) => Math.round(c + (b[i] - c) * alpha).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}
/** The dark the points pill's gold tint is laid over: the pill is opaque, so a lower row's crown under it is covered. */
export const PILL_BASE = '#1A1024';
/** The pill's gold (colors.gold). */
const PILL_GOLD = '#F6BD60';
/** The points pill's fill: its gold tint (18%; 30% after a big gift) over PILL_BASE, solid. */
export const pkPillFill = (big = false) => tintOver(PILL_BASE, PILL_GOLD, big ? 0.3 : 0.18);

/** Test support. */
export function resetPk() {
  timers.forEach((list) => list.forEach(clearTimeout));
  timers.clear();
  drafts.clear();
  state = initial();
}
