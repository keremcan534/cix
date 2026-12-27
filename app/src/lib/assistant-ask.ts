// A question about an assistantship in SimilarClub Sistem (server/api/agency-asks.mjs; owners, 24 Dec 2026): the offer and
// the removal request are answered there and nowhere else. Plain logic: the unit tests import it.
export type AskState = 'pending' | 'accepted' | 'rejected' | 'disputed' | 'closed';
export type AssistantAsk = { ask: 'offer' | 'removal'; id: number; agency: string; state: AskState };
type Notice = { category?: string; data?: Record<string, unknown> };

/** Where the chat opens from a tapped notification or the assistant's own screen. */
export const SYSTEM_CHAT = '/(tabs)/mesajlar?tab=sistem';

const STATES: readonly string[] = ['pending', 'accepted', 'rejected', 'disputed', 'closed'];

/** The question in a message, or null when it asks nothing (or an older server doesn't say where it stands). */
export function askOf(n: Notice): AssistantAsk | null {
  const d = n.data;
  if (n.category !== 'agency_assistant' || !d) return null;
  if ((d.ask !== 'offer' && d.ask !== 'removal') || typeof d.id !== 'number' || typeof d.state !== 'string' || !STATES.includes(d.state)) return null;
  return { ask: d.ask, id: d.id, agency: typeof d.agency === 'string' ? d.agency : '', state: d.state as AskState };
}

/** What stands under an answered question; null while it waits for me. */
export function askStateText(a: AssistantAsk): string | null {
  if (a.state === 'pending') return null;
  if (a.state === 'accepted') return 'Onayladın';
  if (a.state === 'rejected') return 'Reddettin';
  return a.state === 'disputed' ? 'İtiraz ettin, konu yönetimde' : 'Artık geçerli değil';
}

/** A message's link. The assistantship messages lead older apps to Ben for the answer; here the message is the place. */
export const systemLink = (n: Notice & { link: string | null }): string | undefined => (n.category === 'agency_assistant' && n.link === '/(tabs)/profil' ? undefined : (n.link ?? undefined));
