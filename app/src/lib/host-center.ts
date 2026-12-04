// Yayıncı Merkezi's choices, kept free of the store and the screens so node --test can check them
// (tests/host-center.test.ts).
import type { AgencyLink } from '@/lib/me-view';
import { weekFromTally, type WeekDays } from '@/lib/week';

/**
 * Whether "Yayıncı başvurusu yap" fills in the demo's history (diamonds, a week's chart, locks from sample people).
 * Never in a live build: its balance, locks and week are the server's, and made-up ones would show up as money.
 */
export const seedsDemoHost = (live: boolean) => !live;

/**
 * Whether Yayıncı Merkezi opens on its dashboard. The phone's own switch, or, live, the server counting her a streamer
 * already (lib/live/auto-chat `tools`, which Ben shows the row by): she isn't asked to apply for what she is.
 */
export const hostDashboard = (live: boolean, isHost: boolean, serverTools: boolean | null | undefined) => isHost || (live && serverTools === true);

// --- Dashboard figures: the server's in a live build, never the phone's demo-era counts -------------------------

/** The streamer's agency as the dashboard shows it; undefined while a live build is still reading it (nothing shown). */
export type DashAgency = { name: string; logo: string } | null | undefined;
/**
 * Live: my agency as the server has it (lib/live/me-stats useMyServerAgency, as Ben's pill): the phone's own agency
 * id is the demo's and a live build never sets it. The demo: the sample agency of that id.
 */
export function dashboardAgency(live: boolean, server: AgencyLink | null | undefined, local: { name: string; logo?: string } | undefined): DashAgency {
  if (!live) return local ? { name: local.name, logo: local.logo ?? '🏢' } : null;
  if (server === undefined) return undefined;
  return server ? { name: server.name, logo: '🏢' } : null;
}

/** "Bu hafta": the server's days in a live build (null until read: the screen waits, never the phone's tally); the demo's tally. */
export const dashboardWeek = (live: boolean, server: WeekDays | null, tally: number[], now?: Date | number): WeekDays | null => (live ? server : weekFromTally(tally, now));

/** Para çekme: how many requests. Live: the server's list (null until read); the demo: the phone's. */
export const withdrawalCount = (live: boolean, server: { loaded: boolean; list: readonly unknown[] }, local: number): number | null => (live ? (server.loaded ? server.list.length : null) : local);

/**
 * What Yayıncı seviyesi counts. Live: the diamonds received in gifts as the server counts them (GET /api/me charmXp,
 * the same on every phone); the demo: the phone's own total (a live phone only sees the gifts that reached it).
 */
export const levelPoints = (live: boolean, charmXp: number, totalDiamonds: number) => Math.max(0, Math.floor((live ? charmXp : totalDiamonds) || 0));

/** My agency's commission this week as the server has it: `rate` 0–1 (paid on top of my diamonds), the level's name if shown. */
export type AgencyCommission = { rate: number; name: string | null };

/**
 * The commission in my own GET /api/agency/me answer (`membership.commission`, Dec 2026). null when the server gave
 * none or a malformed one (an older server, no membership, an agency not approved): the screen then shows no rate
 * rather than a compiled one that may be wrong.
 */
export function agencyCommissionOf(membership: unknown): AgencyCommission | null {
  if (!membership || typeof membership !== 'object') return null;
  const c = (membership as { commission?: unknown }).commission;
  if (!c || typeof c !== 'object') return null;
  const { rate, name } = c as { rate?: unknown; name?: unknown };
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 1) return null;
  return { rate, name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 30) : null };
}

/**
 * The agency's commission on the dashboard: live, the server's rate (none without it); the demo, the app's own.
 * `amount`: the commission on `gifts` diamonds at that rate.
 */
export function commissionLine(live: boolean, server: AgencyCommission | null | undefined, demoRate: number, gifts: number): (AgencyCommission & { amount: number }) | null {
  const c = live ? (server ?? null) : { rate: demoRate, name: null };
  if (!c) return null;
  return { rate: c.rate, name: c.name, amount: Math.round(Math.max(0, gifts) * c.rate) };
}
