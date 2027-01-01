// One API game open on this phone at a time. A game stays open under the room (the small room bar over it leads there),
// and the room has games of its own: the same game twice, and the provider told the player on the one underneath that
// somebody else had signed in to their account (owner, 2 Jan 2027: "Hesabına başka bir konumdan giriş yapıldı").
type Open = { close: () => void };
let open: Open | null = null;

/** A game opens: the one still open elsewhere is told to close. Returns what to call when this one is left. */
export function openGame(close: () => void): () => void {
  const before = open;
  const mine: Open = { close };
  open = mine;
  before?.close();
  return () => {
    if (open === mine) open = null;
  };
}
