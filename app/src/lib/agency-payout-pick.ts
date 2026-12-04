// Which agency's commission Gelir's "Ajans komisyonu" card shows (components/agency-payout-card.tsx), from GET
// /api/agency/me: an agency I own, else one whose team gave me the right to ask for payouts (approved or suspended),
// else a closed agency of mine that still has money to pay (closedAgencies, server agency.mjs: its owner asks for
// the last payout, with no minimum). Pure and defensive: an older server sends no closedAgencies, a malformed entry
// is left out.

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

export function pickPayoutAgency(me: { agencies?: PayoutPickAgency[]; closedAgencies?: unknown } | null): PayoutPick | null {
  if (!me) return null;
  const list = Array.isArray(me.agencies) ? me.agencies : [];
  const ok = (a: PayoutPickAgency) => (a.status === 'approved' || a.status === 'suspended') && (a.viewer === 'owner' || (a.viewer === 'staff' && !!a.perms?.includes('payouts.request')));
  const open = list.find((a) => a.viewer === 'owner' && ok(a)) ?? list.find(ok);
  if (open) return { id: open.id, name: open.name, status: open.status, closed: false };
  const closed = parseClosedAgencies(me.closedAgencies)[0];
  return closed ? { id: closed.id, name: closed.name, status: 'closed', closed: true } : null;
}

/** Whether the card's button asks: an open agency needs its minimum, a closed one anything left (no minimum). */
export function canAskPayout(pick: PayoutPick, available: number, minDiamonds: number) {
  if (pick.closed) return available > 0;
  return pick.status === 'approved' && available >= minDiamonds;
}
