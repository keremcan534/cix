// İlişki in live mode (server/api/relationships.mjs): my relationship, proposals both ways, someone's relationship as
// their profile shows it, the end preview and İlişki ayarları. Proposals, answers and ends go through the Bağlar routes
// (lib/live/bonds: liveRequestBond with a proposal, liveRespondBond, liveEndBond). Open screens read again when the
// live line says a bond or a relationship changed ('bond' with every proposal, answer and end; 'relationship' when the
// partner changes a setting), so both partners see the same at once.
import { useCallback, useEffect, useState } from 'react';

import * as api from '@/lib/api';
import { liveMode, rememberUser, toLocal, toServer } from '@/lib/live';
import { onLine } from '@/lib/live/live-line';
import {
  RULES_DEFAULT,
  parseMine,
  parsePrefs,
  parsePreview,
  parseProposal,
  parseRules,
  parseSeen,
  type EndPreview,
  type MyRelationship,
  type Proposal,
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

export async function loadRelationshipMe(): Promise<RelationshipMe> {
  const r = await api.relationshipMe();
  const mine = parseMine(r.relationship);
  const props = (v: unknown) => (Array.isArray(v) ? v.map(parseProposal).filter((p): p is Proposal => !!p).map((p) => ({ ...p, from: local(p.from), to: local(p.to) })) : []);
  return {
    relationship: mine ? { ...mine, partner: local(mine.partner) } : null,
    incoming: props(r.incoming),
    outgoing: props(r.outgoing),
    prefs: parsePrefs(r.prefs),
    rules: parseRules(r.rules),
  };
}

/** Someone's relationship as their profile shows it (null: none, or either partner hides it). */
export async function loadRelationshipOf(userId: string): Promise<SeenRelationship | null> {
  const id = userId === 'me' ? toServer('me') : userId;
  if (!id) return null;
  const r = await api.relationshipOf(id);
  const seen = parseSeen(r.relationship);
  return seen ? { ...seen, a: local(seen.a), b: local(seen.b) } : null;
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

/** My relationship, proposals and settings; `rules` before the first answer are the defaults. */
export function useRelationshipMe() {
  const on = liveRelationshipFor('me');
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
