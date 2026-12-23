// Live mode (lib/live): Aile on the server (server/api/families.mjs, family-more.mjs, family-manage.mjs). Families,
// members, requests, the family chat, the daily tasks, the weekly chests and the pairs are the server's; the screens
// (app/aile, app/kabile/*) show what it answers. Faz 1 (docs/AILE_SISTEMI_PLAN.md): the profile and look, four ways
// in, five ranks, handing over, disbanding, the invite link and the history. An older server sends none of Faz 1's
// fields: each is read with a fallback, so the screens still open.
// Only lib/api and data/mock are used, so the unit tests can run this under Node.
import * as api from '@/lib/api';
import { openLocal, sendFile, type LocalFile, type Sent } from '@/lib/file-upload';
import { raw } from '@/lib/i18n';
import { putServerUser } from '@/data/mock';

export type FamilyRole = 'owner' | 'helper' | 'member';
/** Five ranks, highest first (server family-rules.mjs FAMILY_RANKS). */
export type FamilyRank = 'reis' | 'yardimci' | 'yonetici' | 'kidemli' | 'uye';
export const RANKS: FamilyRank[] = ['reis', 'yardimci', 'yonetici', 'kidemli', 'uye'];
export const RANK_NAME: Record<FamilyRank, string> = {
  reis: 'Aile Reisi',
  yardimci: 'Reis Yardımcısı',
  yonetici: 'Aile Yöneticisi',
  kidemli: 'Kıdemli Üye',
  uye: 'Aile Üyesi',
};
export const rankStep = (r: FamilyRank) => RANKS.indexOf(r) + 1;
/** The rank an older server's role means. */
export const rankOfRole = (role: FamilyRole): FamilyRank => (role === 'owner' ? 'reis' : role === 'helper' ? 'yardimci' : 'uye');
/** Who may come in: open (at once), approve (a manager accepts), invite (invites and the link only), closed (nobody now). */
export type FamilyAccess = 'open' | 'approve' | 'invite' | 'closed';
export const ACCESS_NAME: Record<FamilyAccess, string> = {
  open: 'Herkese açık',
  approve: 'Başvuruyla',
  invite: 'Yalnız davetle',
  closed: 'Geçici kapalı',
};

export type FamilyPerson = {
  id: string;
  name: string;
  avatarUrl: string | null;
  gender: 'Kadın' | 'Erkek' | null;
};
export type FamilyConditions = {
  minLevel: number;
  minDays: number;
  language: string | null;
  country: string | null;
};
export type LiveFamily = {
  id: string;
  name: string;
  announcement: string;
  joinMode: 'open' | 'approve';
  leader: { id: string; name: string; avatarUrl: string | null };
  members: number;
  power: number;
  weekly: number;
  /** The week's points (Aile sıralaması, owners 21 Dec 2026): in the lists only; missing from an older server. */
  points?: number;
  level: number;
  capacity: number;
  createdAt: string;
  /** The leader's short tag beside the name ('' none) and the family's theme (data/kabile KABILE_THEMES). */
  tag: string;
  theme: string;
  // Faz 1 (an older server: the fallbacks in normalize).
  access: FamilyAccess;
  slogan: string;
  description: string;
  category: string;
  language: string;
  country: string;
  interests: string[];
  emblem: string;
  color: string;
  coverUrl: string | null;
  conditions: FamilyConditions;
  status: 'active' | 'restricted' | 'suspended';
  disbandAt: string | null;
  /** Members seen in the app this week (0 when not counted). */
  active: number;
  // Faz 3 (the new levels on): the experience, its level's name and steps, the union points, the activity status.
  // levelName null: the new levels are off (or an older server), the level is the gift power's.
  xp: number;
  abp: number;
  levelName: string | null;
  xpFrom: number | null;
  xpNext: number | null;
  activity: FamilyActivity | null;
  // Faz 5: the pieces the family wears and whether the ecosystem (Hazine, Anıt, koleksiyon) is on.
  equipped: Worn;
  eco: boolean;
};
/** A worn piece as drawn: its name, art (a 3D icon name or an emoji) and two colours. */
export type WornPiece = { id: string; name: string; art: string; colors: [string, string] };
export type Worn = Partial<Record<'badge' | 'frame' | 'chat_theme' | 'medal' | 'title', WornPiece>>;
export type FamilyActivity = 'cok_aktif' | 'aktif' | 'sakin' | 'hareketsiz';
export const ACTIVITY_NAME: Record<FamilyActivity, string> = { cok_aktif: 'Çok Aktif', aktif: 'Aktif', sakin: 'Sakin', hareketsiz: 'Hareketsiz' };
const ACTIVITIES = Object.keys(ACTIVITY_NAME) as FamilyActivity[];
export type FamilyMember = FamilyPerson & {
  role: FamilyRole;
  rank: FamilyRank;
  joinedAt: string;
  weekly: number;
};
export type FamilyRankInfo = { id: FamilyRank; name: string; quota: number };
/** What my rank may do in my family (Canlı ayarlar › Aile yetkileri), plus the leader's own two. */
export type FamilyMay = {
  profile: boolean;
  announce: boolean;
  members: boolean;
  link: boolean;
  ranks: boolean;
  kick: boolean;
  log: boolean;
  chat: boolean;
  rooms: boolean;
  challenge: boolean;
  treasury: boolean;
  transfer: boolean;
  disband: boolean;
};
export type FamilyOffer = {
  id: string;
  family: { id: string; name: string };
  from: { id: string; name: string };
  expiresAt: string;
};
/** `leaveDays`: how long I'd wait to join another family if I left this one (a streamer); an older server sends none. */
export type FamilyDetail = {
  family: LiveFamily | null;
  members: FamilyMember[];
  myRole: FamilyRole | null;
  myRank: FamilyRank | null;
  requested: boolean;
  requests: (FamilyPerson & { at: string; note: string })[];
  rejoinAt?: string | null;
  leaveDays?: number | null;
  /** Everyone's short wait after leaving, in hours (null: none). */
  leaveHours: number | null;
  ranks: FamilyRankInfo[];
  may: FamilyMay;
  quotas: Partial<Record<FamilyRank, { used: number; max: number }>>;
  /** My open offer of the family to someone (the leader's). */
  transfer: {
    id: string;
    to: { id: string; name: string };
    expiresAt: string;
  } | null;
  /** An offer to me to lead a family. */
  offer: FamilyOffer | null;
  /** My family chat's unread lines (Faz 2; an older server: 0). */
  unread: number;
};
export type FamilyMessage = {
  id: string;
  author: FamilyPerson;
  text: string;
  createdAt: string;
};

export const ROLE_NAME: Record<FamilyRole, string> = {
  owner: 'Lider',
  helper: 'Yardımcı',
  member: 'Üye',
};

const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const oneOf = <T extends string>(v: unknown, xs: readonly T[], d: T): T => (typeof v === 'string' && (xs as readonly string[]).includes(v) ? (v as T) : d);
const ACCESS: FamilyAccess[] = ['open', 'approve', 'invite', 'closed'];

/** A family as the server sent it, with Faz 1's fields filled in when an older server left them out. */
export function normalizeFamily(f: LiveFamily): LiveFamily {
  const x = f as Partial<LiveFamily> & Record<string, unknown>;
  const c = (x.conditions ?? {}) as Partial<FamilyConditions>;
  return {
    ...f,
    tag: str(x.tag),
    theme: str(x.theme, 'gece'),
    access: oneOf(x.access, ACCESS, x.joinMode === 'open' ? 'open' : 'approve'),
    slogan: str(x.slogan),
    description: str(x.description),
    category: str(x.category),
    language: str(x.language, raw('Türkçe')),
    country: str(x.country, 'TR'),
    interests: Array.isArray(x.interests) ? x.interests.filter((i): i is string => typeof i === 'string') : [],
    emblem: str(x.emblem, 'cadir'),
    color: str(x.color, 'turkuaz'),
    coverUrl: typeof x.coverUrl === 'string' ? x.coverUrl : null,
    conditions: {
      minLevel: num(c.minLevel),
      minDays: num(c.minDays),
      language: typeof c.language === 'string' ? c.language : null,
      country: typeof c.country === 'string' ? c.country : null,
    },
    status: oneOf(x.status, ['active', 'restricted', 'suspended'] as const, 'active'),
    disbandAt: typeof x.disbandAt === 'string' ? x.disbandAt : null,
    active: num(x.active),
    xp: num(x.xp),
    abp: num(x.abp),
    levelName: typeof x.levelName === 'string' && x.levelName ? x.levelName : null,
    xpFrom: typeof x.xpFrom === 'number' ? x.xpFrom : null,
    xpNext: typeof x.xpNext === 'number' ? x.xpNext : null,
    activity: typeof x.activity === 'string' && (ACTIVITIES as string[]).includes(x.activity) ? (x.activity as FamilyActivity) : null,
    equipped: wornOf(x.equipped),
    eco: x.eco === true,
  };
}
const HEX = /^#[0-9A-Fa-f]{6}$/;
/** Worn pieces from the server, each checked (a malformed one is left out). */
export function wornOf(v: unknown): Worn {
  const out: Worn = {};
  if (!v || typeof v !== 'object') return out;
  for (const [slot, p] of Object.entries(v as Record<string, unknown>)) {
    if (!['badge', 'frame', 'chat_theme', 'medal', 'title'].includes(slot) || !p || typeof p !== 'object') continue;
    const x = p as Record<string, unknown>;
    const colors = Array.isArray(x.colors) && x.colors.length === 2 && x.colors.every((c) => typeof c === 'string' && HEX.test(c)) ? (x.colors as [string, string]) : null;
    if (typeof x.id === 'string' && typeof x.name === 'string' && colors) out[slot as keyof Worn] = { id: x.id, name: x.name, art: typeof x.art === 'string' ? x.art : 'trophy', colors };
  }
  return out;
}
const NO_MAY: FamilyMay = {
  profile: false,
  announce: false,
  members: false,
  link: false,
  ranks: false,
  kick: false,
  log: false,
  chat: false,
  rooms: false,
  challenge: false,
  treasury: false,
  transfer: false,
  disband: false,
};

/** What this phone knows about a person, so their profile opens with their name and photo. */
function know(p: FamilyPerson) {
  putServerUser({
    id: p.id,
    name: p.name,
    ...(p.avatarUrl && { avatar: p.avatarUrl }),
    ...(p.gender && { gender: p.gender }),
  });
}

/** Keşfet's tabs (no tab: the week's families by gifts, as older apps see them). */
export type FamilyTab = 'suggested' | 'weekly' | 'rising' | 'new' | 'friends';
export const families = async (q = '', tab?: FamilyTab) => {
  const qs = [q.trim() && `q=${encodeURIComponent(q.trim())}`, tab && `tab=${tab}`].filter(Boolean).join('&');
  const r = await api.apiRequest<{
    families: LiveFamily[];
    mine: string | null;
    /** What founding one costs now (live familyFoundPrice; older servers: none). */ foundPrice?: number;
    more?: boolean;
  }>('GET', `/api/families${qs ? `?${qs}` : ''}`);
  return {
    ...r,
    families: (Array.isArray(r.families) ? r.families : []).map(normalizeFamily),
  };
};

/** A family (no id: mine; family null when I have none), its members, and the requests when my rank may answer them. */
export async function family(id?: string): Promise<FamilyDetail> {
  const r = await api.apiRequest<FamilyDetail>('GET', `/api/family${id ? `?id=${encodeURIComponent(id)}` : ''}`);
  const members = (Array.isArray(r.members) ? r.members : []).map((m) => ({
    ...m,
    rank: oneOf(m.rank, RANKS, rankOfRole(m.role)),
  }));
  const requests = (Array.isArray(r.requests) ? r.requests : []).map((q) => ({
    ...q,
    note: str(q.note),
  }));
  members.forEach(know);
  requests.forEach(know);
  const myRank = r.myRole ? oneOf(r.myRank, RANKS, rankOfRole(r.myRole)) : null;
  // An older server sends no permissions: the old rules (the leader and helpers manage).
  const old = myRank === 'reis' || myRank === 'yardimci';
  const may =
    r.may && typeof r.may === 'object'
      ? { ...NO_MAY, ...r.may }
      : {
          ...NO_MAY,
          profile: myRank === 'reis',
          announce: old,
          members: old,
          ranks: myRank === 'reis',
          kick: old,
          transfer: myRank === 'reis',
        };
  return {
    ...r,
    family: r.family ? normalizeFamily(r.family) : null,
    members,
    requests,
    myRank,
    leaveHours: typeof r.leaveHours === 'number' ? r.leaveHours : null,
    ranks: Array.isArray(r.ranks) && r.ranks.length === 5 ? r.ranks : RANKS.map((id) => ({ id, name: RANK_NAME[id], quota: 0 })),
    may,
    quotas: r.quotas && typeof r.quotas === 'object' ? r.quotas : {},
    transfer: r.transfer ?? null,
    offer: r.offer ?? null,
    unread: typeof r.unread === 'number' && r.unread >= 0 ? r.unread : 0,
  };
}

/** The profile a founding (or Aile ayarları) sends; every field is optional. */
export type FamilyProfile = {
  tag?: string;
  slogan?: string;
  description?: string;
  category?: string;
  language?: string;
  country?: string;
  interests?: string[];
  emblem?: string;
  color?: string;
  access?: FamilyAccess;
};
/** Founding a family takes the fee once, even when the request is sent again (`ref`). */
/** `price`: the fee the screen showed (the server refuses with price_changed if it moved). */
export const create = (name: string, ref: string, price?: number, profile: FamilyProfile = {}) =>
  api.apiRequest<{ family: LiveFamily | null; user: api.ServerUser }>('POST', '/api/families', { name, ref, ...(price !== undefined && { price }), ...profile });
export const join = (id: string, on = true, note?: string) => api.apiRequest<{ joined?: boolean; requested?: boolean }>('POST', '/api/family/join', { id, join: on, ...(note ? { note } : {}) });
export const answer = (userId: string, accept: boolean) =>
  api.apiRequest<{ members: FamilyMember[] }>('POST', '/api/family/request', {
    userId,
    accept,
  });
export const leave = () => api.apiRequest<{ left: true; rejoinAt?: string | null }>('POST', '/api/family/leave', {});
export const kick = (userId: string, reason?: string) =>
  api.apiRequest<{ members: FamilyMember[] }>('POST', '/api/family/kick', {
    userId,
    ...(reason ? { reason } : {}),
  });
export const setRole = (userId: string, role: FamilyRole) =>
  api.apiRequest<{ members: FamilyMember[] }>('POST', '/api/family/role', {
    userId,
    role,
  });
export type FamilySettings = FamilyProfile & {
  announcement?: string;
  joinMode?: 'open' | 'approve';
  theme?: string;
  name?: string;
  minLevel?: number;
  minDays?: number;
  joinLanguage?: string | null;
  joinCountry?: string | null;
};
export const settings = (s: FamilySettings) => api.apiRequest<{ family: LiveFamily }>('POST', '/api/family/settings', s).then((r) => ({ family: normalizeFamily(r.family) }));

// --- Faz 1 (family-manage.mjs) ---
export type FoundCondition = {
  id: 'level' | 'age' | 'penalty' | 'family' | 'wait' | string;
  label: string;
  ok: boolean;
  need?: number;
  have?: number | null;
  until?: string | null;
};
export type FoundCheck = {
  price: number;
  ok: boolean;
  conditions: FoundCondition[];
  categories: string[];
};
export const foundCheck = () =>
  api.apiRequest<FoundCheck>('GET', '/api/family/found-check').then((r) => ({
    price: num(r.price),
    ok: !!r.ok,
    conditions: Array.isArray(r.conditions) ? r.conditions.filter((c) => c && typeof c.label === 'string') : [],
    categories: Array.isArray(r.categories) ? r.categories.filter((c): c is string => typeof c === 'string') : [],
  }));
export const setRank = (userId: string, rank: FamilyRank) =>
  api.apiRequest<{ members: FamilyMember[] }>('POST', '/api/family/rank', {
    userId,
    rank,
  });
export const transfer = (userId: string) =>
  api.apiRequest<{
    transfer: {
      id: string;
      to: { id: string; name: string };
      expiresAt: string;
    };
  }>('POST', '/api/family/transfer', { userId });
export const answerTransfer = (accept: boolean) => api.apiRequest<{ family: LiveFamily | null }>('POST', '/api/family/transfer/answer', { accept });
export const cancelTransfer = () => api.apiRequest<{ ok: true }>('POST', '/api/family/transfer/cancel', {});
/** Disbanding: the leader types the family's name; it closes after the server's hours unless taken back. */
export const disband = (name: string) =>
  api.apiRequest<{ disbandAt: string }>('POST', '/api/family/disband', {
    name,
  });
export const cancelDisband = () => api.apiRequest<{ ok: true }>('POST', '/api/family/disband/cancel', {});
/** The family's invite code (renew: a new one, the old one stops working). */
export const link = (renew = false) => api.apiRequest<{ code: string; expiresAt: string }>('POST', '/api/family/link', renew ? { renew: true } : {});
/** An 8-letter invite code someone typed or opened. */
export const isCode = (s: string) => /^[A-HJ-NP-Za-hj-np-z2-9]{8}$/.test(s.trim());
export const linkInfo = (code: string) =>
  api
    .apiRequest<{ family: LiveFamily; code: string; expiresAt: string }>('GET', `/api/family/link?code=${encodeURIComponent(code.trim().toUpperCase())}`)
    .then((r) => ({ ...r, family: normalizeFamily(r.family) }));
export const joinByLink = (code: string) =>
  api.apiRequest<{ joined: true }>('POST', '/api/family/link/join', {
    code: code.trim().toUpperCase(),
  });
export type FamilyLogEntry = {
  id: string;
  kind: string;
  at: string;
  actor: { id: string; name: string } | null;
  target: { id: string; name: string } | null;
  detail: Record<string, unknown>;
  family?: { id: string; name: string };
};
export const log = (manage = false, before?: string) =>
  api
    .apiRequest<{ entries: FamilyLogEntry[]; more: boolean }>('GET', `/api/family/log?${[manage && 'scope=manage', before && `before=${encodeURIComponent(before)}`].filter(Boolean).join('&')}`)
    .then((r) => ({
      entries: Array.isArray(r.entries) ? r.entries : [],
      more: !!r.more,
    }));
export const history = () => api.apiRequest<{ entries: FamilyLogEntry[] }>('GET', '/api/family/history').then((r) => (Array.isArray(r.entries) ? r.entries : []));
export const setCover = (url: string | null) => api.apiRequest<{ family: LiveFamily }>('POST', '/api/family/cover', { url }).then((r) => ({ family: normalizeFamily(r.family) }));

/** One line of the family's history in plain words. */
export function logText(e: FamilyLogEntry, rankName: (r: FamilyRank) => string = (r) => RANK_NAME[r]): string {
  const a = e.actor?.name ?? 'Biri';
  const t = e.target?.name ?? 'biri';
  const d = e.detail ?? {};
  switch (e.kind) {
    case 'created':
      return `${a} aileyi kurdu`;
    case 'joined':
      return d.via === 'invite' ? `${t} davetle katıldı` : d.via === 'link' ? `${t} davet bağlantısıyla katıldı` : d.via === 'request' ? `${t} başvurusu kabul edildi, katıldı` : `${t} aileye katıldı`;
    case 'left':
      return d.closed ? `${t} aile kapanınca ayrıldı` : `${t} aileden ayrıldı`;
    case 'removed':
      return `${t} aileden çıkarıldı`;
    case 'kicked':
      return `${a}, ${t} kişisini çıkardı${typeof d.reason === 'string' && d.reason ? `: ${d.reason}` : ''}`;
    case 'rank':
      return `${t} artık ${rankName(oneOf(d.to, RANKS, 'uye'))}`;
    case 'leader':
      return `${t} ailenin yeni reisi`;
    case 'transfer_offered':
      return `${a}, reisliği ${t} kişisine teklif etti`;
    case 'transfer_declined':
      return `${a} reislik teklifini kabul etmedi`;
    case 'transfer_cancelled':
      return `${a} reislik teklifini geri aldı`;
    case 'disband_started':
      return `${a} aileyi dağıtmaya karar verdi`;
    case 'disband_cancelled':
      return `${a} dağıtmaktan vazgeçti`;
    case 'closed':
      return 'Aile kapandı';
    case 'profile':
      return `${a} aileyi düzenledi`;
    case 'link':
      return `${a} yeni davet bağlantısı aldı`;
    case 'request_declined':
      return `${a}, ${t} başvurusunu kabul etmedi`;
    // Aile Faz 2: the chat and the family's rooms.
    case 'chat_deleted':
      return `${a}, ${e.target ? `${t} kişisinin` : 'Aile Asistanı’nın'} bir mesajını sildi`;
    case 'muted':
      return `${a}, ${t} kişisini sohbette ${typeof d.hours === 'number' ? `${d.hours} saat ` : ''}susturdu${typeof d.reason === 'string' && d.reason ? `: ${d.reason}` : ''}`;
    case 'unmuted':
      return `${a}, ${t} kişisinin susturmasını kaldırdı`;
    case 'room_linked':
      return `${a}, ${typeof d.title === 'string' && d.title ? `“${d.title}”` : 'bir odayı'} ${d.kind === 'uyeler' ? 'yalnız üyelere açık oda olarak ' : d.kind === 'etkinlik' ? 'etkinlik odası olarak ' : d.kind === 'genel' ? 'aile odası olarak ' : ''}aileye bağladı`;
    case 'room_unlinked':
      return `${a}, ${typeof d.title === 'string' && d.title ? `“${d.title}”` : 'bir odayı'} aileden çıkardı`;
    default:
      return 'Ailede bir değişiklik oldu';
  }
}

/** A daily task as the server counted it today (Turkey's day) from what I really did. */
export type FamilyTask = {
  id: string;
  progress: number;
  goal: number;
  per: number;
  kind: 'count' | 'rate';
  done: boolean;
  points: number;
  doneBy: number;
  power?: number;
};
/** The points a task gives: the server's (Canlı ayarlar may change them), else the app's own; an older server says none. */
export const taskPower = (t: Pick<FamilyTask, 'power'>, own = 1) => (typeof t.power === 'number' && Number.isSafeInteger(t.power) && t.power >= 0 ? t.power : own);
export type FamilyChest = {
  id: string;
  need: number;
  coins: number;
  reached: boolean;
  claimed: boolean;
};
type Short = { id: string; name: string; avatarUrl: string | null };
/** GET /api/family/overview: my family's day and week. */
export type FamilyOverview = {
  tasks: FamilyTask[];
  me: { gifts: number; points: number };
  chests: FamilyChest[];
  week: { power: number; start: string };
  /** Always zero now (the owners, 29 Nov 2026: no weekly family bonus); kept for older apps. */
  bonus: { rate: number; pool: number };
  rank: number;
  room: { id: string; title: string; listeners: number } | null;
  highlights: (Short & { contribution: number })[];
  active: number;
  pairs: { a: Short; b: Short; kind: string; score: number }[];
  checkedIn: boolean;
  /** Birlikte oynuyor: the other members online now, and the open room each one is in (null: none). Older server: missing. */
  online?: (Short & { room: { id: string; title: string } | null })[];
  /** Everyone online beside me (online lists the first 20). Older server: missing. */
  onlineCount?: number;
};
export async function overview(): Promise<FamilyOverview> {
  const r = await api.apiRequest<FamilyOverview>('GET', '/api/family/overview');
  for (const x of [...r.highlights, ...r.pairs.flatMap((p) => [p.a, p.b])]) if (x) know({ ...x, gender: null });
  return r;
}
/** A member in Aile's "çevrim içi" window: online (room: the open room they are in, or null) or offline (lastSeenAt). */
export type PresenceMember = Short & { room: { id: string; title: string } | null; lastSeenAt: string | null };
/**
 * GET /api/family/presence: my family's other members, online first, then offline with when each was last on (null:
 * hidden by their privacy or mine). Malformed rows are dropped; null: an older server (404), the caller falls back.
 */
export async function presence(): Promise<{ online: PresenceMember[]; offline: PresenceMember[] } | null> {
  const r = await api.apiRequest<Obj>('GET', '/api/family/presence').catch((e: unknown) => {
    if ((e as { status?: number })?.status === 404) return null;
    throw e;
  });
  if (!r || typeof r !== 'object') return null;
  const member = (x: Obj): PresenceMember | null => {
    if (typeof x.id !== 'string') return null;
    const at = x.room && typeof x.room === 'object' ? (x.room as Obj) : null;
    const room = at && typeof at.id === 'string' ? { id: at.id, title: str(at.title) } : null;
    const m = { id: x.id, name: str(x.name), avatarUrl: typeof x.avatarUrl === 'string' ? x.avatarUrl : null, room, lastSeenAt: typeof x.lastSeenAt === 'string' ? x.lastSeenAt : null };
    know({ id: m.id, name: m.name, avatarUrl: m.avatarUrl, gender: null });
    return m;
  };
  const list = (v: unknown) => objs(v).map(member).filter((x): x is PresenceMember => !!x);
  return { online: list(r.online), offline: list(r.offline).map((x) => ({ ...x, room: null })) };
}
export const checkIn = () => api.apiRequest<{ checkedIn: true }>('POST', '/api/family/checkin', {});

/** An invite to a family (a manager sent it); accepting joins. */
export type FamilyInvite = { family: LiveFamily; by: Short; at: string };
/** Invites someone with no family to mine (a rank that may answer requests and invite). */
export const invite = (userId: string) => api.apiRequest<{ invited: true }>('POST', '/api/family/invite', { userId });
export async function invites(): Promise<FamilyInvite[]> {
  const r = await api.apiRequest<{ invites: FamilyInvite[] }>('GET', '/api/family/invites');
  r.invites.forEach((i) => know({ ...i.by, gender: null }));
  return r.invites.map((i) => ({ ...i, family: normalizeFamily(i.family) }));
}
export const answerInvite = (id: string, accept: boolean) =>
  api.apiRequest<{ joined: boolean }>('POST', '/api/family/invite/answer', {
    id,
    accept,
  });
/** Opens a weekly chest: reward coins (shop only), once per person and week; `ref` makes a retry safe. */
export const openChest = (chest: string, ref: string) => api.apiRequest<{ user: api.ServerUser; replay: boolean; coins: number }>('POST', '/api/family/chest', { chest, ref });

export async function chat(after?: string): Promise<FamilyMessage[]> {
  const r = await api.apiRequest<{ messages: FamilyMessage[] }>('GET', `/api/family/chat${after ? `?after=${encodeURIComponent(after)}` : ''}`);
  r.messages.forEach((m) => know(m.author));
  return r.messages;
}
export const say = (text: string) =>
  api
    .apiRequest<{ message: FamilyMessage }>('POST', '/api/family/chat', {
      text,
    })
    .then((r) => r.message);
// --- Faz 2: the family chat (server/api/family-chat.mjs) ---
export type ChatKind = 'text' | 'image' | 'voice' | 'room' | 'announcement' | 'gift' | 'assistant' | 'system';
/** A chat line as a newer app reads it (v=2). `author` null: Aile Asistanı or the system. */
export type ChatLine = {
  id: string;
  author: FamilyPerson | null;
  text: string;
  createdAt: string;
  kind: ChatKind;
  about: string | null;
  replyTo: { id: string; name: string; text: string } | null;
  media: { url: string; ms: number | null } | null;
  room: { id: string; title: string; open: boolean } | null;
  mentions: string[];
  pinned: boolean;
  deleted: boolean;
};
const KINDS: ChatKind[] = ['text', 'image', 'voice', 'room', 'announcement', 'gift', 'assistant', 'system'];
type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose | null => (v && typeof v === 'object' ? (v as Loose) : null);
/** A line as the server sent it, every field checked (a malformed one is dropped). */
export function chatLine(x: unknown): ChatLine | null {
  const m = obj(x);
  if (!m || typeof m.id !== 'string' || typeof m.createdAt !== 'string') return null;
  const a = obj(m.author);
  const rp = obj(m.replyTo);
  const md = obj(m.media);
  const rm = obj(m.room);
  return {
    id: m.id,
    author: a && typeof a.id === 'string' ? { id: a.id, name: str(a.name), avatarUrl: typeof a.avatarUrl === 'string' ? a.avatarUrl : null, gender: a.gender === 'Kadın' || a.gender === 'Erkek' ? a.gender : null } : null,
    text: str(m.text),
    createdAt: m.createdAt,
    kind: oneOf(m.kind, KINDS, 'text'),
    about: typeof m.about === 'string' ? m.about : null,
    replyTo: rp && typeof rp.id === 'string' ? { id: rp.id, name: str(rp.name), text: str(rp.text) } : null,
    media: md && typeof md.url === 'string' ? { url: md.url, ms: typeof md.ms === 'number' ? md.ms : null } : null,
    room: rm && typeof rm.id === 'string' ? { id: rm.id, title: str(rm.title), open: rm.open !== false } : null,
    mentions: Array.isArray(m.mentions) ? m.mentions.filter((i): i is string => typeof i === 'string') : [],
    pinned: m.pinned === true,
    deleted: m.deleted === true,
  };
}
const linesOf = (xs: unknown) => (Array.isArray(xs) ? xs : []).map(chatLine).filter((x): x is ChatLine => !!x);
export type ChatPage = { messages: ChatLine[]; pins: ChatLine[]; unread: number; mutedUntil: string | null };
/** The chat after `after` (new lines) or before `before` (older ones), with the pins and my unread count. */
export async function chatPage(opts: { after?: string; before?: string } = {}): Promise<ChatPage> {
  const qs = ['v=2', opts.after && `after=${encodeURIComponent(opts.after)}`, opts.before && `before=${encodeURIComponent(opts.before)}`].filter(Boolean).join('&');
  const r = await api.apiRequest<{ messages: unknown[]; pins?: unknown[]; unread?: number; mutedUntil?: string | null }>('GET', `/api/family/chat?${qs}`);
  const messages = linesOf(r.messages);
  messages.forEach((m) => m.author && know(m.author));
  return { messages, pins: linesOf(r.pins), unread: typeof r.unread === 'number' ? r.unread : 0, mutedUntil: typeof r.mutedUntil === 'string' ? r.mutedUntil : null };
}
/** Only my unread count: no line comes after the greatest id there can be. */
export const chatUnread = () => chatPage({ after: String(Number.MAX_SAFE_INTEGER) }).then((p) => p.unread);
export type ChatSend = { text?: string; replyTo?: string; image?: string; voice?: string; room?: string; mentions?: string[]; announce?: boolean };
export const send = (b: ChatSend) =>
  api.apiRequest<{ message: unknown }>('POST', '/api/family/chat', b).then((r) => {
    const m = chatLine(r.message);
    if (!m) throw new Error('Mesaj gönderilemedi');
    return m;
  });
/** A recorded voice note put in the app's storage for the family chat; resolves with its address for send({ voice }). */
/** A recorded voice note to the storage: the family chat's (familyvoice) or a direct message's (dmvoice, Sesli mesaj). */
export async function uploadVoice(uri: string, kind: 'familyvoice' | 'dmvoice' = 'familyvoice'): Promise<string> {
  let file: LocalFile;
  try {
    file = await openLocal(uri);
  } catch {
    throw new Error('Ses kaydı okunamadı. Yeniden kaydet.');
  }
  let target: Awaited<ReturnType<typeof api.uploadUrl>>;
  try {
    if (!file.size) throw new Error('Ses kaydı boş. Yeniden kaydet.');
    target = await api.uploadUrl(kind, 'audio/mp4', file.size);
    let res: Sent;
    try {
      res = await sendFile(file, target);
    } catch {
      throw new Error('Ses kaydı yüklenemedi. İnternetini kontrol edip tekrar dene.');
    }
    if (!res.ok) throw new Error(`Ses kaydı yüklenemedi (${res.refusal}). Tekrar dene.`);
  } finally {
    await file.release();
  }
  return target.publicUrl;
}
export const pin = (id: string, on = true) => api.apiRequest<{ pins: unknown[] }>('POST', '/api/family/chat/pin', { id, pin: on }).then((r) => linesOf(r.pins));
export const removeLine = (id: string) => api.apiRequest<{ ok: true }>('POST', '/api/family/chat/delete', { id });
export const markRead = (id: string) => api.apiRequest<{ unread: number }>('POST', '/api/family/chat/read', { id });
export const mute = (userId: string, hours: number, reason?: string) => api.apiRequest<{ until: string }>('POST', '/api/family/mute', { userId, hours, ...(reason ? { reason } : {}) });

/** A Rütbe arması as GET /api/family/rank-emblems has it for me: whether my Rütbe opens it, else from which tier. */
export type RankEmblem = { id: string; name: string; fromName: string | null; unlocked: boolean };
/** The Rütbe armaları section: my right's status (rank-core's names), from which tier it opens, each emblem. */
export type RankEmblems = { status: string; available: boolean; requiredRankName: string | null; emblems: RankEmblem[] };
/**
 * GET /api/family/rank-emblems read defensively: null for an older server or a malformed answer (then the section
 * hides); only the ids this app draws (`known`, data/family-look RANK_FAMILY_EMBLEMS), each once.
 */
export function parseRankEmblems(x: unknown, known: readonly string[]): RankEmblems | null {
  const o = x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
  if (!o || typeof o.status !== 'string' || !Array.isArray(o.emblems)) return null;
  const seen = new Set<string>();
  const emblems: RankEmblem[] = [];
  for (const e of o.emblems) {
    const r = e && typeof e === 'object' ? (e as Record<string, unknown>) : null;
    const id = typeof r?.id === 'string' ? r.id : '';
    if (!r || !known.includes(id) || seen.has(id)) continue;
    seen.add(id);
    emblems.push({ id, name: str(r.name, id), fromName: typeof r.fromName === 'string' && r.fromName ? r.fromName : null, unlocked: r.unlocked === true });
  }
  return { status: o.status, available: o.available === true, requiredRankName: typeof o.requiredRankName === 'string' && o.requiredRankName ? o.requiredRankName : null, emblems };
}
export const rankEmblems = (known: readonly string[]) => api.apiRequest<unknown>('GET', '/api/family/rank-emblems').then((r) => parseRankEmblems(r, known));
export const unmute = (userId: string) => api.apiRequest<{ ok: true }>('POST', '/api/family/unmute', { userId });

/** How the family may notify me, and whether my profile shows my family. */
export type FamilyPrefs = { chat: 'all' | 'mentions' | 'off'; announcements: boolean; assistant: boolean; showOnProfile: boolean };
export const PREFS_DEFAULT: FamilyPrefs = { chat: 'mentions', announcements: true, assistant: true, showOnProfile: true };
const prefsOf = (v: unknown): FamilyPrefs => {
  const p = obj(v) ?? {};
  return { chat: oneOf(p.chat, ['all', 'mentions', 'off'] as const, 'mentions'), announcements: p.announcements !== false, assistant: p.assistant !== false, showOnProfile: p.showOnProfile !== false };
};
export const prefs = () => api.apiRequest<{ prefs: unknown }>('GET', '/api/family/prefs').then((r) => prefsOf(r.prefs));
export const setPrefs = (p: Partial<FamilyPrefs>) => api.apiRequest<{ prefs: unknown }>('POST', '/api/family/prefs', p).then((r) => prefsOf(r.prefs));

// --- Faz 2: the family's rooms (server/api/family-rooms.mjs) ---
export type FamilyRoomKind = 'genel' | 'uyeler' | 'etkinlik';
export const ROOM_KIND_NAME: Record<FamilyRoomKind, string> = { genel: 'Aile odası', uyeler: 'Yalnız üyelere', etkinlik: 'Etkinlik odası' };
/** Aile Asistanı's kinds of line (server/api/family-rules.mjs ASSISTANT_KINDS), as its card names them. */
export type AssistantKind = 'welcome' | 'rank' | 'leader' | 'level' | 'weekly' | 'anniversary' | 'decay_warn' | 'decay';
export const ASSISTANT_NAME: Record<AssistantKind, string> = { welcome: 'Hoş geldin', rank: 'Rütbe', leader: 'Yeni reis', level: 'Seviye', weekly: 'Haftanın özeti', anniversary: 'Yıl dönümü', decay_warn: 'Seviye düşüşü uyarısı', decay: 'Seviye düştü' };
export type FamilyRoom = { id: string; title: string; owner: { id: string; name: string }; kind: FamilyRoomKind; kindName: string; listeners: number; linked: boolean };
const roomsOf = (r: { rooms?: unknown[] }): FamilyRoom[] =>
  (Array.isArray(r.rooms) ? r.rooms : [])
    .map(obj)
    .filter((x): x is Loose => !!x && typeof x.id === 'string')
    .map((x) => {
      const o = obj(x.owner) ?? {};
      return { id: str(x.id), title: str(x.title), owner: { id: str(o.id), name: str(o.name) }, kind: oneOf(x.kind, ['genel', 'uyeler', 'etkinlik'] as const, 'genel'), kindName: str(x.kindName, 'Aile odası'), listeners: num(x.listeners), linked: x.linked === true };
    });
/** My own open room as the family's rooms see it: linked here, to another family, or to none. */
export type MyRoom = { id: string; title: string; linked: 'here' | 'other' | 'none' };
const myRoomOf = (v: unknown): MyRoom | null => {
  const m = obj(v);
  return m && typeof m.id === 'string' ? { id: m.id, title: str(m.title), linked: oneOf(m.linked, ['here', 'other', 'none'] as const, 'none') } : null;
};
/** The family's rooms, and my own open room (an older server sends none: null). */
export const rooms = () => api.apiRequest<{ rooms: unknown[]; mine?: unknown }>('GET', '/api/family/rooms').then((r) => ({ rooms: roomsOf(r), mine: myRoomOf(r.mine) }));
export const linkRoom = (room: string, kind: FamilyRoomKind) => api.apiRequest<{ rooms: unknown[] }>('POST', '/api/family/rooms/link', { room, kind }).then(roomsOf);
export const unlinkRoom = (room: string) => api.apiRequest<{ rooms: unknown[] }>('POST', '/api/family/rooms/unlink', { room }).then(roomsOf);

// --- Faz 3: gelişim (server/api/family-score.mjs) ---
export type GrowthTask = {
  id: string;
  name: string;
  description: string;
  scope: 'daily' | 'weekly' | 'family' | 'special';
  metric: string;
  goal: number;
  progress: number;
  akp: number;
  abp: number;
  done: boolean;
  claimed: boolean;
  claimable: boolean;
  /** Done, but my points in this family are held (Faz 6): the reward waits for staff. */
  waiting: boolean;
  blocked: boolean;
  minMembers: number;
  endsAt: string | null;
};
export type GrowthSource = { id: string; label: string; points: number; cap: number; earned: number };
export type Growth = {
  on: boolean;
  family: { level: number; name: string; xp: number; from: number; next: number | null; nextName: string | null; capacity: number; abp: number; activity: FamilyActivity; activityName: string };
  me: { level: number; name: string; akp: number; from: number; next: number | null; nextName: string | null; week: number };
  sources: GrowthSource[];
  tasks: GrowthTask[];
  recent: { metric: string; label: string; akp: number; at: string; reversed: boolean }[];
  /** Faz 6: my points here wait while staff look at a flag (an appeal can be written). */
  held: boolean;
};
const SCOPES = ['daily', 'weekly', 'family', 'special'] as const;
/** The growth answer, every field checked; null when the new levels are off or the answer is malformed. */
export function growthOf(v: unknown): Growth | null {
  const r = (v && typeof v === 'object' ? v : null) as Record<string, unknown> | null;
  if (!r || r.on !== true) return null;
  const f = (r.family ?? {}) as Record<string, unknown>;
  const m = (r.me ?? {}) as Record<string, unknown>;
  const nOrNull = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const list = (x: unknown) => (Array.isArray(x) ? x : []).filter((i): i is Record<string, unknown> => !!i && typeof i === 'object');
  return {
    on: true,
    family: {
      level: num(f.level, 1),
      name: str(f.name),
      xp: num(f.xp),
      from: num(f.from),
      next: nOrNull(f.next),
      nextName: typeof f.nextName === 'string' ? f.nextName : null,
      capacity: num(f.capacity),
      abp: num(f.abp),
      activity: oneOf(f.activity, ACTIVITIES, 'sakin'),
      activityName: str(f.activityName, 'Sakin'),
    },
    me: { level: num(m.level, 1), name: str(m.name), akp: num(m.akp), from: num(m.from), next: nOrNull(m.next), nextName: typeof m.nextName === 'string' ? m.nextName : null, week: num(m.week) },
    sources: list(r.sources)
      .filter((x) => typeof x.id === 'string')
      .map((x) => ({ id: str(x.id), label: str(x.label), points: num(x.points), cap: num(x.cap), earned: num(x.earned) })),
    tasks: list(r.tasks)
      .filter((x) => typeof x.id === 'string')
      .map((x) => ({
        id: str(x.id),
        name: str(x.name),
        description: str(x.description),
        scope: oneOf(x.scope, SCOPES, 'daily'),
        metric: str(x.metric),
        goal: Math.max(1, num(x.goal, 1)),
        progress: num(x.progress),
        akp: num(x.akp),
        abp: num(x.abp),
        done: x.done === true,
        claimed: x.claimed === true,
        claimable: x.claimable === true,
        waiting: x.waiting === true,
        blocked: x.blocked === true,
        minMembers: num(x.minMembers),
        endsAt: typeof x.endsAt === 'string' ? x.endsAt : null,
      })),
    recent: list(r.recent).map((x) => ({ metric: str(x.metric), label: str(x.label), akp: num(x.akp), at: str(x.at), reversed: x.reversed === true })),
    held: r.held === true,
  };
}
/** An appeal while my points are held (Faz 6): what I write goes to staff beside the flag. */
export const appeal = (text: string) => api.apiRequest<{ ok: true }>('POST', '/api/family/appeal', { text });
/** My family's growth; null when the new levels are off or the server is older (no such address). */
export const growth = () =>
  api.apiRequest<unknown>('GET', '/api/family/growth').then(growthOf, (e: unknown) => {
    if ((e as { status?: number })?.status === 404) return null;
    throw e;
  });
/** Takes a finished task's reward; resolves with what it gave and the growth as it now is. */
export const claimTask = (task: string) =>
  api.apiRequest<{ akp?: number; abp?: number; growth?: unknown }>('POST', '/api/family/tasks/claim', { task }).then((r) => ({ akp: num(r.akp), abp: num(r.abp), growth: growthOf(r.growth) }));
/** A bar's fill between a step's start and the next (1 at the top level). */
export const stepProgress = (value: number, from: number, next: number | null) => (next === null || next <= from ? 1 : Math.min(1, Math.max(0, (value - from) / (next - from))));

// --- Faz 4: rekabet (server/api/family-compete.mjs) ---
export type RankBoard = 'week' | 'month' | 'rising' | 'new' | 'active' | 'tasks' | 'country' | 'general';
export const RANK_BOARDS: RankBoard[] = ['week', 'month', 'rising', 'new', 'active', 'tasks', 'country', 'general'];
export const BOARD_NAME: Record<RankBoard, string> = { week: 'Haftanın', month: 'Ayın', rising: 'Yükselen', new: 'Yeni', active: 'En Aktif', tasks: 'En Başarılı Görev', country: 'Ülkende', general: 'Genel' };
export type RankRow = { rank: number; id: string; name: string; tag: string; emblem: string; color: string; level: number; levelName: string | null; members: number; prestige: number; value: number };
type Obj = Record<string, unknown>;
const objs = (x: unknown) => (Array.isArray(x) ? x : []).filter((i): i is Obj => !!i && typeof i === 'object');
const rankRow = (x: Obj): RankRow | null =>
  typeof x.id === 'string'
    ? { rank: num(x.rank), id: x.id, name: str(x.name), tag: str(x.tag), emblem: str(x.emblem, 'cadir'), color: str(x.color, 'turkuaz'), level: num(x.level, 1), levelName: typeof x.levelName === 'string' ? x.levelName : null, members: num(x.members), prestige: num(x.prestige), value: num(x.value) }
    : null;
/** A board's families (the first 50) and mine; on false: rivalry is off (or an older server). */
export const rankings = (board: RankBoard, country?: string) =>
  api
    .apiRequest<Obj>('GET', `/api/family/rankings?board=${board}${country ? `&country=${encodeURIComponent(country)}` : ''}`)
    .then((r) => ({ on: r.on === true, rows: objs(r.rows).map(rankRow).filter((x): x is RankRow => !!x), mine: r.mine && typeof r.mine === 'object' ? rankRow(r.mine as Obj) : null, country: typeof r.country === 'string' ? r.country : null }))
    .catch((e: unknown) => {
      if ((e as { status?: number })?.status === 404) return { on: false, rows: [] as RankRow[], mine: null, country: null };
      throw e;
    });
/** Format of a board's value as its row shows it. */
export function boardValue(board: RankBoard, v: number): string {
  const n = (x: number, d = 0) => x.toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });
  switch (board) {
    case 'rising':
      return `${v >= 0 ? '+' : ''}${n(v, 1)}`;
    case 'active':
      return `${n(v)} aktif üye`;
    case 'tasks':
      return `${n(v)} görev`;
    case 'general':
      return `${n(v)} deneyim`;
    default:
      return `${n(v, 1)} prestij`;
  }
}
export type PrestigePart = { id: string; name: string; max: number; value: number };
export type Prestige = { on: boolean; app: number; last: number; parts: PrestigePart[]; rank: number | null; history: { week: string; app: number; rank: number | null }[]; badges: { kind: string; title: string; at: string }[]; prestige: number };
export const prestige = (): Promise<Prestige> =>
  api
    .apiRequest<Obj>('GET', '/api/family/prestige')
    .then((r) => ({
      on: r.on === true,
      app: num(r.app),
      last: num(r.last),
      parts: objs(r.parts).map((x) => ({ id: str(x.id), name: str(x.name), max: num(x.max), value: num(x.value) })),
      rank: typeof r.rank === 'number' ? r.rank : null,
      history: objs(r.history).map((x) => ({ week: str(x.week), app: num(x.app), rank: typeof x.rank === 'number' ? x.rank : null })),
      badges: objs(r.badges).map((x) => ({ kind: str(x.kind), title: str(x.title), at: str(x.at) })),
      prestige: num(r.prestige),
    }))
    .catch((e: unknown) => {
      if ((e as { status?: number })?.status === 404) return { on: false, app: 0, last: 0, parts: [], rank: null, history: [], badges: [], prestige: 0 };
      throw e;
    });

export type ChallengeSide = { id: string; name: string; tag: string; emblem: string; color: string; score: number | null; parts: Record<string, number> | null };
export type Challenge = {
  id: string;
  status: 'pending' | 'scheduled' | 'live' | 'done' | 'disputed' | 'void' | 'declined' | 'cancelled';
  days: number;
  startsOn: string | null;
  endsOn: string | null;
  from: ChallengeSide;
  to: ChallengeSide;
  mine: 'from' | 'to' | null;
  winner: string | null;
  disputeUntil: string | null;
};
const STATUSES = ['pending', 'scheduled', 'live', 'done', 'disputed', 'void', 'declined', 'cancelled'] as const;
const sideOf = (v: unknown): ChallengeSide => {
  const x = (v && typeof v === 'object' ? v : {}) as Obj;
  const parts = x.parts && typeof x.parts === 'object' ? Object.fromEntries(Object.entries(x.parts as Obj).map(([k, n]) => [k, num(n)])) : null;
  return { id: str(x.id), name: str(x.name), tag: str(x.tag), emblem: str(x.emblem, 'cadir'), color: str(x.color, 'turkuaz'), score: typeof x.score === 'number' ? x.score : null, parts };
};
export function challengeOf(v: unknown): Challenge | null {
  const x = (v && typeof v === 'object' ? v : null) as Obj | null;
  if (!x || typeof x.id !== 'string') return null;
  return {
    id: x.id,
    status: oneOf(x.status, STATUSES, 'cancelled'),
    days: num(x.days, 1),
    startsOn: typeof x.startsOn === 'string' ? x.startsOn : null,
    endsOn: typeof x.endsOn === 'string' ? x.endsOn : null,
    from: sideOf(x.from),
    to: sideOf(x.to),
    mine: x.mine === 'from' || x.mine === 'to' ? x.mine : null,
    winner: typeof x.winner === 'string' ? x.winner : null,
    disputeUntil: typeof x.disputeUntil === 'string' ? x.disputeUntil : null,
  };
}
const challengesOf = (x: unknown) => objs(x).map(challengeOf).filter((c): c is Challenge => !!c);
export const challenges = () =>
  api.apiRequest<Obj>('GET', '/api/family/challenges').then((r) => ({ on: r.on === true, current: challengeOf(r.current), incoming: challengesOf(r.incoming), outgoing: challengesOf(r.outgoing), history: challengesOf(r.history) }));
export const inviteChallenge = (to: string, days: number) => api.apiRequest<{ challenge: unknown }>('POST', '/api/family/challenges', { to, days }).then((r) => challengeOf(r.challenge));
export const answerChallenge = (id: string, accept: boolean) => api.apiRequest<{ challenge: unknown }>('POST', '/api/family/challenges/answer', { id, accept }).then((r) => challengeOf(r.challenge));
export const cancelChallenge = (id: string) => api.apiRequest<{ ok: true }>('POST', '/api/family/challenges/cancel', { id });
export const disputeChallenge = (id: string, text: string) => api.apiRequest<{ challenge: unknown }>('POST', '/api/family/challenges/dispute', { id, text }).then((r) => challengeOf(r.challenge));
export const CHALLENGE_PART_NAME: Record<string, string> = { room: 'Oda dakikası', chat: 'Sohbet', peers: 'Farklı üyeler', tasks: 'Görevler', people: 'Aktif üyeler', gifts: 'Hediye (en çok %10)' };

// --- Faz 5: özgün ekosistem (server/api/family-eco.mjs) ---
export type Piece = { id: string; kind: string; kindName: string; scope: 'family' | 'member'; name: string; description: string; art: string; colors: [string, string]; source: string; requirement: number; days: number | null; keeps: boolean; owned: boolean; until: string | null; equipped: boolean };
const pieceOf = (v: unknown): Piece | null => {
  const x = (v && typeof v === 'object' ? v : null) as Record<string, unknown> | null;
  if (!x || typeof x.id !== 'string') return null;
  const colors = Array.isArray(x.colors) && x.colors.length === 2 && x.colors.every((c) => typeof c === 'string' && HEX.test(c)) ? (x.colors as [string, string]) : (['#F6BD60', '#FF5FA2'] as [string, string]);
  return {
    id: x.id,
    kind: str(x.kind),
    kindName: str(x.kindName),
    scope: x.scope === 'member' ? 'member' : 'family',
    name: str(x.name),
    description: str(x.description),
    art: str(x.art, 'trophy'),
    colors,
    source: str(x.source),
    requirement: num(x.requirement),
    days: typeof x.days === 'number' ? x.days : null,
    keeps: x.keeps === true,
    owned: x.owned === true,
    until: typeof x.until === 'string' ? x.until : null,
    equipped: x.equipped === true,
  };
};
const piecesOf = (v: unknown) => (Array.isArray(v) ? v : []).map(pieceOf).filter((p): p is Piece => !!p);
export type Chest = { tier: number; name: string; abp: number; next: Piece | null; canOpen: boolean };
export type Treasury = { on: boolean; abp: number; may: boolean; chests: Chest[]; opened: { tier: number; item: Piece | null; by: string; at: string }[] };
export const treasury = (): Promise<Treasury> =>
  api.apiRequest<Record<string, unknown>>('GET', '/api/family/treasury').then((r) => ({
    on: r.on === true,
    abp: num(r.abp),
    may: r.may === true,
    chests: (Array.isArray(r.chests) ? r.chests : [])
      .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
      .map((c) => ({ tier: num(c.tier), name: str(c.name), abp: num(c.abp), next: pieceOf(c.next), canOpen: c.canOpen === true })),
    opened: (Array.isArray(r.opened) ? r.opened : [])
      .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
      .map((c) => ({ tier: num(c.tier), item: pieceOf(c.item), by: str(c.by), at: str(c.at) })),
  }));
export const openTreasuryChest = (tier: number) => api.apiRequest<{ item: unknown; abp: number }>('POST', '/api/family/treasury/open', { tier }).then((r) => ({ item: pieceOf(r.item), abp: num(r.abp) }));
export type Collection = { on: boolean; family: { items: Piece[]; equipped: Worn }; me: { items: Piece[]; equipped: Worn } };
const collectionOf = (r: Record<string, unknown>): Collection => {
  const f = (r.family ?? {}) as Record<string, unknown>;
  const m = (r.me ?? {}) as Record<string, unknown>;
  return { on: r.on === true, family: { items: piecesOf(f.items), equipped: wornOf(f.equipped) }, me: { items: piecesOf(m.items), equipped: wornOf(m.equipped) } };
};
export const collection = () => api.apiRequest<Record<string, unknown>>('GET', '/api/family/collection').then(collectionOf);
export const equip = (item: string, on = true) => api.apiRequest<Record<string, unknown>>('POST', '/api/family/collection/equip', { item, on }).then(collectionOf);
export type MonumentStage = { n: number; name: string; goal: number; axp: number; abp: number; reached: boolean };
export type Monument = { on: boolean; season: string; points: number; stage: number; stages: MonumentStage[]; celebrate: number | null };
export const monument = (): Promise<Monument> =>
  api.apiRequest<Record<string, unknown>>('GET', '/api/family/monument').then((r) => ({
    on: r.on === true,
    season: str(r.season),
    points: num(r.points),
    stage: Math.max(0, Math.min(5, num(r.stage))),
    stages: (Array.isArray(r.stages) ? r.stages : [])
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
      .map((s) => ({ n: num(s.n), name: str(s.name), goal: num(s.goal), axp: num(s.axp), abp: num(s.abp), reached: s.reached === true })),
    celebrate: typeof r.celebrate === 'number' ? r.celebrate : null,
  }));
export const monumentSeen = (stage: number) => api.apiRequest<{ ok: true }>('POST', '/api/family/monument/seen', { stage });

/** May I (rank `mine`) act on someone of rank `theirs` with `perm`? Only below my own rank. */
export const mayActOn = (may: FamilyMay, perm: 'kick' | 'ranks' | 'chat', mine: FamilyRank | null, theirs: FamilyRank) => !!mine && may[perm] && rankStep(theirs) > rankStep(mine);
/** May `me` (role `mine`) remove someone whose role is `theirs`? The leader removes anyone, a helper only members. (Older servers.) */
export const mayKick = (mine: FamilyRole | null, theirs: FamilyRole) => (mine === 'owner' ? theirs !== 'owner' : mine === 'helper' && theirs === 'member');
/** The ranks I may give someone below me: below my own, with room in the quota (the server checks again). */
export function ranksToGive(d: Pick<FamilyDetail, 'myRank' | 'may' | 'quotas'>, theirs: FamilyRank): FamilyRank[] {
  if (!d.myRank || !d.may.ranks || rankStep(theirs) <= rankStep(d.myRank)) return [];
  return RANKS.filter((r) => r !== 'reis' && r !== theirs && rankStep(r) > rankStep(d.myRank!) && (!d.quotas[r]?.max || (d.quotas[r]?.used ?? 0) < d.quotas[r]!.max));
}
