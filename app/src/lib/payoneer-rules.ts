// Payoneer (server/api payoneer.mjs, owners 16 Dec 2026): a streamer's Para çek and an agency owner's payouts can be
// paid to the person's Payoneer account, once they linked it through Payoneer's registration page and Payoneer
// approved them. This reads the server's answers (GET /api/payoneer, POST …/link, …/refresh and the `payoneer` field
// of GET /api/wallet/withdrawals) and says what the screens show. Pure and defensive: a missing or malformed answer
// means Payoneer is not offered, never a crash. No React, no network.

/** The link's state at Payoneer: made but not approved yet, approved, switched off, refused. */
export type PayeeStatus = 'pending' | 'active' | 'inactive' | 'declined';
export type Payee = { status: PayeeStatus; linkedAt: string | null; checkedAt: string | null };
/** `on` false: Payoneer is not offered (the screens show nothing of it). `sandbox`: Payoneer's test environment. */
export type PayoneerState = { on: boolean; sandbox: boolean; payee: Payee | null };

export const PAYONEER_OFF: PayoneerState = { on: false, sandbox: false, payee: null };

const STATUSES: readonly PayeeStatus[] = ['pending', 'active', 'inactive', 'declined'];
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const time = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 40 ? v : null);

/**
 * My link, or null when there is none. A status this app doesn't know (a newer server) counts as waiting: the link
 * exists but can't be paid to yet, and the screen offers to link again.
 */
export function parsePayee(raw: unknown): Payee | null {
  const o = obj(raw);
  if (!o || typeof o.status !== 'string' || !o.status) return null;
  const status = STATUSES.includes(o.status as PayeeStatus) ? (o.status as PayeeStatus) : 'pending';
  return { status, linkedAt: time(o.linkedAt), checkedAt: time(o.checkedAt) };
}

/** GET /api/payoneer and POST /api/payoneer/refresh: anything but a clear `on: true` is "not offered". */
export function parsePayoneer(raw: unknown): PayoneerState {
  const o = obj(raw);
  if (!o || o.on !== true) return PAYONEER_OFF;
  return { on: true, sandbox: o.sandbox === true, payee: parsePayee(o.payee) };
}

/** The `payoneer` field of GET /api/wallet/withdrawals: null when the server sends none (an older server). */
export const parsePayoneerField = (raw: unknown): PayoneerState | null => (raw === undefined || raw === null ? null : parsePayoneer(raw));

/** Payoneer's page for the person to open: an https address only (never another scheme), else null. */
export function payoneerLinkUrl(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^https:\/\/[^\s]+$/.test(s) && s.length <= 2000 ? s : null;
}

/** POST /api/payoneer/link: the page to open and my link as it is now. */
export function parseLinkAnswer(raw: unknown): { url: string | null; payee: Payee | null } {
  const o = obj(raw);
  return { url: payoneerLinkUrl(o?.url), payee: parsePayee(o?.payee) };
}

/** Whether a withdrawal can go to Payoneer now: offered, and my link approved. */
export const payoneerReady = (p: PayoneerState | null | undefined) => !!p?.on && p.payee?.status === 'active';

/** The link's state in words, for a link that can't be paid to yet (null: none to show). */
export function payeeStatusText(p: Payee | null): string | null {
  switch (p?.status) {
    case 'pending':
      return 'Payoneer onayı bekleniyor';
    case 'declined':
      return 'Payoneer başvuruyu onaylamadı; destekle görüş';
    case 'inactive':
      return 'Payoneer hesabın şu an pasif';
    default:
      return null;
  }
}

/** Two answers that show the same (the same answer again doesn't wake the screens). */
export const samePayoneer = (a: PayoneerState, b: PayoneerState) =>
  a.on === b.on && a.sandbox === b.sandbox && a.payee?.status === b.payee?.status && a.payee?.linkedAt === b.payee?.linkedAt && a.payee?.checkedAt === b.payee?.checkedAt;
