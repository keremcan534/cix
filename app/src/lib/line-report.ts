// Şikâyet et on a chat line (owners, 16 Dec 2026): someone advertising another app in a room's chat or in a direct
// message is reported by whoever taps that line, with the line itself attached. The server checks the line for ads,
// may mute the sender and alerts the staff in the panel; the reporter is never told which. Pure (node --test): the
// reasons and the request bodies both sides agree on live here; lib/live/account and lib/live/messages send them.

/**
 * The quick reasons, one tap each. The server keys its ad check on the first one, so it is spelled exactly as the
 * server's (server/api/report). Short: the server keeps at most 60 characters of a reason.
 */
export const LINE_REPORT_REASONS = ['Başka uygulama reklamı', 'Spam', 'Taciz veya hakaret', 'Uygunsuz içerik', 'Dolandırıcılık', 'Nefret söylemi'] as const;
/** The reason that asks the server to check the line for an ad. */
export const AD_REASON = LINE_REPORT_REASONS[0];

/** The server's limits: a note and a reported line are each at most 500 characters. */
export const NOTE_MAX = 500;
export const LINE_MAX = 500;

/** A room line as the reporter saw it: its text, the room's server id and (when known) when it arrived. */
export type ReportedLine = { text: string; room: string; at?: number };

/** A note as the server takes it: trimmed, at most NOTE_MAX characters; nothing when empty. */
export const cleanNote = (note?: string) => {
  const clean = note?.trim().slice(0, NOTE_MAX);
  return clean ? clean : undefined;
};

/** The line part of a report: the text as shown (1–500 characters), the room, the arrival time as ISO. Null: no text. */
export function lineOf(line: ReportedLine): { text: string; room: string; at?: string } | null {
  const text = line.text.trim().slice(0, LINE_MAX);
  if (!text || !line.room) return null;
  const at = line.at !== undefined && Number.isFinite(line.at) ? new Date(line.at).toISOString() : undefined;
  return { text, room: line.room, ...(at ? { at } : {}) };
}

/** POST /api/report for a person, with the room line they wrote when there is one. `target`: their server id. */
export function userReportBody(target: string, reason: string, note?: string, line?: ReportedLine) {
  const clean = cleanNote(note);
  const l = line ? lineOf(line) : null;
  return { type: 'user' as const, id: target, reason, ...(clean ? { note: clean } : {}), ...(l ? { line: l } : {}) };
}

/** POST /api/report for one direct message (the server keeps its own copy of it). */
export function dmReportBody(sid: number, reason: string, note?: string) {
  const clean = cleanNote(note);
  return { type: 'message' as const, id: String(sid), reason, ...(clean ? { note: clean } : {}) };
}

/** The fields of a room line that decide whether it can be reported. */
type LineLike = { userId?: string; text: string; system?: boolean; notice?: boolean; bot?: boolean; gift?: unknown; kind?: string; status?: 'failed' };

/**
 * Someone else's own words in the room's chat: never mine, a system line, a notice, the bot, a gift or a failed send,
 * nor a line the feed marked as anything but chat (lib/chat-feed kindOf).
 */
export const reportableLine = (m: LineLike) =>
  !!m.userId && m.userId !== 'me' && !m.system && !m.notice && !m.bot && !m.gift && (m.kind === undefined || m.kind === 'chat') && m.status !== 'failed' && !!m.text.trim();
