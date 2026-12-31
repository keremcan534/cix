// Şikâyet et on a chat line (owners, 16 Dec 2026): someone advertising another app in a room's chat or in a direct
// message is reported by whoever taps that line, with the line itself attached. The server checks the line for ads,
// may mute the sender and alerts the staff in the panel; the reporter is never told which. Pure (node --test): the
// reasons and the request bodies both sides agree on live here; lib/live/account and lib/live/messages send them.
import type { ChatMessage } from '@/lib/dm-thread';
import { raw } from '@/lib/i18n';

/**
 * The quick reasons, one tap each. The server keys its ad check on the first one, so it is spelled exactly as the
 * server's (server/api/report). Short: the server keeps at most 60 characters of a reason.
 */
export const LINE_REPORT_REASONS = raw(['Başka uygulama reklamı', 'Spam', 'Taciz veya hakaret', 'Uygunsuz içerik', 'Dolandırıcılık', 'Nefret söylemi'] as const);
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

/**
 * Şikâyet kanıtları (owners, 17 Dec 2026): the serious reasons ask what happened, in the person's own words, before
 * the report goes (moderators had nothing to judge a "Dolandırıcılık" by); the other reasons keep it optional. Both
 * spellings of harassment the app's lists use, and a threat should a list name one.
 */
export const EXPLAIN_REASONS: readonly string[] = raw(['Dolandırıcılık', 'Taciz veya hakaret', 'Taciz / hakaret', 'Tehdit']);
/** The shortest explanation a serious reason takes (trimmed). */
export const EXPLAIN_MIN = 10;
export const explainRequired = (reason?: string | null) => !!reason && EXPLAIN_REASONS.includes(reason);
/**
 * What a person's (or a room's, a family's) report has besides its reason: how many lines there are to pick from, how
 * many are picked, how many screenshots. A message, a post or a comment is its own evidence and has none of this.
 */
export type ReportProof = { lines: number; picked: number; photos: number };
/** Nothing for the team to judge by yet (owners, 25 Dec 2026: "bomboş kayıt bir işe yaramıyor"). */
export const proofMissing = (note: string, proof?: ReportProof) => !!proof && !proof.picked && !proof.photos && note.trim().length < EXPLAIN_MIN;
/**
 * What still stops the report (a sentence to show): no reason, a serious reason with too short an explanation, or
 * nothing to judge by: neither a picked line, nor an explanation, nor a screenshot.
 */
export function reportProblem(reason: string | null | undefined, note: string, proof?: ReportProof): string | null {
  if (!reason) return 'Önce bir neden seç.';
  if (explainRequired(reason) && note.trim().length < EXPLAIN_MIN) return `Ne olduğunu en az ${EXPLAIN_MIN} karakterle yaz; ekibimiz buna bakarak karar verir.`;
  if (proofMissing(note, proof))
    return proof?.lines ? 'Şikâyet ettiğin satırı seç. Satır yoksa ne olduğunu yaz ya da ekran görüntüsü ekle.' : `Ne olduğunu en az ${EXPLAIN_MIN} karakterle yaz ya da ekran görüntüsü ekle.`;
  return null;
}

/** The server's evidence limits: screenshots and the person's room lines a report may carry. */
export const REPORT_PHOTOS_MAX = 3;
export const REPORT_LINES_MAX = 10;

/** A room line of the reported person as this phone had it (text as shown, when it arrived in ms). `picked`: the reporter chose it. */
export type PersonLine = { text: string; at?: number; picked?: true };

/** The lines part of a report: up to REPORT_LINES_MAX, oldest first, each cut to LINE_MAX; empty ones left out. */
export function linesOf(lines: readonly PersonLine[]): { text: string; at?: string; picked?: true }[] {
  return lines
    .map((l) => ({ text: l.text.trim().slice(0, LINE_MAX), at: l.at !== undefined && Number.isFinite(l.at) ? new Date(l.at).toISOString() : undefined, picked: l.picked }))
    .filter((l) => l.text)
    .slice(-REPORT_LINES_MAX)
    .map((l) => ({ text: l.text, ...(l.at ? { at: l.at } : {}), ...(l.picked ? { picked: true as const } : {}) }));
}

/**
 * The reported person's last lines in this room's chat (what `reportableLine` lets one report), oldest first, at most
 * `max`: they go with a report of that person from the room (the person card, a chat line). `show`: the text as the
 * chat drew it.
 */
export function personLines<M extends LineLike & { at?: number }>(feed: readonly M[], userId: string, show: (text: string) => string = (t) => t, max = REPORT_LINES_MAX): PersonLine[] {
  const out: PersonLine[] = [];
  for (let i = feed.length - 1; i >= 0 && out.length < max; i--) {
    const m = feed[i];
    if (m.userId !== userId || !reportableLine(m)) continue;
    const text = show(m.text).trim();
    if (text) out.unshift({ text, ...(m.at !== undefined ? { at: m.at } : {}) });
  }
  return out;
}

/** The most lines the sheet lists to pick from, and the most the server takes as picked (each kind). */
export const PICK_LIST_MAX = 30;
export const PICKS_MAX = REPORT_LINES_MAX;
/** A line the reporter can pick: said in the room, or written to them (`sid`: the message's server id). */
export type PickLine = { key: string; place: 'room' | 'dm'; text: string; at?: number; sid?: number };

/**
 * What the person wrote to me themselves, oldest first: not my own messages, not the ones the system sent in their name
 * (server/api/auto-chat.mjs), not a note, a gift's line or one the server has no id for. One they took back can be
 * picked too: the server still has it for the team. `show`: the text as the chat draws it.
 */
export function dmLines(messages: readonly ChatMessage[], show: (text: string) => string = (t) => t): { sid: number; text: string; at?: number }[] {
  return messages.flatMap((m) => {
    if (m.fromMe || m.sid === undefined || m.follow || m.missed || m.ready || m.gift || m.shopGift || m.retracted === 'expired') return [];
    if (m.source === 'auto_streamer' || m.source === 'auto_opener') return [];
    const text = m.retracted ? 'Geri aldığı mesaj' : show(m.text).trim();
    const at = m.at ? Date.parse(m.at) : NaN;
    return text ? [{ sid: m.sid, text, ...(Number.isFinite(at) ? { at } : {}) }] : [];
  });
}

/** Both kinds in one list, the newest first, at most PICK_LIST_MAX. `room` and `dms` come oldest first. */
export function pickList(room: readonly PersonLine[], dms: readonly { sid: number; text: string; at?: number }[]): PickLine[] {
  const lines: PickLine[] = [
    ...room.map((l, i): PickLine => ({ key: `r${i}`, place: 'room', text: l.text, ...(l.at !== undefined ? { at: l.at } : {}) })),
    ...dms.map((m): PickLine => ({ key: `m${m.sid}`, place: 'dm', text: m.text, sid: m.sid, ...(m.at !== undefined ? { at: m.at } : {}) })),
  ];
  return lines.reverse().sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, PICK_LIST_MAX);
}

/**
 * What a report takes from the list: the picked messages by id, and the picked room lines (marked) with the person's
 * newest ones around them, oldest first, at most REPORT_LINES_MAX. `inRoom` false (the report was opened elsewhere):
 * the room's lines go only when one of them is picked.
 */
export function pickedEvidence(list: readonly PickLine[], picked: readonly PickLine[], inRoom: boolean): { lines: PersonLine[]; messages: number[] } {
  const keys = new Set(picked.map((l) => l.key));
  const room = list.filter((l) => l.place === 'room');
  const chosen = room.filter((l) => keys.has(l.key)).slice(0, REPORT_LINES_MAX);
  const rest = inRoom || chosen.length ? room.filter((l) => !keys.has(l.key)).slice(0, REPORT_LINES_MAX - chosen.length) : [];
  const going = new Set([...chosen, ...rest]);
  return {
    lines: room
      .filter((l) => going.has(l))
      .reverse()
      .map((l) => ({ text: l.text, ...(l.at !== undefined ? { at: l.at } : {}), ...(keys.has(l.key) ? { picked: true as const } : {}) })),
    messages: picked.flatMap((l) => (l.sid !== undefined ? [l.sid] : [])).slice(0, PICKS_MAX),
  };
}

/**
 * Evidence a report carries besides its note: the room it was made in, the person's lines there, the direct messages
 * picked (their server ids), screenshot addresses.
 */
export type ReportEvidence = { room?: string; lines?: readonly PersonLine[]; messages?: readonly number[]; photos?: readonly string[] };

/** The evidence fields of a request body; nothing at all when there is none (the body an older server reads). */
export function evidenceOf(type: string, e?: ReportEvidence) {
  if (!e) return {};
  const photos = (e.photos ?? []).filter(Boolean).slice(0, REPORT_PHOTOS_MAX);
  // A room and its lines belong to a report of a person (the server refuses them elsewhere).
  const lines = type === 'user' && e.lines ? linesOf(e.lines) : [];
  const messages = type === 'user' ? (e.messages ?? []).slice(0, PICKS_MAX) : [];
  return { ...(type === 'user' && e.room ? { room: e.room } : {}), ...(lines.length ? { lines } : {}), ...(messages.length ? { messages: [...messages] } : {}), ...(photos.length ? { photos } : {}) };
}

/** POST /api/report for a person, with the room line they wrote when there is one. `target`: their server id. */
export function userReportBody(target: string, reason: string, note?: string, line?: ReportedLine, evidence?: ReportEvidence) {
  const clean = cleanNote(note);
  const l = line ? lineOf(line) : null;
  return { type: 'user' as const, id: target, reason, ...(clean ? { note: clean } : {}), ...(l ? { line: l } : {}), ...evidenceOf('user', evidence) };
}

/** POST /api/report for one direct message (the server keeps its own copy of it, and of the chat around it). */
export function dmReportBody(sid: number, reason: string, note?: string, photos?: readonly string[]) {
  const clean = cleanNote(note);
  return { type: 'message' as const, id: String(sid), reason, ...(clean ? { note: clean } : {}), ...evidenceOf('message', { photos }) };
}

/** The fields of a room line that decide whether it can be reported. */
type LineLike = { userId?: string; text: string; system?: boolean; notice?: boolean; bot?: boolean; gift?: unknown; kind?: string; status?: 'failed' };

/**
 * Someone else's own words in the room's chat: never mine, a system line, a notice, the bot, a gift or a failed send,
 * nor a line the feed marked as anything but chat (lib/chat-feed kindOf).
 */
export const reportableLine = (m: LineLike) =>
  !!m.userId && m.userId !== 'me' && !m.system && !m.notice && !m.bot && !m.gift && (m.kind === undefined || m.kind === 'chat') && m.status !== 'failed' && !!m.text.trim();
