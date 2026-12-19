// The names people had before, as this phone saw them change (owners, 19 Dec 2026: a room line's "@name" kept the old
// name while the chat already showed the new one). A mention is plain text in its line, so the room swaps a former name
// for the person's name now (lib/room-mention renameMentions). For this run only; nothing is saved.
const KEPT = 5;
/** The name a person has until their own is read (data/mock userById). */
const UNNAMED = 'Üye';
const known = new Map<string, { now: string; before: string[] }>();

/** Their name as it is now; the one before it is remembered when it changed. */
export function noteName(id: string, name: string) {
  const k = known.get(id);
  if (!k) return void known.set(id, { now: name, before: [] });
  if (k.now === name) return;
  const before = [...k.before, k.now].filter((n) => n !== name && n !== UNNAMED);
  known.set(id, { now: name, before: [...new Set(before)].slice(-KEPT) });
}

/** [former name, name now] for these people; never a former name that is someone's here now (`taken`). */
export function formerNames(ids: readonly string[], taken: readonly string[]): [string, string][] {
  const used = new Set(taken.map((n) => n.toLocaleLowerCase('tr-TR')));
  return ids.flatMap((id) => {
    const k = known.get(id);
    return (k?.before ?? []).filter((n) => !used.has(n.toLocaleLowerCase('tr-TR'))).map((n): [string, string] => [n, k!.now]);
  });
}
