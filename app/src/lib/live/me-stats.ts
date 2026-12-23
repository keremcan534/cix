// Live mode (lib/live): my own numbers on the "Ben" tab and my agency on the profile pill, read from the server.
// Takipçi, Takip and Arkadaş come from my public profile (GET /api/user?id=<my server id>), counted as my three
// lists are (lib/follow-ties tieCounts: one-way follows, friends apart), my agency from the same answer the /ajans
// hub shows (GET /api/agency/me). The Ben tab reads both again each time it comes to the front; other screens only
// read what is there. The profile answer also has the extras and album my completion (%) counts (lib/live/my-filled).
// Without a server address nothing here runs.
import { useIsFocused } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { agencyNet, type AssistantRemoval, type Me } from '@/lib/agency-net';
import { tieCounts } from '@/lib/follow-ties';
import { liveMode, myServerId } from '@/lib/live';
import { myFeed } from '@/lib/live/moments';
import { myFilled, useMyFilled } from '@/lib/live/my-filled';
import { noteMyProfile, putTies } from '@/lib/live/profile';
import { readWhileShown } from '@/lib/live/while-active';
import { agencyCommissionOf, type AgencyCommission } from '@/lib/host-center';
import { agencyLinkOf, joinWaiting, photoUnsettled, type AgencyLink } from '@/lib/me-view';

/** `friends` null: an older server that doesn't count them. */
export type MeStats = { serverId: string; followers: number; following: number; friends: number | null };
/** `agency` undefined: not read yet (or the read failed); null: I have no agency. `owner`: whose numbers these are. */
/** `removal`: a request to end my assistant role that waits for me or sits with management (owners, 25 Nov 2026). */
type Snap = { owner: string | null; stats: MeStats | null; agency: AgencyLink | null | undefined; removal?: AssistantRemoval | null; /** An agency assistant now (Asistan merkezi). */ assistant?: boolean; /** Another account on this phone is its streamer: no "Yayıncı Ol" (owners, 26 Nov 2026). */ deviceTaken?: boolean; /** My request to join an agency waits for its answer. */ joinWaiting?: boolean; /** My agency's commission this week (null: none, or a server before it). */ commission?: AgencyCommission | null; /** My gender check passed (Cinsiyet doğrulaması); undefined: not read yet, null: an older server that doesn't say. */ genderVerified?: boolean | null; /** An assistant offer waiting for my answer. */ offer?: { id: number; agency: { id: string; name: string }; share: { pct: number; since: string } } | null };

const EMPTY: Snap = { owner: null, stats: null, agency: undefined };
let snap: Snap = EMPTY;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const put = (p: Partial<Snap>) => {
  snap = { ...snap, ...p };
  listeners.forEach((l) => l());
};

let reading: Promise<void> | null = null;
/** Reads my counts and my agency again (one read at a time); a part that fails keeps what was there. */
export function refreshMeStats(): Promise<void> {
  if (!liveMode()) return Promise.resolve();
  reading ??= (async () => {
    const id = myServerId() ?? (await api.me()).id;
    // Another account signed in on this phone: the last one's numbers go first.
    if (snap.owner !== id) put({ ...EMPTY, owner: id });
    const [profile, agency] = await Promise.allSettled([api.userProfile(id), agencyNet.me()]);
    if (snap.owner !== id) return;
    if (profile.status === 'fulfilled') {
      putTies(id, profile.value);
      noteMyProfile(id, profile.value);
    }
    put({
      ...(profile.status === 'fulfilled' && { stats: { serverId: id, ...tieCounts(profile.value) }, genderVerified: typeof profile.value.genderVerified === 'boolean' ? profile.value.genderVerified : null }),
      ...(agency.status === 'fulfilled' && agencyPart(agency.value)),
    });
    // My posts only while they decide my completion (an empty album), and once: a post or a delete keeps it right.
    if (photoUnsettled(myFilled(id))) await myFeed(id).catch(() => {});
  })().finally(() => (reading = null));
  return reading;
}

/** My agency's part of the snapshot from a GET /api/agency/me answer (the commission is not in it: see below). */
const agencyPart = (a: Me): Partial<Snap> => ({ agency: agencyLinkOf(a), removal: openRemoval(a.assistant?.removal), assistant: a.assistant?.active === true, deviceTaken: a.streamer?.deviceTaken === true, joinWaiting: joinWaiting(a), offer: a.assistant?.pending ? a.assistant : null });

let readingRate: Promise<void> | null = null;
/**
 * Reads my agency again with its rate this week (?commission=1: only Yayıncı Merkezi asks, as the server sums the
 * agency's week for it). The rate moves during the week and starts again on Monday, so it is read on each visit.
 */
export function refreshMyCommission(): Promise<void> {
  if (!liveMode()) return Promise.resolve();
  readingRate ??= (async () => {
    const id = myServerId() ?? (await api.me()).id;
    if (snap.owner !== id) put({ ...EMPTY, owner: id });
    const a = await agencyNet.me({ commission: true });
    if (snap.owner !== id) return;
    put({ ...agencyPart(a), commission: agencyCommissionOf(a.membership) });
  })().finally(() => (readingRate = null));
  return readingRate;
}

/** Only a request I can act on or that is with management; anything malformed is none. */
const openRemoval = (r: AssistantRemoval | null | undefined) => (r && typeof r.id === 'number' && (r.status === 'pending' || r.status === 'disputed') ? r : null);

const useSnap = () => {
  const s = useSyncExternalStore(subscribe, () => snap, () => snap);
  const id = myServerId();
  return id && s.owner && s.owner !== id ? EMPTY : s;
};

/**
 * Ben tab: my server counts and id (null until read, and always without a server) and what my completion counts
 * (`filled`); read again on focus, when the app comes back, and a few times more while a read brings nothing
 * (lib/live/while-active readWhileShown).
 */
export function useMeStats() {
  const s = useSnap();
  const focused = useIsFocused();
  useEffect(() => {
    if (!liveMode() || !focused) return;
    return readWhileShown(refreshMeStats, () => !!snap.stats && snap.owner === myServerId() && !photoUnsettled(myFilled(snap.owner)));
  }, [focused]);
  const filled = useMyFilled(myServerId() ?? s.owner);
  return { stats: s.stats, filled, agency: s.agency, removal: s.removal ?? null, assistant: s.assistant === true, offer: s.offer ?? null, deviceTaken: s.deviceTaken === true, joinWaiting: s.joinWaiting === true, genderVerified: s.genderVerified };
}

/** My agency on the server for the profile pill: undefined until known. `read`: start a read if there is none yet. */
export function useMyServerAgency(read: boolean): AgencyLink | null | undefined {
  const s = useSnap();
  const wanted = read && liveMode() && s.agency === undefined;
  useEffect(() => {
    if (wanted) void refreshMeStats().catch(() => {});
  }, [wanted]);
  return s.agency;
}

/**
 * Yayıncı Merkezi: my agency's commission this week (null: none or not known; no compiled rate). `read`: read it
 * again each time the screen comes to the front.
 */
export function useMyAgencyCommission(read: boolean): AgencyCommission | null {
  const s = useSnap();
  const focused = useIsFocused();
  useEffect(() => {
    if (read && liveMode() && focused) void refreshMyCommission().catch(() => {});
  }, [read, focused]);
  return s.commission ?? null;
}
