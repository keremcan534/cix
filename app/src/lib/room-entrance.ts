// Entrances in a room (docs/CANLI_ODA.md, docs/BAGLAR.md): who came in while I'm here, what my phone shows for it
// and with whose look. A server room learns its people from the voice connection (lib/live/room-bus), which lists
// everyone inside, so the people already there when I came are not entrances: a newcomer gets no line and no entry
// effect for them, and coming back into a room (or my connection coming back) writes nobody's line again (peerStep).
// An entry effect is always the entering person's own shop look (their entry, ride, noble rank and
// VIP color, server/api/economy.mjs GET /api/looks): never the viewer's, and nobody's room role changes it.
// Pure, so the rules are unit tested (tests/room-entrance.test.ts).
import type { EntryFx, RankEntryFx } from '@/components/fx/entry';
import { cosmeticById } from '@/data/catalog';
import type { Plate } from '@/lib/shop-live-core';
import { vipTier } from '@/data/economy';
import { nobleInfo } from '@/data/status';
import { rankLookOf } from '@/lib/rank-core';

/**
 * How someone got into the room's people. `fresh`: they came in after me, an entrance I saw (the people already inside
 * when I came, after a reconnect of mine too, are not). `at`: when they came in (the voice server's clock, ms; 0 not
 * known). `away`: how long ago they left during my visit (ms; null: not seen leaving), so a dropped connection coming
 * back can be told from someone walking in.
 */
export type PeerJoin = { fresh: boolean; at: number; away: number | null };

/**
 * Whether someone who came in at `at` came in after me (`mine`), both on the voice server's clock. Someone already
 * inside when I came (earlier, or not known) did not. The same second counts as after (the clock has whole seconds).
 */
export const cameInAfter = (at: number | undefined, mine: number) => mine > 0 && !!at && at >= mine;

/**
 * The voice connection's people (`here`: local id → name and join time, my own account left out) against the room's
 * presence (`members`): who left, and who is new and how they came. `meJoinedAt`: when I came in on this connection
 * (0 while connecting: then nobody is fresh); `leftAt`: when each person left during this visit (this phone's clock).
 */
export function peerChanges(
  members: readonly string[],
  here: ReadonlyMap<string, { name: string; joinedAt?: number }>,
  meJoinedAt: number,
  leftAt: ReadonlyMap<string, number>,
  now: number,
): { leaves: string[]; joins: { uid: string; name: string; join: PeerJoin }[] } {
  const leaves = members.filter((uid) => uid !== 'me' && !here.has(uid));
  const joins = [...here]
    .filter(([uid]) => !members.includes(uid))
    .map(([uid, p]) => {
      const gone = leftAt.get(uid);
      return { uid, name: p.name, join: { fresh: cameInAfter(p.joinedAt, meJoinedAt), at: p.joinedAt ?? 0, away: gone === undefined ? null : now - gone } };
    });
  return { leaves, joins };
}

/**
 * Someone back this soon after leaving is a dropped connection coming back, not a walk out and in: no line either way
 * ("odadan ayrıldı" waits this long and is dropped when they come back) and no entry effect. Short on purpose:
 * someone who walks out and back in a little later is an entrance, and everyone should see it.
 */
export const RETURN_MS = 15_000;

/**
 * What my phone shows for someone joining the room's people: the chat line ("X odaya girdi") and their own entry
 * effect. Nothing for the people already inside when I came (theirs played for the people there then), nothing for
 * someone I blocked. Someone back during my visit gets the line again only after RETURN_MS (their "odadan ayrıldı" was
 * written then), the effect too when it is an entrance. `effectsOn`: my Efekt ayarları › Giriş efektleri. Room roles
 * play no part.
 */
export function entranceView(join: PeerJoin, { blocked = false, effectsOn = true }: { blocked?: boolean; effectsOn?: boolean } = {}) {
  const line = !blocked && (join.away === null ? join.fresh : join.away >= RETURN_MS);
  const effect = line && join.fresh && effectsOn;
  return { line, effect };
}

/**
 * What one room screen remembers of the voice connection's people between two of its lists (lib/live/room
 * useLiveRoomSync). `conn`: my join time on the connection the room's presence was last matched to (0: none yet on this
 * visit); `leftAt`: when each person left during this visit (this phone's clock); `held`: "odadan ayrıldı" lines not
 * written yet (someone back within RETURN_MS gets none); `names`: the last name the connection gave each person.
 */
export type PeerLog = {
  conn: number;
  leftAt: ReadonlyMap<string, number>;
  held: ReadonlyMap<string, number>;
  names: ReadonlyMap<string, string>;
  /** Who said "bye" (left on purpose, lib/live/room-bus) during this visit, and when (this phone's clock). */
  byes?: ReadonlyMap<string, number>;
};
export const newPeerLog = (): PeerLog => ({ conn: 0, leftAt: new Map(), held: new Map(), names: new Map(), byes: new Map() });

/** How long a "bye" counts: the voice connection's leave comes right after it; a stale one is forgotten. */
export const BYE_MS = 60_000;
/** Someone said "bye" (they chose "Odadan çık"): their leave is a walk-out, and their return an entrance. */
export const peerBye = (log: PeerLog, uid: string, now: number): PeerLog => ({ ...log, byes: new Map(log.byes ?? []).set(uid, now) });

export type PeerStep = {
  log: PeerLog;
  /** Out of the room's presence now (no line yet: that is `lines`, later). */
  leaves: string[];
  /** Into it now; `join` says what each shows (entranceView). */
  joins: { uid: string; name: string; join: PeerJoin }[];
  /** "X odadan ayrıldı" lines due now, oldest first. */
  lines: { uid: string; name: string }[];
  /** When (this phone's clock) the next held line is due, to look again then; null: none held. */
  next: number | null;
};

/**
 * One list from the voice connection (`here`: local id → name and join time, my own account left out) against the
 * room's presence (`members`), with what the screen remembers (`log`). Re-entering a room, my connection coming back,
 * a short drop of someone else's write nothing (Güncelleme 7, madde 14):
 *  - while I'm not connected (`meJoinedAt` 0) nothing changes: the list is empty or old, and nobody left;
 *  - the first list of each connection (a new visit, or mine back after a drop) is a silent baseline: the presence
 *    follows it, with no lines and no effects (the people found are not entrances, those gone are not leavers seen);
 *  - after it, a leaver's line waits RETURN_MS and is dropped when they come back in time (a dropped connection);
 *    someone back later gets "odaya girdi" again (entranceView).
 */
export function peerStep(log: PeerLog, members: readonly string[], here: ReadonlyMap<string, { name: string; joinedAt?: number }>, meJoinedAt: number, now: number): PeerStep {
  // Not connected: held lines wait for the connection's first list (no timer meanwhile; that list decides them).
  if (meJoinedAt <= 0) return { log, leaves: [], joins: [], lines: [], next: null };
  const baseline = meJoinedAt !== log.conn;
  const leftAt = new Map(log.leftAt);
  const held = new Map(log.held);
  const names = new Map(log.names);
  const byes = new Map([...(log.byes ?? [])].filter(([, at]) => now - at < BYE_MS));
  // Due lines first, so someone back after theirs gets "odaya girdi" after "odadan ayrıldı". Someone back on a baseline
  // (I wasn't connected to see when) gets neither; someone back sooner than RETURN_MS neither (the join drops theirs).
  const lines: { uid: string; name: string }[] = [];
  for (const [uid, at] of [...held].sort((a, b) => a[1] - b[1])) {
    if (baseline && here.has(uid)) held.delete(uid);
    else if (now - at >= RETURN_MS) {
      held.delete(uid);
      lines.push({ uid, name: names.get(uid) ?? 'Bir üye' });
    }
  }
  const changes = peerChanges(members, here, meJoinedAt, baseline ? new Map() : leftAt, now);
  if (!baseline) {
    for (const uid of changes.leaves) {
      leftAt.set(uid, now);
      // A walk-out ("bye" said): their line now, not after RETURN_MS. A drop's line waits.
      if (byes.has(uid)) lines.push({ uid, name: names.get(uid) ?? 'Bir üye' });
      else held.set(uid, now);
    }
  }
  for (const j of changes.joins) held.delete(j.uid);
  // Back after a walk-out, however soon: an entrance (their line and entry effect), not a dropped connection.
  const joins = baseline
    ? changes.joins.map((j) => ({ ...j, join: { fresh: false, at: j.join.at, away: null } }))
    : changes.joins.map((j) => (byes.has(j.uid) && j.join.away !== null ? { ...j, join: { ...j.join, away: Math.max(j.join.away, RETURN_MS) } } : j));
  for (const j of changes.joins) byes.delete(j.uid);
  for (const [uid, p] of here) names.set(uid, p.name);
  return { log: { conn: meJoinedAt, leftAt, held, names, byes }, leaves: changes.leaves, joins, lines, next: nextDue(held) };
}

/** When the oldest held line is due; null when none is held. */
function nextDue(held: ReadonlyMap<string, number>): number | null {
  let first: number | null = null;
  for (const at of held.values()) if (first === null || at < first) first = at;
  return first === null ? null : first + RETURN_MS;
}

/**
 * A person's entry banner from their own look: the effect, the ride (`rideId` for its picture), the noble badge, and
 * the banner's colors: `tint` undefined with an entry item (its own colors), else the VIP tier's (null: the app's).
 */
export type EntryPlan = {
  fx: EntryFx;
  /** Their Rütbe tier when their entrance shows it (Rütbe giriş animasyonu). */
  rank?: number;
  rideId?: string;
  ride?: string;
  badge?: string;
  tint?: readonly [string, string] | null;
  /** The team's own entry effect (Yönetim › Mağaza): its clip (fx entry <id>) and the name plate on it. */
  clip?: string;
  plate?: Plate | null;
  /** Kişiselleştirilmiş giriş efekti: their own line in place of "odaya girdi". */
  line?: string;
};
/** A Rütbe tier's own entry banner (components/fx/entry rutbeN); null outside 1–5. */
export const rankEntryFx = (tier: number): RankEntryFx | null => (tier >= 1 && tier <= 5 ? (`rutbe${Math.floor(tier)}` as RankEntryFx) : null);

/**
 * What `look` (one person's, as the server keeps it) shows when its owner comes in; null when nothing worn shows.
 * Everyone in the room sees what the person sees on their own phone (the customer's note, 18 Nov): a VIP level alone
 * brings the banner, and so does an entry effect this phone can't play: one taken out of the shop (data/catalog
 * `retired`), or one the team added after this phone last read the shop.
 */
export function entryPlanOf(look: { entry?: string | null; ride?: string | null; noble?: number | null; vipLevel?: number; rank?: unknown } | undefined): EntryPlan | null {
  if (!look) return null;
  const known = cosmeticById(look.entry ?? undefined);
  const wearing = known?.kind === 'entry' || (!!look.entry && !known);
  // Only an item of its own slot. The team's own item still plays for whoever has it after it left the shelf.
  const worn = (id: string | null | undefined, kind: 'entry' | 'ride') => {
    const c = cosmeticById(id ?? undefined);
    return c?.kind === kind && (!c.retired || !!c.remote?.video) ? c : undefined;
  };
  const entryItem = worn(look.entry, 'entry');
  const ride = worn(look.ride, 'ride');
  // Their Rütbe's entrance as the server allows it (rankEntryOf); an older server's look has only `noble`.
  const tier = rankEntryOf(look, true);
  // Kişiselleştirilmiş giriş efekti (approved by staff): its template in their colours with their line, unless they
  // wear an entry effect of their own.
  const custom = tier && !entryItem ? (rankLookOf(look.rank)?.customEntry ?? null) : null;
  const noble = tier ? nobleInfo(tier) : undefined;
  const vip = look.vipLevel ?? 0;
  if (!wearing && !ride && !noble && vip < 1) return null;
  const badge = [noble ? `${noble.emoji} ${noble.name}` : '', vip > 0 ? `VIP ${vip}` : ''].filter(Boolean).join(' · ');
  return {
    ...(tier ? { rank: tier } : {}),
    // Nothing of their own: their Rütbe tier's own banner (components/fx/entry rutbeN), else the plain one.
    fx: (entryItem?.fx as EntryFx | undefined) ?? (custom?.template as EntryFx | undefined) ?? (tier ? rankEntryFx(tier) : null) ?? 'vip',
    ...(entryItem?.remote?.video ? { clip: entryItem.id, plate: entryItem.remote.plate ?? null } : {}),
    ...(ride ? { rideId: ride.id, ride: ride.emoji } : {}),
    ...(badge ? { badge } : {}),
    // A tier's banner keeps its own colours; the plain one takes the VIP colour.
    ...(custom ? { tint: custom.colors, line: custom.line } : entryItem || tier ? {} : { tint: vipTier(vip)?.color ?? null }),
  };
}

// --- Rütbe giriş animasyonu (the owners' Rütbe şartnamesi §9) -----------------------------------------------------
/**
 * The tier someone's entrance shows (0: none): the server's look says it (`rank.entry`: their tier opens it, they
 * didn't turn it off, it isn't suspended or hidden). `legacy`: a look from a server that sends no `rank` shows its
 * `noble` as before (the banner); the chat line's greeting waits for the server's word.
 */
export function rankEntryOf(look: { noble?: number | null; rank?: unknown } | undefined, legacy = false): number {
  if (!look) return 0;
  if (look.rank === undefined) return legacy ? (look.noble ?? 0) : 0;
  const r = rankLookOf(look.rank);
  return r?.entry ? r.tier : 0;
}

/** How long the same person's entry effect waits before it shows again on my phone (§9: no in-and-out spam). */
export const ENTRY_GAP_MS = 60_000;
/** Whether someone's entry effect may show now: none shown for them in the last `gapMs` (`last`: when one did). */
export const entryEffectDue = (last: number | undefined, now: number, gapMs = ENTRY_GAP_MS) => last === undefined || now - last >= gapMs;

/** What a room's owner lets entrances show (room rules `entryEffects`): all, the banner only, or none. */
export type RoomEntryFx = 'all' | 'light' | 'off';
export const roomEntryFxOf = (v: unknown): RoomEntryFx => (v === 'light' || v === 'off' ? v : 'all');

/**
 * Doğum günü (server/api/birthday.mjs): the arrival line of someone whose birthday is today (their look's `birthday`),
 * drawn in the birthday colours (FeedMsg tone 'birthday'): "🎂 Ada odaya girdi · Bugün doğum günü! 🎉". A Rütbe
 * greeting (`rankLine`) stays and gets the birthday after it.
 */
export function birthdayArrivalLine(name: string, rankLine?: string): string {
  return rankLine ? `${rankLine} · 🎂 Bugün doğum günü!` : `🎂 ${name} odaya girdi · Bugün doğum günü! 🎉`;
}

/** The room's chat line for a Rütbe entrance (its greeting): "🛡️ Kont Ada aramıza katıldı". */
export function rankArrivalLine(tier: number, name: string, tierName?: string): string {
  const t = nobleInfo(tier);
  return `${t?.emoji ?? '✨'} ${tierName || t?.name || 'Rütbeli misafirimiz'} ${name} aramıza katıldı`;
}
