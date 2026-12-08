// Davet bağlantısı (owners, 8 Dec 2026): an agency's (or an agency assistant's) code, or a friend's Arkadaşını Getir
// code, carried by one web link, similarclub.online/k/?kod=KOD (one page, no server rewrite on the GoDaddy site). The site page opens the app when it is installed
// (similarclub://k/KOD), else Google Play with `referrer=kod=KOD`, which the app reads on its first open (Google Play
// Install Referrer). An agency code then joins her to that agency by itself once she is signed in
// (components/invite-link-join); a friend's code fills the sign-up's davet kodu field. Pure, so node --test checks it.
import { cleanInviteCode } from '@/lib/invite-view';

export type InviteLink = { kind: 'agency' | 'friend'; code: string };

/** The link a person shares. */
export const inviteWebLink = (code: string) => `https://similarclub.online/k/?kod=${encodeURIComponent(code)}`;

/** The server's agency / assistant code (server/api/agency-lib JOIN_CODE). */
const AGENCY_CODE = /^[A-Z0-9]{4,10}$/;

/** A code as it came: a friend's SIMI-… code, else an agency code, else null. */
export function inviteOfCode(text: string | null | undefined): InviteLink | null {
  if (typeof text !== 'string' || text.length > 40) return null;
  const s = text.trim().toUpperCase();
  const friend = /^SIMI/.test(s) ? cleanInviteCode(s) : null;
  if (friend) return { kind: 'friend', code: friend };
  return AGENCY_CODE.test(s) ? { kind: 'agency', code: s } : null;
}

function decode(s: string) {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

/** Google Play's install referrer ("kod=AB12&utm_source=…"); an organic install's has no kod. */
export function inviteOfReferrer(referrer: string | null | undefined): InviteLink | null {
  if (typeof referrer !== 'string' || referrer.length > 500) return null;
  for (const part of decode(referrer).split('&')) {
    const [k, v = ''] = part.split('=');
    if (k.trim().toLowerCase() === 'kod') return inviteOfCode(decode(v));
  }
  return null;
}

/**
 * An address that opened the app: similarclub://k/KOD, https://similarclub.online/k/?kod=KOD (or /k/KOD), a path
 * "/k/KOD", or the older similarclub://ajans/katil?kod=KOD. Null for every other address.
 */
export function inviteOfPath(url: string | null | undefined): InviteLink | null {
  if (typeof url !== 'string' || url.length > 500) return null;
  let rest = url.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(rest);
  if (scheme) rest = /^https?$/i.test(scheme[1]) ? scheme[2].replace(/^[^/?#]*/, '') : scheme[2];
  const [pathPart, query = ''] = rest.split('#')[0].split('?');
  const path = `/${pathPart.replace(/^\/+/, '').replace(/\/+$/, '')}`;
  const k = /^\/k\/([^/]+)$/i.exec(path);
  if (k) return inviteOfCode(decode(k[1]));
  if (/^\/(?:k|ajans\/katil)$/i.test(path)) return inviteOfReferrer(query);
  return null;
}

/** The pending invite as stored: kept a month, then forgotten. */
export type PendingInvite = InviteLink & { at: number };
export const PENDING_DAYS = 30;

export function pendingOf(raw: string | null | undefined, now = Date.now()): PendingInvite | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<PendingInvite>;
    const inv = inviteOfCode(p.code);
    if (!inv || inv.kind !== p.kind || typeof p.at !== 'number' || now - p.at > PENDING_DAYS * 86400e3 || p.at > now + 60e3) return null;
    return { ...inv, at: p.at };
  } catch {
    return null;
  }
}

/**
 * What an agency join's refusal means for the code kept on the phone: `keep` (try again later: no connection, or a
 * "Kadın" account before her face check), `drop` quietly (a man's account can't be a streamer; already in this
 * agency), or `tell` the server's reason and drop it.
 */
export function joinOutcome(e: { status?: number; code?: string; message?: string } | null, gender: string | null | undefined): 'keep' | 'drop' | 'tell' {
  if (!e || typeof e.status !== 'number') return 'keep';
  if (e.status >= 500 || e.status === 429) return 'keep';
  if (e.code === 'woman_verify_needed') return 'keep';
  if (e.status === 403 && gender !== 'Kadın') return 'drop';
  if (e.status === 409 && /Zaten bu ajanstas/.test(e.message ?? '')) return 'drop';
  return 'tell';
}
