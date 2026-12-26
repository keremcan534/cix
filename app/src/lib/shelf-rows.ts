// A long grid as rows, so a FlatList draws only the rows near the screen (Çarşı, app/magaza): the shop drew every item
// of a tab at once, over a hundred frames with their pictures, and scrolled slowly for it (owners, 26 Dec 2026).

/** One line of the grid: a heading over what follows, or up to `per` items with their places in the whole list. */
export type GridRow<T> = { key: string; head: string } | { key: string; items: { item: T; at: number }[] };

/** The list in rows of `per`; a new `headOf` (Sezonluk's event) starts a new row under its heading. */
export function gridRows<T>(list: readonly T[], keyOf: (x: T) => string, headOf: (x: T) => { key: string; name: string } | null = () => null, per = 2): GridRow<T>[] {
  const out: GridRow<T>[] = [];
  let head: string | null = null;
  let row: { item: T; at: number }[] | null = null;
  list.forEach((item, at) => {
    const h = headOf(item);
    if (h && h.key !== head) {
      out.push({ key: `h:${h.key}:${at}`, head: h.name });
      row = null;
    }
    head = h?.key ?? null;
    if (!row || row.length >= per) {
      row = [];
      out.push({ key: keyOf(item), items: row });
    }
    row.push({ item, at });
  });
  return out;
}

/** Which rows are on the screen now, told only to those that changed: scrolling doesn't draw the whole screen again. */
export function rowsInView() {
  let shown: ReadonlySet<string> | null = null;
  const listeners = new Set<() => void>();
  return {
    /** Before the list has said anything, the first rows count as seen. */
    has: (key: string) => shown === null || shown.has(key),
    set(keys: Iterable<string>) {
      shown = new Set(keys);
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}
export type RowsInView = ReturnType<typeof rowsInView>;
