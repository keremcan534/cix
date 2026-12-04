// Ayarlar › Bildirimler as the server keeps them (server/api/notify-prefs.mjs, GET/PATCH /api/me/notify), mapped to
// the store's settings. Pure, so the node tests check it; lib/live/notify-prefs does the reading and saving.

/** The server's switches. */
export type NotifySwitch = 'social' | 'live' | 'invites' | 'agency';
export type ServerNotify = { social: boolean; live: boolean; invites: boolean; agency: boolean; snoozeUntil: number };

/** The store's notifyTypes key of each switch but social (which is settings.notifySocial). */
export const TYPE_OF: Record<Exclude<NotifySwitch, 'social'>, 'live' | 'invite' | 'agency'> = { live: 'live', invites: 'invite', agency: 'agency' };

/** The server's answer, or null when it isn't one (an older server, a malformed body): the phone keeps its own. */
export function parseNotify(raw: unknown, now = Date.now()): ServerNotify | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : true);
  if (!['social', 'live', 'invites', 'agency'].some((k) => typeof r[k] === 'boolean')) return null;
  const until = typeof r.snoozeUntil === 'string' ? Date.parse(r.snoozeUntil) : NaN;
  return { social: bool(r.social), live: bool(r.live), invites: bool(r.invites), agency: bool(r.agency), snoozeUntil: Number.isFinite(until) && until > now ? until : 0 };
}

/** Snooze hours the app offers (the server takes 0 to 168). */
export const SNOOZE_HOURS = [1, 8, 24] as const;

type NoticeSwitches = { snoozeUntil: number; notifySocial: boolean; notifyFinance: boolean; notifyTypes: Record<string, boolean> };
/**
 * Whether the store's notify hides a notice of `kind` from the Bildirimler list. The snooze holds all but security and
 * finance; `type` makes the notice follow that switch (live, invite) instead of Sosyal or Ödeme, as the server's push
 * does (a followed room opening, a room invite); `always` (an account notice such as a level drop) is never hidden.
 */
export function noticeMuted(s: NoticeSwitches, kind: string, opts: { always?: boolean; type?: string } | undefined, now: number): boolean {
  if (opts?.always) return false;
  if (s.snoozeUntil > now && kind !== 'security' && kind !== 'finance') return true;
  if (opts?.type) return !(s.notifyTypes[opts.type] ?? true);
  return (kind === 'social' && !s.notifySocial) || (kind === 'finance' && !s.notifyFinance);
}
