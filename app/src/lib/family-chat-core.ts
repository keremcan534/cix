// Aile sohbeti's rules that need no screen (components/family-chat-live): merging what the server sent into what is
// shown, the @ being typed and the people it names, and what a long press on a line offers. Pure, so the unit tests
// run it under Node. The server decides everything again (server/api/family-chat.mjs); these only keep the screen from
// offering what it would refuse.
import { raw } from '@/lib/i18n';
import type { ChatLine, FamilyMay, FamilyRank } from '@/lib/live/family';

const RANKS: FamilyRank[] = ['reis', 'yardimci', 'yonetici', 'kidemli', 'uye'];
const step = (r: FamilyRank) => RANKS.indexOf(r) + 1;
const idNum = (id: string) => Number(id) || 0;

/** Whether two reads of a line say the same (lib/live/family chatLine builds every line the same way). */
const sameLine = (a: ChatLine, b: ChatLine) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** Whether two lists hold the same lines in the same order (the pinned bar read again). */
export const sameLines = (a: readonly ChatLine[], b: readonly ChatLine[]) => a.length === b.length && a.every((m, i) => sameLine(m, b[i]));

/**
 * The lines shown and the ones just read, as one list in the server's order (a line read again replaces itself). A
 * read that brought nothing new or changed gives back `cur` itself, and an unchanged line keeps its object: the screen
 * then redraws nothing for the 4-second read, and only the lines that changed otherwise.
 */
export function mergeLines(cur: readonly ChatLine[], incoming: readonly ChatLine[]): ChatLine[] {
  const by = new Map(cur.map((m) => [m.id, m]));
  let changed = false;
  for (const m of incoming) {
    const had = by.get(m.id);
    if (had && sameLine(had, m)) continue;
    by.set(m.id, m);
    changed = true;
  }
  return changed ? [...by.values()].sort((a, b) => idNum(a.id) - idNum(b.id)) : (cur as ChatLine[]);
}

/** The newest line's id (the next read asks for what came after it). */
export const newestId = (xs: readonly ChatLine[]) => (xs.length ? xs[xs.length - 1].id : undefined);

/**
 * A live-line event for the chat: a new line (an id after the newest shown) is read with `after`; anything else (a
 * delete, a pin, a line without an id) reads the latest page again so the change shows on lines already there.
 */
export function readFor(event: { id?: unknown }, newest: string | undefined): 'after' | 'latest' {
  const id = typeof event.id === 'string' ? idNum(event.id) : 0;
  return id && newest && id > idNum(newest) ? 'after' : 'latest';
}

const TYPING = /(^|\s)@([^\s@]{0,24})$/u;
/** The @ word being typed at the end of the draft: what follows the @ ('' right after it), or null when there is none. */
export function mentionQuery(draft: string): string | null {
  const m = TYPING.exec(draft);
  return m ? m[2] : null;
}

/** The draft with the @ word being typed replaced by the chosen person's whole name. */
export const applyMention = (draft: string, name: string) => draft.replace(TYPING, (_all, pre: string) => `${pre}@${name} `);

/** The members whose name holds `q` (not me), at most `max`, for the @ list. */
export function matchMembers<T extends { id: string; name: string }>(members: readonly T[], q: string, me: string | null, max = 6): T[] {
  const k = q.toLocaleLowerCase('tr-TR');
  return members.filter((m) => m.id !== me && !!m.name && m.name.toLocaleLowerCase('tr-TR').includes(k)).slice(0, max);
}

/** The ids of the people picked from the @ list whose @name is still in the text (the server takes 10). */
export function mentionsIn(text: string, picked: readonly { id: string; name: string }[]): string[] {
  return [...new Set(picked.filter((p) => p.name && text.includes(`@${p.name}`)).map((p) => p.id))].slice(0, 10);
}

/** Whether a line names me (it shows highlighted). */
export const namesMe = (line: Pick<ChatLine, 'mentions'>, me: string | null) => !!me && line.mentions.includes(me);

export type LineAction = 'reply' | 'translate' | 'pin' | 'unpin' | 'delete' | 'mute' | 'profile';
/**
 * Aile mesaj çevirisi as my Rütbe has it now (server: RANK_FAMILY_TRANSLATION): 'open' (Çevir), 'locked' (built, but
 * not mine: the menu says from which tier it opens), null (not built yet, "Yakında": no Çevir at all).
 */
export type TranslateRight = 'open' | 'locked' | null;
/** My right's state from the server's status (available, quota used up, off: shown; soon, disabled: hidden). */
export function translateRight(status: string | null | undefined): TranslateRight {
  if (status === 'available' || status === 'quota_exhausted') return 'open';
  if (status === 'rank_required' || status === 'expired' || status === 'suspended') return 'locked';
  return null;
}
/** A line whose words someone may translate: another person's text or announcement, not deleted. */
export const translatable = (line: Pick<ChatLine, 'author' | 'deleted' | 'kind' | 'text'>, me: string | null) =>
  !line.deleted && !!line.author && line.author.id !== me && (line.kind === 'text' || line.kind === 'announcement') && !!line.text.trim();

/**
 * What a long press on `line` offers me: answer it, translate it (my Rütbe's Aile mesaj çevirisi), pin it or take the pin off (announce), delete it (my own; another's
 * when my rank may and theirs is below mine; Aile Asistanı's with the right alone), mute its writer (chat, below my
 * rank) and their profile. A deleted line offers nothing.
 */
export function lineActions(
  line: Pick<ChatLine, 'author' | 'deleted' | 'pinned' | 'kind' | 'text'>,
  ctx: { me: string | null; myRank: FamilyRank | null; may: Pick<FamilyMay, 'announce' | 'chat'>; rankOf: (id: string) => FamilyRank | null; muted: boolean; translate?: TranslateRight },
): LineAction[] {
  if (line.deleted) return [];
  const out: LineAction[] = [];
  const mine = !!line.author && line.author.id === ctx.me;
  if (!ctx.muted) out.push('reply');
  // Çevir (Rütbe): another person's words, also while muted (reading isn't writing); locked shows from which tier.
  if (ctx.translate && translatable(line, ctx.me)) out.push('translate');
  if (ctx.may.announce && ctx.myRank) out.push(line.pinned ? 'unpin' : 'pin');
  // Someone no longer in the family counts as the lowest rank (as on the server).
  const theirs = line.author ? (ctx.rankOf(line.author.id) ?? 'uye') : null;
  const above = !!ctx.myRank && (theirs === null || step(theirs) > step(ctx.myRank));
  if (mine || (ctx.may.chat && above)) out.push('delete');
  if (line.author && !mine && ctx.may.chat && above && ctx.rankOf(line.author.id)) out.push('mute');
  if (line.author && !mine) out.push('profile');
  return out;
}

/** The mute lengths a manager picks from, within the most Canlı ayarlar allows (the server's own limit wins). */
export const MUTE_HOURS: { hours: number; label: string }[] = [
  { hours: 1, label: '1 saat' },
  { hours: 6, label: '6 saat' },
  { hours: 24, label: '1 gün' },
  { hours: 72, label: '3 gün' },
  { hours: 168, label: '7 gün' },
];

/** A voice note's length as 0:07. */
export function clock(ms: number | null | undefined): string {
  const s = Math.max(0, Math.round((ms ?? 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The day heading above the first line of each day: Bugün, Dün or "12 Kasım". */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return 'Bugün';
  if (diff === 1) return 'Dün';
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
}

/** The words a photo, voice note or shared room carries, '' when the line is only the server's stand-in for it. */
export function captionOf(m: Pick<ChatLine, 'kind' | 'text' | 'room'>): string {
  const t = m.text.trim();
  if (m.kind === 'image' && t === '📷 Fotoğraf') return '';
  if (m.kind === 'voice' && t === '🎤 Sesli mesaj') return '';
  if (m.kind === 'room' && t === `🎙️ ${m.room?.title || raw('Bir oda')}`) return '';
  return m.text;
}

/** A gift line's words after its sender's name ("hediye gönderdi: Gül ×5 → Mert"). */
export const giftWords = (text: string) => text.replace(/^Hediye gönderdi:/, 'hediye gönderdi:');
