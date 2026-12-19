// Destek talepleri as the Destek screen shows them: a server ticket (server/api/support.mjs) in the shape of the
// demo's tickets (store Ticket), and the rules the form checks before sending. Pure, so the node tests can check it.
import { TICKET_CATEGORIES, type TicketCategory } from '@/data/catalog';
import { fmtDate } from '@/lib/admin-format';
import type { ServerTicket, ServerTicketStatus } from '@/lib/api';
import { raw } from '@/lib/i18n';
import { supportActionOf, type SupportAction } from '@/lib/support-actions';
import type { Ticket } from '@/store';

/** The server's limits (support.mjs), checked here first so the form can say so before sending. */
export const TICKET_MIN_TEXT = 10;
export const TICKET_MAX_TEXT = 2000;
export const TICKET_MAX_PHOTOS = 3;

export const TICKET_STATUS_LABEL: Record<ServerTicketStatus, Ticket['status']> = {
  open: 'Açık',
  answered: 'Yanıtlandı',
  reopened: 'Yeniden açıldı',
  closed: 'Çözüldü',
};

/** The server puts this before an AI line's text (support.mjs AI_PREFIX), so an older app shows it too; here a badge does. */
export const AI_PREFIX = raw('Yapay zekâ yanıtı: ');

/** The categories the AI may answer (support-ai-rules.mjs AI_CATEGORIES); the others always go to staff. */
export const AI_CATEGORIES: readonly TicketCategory[] = raw(['Teknik', 'Üyelik', 'Kazanç', 'Ödeme', 'Ajans']);

/** `action`: the answer's button (lib/support-actions), only a key this app knows. */
export type TicketReply = Ticket['replies'][number] & { ai?: boolean; action?: SupportAction };
/**
 * A ticket on the Destek screen: the demo's shape, with its evidence photos and whether it is feedback. `toStaff`:
 * "Yetkiliye aktar" is offered (the last answer is the AI's); `waitsStaff`: staff will answer it.
 */
export type TicketView = Omit<Ticket, 'replies'> & { replies: TicketReply[]; photos: string[]; feedback: boolean; toStaff: boolean; waitsStaff: boolean };

const category = (c: string): TicketCategory => (TICKET_CATEGORIES.includes(c as TicketCategory) ? (c as TicketCategory) : 'Teknik');

/** A server ticket as the screen shows it; times are "4 Kas 14:05" (lib/admin-format fmtDate). */
export function ticketView(t: ServerTicket, now = new Date()): TicketView {
  return {
    id: t.id,
    number: t.number,
    category: category(t.category),
    text: t.text,
    status: TICKET_STATUS_LABEL[t.status] ?? 'Açık',
    time: fmtDate(t.createdAt, now),
    replies: t.messages.map((m) => ({
      from: m.from === 'support' ? 'support' : 'me',
      text: m.ai === true && m.text.startsWith(AI_PREFIX) ? m.text.slice(AI_PREFIX.length) : m.text,
      time: fmtDate(m.createdAt, now),
      ...(m.ai === true ? { ai: true } : {}),
      ...(m.from === 'support' && supportActionOf(m.action) ? { action: supportActionOf(m.action) } : {}),
    })),
    photos: t.photos ?? [],
    feedback: !!t.feedback,
    toStaff: t.human !== true && t.status !== 'closed' && t.messages.at(-1)?.ai === true,
    waitsStaff: t.ai === true && t.human === true && (t.status === 'open' || t.status === 'reopened'),
  };
}

/** What the form says about the AI before sending, or null: the server has none now, or this request never goes to it. */
export function aiNote(ready: boolean, category: string, feedback: boolean, photos: number): string | null {
  if (!ready || feedback || photos > 0 || !(AI_CATEGORIES as readonly string[]).includes(category)) return null;
  return 'Genel soruları önce yapay zekâ yanıtlar (Anthropic’in Claude’u). Yazdıkların yanıt için ona iletilir; adın, ID’n ve fotoğrafların iletilmez. Hata yapabilir; istediğinde yetkiliye aktarabilirsin.';
}

/** Why the form can't be sent yet, or null. */
export function ticketProblem(text: string, photos: number): string | null {
  const n = text.trim().length;
  if (n < TICKET_MIN_TEXT) return `Lütfen sorunu biraz daha detaylı anlat (en az ${TICKET_MIN_TEXT} karakter)`;
  if (n > TICKET_MAX_TEXT) return `Açıklama en fazla ${TICKET_MAX_TEXT.toLocaleString('tr-TR')} karakter olabilir`;
  if (photos > TICKET_MAX_PHOTOS) return `En fazla ${TICKET_MAX_PHOTOS} fotoğraf eklenebilir`;
  return null;
}

/** "3 talep · 1 yanıtlandı" for the Sorun Takibi row, or undefined with none. */
export function ticketSummary(tickets: Pick<Ticket, 'status'>[]): string | undefined {
  if (!tickets.length) return undefined;
  return `${tickets.length} talep · ${tickets.filter((t) => t.status === 'Yanıtlandı').length} yanıtlandı`;
}
