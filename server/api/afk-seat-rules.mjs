// Mikrofonda AFK (owners, 30 Nov 2026: "mikrofonu açıksa afk değildir kapalıysa ve dokunmuyorsa afkdir", then Balkon):
// someone on a mic with their microphone off who hasn't touched the screen for `minutes` (Canlı ayarlar › Oda
// sıralaması › rank_afk_seat_min, 60; 0: off) is taken off the mic by the server (room-rank.mjs, each count), after a
// warning `WARN_MIN` minutes before. Pure: the rule alone.
//
// Never on a guess: only from a fresh report of the person's own phone (an older app sends none: never moved), only
// with LiveKit's word that the microphone is off (unknown: never moved). The room's owner, whoever sits in the
// Patron koltuğu (paid for) and agency owners (owners, 13 Dec 2026: "Ajans sahipleri mikten düşmesin") are never moved.

/** How long before the move the person is warned. */
export const WARN_MIN = 5;
/** A phone's report older than this says nothing about now (room-rank.mjs REPORT_FRESH_MS). */
export const FRESH_MS = 3 * 60_000;

/**
 * What to do with one person now: 'remove' (off the mic), 'warn' (the warning, once), or 'none'.
 * `seat`: their mic (null: not on one); `micOn`: LiveKit's (null: unknown); `report`: their phone's last
 * { idleSec, at, background } (null: none; an old one counts only when it said the app was in the background); `minutes`: the setting; `exempt`: the owner or the Patron koltuğu's holder.
 */
export function afkSeatAction({ seat, micOn, report, exempt = false, minutes, now = Date.now() }) {
  if (!(minutes > 0) || exempt || seat === null || seat === undefined || micOn !== false) return 'none';
  // A phone in the background may stop reporting: its last word (in the background) still holds, the idle time running on.
  if (!report || !Number.isFinite(report.at) || (now - report.at > FRESH_MS && report.background !== true)) return 'none';
  const idleMin = (Math.max(0, Number(report.idleSec) || 0) * 1000 + Math.max(0, now - report.at)) / 60_000;
  if (idleMin >= minutes) return 'remove';
  if (idleMin >= Math.max(0, minutes - WARN_MIN)) return 'warn';
  return 'none';
}

/**
 * Who is never moved in a room: its owner, the Patron koltuğu's holder (`boss`), and the owner of an active
 * (approved) agency (`agencyOwners`, read fresh each count: when the agency is no longer active, the rule applies again).
 */
export const afkExempt = (uid, { owner, boss = null, agencyOwners = new Set() }) => uid === owner || (!!boss && uid === boss) || agencyOwners.has(uid);

/** The room's line when someone was moved (every app that knows the packet shows it). */
export const afkSeatLine = (name) => `${name} uzun süre hareketsiz kaldığı için Balkon'a alındı`;
