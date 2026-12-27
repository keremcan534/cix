// İlişki in live mode (server/api/relationships.mjs): my relationship, proposals both ways, someone's relationship as
// their profile shows it, the end preview and İlişki ayarları. Proposals, answers and ends go through the Bağlar routes
// (lib/live/bonds: liveRequestBond with a proposal, liveRespondBond, liveEndBond). Open screens read again when the
// live line says a bond or a relationship changed ('bond' with every proposal, answer and end; 'relationship' when the
// partner changes a setting), so both partners see the same at once.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { liveMode, onAccountChange, rememberUser, toLocal, toServer } from '@/lib/live';
import { onLine } from '@/lib/live/live-line';
import {
  RULES_DEFAULT,
  parseMine,
  parsePrivileges,
  parseSteps,
  parseXpPage,
  parsePrefs,
  parsePreview,
  parseProposal,
  parseRankPage,
  parseCollection,
  parseMemory,
  parseMemoryPage,
  parseProfile,
  parseRules,
  parseSeen,
  type EndPreview,
  type HeartLook,
  type HeartStep,
  type MyRelationship,
  type Proposal,
  type RankBoard,
  type RankPage,
  type RelPerson,
  type RelPrefs,
  type RelRules,
  type SeenRelationship,
} from '@/lib/relationship-view';
import { isServerId } from '@/data/mock';

/** A server person as this phone knows them: remembered for the profile screens, 'me' for me. */
const local = (p: RelPerson): RelPerson => {
  rememberUser({ id: p.id, name: p.name, avatarUrl: p.avatarUrl });
  return { ...p, id: toLocal(p.id) };
};

export type RelationshipMe = { relationship: MyRelationship | null; incoming: Proposal[]; outgoing: Proposal[]; prefs: RelPrefs; rules: RelRules };

// The hearts staff designed and the level steps, as the last answer had them (every KalpHeart reads them).
let looks: Record<number, HeartLook> = {};
let steps: HeartStep[] = RULES_DEFAULT.levels;
const subs = new Set<() => void>();
function remember(r: RelRules) {
  looks = r.looks;
  steps = r.levels;
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const useHeartLooks = () => useSyncExternalStore(subscribe, () => looks);
export const useHeartSteps = () => useSyncExternalStore(subscribe, () => steps);

/** My partner as the last answer had it (Faz 5: the chat's bubble and theme): who, the level's rights, our cover. */
export type CoupleLook = { partnerId: string; level: number; rights: string[]; cover: string | null };
let couple: CoupleLook | null = null;
let coupleRead = false;
// Another account on this phone starts from nothing: never the last one's partner in its chats.
onAccountChange(() => {
  couple = null;
  coupleRead = false;
  subs.forEach((f) => f());
});
/**
 * My partner's look when `userId` is my partner (null otherwise). Reads my relationship once a session if no screen
 * has yet; İlişki Merkezi and the others keep it fresh.
 */
export function useCouple(userId: string) {
  const v = useSyncExternalStore(subscribe, () => couple);
  useEffect(() => {
    if (!coupleRead && liveRelationshipFor('me')) {
      coupleRead = true;
      void loadRelationshipMe().catch(() => (coupleRead = false));
    }
  }, []);
  return v && v.partnerId === userId ? v : null;
}

export async function loadRelationshipMe(): Promise<RelationshipMe> {
  const r = await api.relationshipMe();
  const mine = parseMine(r.relationship);
  const rules = parseRules(r.rules);
  remember(rules);
  const props = (v: unknown) => (Array.isArray(v) ? v.map(parseProposal).filter((p): p is Proposal => !!p).map((p) => ({ ...p, from: local(p.from), to: local(p.to) })) : []);
  const partner = mine ? local(mine.partner) : null;
  couple = mine && partner ? { partnerId: partner.id, level: mine.heart.level, rights: mine.privileges.filter((p) => p.ready).map((p) => p.key), cover: mine.profile?.cover ?? null } : null;
  coupleRead = true;
  subs.forEach((f) => f());
  return {
    relationship: mine && partner ? { ...mine, partner } : null,
    incoming: props(r.incoming),
    outgoing: props(r.outgoing),
    prefs: parsePrefs(r.prefs),
    rules,
  };
}

/** Kalp Seviyeleri: each level's İDP, title and the rights it opens. */
export async function loadHeartLevels() {
  const r = await api.relationshipLevels();
  const list = Array.isArray(r.levels) ? r.levels : [];
  return { steps: parseSteps(list), privileges: list.map((x) => parsePrivileges(x && typeof x === 'object' ? (x as { privileges?: unknown }).privileges : null)) };
}
/** I opened İlişki Merkezi today (both did: the visit's İDP). Never fails a screen. */
export const markVisit = () => api.relationshipVisit().catch(() => null);
/** This phone played the level-up to `level`: it never plays again. */
export const markCelebrated = (id: number, level: number) => api.relationshipCelebrated(id, level).catch(() => null);
export const loadXpHistory = async (offset = 0) => parseXpPage(await api.relationshipXp(offset));

/** Anılarımız: ours (with the waiting ones), or someone's shared ones (`user`). */
export const loadMemories = async (offset = 0, user?: string) => parseMemoryPage(await api.relationshipMemories(offset, user && user !== 'me' ? (toServer(user) ?? user) : undefined));
export const writeMemory = async (text: string, cover: string) => parseMemory((await api.writeRelationshipMemory(text, cover)).memory);
export const approveMemory = async (id: number) => parseMemory((await api.approveRelationshipMemory(id)).memory);
export const deleteMemory = (id: number) => api.deleteRelationshipMemory(id);
/** The couple's cover and motto: I ask, the partner says yes or no (my own "no" withdraws it). */
export const askProfile = async (change: { cover?: string; motto?: string }) => parseProfile((await api.askRelationshipProfile(change)).profile);
export const answerProfile = async (yes: boolean) => parseProfile((await api.answerRelationshipProfile(yes)).profile);
export const loadCollection = async () => parseCollection(await api.relationshipCollection());

/** Çift mikrofon bağlantısı: the couples among these server ids (both show the link, Lv4+). Bad rows are dropped. */
export async function loadRoomCouples(users: string[]): Promise<{ a: string; b: string; level: number }[]> {
  const r = await api.relationshipPairs(users.slice(0, 30));
  return (Array.isArray(r.pairs) ? r.pairs : [])
    .map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : null))
    .filter((p): p is Record<string, unknown> => !!p && typeof p.a === 'string' && typeof p.b === 'string' && typeof p.level === 'number' && Number.isInteger(p.level))
    .map((p) => ({ a: p.a as string, b: p.b as string, level: p.level as number }));
}

/** Çift Sıralaması: a board's page (50 a page from `offset`), my place, last period's first three. */
export async function loadRankings(board: RankBoard, offset = 0): Promise<RankPage> {
  const p = parseRankPage(await api.relationshipRankings(board, offset), board);
  const both = <T extends { a: RelPerson; b: RelPerson }>(r: T): T => ({ ...r, a: local(r.a), b: local(r.b) });
  return { ...p, rows: p.rows.map(both), last: p.last ? { ...p.last, rows: p.last.rows.map(both) } : null };
}

/** Someone's relationship as their profile shows it (null: none, or either partner hides it). */
export async function loadRelationshipOf(userId: string): Promise<SeenRelationship | null> {
  const id = userId === 'me' ? toServer('me') : userId;
  if (!id) return null;
  const r = await api.relationshipOf(id);
  const seen = parseSeen(r.relationship);
  return seen ? { ...seen, a: local(seen.a), b: local(seen.b), heart: seen.heart ?? null } : null;
}

export async function loadEndPreview(id: number): Promise<EndPreview | null> {
  const p = parsePreview((await api.relationshipEndPreview(id)).preview);
  return p ? { ...p, partner: local(p.partner) } : null;
}

export async function loadRelationshipPrefs() {
  const r = await api.relationshipPrefs();
  return { prefs: parsePrefs(r.prefs), shared: parsePrefs(r.shared) };
}
export async function saveRelationshipPref(key: keyof RelPrefs, value: boolean) {
  const r = await api.setRelationshipPrefs({ [key]: value });
  return { prefs: parsePrefs(r.prefs), shared: parsePrefs(r.shared) };
}

/** Whose relationship comes from the server: me (signed in) and real people. */
export const liveRelationshipFor = (userId: string) => liveMode() && (userId === 'me' ? !!toServer('me') : isServerId(userId));

/** Re-reads on the live line's bond and relationship events (another phone accepted, ended, changed a setting). */
function useLineReload(reload: () => void, on: boolean) {
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onLine((e) => {
      if (e.type !== 'bond' && e.type !== 'relationship') return;
      if (timer) clearTimeout(timer);
      // The server tells after its commit; a short wait lets a burst (accept + the other proposals closing) settle.
      timer = setTimeout(reload, 400);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [reload, on]);
}

/** Someone's relationship on their profile, read again when a bond or relationship changes. */
export function useRelationshipOf(userId: string) {
  const on = liveRelationshipFor(userId);
  const [state, setState] = useState<{ key: string; rel: SeenRelationship | null } | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    loadRelationshipOf(userId)
      .then((rel) => alive && setState({ key: userId, rel }))
      .catch(() => alive && setState((s) => (s?.key === userId ? s : { key: userId, rel: null })));
    return () => {
      alive = false;
    };
  }, [on, userId, tick]);
  useLineReload(reload, on);
  return { rel: state?.key === userId ? state.rel : null, loaded: state?.key === userId, reload };
}

/**
 * True once my account is known on this phone: a screen opened straight from a link or a cold start may draw before the
 * session has loaded, and nothing else would draw it again.
 */
function useSignedIn() {
  const now = liveRelationshipFor('me');
  const [, redraw] = useState(0);
  useEffect(() => {
    if (now || !liveMode()) return;
    const t = setInterval(() => {
      if (liveRelationshipFor('me')) {
        clearInterval(t);
        redraw((n) => n + 1);
      }
    }, 300);
    return () => clearInterval(t);
  }, [now]);
  return now;
}

/** My relationship, proposals and settings; `rules` before the first answer are the defaults. */
export function useRelationshipMe() {
  const on = useSignedIn();
  const [data, setData] = useState<RelationshipMe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    loadRelationshipMe()
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Yüklenemedi'));
    return () => {
      alive = false;
    };
  }, [on, tick]);
  useLineReload(reload, on);
  return { data, rules: data?.rules ?? RULES_DEFAULT, error, reload, on };
}
