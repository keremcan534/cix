// The red dot on Ben › Çantam: what I saw in the bag last time, kept on the phone per account (as lib/visitors-seen
// does for the visitors), so another account signed in on this phone starts from nothing. The rule is lib/bag-seen-core.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused } from 'expo-router';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { cosmeticById } from '@/data/catalog';
import { bagHasNew, bagKept, bagNow, parseLooks, type BagLook } from '@/lib/bag-seen-core';
import { liveMode, myServerId } from '@/lib/live';
import { refreshBackpackIfOld, useBackpackHeld } from '@/lib/live/backpack';
import { refreshBagIfOld, useBagHeld } from '@/lib/live/bag';

const KEY = 'similarclub:bag-seen';

let looks: Record<string, BagLook> = {};
/** The phone's copy was read: until then nothing is written and the dot stays off. */
let ready = false;
let loading = false;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  if (!loading) {
    loading = true;
    void AsyncStorage.getItem(KEY)
      .then((raw) => (looks = parseLooks(raw ? JSON.parse(raw) : null)))
      .catch(() => {})
      .finally(() => {
        ready = true;
        publish();
      });
  }
  return () => void listeners.delete(l);
};

function keep(owner: string, look: BagLook) {
  if (looks[owner] === look) return;
  looks = { ...looks, [owner]: look };
  publish();
  void AsyncStorage.setItem(KEY, JSON.stringify(looks)).catch(() => {});
}

/** The bag as it is held now, whose it is, and what they saw of it. `inventory`: the demo's items. */
function useLook(inventory: ReadonlySet<string>) {
  const live = liveMode();
  const bag = useBagHeld();
  const gifts = useBackpackHeld();
  const now = useMemo(() => (live ? bagNow(bag?.items ?? null, gifts?.items ?? null) : bagNow([...inventory].map((sku) => ({ sku, kind: cosmeticById(sku)?.kind ?? '' })), [])), [live, bag, gifts, inventory]);
  const isReady = useSyncExternalStore(subscribe, () => ready, () => ready);
  const owner = live ? myServerId() : 'demo';
  const seen = useSyncExternalStore(subscribe, () => (owner ? looks[owner] : undefined), () => undefined);
  return { now, seen, owner: isReady ? owner : null };
}

/**
 * Ben: whether Çantam's dot is lit. The bag is read again as Ben comes to the front, at most once a minute, and only
 * once I'm signed in: a read asked before that is nobody's (lib/live/focus-store drops it), and the sign-in's own read
 * would join it and be lost too (Ben opened by a link).
 */
export function useBagUnseen(inventory: ReadonlySet<string>): boolean {
  const { now, seen, owner } = useLook(inventory);
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || !owner || !liveMode()) return;
    refreshBagIfOld();
    refreshBackpackIfOld();
  }, [focused, owner]);
  useEffect(() => {
    if (owner) keep(owner, bagKept(now, seen));
  }, [owner, now, seen]);
  return !!owner && bagHasNew(now, seen);
}

/** Çantam: what it holds counts as seen while it is in front. */
export function useMarkBagSeen(inventory: ReadonlySet<string>) {
  const { now, seen, owner } = useLook(inventory);
  const focused = useIsFocused();
  useEffect(() => {
    if (owner && focused && bagHasNew(now, seen)) keep(owner, { ...seen, ...now });
  }, [owner, focused, now, seen]);
}
