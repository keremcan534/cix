// Bağlar: two people tied as Çift, Kardeş, Ağabey, Kanka… The server (server/api/bonds.mjs) is the source of
// truth in live mode; these are the same kinds, prices and level steps for the screens and the offline demo.
// Points: every 100 coins the two spend on each other is 1 point, talking back and forth up to 10 a day; a night after
// a day with no gift takes some back, and a bond nobody gifts for long ends by itself (server/api/bond-life.mjs).
import type Ionicons from '@expo/vector-icons/Ionicons';

import { USERS } from '@/data/mock';
import { seedOf } from '@/data/profile';

export type BondKind = 'cift' | 'kardes' | 'baci' | 'agabey' | 'abla' | 'yenge' | 'enishte' | 'kanka';
type IconName = keyof typeof Ionicons.glyphMap;
export type BondKindInfo = { label: string; gift: string; price: number; max: number; icon: IconName };

/** Same as KINDS in server/api/bond-rules.mjs (Aile kinds and Kanka practically unlimited: 1000). */
export const BOND_KINDS: Record<BondKind, BondKindInfo> = {
  cift: { label: 'Çift', gift: 'Bağ Yüzüğü', price: 5000, max: 1, icon: 'heart' },
  kardes: { label: 'Kardeş', gift: 'Kardeş Bilekliği', price: 1000, max: 1000, icon: 'people' },
  baci: { label: 'Bacı', gift: 'Bacı Kolyesi', price: 1000, max: 1000, icon: 'flower' },
  agabey: { label: 'Ağabey', gift: 'Ağabey Saati', price: 1000, max: 1000, icon: 'shield' },
  abla: { label: 'Abla', gift: 'Abla Broşu', price: 1000, max: 1000, icon: 'sparkles' },
  yenge: { label: 'Yenge', gift: 'Yenge Çiçeği', price: 1000, max: 1000, icon: 'rose' },
  enishte: { label: 'Enişte', gift: 'Enişte Kravatı', price: 1000, max: 1000, icon: 'ribbon' },
  kanka: { label: 'Kanka', gift: 'Kanka Rozeti', price: 500, max: 1000, icon: 'hand-left' },
};
export const BOND_ORDER = Object.keys(BOND_KINDS) as BondKind[];
export const isBondKind = (k: string): k is BondKind => Object.hasOwn(BOND_KINDS, k);

/** Points needed for Lv1…Lv20 (server LEVELS; Canlı ayarlar may set others: the catalog's `bonds.levels`). */
export const BOND_LEVELS = [0, 10, 30, 60, 100, 200, 400, 700, 1200, 2000, 3000, 4500, 6500, 9000, 12000, 16000, 21000, 27000, 35000, 45000];
export const MAX_BOND_LEVEL = BOND_LEVELS.length;
export const bondLevel = (score: number, levels: readonly number[] = BOND_LEVELS) => levels.reduce((lv, need, i) => (score >= need ? i + 1 : lv), 1);
export const nextLevelAt = (level: number, levels: readonly number[] = BOND_LEVELS): number | null => levels[level] ?? null;
/** The points a level starts at (the bar under a bond fills from here). */
export const levelFloor = (level: number, levels: readonly number[] = BOND_LEVELS) => levels[Math.max(0, Math.min(levels.length, level) - 1)] ?? 0;
/** A bond gift's coins as bond points (every 100 coins 1 point). */
export const bondPointsOf = (coins: number) => Math.max(0, Math.floor(coins / 100));

/** In the server's order (server REWARDS). The mic mark shows from Lv1 (Güncelleme 7). */
export type BondReward = { level: number; id: 'rozet' | 'mikrofon' | 'cerceve' | 'giris' | 'balon'; label: string };
export const BOND_REWARDS: BondReward[] = [
  { level: 1, id: 'mikrofon', label: 'Yan yana mikrofonda bağ işareti' },
  { level: 2, id: 'rozet', label: 'Profil rozeti' },
  { level: 6, id: 'cerceve', label: 'Profil çerçevesi' },
  { level: 8, id: 'giris', label: 'Odaya birlikte giriş efekti' },
  { level: 10, id: 'balon', label: 'Özel sohbet balonu' },
];
export const hasReward = (level: number, id: BondReward['id']) => level >= (BOND_REWARDS.find((r) => r.id === id)?.level ?? Infinity);

// --- The mark between two bonded people --------------------------------------------------------------------
/** The mark's ring grows every five levels (server TIER_SIZE): tier 1 Lv1–5 … tier 4 Lv16–20. */
export const BOND_TIER_SIZE = 5;
export type BondTier = 1 | 2 | 3 | 4;
export const bondTier = (level: number): BondTier => Math.min(4, Math.max(1, Math.ceil((Number.isFinite(level) ? level : 1) / BOND_TIER_SIZE))) as BondTier;
/**
 * Each tier's ring round the kind's picture: its colours (a gradient), how thick it is (a share of the mark's size) and
 * its glow. Rose for Çift and blue for the others in the first two tiers; gold, then a bright diamond ring above.
 */
export type TierLook = { ring: readonly [string, string, string]; width: number; glow: number; glowColor: string; sparkle: boolean };
export function tierLook(kind: BondKind, tier: BondTier): TierLook {
  const cift = kind === 'cift';
  switch (tier) {
    case 1:
      return { ring: cift ? ['#FFD3DF', '#FF8AA6', '#E35480'] : ['#CFF4FB', '#7FD3EA', '#4C7FD9'], width: 0.07, glow: 0, glowColor: 'transparent', sparkle: false };
    case 2:
      return { ring: cift ? ['#FFB3C8', '#FF4F7B', '#B0174E'] : ['#A5ECFF', '#3BA7FF', '#3B3FD8'], width: 0.09, glow: 6, glowColor: cift ? 'rgba(255,79,123,0.55)' : 'rgba(59,167,255,0.55)', sparkle: false };
    case 3:
      return { ring: ['#FFF4C2', '#F6C343', '#C27C0E'], width: 0.11, glow: 9, glowColor: 'rgba(246,195,67,0.7)', sparkle: false };
    default:
      return { ring: ['#FFFFFF', cift ? '#FF9EC4' : '#9EE7FF', '#B98CFF'], width: 0.13, glow: 13, glowColor: cift ? 'rgba(255,140,200,0.85)' : 'rgba(150,200,255,0.85)', sparkle: true };
  }
}

/** The numbers the rules sentences say (Canlı ayarlar › Bağlar, the catalog's `bonds`; the app's own without it). */
export type BondRulesNumbers = { answerDays: number; talkDaily: number; cooldownDays: number; dropPct?: number; dropFlat?: number; idleEndDays?: number; idleWarnDays?: number };
export const BOND_DECAY = { dropPct: 10, dropFlat: 10, idleEndDays: 30, idleWarnDays: 3 };

/** Bağlar's rules as sentences, with the server's days and points when the catalog has them (Canlı ayarlar). */
export function bondRulesText(n: BondRulesNumbers = { answerDays: 3, talkDaily: 10, cooldownDays: 7 }): string[] {
  const d = { dropPct: n.dropPct ?? BOND_DECAY.dropPct, dropFlat: n.dropFlat ?? BOND_DECAY.dropFlat, idleEndDays: n.idleEndDays ?? BOND_DECAY.idleEndDays, idleWarnDays: n.idleWarnDays ?? BOND_DECAY.idleWarnDays };
  const drop =
    d.dropPct > 0 || d.dropFlat > 0
      ? `Hediyeden puan almadığı her gece bağın puanı düşer (${[d.dropPct > 0 ? `%${d.dropPct}` : '', d.dropFlat > 0 ? `en az ${d.dropFlat} puan` : ''].filter(Boolean).join(', ')}). O gün aldığı puan düşüşü durdurur${n.talkDaily > 0 ? '; mesajlaşma puan getirir ama durdurmaz' : ''}. Kabulden sonraki ilk gece düşmez.`
      : 'Puan düşmez.';
  const idle = d.idleEndDays > 0 ? `${d.idleEndDays} gün boyunca hediyeden puan almayan bağ kendiliğinden biter${d.idleWarnDays > 0 ? `; ${d.idleWarnDays} gün önce SimilarClub Sistem’den uyarı gelir` : ''}. Böyle biten bağ beklemeden yeniden kurulabilir.` : null;
  return [
    'Bağ isteği bir bağ hediyesiyle gider; karşı taraf kabul edince hediye ona geçer.',
    'İstediğin kadar kişiyle, aynı kişiyle de her türden birer bağ kurabilirsin. Yan yana otururken en yüksek bağınızın simgesi görünür.',
    `Reddedilirse, geri çekilirse ya da ${n.answerDays} gün içinde yanıtlanmazsa jetonların geri gelir.`,
    'Bağ kurulduktan sonra aynı bağ hediyesi istediğin kadar gönderilebilir: normal hediye gibi karşı tarafa geçer ve bağ puanı getirir.',
    'Aranızda birkaç bağ varsa hediyelerin puanı en yüksek seviyeli bağınıza yazılır; o son seviyeye dolunca sıradakine geçer. Bir bağın kendi hediyesi yalnız o bağa yazılır.',
    n.talkDaily > 0 ? `Birbirinize gönderdiğiniz her 100 jeton 1 puan; karşılıklı mesajlaşma günde en fazla ${n.talkDaily} puan.` : 'Birbirinize gönderdiğiniz her 100 jeton 1 puan.',
    drop,
    ...(idle ? [idle] : []),
    'Bağı iki taraf da istediği zaman bitirebilir: seviye ve ödüller sıfırlanır, jeton iadesi olmaz.',
    n.cooldownDays > 0 ? `Birinin bitirdiği bağ aynı kişiyle ${n.cooldownDays} gün sonra yeniden kurulabilir; başka türden bağ beklemez.` : 'Biten bir bağ aynı kişiyle hemen yeniden kurulabilir.',
  ];
}
export const BOND_RULES = bondRulesText();

/** What ending a bond means, for its confirmation (the server's cooldown and the quiet end when the catalog has them). */
export function bondEndText(partner: string, kind: BondKind, n: BondRulesNumbers = { answerDays: 3, talkDaily: 10, cooldownDays: 7 }): string {
  const wait = n.cooldownDays > 0 ? `Aynı kişiyle ${n.cooldownDays} gün yeniden ${BOND_KINDS[kind].label} bağı kurulamaz.` : 'Aynı kişiyle hemen yeniden bağ kurulabilir.';
  return `${partner} ile ${BOND_KINDS[kind].label} bağın biter. Seviye ve ödüller sıfırlanır, jeton iadesi olmaz. ${wait}`;
}
export type BondStatus = 'pending' | 'active' | 'refused' | 'expired' | 'withdrawn' | 'ended';
/** A bond as one side sees it: `partnerId` is the other person (a local id: 'me', u1… or a server id). */
export type Bond = {
  /** Days since this bond last got gift points, and the days left before a quiet bond ends (null: unknown or never). */
  quietDays?: number | null;
  endsInDays?: number | null;
  id: string;
  kind: BondKind;
  status: BondStatus;
  /** I asked (outgoing request), or the profile owner asked when viewing someone else. */
  requester: boolean;
  partnerId: string;
  price: number;
  score: number;
  level: number;
  nextLevelAt: number | null;
  /** When it was accepted (active bonds). */
  since: string | null;
  expiresAt: string | null;
  /** İlişki (a Çift bond): it is the two's relationship; the proposal's gift ('free': İlk Bağ) and note. */
  relationship?: boolean;
  /** Its Kalp Seviyesi (Faz 2); null: not a relationship, hidden by its partners, or an older server. */
  heartLevel?: number | null;
  /** Its İlişki Deneyimi, to its two people only (the Bağlar row's way to the next level). */
  heartXp?: number | null;
  proposalGift?: { id: string; name: string } | null;
  note?: string | null;
};

/** Whole days since `since` (at least 1 on the first day). */
export const bondDays = (since: string | null, now: number) => (since ? Math.max(1, Math.ceil((now - Date.parse(since)) / 86_400_000)) : 0);
/** Çift first, then the others by level. */
export const sortBonds = (l: Bond[]) => [...l].sort((x, y) => Number(y.kind === 'cift') - Number(x.kind === 'cift') || y.level - x.level || y.score - x.score);
/** The highest level among active bonds (profile badge and frame). */
export const topBond = (l: Bond[]) => sortBonds(l.filter((b) => b.status === 'active')).sort((x, y) => y.level - x.level)[0] ?? null;

/** Bond colors: rose for Çift, blue for the others (badge, dot, mic line, bubble). */
export const bondTint = (kind: BondKind): readonly [string, string] => (kind === 'cift' ? ['#FF8AA6', '#D81B60'] : ['#5ED3E6', '#3B5BDB']);

// --- Room effects ---------------------------------------------------------------------------------------
/**
 * A bond between two people in a room. `rel`: it is their relationship (İlişki): only its Kalp Seviyesi shows (`heart`,
 * null when the partners hide it), never the bond's own level. The rewards its points had already opened stay (Lv6
 * frame, Lv8 joint entrance, Lv10 bubble; ILISKI_SISTEMI_PLAN.md › taşıma) until the relationship's own take over.
 */
export type RoomBond = { a: string; b: string; kind: BondKind; level: number; rel?: boolean; heart?: number | null };
const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);
export const roomBondKey = (r: RoomBond) => pairKey(r.a, r.b);

/** People a server room's bonds are asked about at once (server/api/bonds.mjs AMONG_MAX): any more are cut there. */
export const ROOM_BONDS_MAX = 80;
/**
 * Who a server room's bonds are asked about (lib/live/bonds loadRoomBonds). Up to `max` people that is everyone in the
 * room; in a fuller room the people on the mics first (`mics`: the line and mark between two of them), then me (my own
 * bonds: my bubble, my bond gift going as a gift), then the newest arrivals (a joint entrance is two people who just came
 * in). Sending the whole room sorted let the server cut it at random: 'me' sorts after every server id, so it always went.
 * Sorted, so the same people make the same request.
 */
export function roomBondIds(members: readonly string[], mics: readonly (string | null | undefined)[], max = ROOM_BONDS_MAX): string[] {
  const here = new Set(members);
  const out = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (id && here.has(id) && out.size < max) out.add(id);
  };
  mics.forEach(add);
  add('me');
  for (let i = members.length - 1; i >= 0 && out.size < max; i--) add(members[i]);
  return [...out].sort();
}

/** Every bond between two people: one of each kind at most (owners, 23 Dec 2026). */
export const bondsBetween = (list: readonly RoomBond[], x: string | null | undefined, y: string | null | undefined) =>
  x && y && x !== y ? list.filter((r) => (r.a === x && r.b === y) || (r.a === y && r.b === x)) : [];
/** The strongest of some bonds: Çift first, then the highest level (the earlier of two equal ones); null for none. */
const strongest = (list: readonly RoomBond[]) =>
  list.reduce<RoomBond | null>((top, r) => !top || (Number(r.kind === 'cift') - Number(top.kind === 'cift') || r.level - top.level) > 0 ? r : top, null);
/** The bond two people show in a room: their strongest, if they have any. */
export const bondBetween = (list: readonly RoomBond[], x: string | null | undefined, y: string | null | undefined) => strongest(bondsBetween(list, x, y));

/** The mic mark between two people sitting side by side (Lv1 on: every bond). */
export const micLinkOf = (list: RoomBond[], x: string | null | undefined, y: string | null | undefined) => {
  const r = bondBetween(list, x, y);
  return r && hasReward(r.level, 'mikrofon') ? r : null;
};

// --- Sending a bond gift --------------------------------------------------------------------------------
/** The kind of a bond gift id (bag-<kind>), or null. */
export const bondKindOfGift = (giftId: string | null | undefined): BondKind | null => {
  const k = typeof giftId === 'string' && giftId.startsWith('bag-') ? giftId.slice(4) : '';
  return isBondKind(k) ? k : null;
};
/**
 * What a bond gift to `to` does now, from the room's bonds: 'again' when the two of us have that bond (an ordinary
 * gift, any count, that adds bond points), 'other' when we are partners and it is a family bond's gift (a relationship
 * stands alone: refused, `bond` is ours), else 'ask' (a bond request, one gift; our bonds of other kinds are no
 * hindrance). Null for a gift that isn't a bond gift or not exactly one person.
 */
export function bondGiftMode(list: readonly RoomBond[], me: string, to: readonly string[], giftId: string): { mode: 'again' | 'other' | 'ask'; bond: RoomBond | null } | null {
  const kind = bondKindOfGift(giftId);
  if (!kind || to.length !== 1) return null;
  const ours = bondsBetween(list, me, to[0]);
  const same = ours.find((r) => r.kind === kind);
  if (same) return { mode: 'again', bond: same };
  const couple = ours.find((r) => r.kind === 'cift');
  return couple ? { mode: 'other', bond: couple } : { mode: 'ask', bond: null };
}

/**
 * The kinds I may ask someone for now, from my active bonds with them and the requests waiting between us (either
 * way): every family kind we don't have and that isn't waiting; a relationship while no request waits (accepting it
 * closes our family bonds). With a relationship, or a proposal waiting: none (server/api/bonds.mjs has the same rules).
 */
export function openBondKinds(active: readonly { kind: BondKind }[], waiting: readonly { kind: BondKind }[]): BondKind[] {
  const taken = new Set([...active, ...waiting].map((b) => b.kind));
  if (taken.has('cift')) return [];
  return BOND_ORDER.filter((kind) => (kind === 'cift' ? !waiting.length : !taken.has(kind)));
}

/** Lv10: someone's highest bond with the special chat bubble (Çift first), partner anywhere. */
export function bubbleBondOf(list: RoomBond[], uid: string | undefined) {
  if (!uid) return null;
  const mine = list.filter((r) => (r.a === uid || r.b === uid) && hasReward(r.level, 'balon'));
  return mine.sort((x, y) => Number(y.kind === 'cift') - Number(x.kind === 'cift') || y.level - x.level)[0] ?? null;
}

/** `announced`: pairs shown this visit; `complete`: pairs that had both people in the room at the last call. */
export type JointState = { announced: ReadonlySet<string>; complete: ReadonlySet<string> };
/** How close together the two of a pair must come in for it to be a joint entrance (they came in "at the same time"). */
export const JOINT_WINDOW_MS = 20_000;
/**
 * Lv8 joint entrance: the pairs to announce now and the state for the next call. Only a pair that came into the room
 * together: both arrived within JOINT_WINDOW_MS of each other (`arrivals`: when each came in; someone missing from
 * it was in the room before anything was known), the later of them no earlier than I came in (`since`). So a pair
 * that was already inside is no news to someone coming in later, and someone joining their partner who has been in
 * the room a while gets their own entrance only. A pair is looked at when it becomes complete (not while it stays
 * complete, so a bond reaching Lv8 inside the room is no entrance), and announced at most once per visit, with the
 * strongest bond of the two.
 */
export function jointEntries(
  list: RoomBond[],
  present: ReadonlySet<string>,
  arrivals: ReadonlyMap<string, number>,
  since: number,
  prev: JointState | null,
): { show: RoomBond[]; state: JointState } {
  const announced = new Set(prev?.announced ?? []);
  const complete = new Set<string>();
  const show: RoomBond[] = [];
  for (const r of list) {
    if (!present.has(r.a) || !present.has(r.b)) continue;
    const k = roomBondKey(r);
    complete.add(k);
    if (bondBetween(list, r.a, r.b) !== r) continue;
    if (prev?.complete.has(k) || announced.has(k) || !hasReward(r.level, 'giris')) continue;
    const ta = arrivals.get(r.a);
    const tb = arrivals.get(r.b);
    if (ta === undefined || tb === undefined || Math.abs(ta - tb) > JOINT_WINDOW_MS || Math.max(ta, tb) < since) continue;
    announced.add(k);
    show.push(r);
  }
  return { show, state: { announced, complete } };
}

/** Offline demo: the bonds of the people in a room (each person's demo bonds, partners anywhere). */
export function demoRoomBonds(ids: readonly string[], now: number): RoomBond[] {
  const out = new Map<string, RoomBond>();
  for (const id of ids) {
    for (const b of demoBondsOf(id, now)) {
      const r: RoomBond = { a: id, b: b.partnerId, kind: b.kind, level: b.level };
      const k = roomBondKey(r);
      if ((out.get(k)?.level ?? 0) < r.level) out.set(k, r);
    }
  }
  return [...out.values()];
}

const demoBond = (id: string, partnerId: string, kind: BondKind, score: number, days: number, now: number): Bond => {
  const level = bondLevel(score);
  return { id, kind, status: 'active', requester: false, partnerId, price: BOND_KINDS[kind].price, score, level, nextLevelAt: nextLevelAt(level), since: new Date(now - days * 86_400_000).toISOString(), expiresAt: null };
};

/** Offline demo: a few bonds per person, the same every time for the same id. */
export function demoBondsOf(id: string, now: number): Bond[] {
  if (id === 'me') {
    return [demoBond('d-me-1', 'u1', 'cift', 75, 8, now), demoBond('d-me-2', 'u2', 'kanka', 22, 21, now), demoBond('d-me-3', 'u9', 'kardes', 4, 5, now)];
  }
  const s = seedOf(id);
  const others = USERS.filter((u) => u.id !== id);
  if (!others.length) return [];
  const at = (k: number) => others[(s + k) % others.length].id;
  const kinds = BOND_ORDER.filter((k) => k !== 'cift');
  const list: Bond[] = [];
  if (s % 3 !== 0) list.push(demoBond(`d-${id}-1`, at(1), 'cift', (s % 120) + 10, (s % 90) + 1, now));
  list.push(demoBond(`d-${id}-2`, at(3), kinds[s % kinds.length], (s % 40) + 2, (s % 40) + 3, now));
  if (s % 2 === 0) list.push(demoBond(`d-${id}-3`, at(5), kinds[(s + 1) % kinds.length], s % 9, (s % 12) + 1, now));
  return list;
}
