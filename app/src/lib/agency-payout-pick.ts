// Which agencies' commission Gelir's "Ajans komisyonu" cards show (components/agency-payout-card.tsx), from GET
// /api/agency/me: an agency I own, else one whose team gave me the right to ask for payouts (approved or suspended),
// and next to it every closed agency of mine that still has money to pay (closedAgencies, server agency.mjs: its owner
// asks for the last payout, with no minimum), so an open agency never hides a closed one's balance. Pure and
// defensive: an older server sends no closedAgencies, a malformed or repeated entry is left out.

export type PayoutPickAgency = { id: string; name: string; status: string; viewer?: string | null; perms?: string[] };
export type ClosedAgency = { id: string; name: string; status: 'closed'; available: number; calculating: number; openPayout: boolean };
export type PayoutPick = { id: string; name: string; status: string; closed: boolean };

/** The closed agencies of GET /api/agency/me (`closedAgencies`), read defensively. */
export function parseClosedAgencies(v: unknown): ClosedAgency[] {
  if (!Array.isArray(v)) return [];
  const out: ClosedAgency[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const r = x as Record<string, unknown>;
    if (typeof r.id !== 'string' || typeof r.name !== 'string') continue;
    const n = (k: string) => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? (r[k] as number) : 0);
    out.push({ id: r.id, name: r.name, status: 'closed', available: n('available'), calculating: n('calculating'), openPayout: r.openPayout === true });
  }
  return out;
}

type MeLike = { agencies?: PayoutPickAgency[]; closedAgencies?: unknown } | null;

/** Every card to show: the open agency first (if any), then each closed agency with money left. */
export function pickPayoutAgencies(me: MeLike): PayoutPick[] {
  if (!me) return [];
  const list = Array.isArray(me.agencies) ? me.agencies : [];
  const ok = (a: PayoutPickAgency) => (a.status === 'approved' || a.status === 'suspended') && (a.viewer === 'owner' || (a.viewer === 'staff' && !!a.perms?.includes('payouts.request')));
  const open = list.find((a) => a.viewer === 'owner' && ok(a)) ?? list.find(ok);
  const out: PayoutPick[] = open ? [{ id: open.id, name: open.name, status: open.status, closed: false }] : [];
  for (const c of parseClosedAgencies(me.closedAgencies)) {
    if (!out.some((p) => p.id === c.id)) out.push({ id: c.id, name: c.name, status: 'closed', closed: true });
  }
  return out;
}

/**
 * The first card whose agency I own (an open one where I am the owner, or a closed one of mine), or null. An agency's
 * payout goes to its owner's Payoneer link (server payoneer.mjs), so only the owner's card offers to link it, once.
 */
export function ownedPayoutPick(me: MeLike, picks: PayoutPick[]): PayoutPick | null {
  if (!me) return null;
  const list = Array.isArray(me.agencies) ? me.agencies : [];
  const closed = parseClosedAgencies(me.closedAgencies);
  return picks.find((p) => (p.closed ? closed.some((c) => c.id === p.id) : list.some((a) => a.id === p.id && a.viewer === 'owner'))) ?? null;
}

/** The first card (the open agency, else a closed one). */
export function pickPayoutAgency(me: MeLike): PayoutPick | null {
  return pickPayoutAgencies(me)[0] ?? null;
}

/** Whether the card's button asks: an open agency needs its minimum, a closed one anything left (no minimum). */
export function canAskPayout(pick: PayoutPick, available: number, minDiamonds: number) {
  if (pick.closed) return available > 0;
  return pick.status === 'approved' && available >= minDiamonds;
}
