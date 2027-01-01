// Room chat @mentions (components/room/live-room), and the family's and the agency's chats': typing "@" offers the people in the room, picking one writes
// "@Name " into the line, and a line that names me stands out in the feed. A mention is plain text in the line, so
// the room chat carries it as it is. The contact filter takes any "@word" for a social media handle, so the room
// checks a line with the mentions of people in the room written as plain names (stripMentions): "@Ayşe selam"
// goes, "@ayse.insta" (nobody in the room) is still refused. Pure, so the unit tests run it under Node.

import { normalizeText } from '@/lib/contact-filter';

const lower = (s: string) => s.toLocaleLowerCase('tr-TR');

/** The name being typed after a trailing "@" (empty right after it), or null when the line doesn't end in one. */
export function mentionQuery(draft: string): string | null {
  const m = /(?:^|\s)@([^\s@]{0,24})$/u.exec(draft);
  return m ? m[1] : null;
}

/** The line with its trailing "@…" (or, without one, its end) replaced by "@Name ". */
export function insertMention(draft: string, name: string): string {
  const q = mentionQuery(draft);
  const base = q !== null ? draft.slice(0, draft.length - q.length - 1) : draft.trim() ? `${draft.replace(/\s+$/, '')} ` : '';
  return `${base}@${name} `;
}

/**
 * Letters names are drawn with that the contact filter leaves as they are (it must not read them as Latin there); here
 * they only help to find a person. What is a letter to Unicode but an ornament in a name (𓄂, ツ, ـ) parts words.
 */
const LOOKS: Record<string, string> = {
  я: 'r', и: 'n', ғ: 'f', є: 'e', ҝ: 'k', ł: 'l', ø: 'o', ð: 'd', ɽ: 'r', ɾ: 'r', ʀ: 'r', ɍ: 'y', ɏ: 'y', ʉ: 'u', ɨ: 'i', ɛ: 'e', ɠ: 'g', ȶ: 't', ȵ: 'n', ⱬ: 'z', ⱸ: 'e',
  '₭': 'k', '₮': 't', '₵': 'c', '฿': 'b', '∂': 'd',
  ꭺ: 'a', ꮓ: 'z', ꮢ: 'r', ꭿ: 'a', ꮴ: 'v', ꭵ: 'i', ꮖ: 'i', ꮶ: 'k', ꮑ: 'n',
  ㄩ: 'u', 尺: 'r', 卂: 'a', ㄥ: 'l', 丂: 's', 丨: 'i', 乙: 'z',
  ᗩ: 'a', ᗰ: 'm', ᔕ: 's', ᖇ: 'r', ᐯ: 'v', ꫀ: 'e', ꪜ: 'v', ᧁ: 'g', ᥙ: 'u', ᥣ: 'l', ᥱ: 'e', ო: 'm', վ: 'y', ց: 'g', մ: 'u', տ: 's',
};
const LOOKS_RE = new RegExp(`[${Object.keys(LOOKS).join('')}]`, 'gu');
const ORNAMENT = /[\u{13000}-\u{1342F}ツヅـજ]/gu;
/** A lone 🅰 … 🆉 with no letter beside it is a family's tag ("Melek⤤🅰️⤣"), not an "a" in the name. */
const TAG = /(?<![\p{L}\u{1F170}-\u{1F189}]\uFE0F?)[\u{1F170}-\u{1F189}]\uFE0F?(?!\uFE0F?[\p{L}\u{1F170}-\u{1F189}])/gu;

const plainText = (s: string) =>
  normalizeText(s.replace(TAG, ' '))
    .replace(LOOKS_RE, (c) => LOOKS[c])
    .replace(ORNAMENT, ' ');

/** Names in plain letters, kept: every keystroke after an "@" looks at the same people again. */
const plain = new Map<string, string>();
/** The name's words in plain letters, one space between them: "✨𝓔𝓬𝓮" and "ᴇᴄᴇ" are "ece", "♔ 𓄂𝔸𝕊𝕃𝔸ℕ࿐" is "aslan". */
function plainName(name: string): string {
  let p = plain.get(name);
  if (p === undefined) {
    if (plain.size > 2_000) plain.clear();
    p = plainText(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    plain.set(name, p);
  }
  return p;
}

/**
 * The people what was typed fits, as written or in plain letters; at most `max`: the names that start with it, then
 * those with a word that does, then those that have it inside. One letter is inside nearly every name, so for it the
 * last kind comes only when nobody's starts with it (owner, 1 Jan 2027: the list must narrow as one types).
 */
export function mentionPicks<T extends { name: string }>(people: T[], q: string, max = 8): T[] {
  const k = lower(q.trim());
  if (!k) return people.slice(0, max);
  const flat = plainText(k).trim();
  const at = (p: T) => {
    const name = plainName(p.name);
    if (lower(p.name).startsWith(k) || (flat && name.startsWith(flat))) return 0;
    if (flat && name.includes(` ${flat}`)) return 1;
    return lower(p.name).includes(k) || (flat && name.includes(flat)) ? 2 : 3;
  };
  const by: T[][] = [[], [], [], []];
  for (const p of people) by[at(p)].push(p);
  const starts = [...by[0], ...by[1]];
  return (starts.length && [...k].length === 1 ? starts : [...starts, ...by[2]]).slice(0, max);
}

/** How many names seen in the room a visit keeps (the oldest go first). */
export const SEEN_NAMES_MAX = 300;
/**
 * The names seen in the room with `name` added (someone came in, wrote or left): "@Name" of one of them is a mention,
 * not a handle, even after they left. The same list when it is there already or empty.
 */
export function seenName(list: readonly string[], name: string | null | undefined): string[] {
  const n = (name ?? '').trim();
  if (!n || list.includes(n)) return list as string[];
  return [...list, n].slice(-SEEN_NAMES_MAX);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * What must follow a name: one that ends in a letter or a digit must end there ("@Ayşe" isn't "@Ayşegül"); one that ends
 * in a symbol ("Kontes⤤🅰⤣") ends with it, even with the next word written straight after.
 */
const edge = (n: string) => (/[\p{L}\p{N}_]$/u.test(n) ? '(?![\\p{L}\\p{N}_])' : '');

/**
 * The line as the contact filter should read it: each "@Name" of someone in `names` (the room's people and me)
 * written as the plain name, longest names first so "@Ayşe Yılmaz" isn't cut at "@Ayşe". Any other "@word" stays.
 */
export function stripMentions(text: string, names: readonly string[]): string {
  const list = [...new Set(names.map((n) => n.trim()).filter((n) => n.length > 0))].sort((a, b) => b.length - a.length);
  let out = text;
  for (const n of list) {
    out = out.replace(new RegExp(`@\\s*${escape(n)}${edge(n)}`, 'giu'), (m) => m.replace(/^@\s*/u, ''));
  }
  return out;
}

/** Does the line mention this name ("@Name" followed by the end, a space or punctuation)? */
export function mentions(text: string, name: string): boolean {
  const n = lower(name.trim());
  if (!n) return false;
  const t = lower(text);
  for (let i = t.indexOf(`@${n}`); i >= 0; i = t.indexOf(`@${n}`, i + 1)) {
    const next = t[i + n.length + 1];
    if (next === undefined || !/[\p{L}\p{N}_]/u.test(next)) return true;
  }
  return false;
}

/**
 * The room's names longest first and their pattern, made once per names list (the room keeps one list until someone
 * comes or goes): a busy room's chat draws many lines with the same list.
 */
const patterns = new WeakMap<readonly string[], { byLower: Map<string, string>; re: RegExp | null }>();
function namePattern(names: readonly string[]) {
  const had = patterns.get(names);
  if (had) return had;
  const list = [...new Set(names.map((n) => n.trim()).filter((n) => n.length > 0))].sort((a, b) => b.length - a.length);
  // Each name as written, by its Turkish lower case (the first, longest, wins), so a match isn't compared with them all.
  const byLower = new Map<string, string>();
  for (const n of list) if (!byLower.has(lower(n))) byLower.set(lower(n), n);
  // matchAll works on a copy of the pattern, so one kept pattern serves every line.
  const made = { byLower, re: list.length ? new RegExp(`@\\s*(${list.map((n) => escape(n) + edge(n)).join('|')})`, 'giu') : null };
  patterns.set(names, made);
  return made;
}

/** The line with each "@former name" written as that person's name now (lib/former-names). */
export function renameMentions(text: string, former: readonly (readonly [string, string])[]): string {
  if (!former.length || !text.includes('@')) return text;
  const names = former.map(([old]) => old);
  return mentionRuns(text, names)
    .map((r) => (r.name === undefined ? r.text : `@${former.find(([old]) => lower(old.trim()) === lower(r.name!))?.[1] ?? r.name}`))
    .join('');
}

/**
 * The line cut where it names someone in `names` ("@Name", longest names first, as stripMentions reads them), so
 * the feed can draw those names in their own color. Each piece keeps its text; a mention also says whose name.
 */
export function mentionRuns(text: string, names: readonly string[]): { text: string; name?: string }[] {
  // Most lines name nobody: they never touch the room's names.
  if (!text.includes('@')) return [{ text }];
  const { byLower, re } = namePattern(names);
  if (!re) return [{ text }];
  const out: { text: string; name?: string }[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ text: text.slice(at, i) });
    const name = byLower.get(lower(m[1])) ?? m[1];
    out.push({ text: m[0], name });
    at = i + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out.length ? out : [{ text }];
}

/**
 * The ids a group chat's line names, for the server (it takes 10): the people picked from the list whose @name is still
 * in the text, and those in `people` (not me) whose @name was written by hand. Of two with the same name, the picked one.
 */
export function mentionedIds(text: string, picked: readonly { id: string; name: string }[], people: readonly { id: string; name: string }[]): string[] {
  if (!text.includes('@')) return [];
  const key = (p: { name: string }) => lower((p.name ?? '').trim());
  const said = new Set(mentionRuns(text, [...picked, ...people].map((p) => p.name ?? '')).flatMap((r) => (r.name === undefined ? [] : [lower(r.name)])));
  const chosen = picked.filter((p) => said.has(key(p)));
  const had = new Set(chosen.map(key));
  return [...new Set([...chosen, ...people.filter((p) => said.has(key(p)) && !had.has(key(p)))].map((p) => p.id))].slice(0, 10);
}
