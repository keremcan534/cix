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

/** Names in plain letters, kept: every keystroke after an "@" looks at the same people again. */
const plain = new Map<string, string>();
/** The name in plain letters without what comes before the first of them: "✨𝓔𝓬𝓮" and "ᴇᴄᴇ" are found by "ec". */
function plainName(name: string): string {
  let p = plain.get(name);
  if (p === undefined) {
    if (plain.size > 2_000) plain.clear();
    p = normalizeText(name).replace(/^[^\p{L}\p{N}]+/u, '');
    plain.set(name, p);
  }
  return p;
}

/** People whose name starts with (first) or contains what was typed, as written or in plain letters; at most `max`. */
export function mentionPicks<T extends { name: string }>(people: T[], q: string, max = 8): T[] {
  const k = lower(q.trim());
  if (!k) return people.slice(0, max);
  const flat = normalizeText(k);
  const at = (p: T) => {
    if (lower(p.name).startsWith(k) || (flat && plainName(p.name).startsWith(flat))) return 0;
    return lower(p.name).includes(k) || (flat && plainName(p.name).includes(flat)) ? 1 : 2;
  };
  const placed = people.map((p) => [at(p), p] as const);
  return [0, 1].flatMap((n) => placed.filter(([x]) => x === n).map(([, p]) => p)).slice(0, max);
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
