// One gift to many people, drawn once on every phone (owners, 22 Dec 2026: the sender saw "14 kişiye Kahve", the others
// one line per person). A send to many people goes to the server as a request per person, each paid on its own, and the
// server tells the room about each. The sender's phone marks them as one send (`batch`), the server passes the mark on
// (server/api/gifts.mjs giftBatch), and the other phones hold the pieces here until the send is whole.

/** `id` the send's own mark, `n` how many people it goes to. */
export type GiftBatch = { id: string; n: number };
export type GiftPiece = { from: string; to: string[]; giftId: string; count: number; batch?: GiftBatch };
export type ShowSend = (from: string, to: string[], giftId: string, count: number) => void;

/**
 * How long a send waits for its next piece. A marked one is drawn the moment it is whole, so this only shows when
 * someone's gift was refused; 99 of 100 sends on live have no longer gap (17–22 Dec 2026).
 */
export const BATCH_WAIT_MS = 8_000;
/** The same for an older app's gift, which doesn't say how many people it goes to: every one of them waits this long. */
export const LOOSE_WAIT_MS = 1_000;

export function parseGiftBatch(raw: unknown): GiftBatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const { id, n } = raw as Record<string, unknown>;
  return typeof id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(id) && Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 1000 ? { id, n: n as number } : null;
}

type Held = { piece: GiftPiece; to: string[]; until: number; timer: ReturnType<typeof setTimeout> };

/** The room screen's gifts from other phones: `add` each piece; the function given to `draws` is called once per send. */
export function giftGather() {
  const held = new Map<string, Held>();
  let show: ShowSend = () => {};
  const draw = (key: string) => {
    const h = held.get(key);
    if (!h) return;
    clearTimeout(h.timer);
    held.delete(key);
    show(h.piece.from, h.to, h.piece.giftId, h.piece.count);
  };
  return {
    /** Who draws a whole send: the screen gives its newest one after every render. */
    draws(fn: ShowSend) {
      show = fn;
    },
    add(piece: GiftPiece) {
      const now = Date.now();
      // The phone's timers stand still in the background: a send whose time is up goes first.
      for (const [k, h] of [...held]) if (h.until <= now) draw(k);
      const { from, giftId, count, batch } = piece;
      if (batch?.n === 1) return show(from, piece.to, giftId, count);
      const key = [from, giftId, count, batch?.id ?? ''].join('|');
      // Without a mark, someone who already got it in this send is getting the next one (the repeat wheel).
      if (!batch && held.get(key)?.to.some((u) => piece.to.includes(u))) draw(key);
      const was = held.get(key);
      if (was) clearTimeout(was.timer);
      const to = [...new Set([...(was?.to ?? []), ...piece.to])];
      const wait = batch ? BATCH_WAIT_MS : LOOSE_WAIT_MS;
      held.set(key, { piece, to, until: now + wait, timer: setTimeout(() => draw(key), wait) });
      if (batch && to.length >= batch.n) draw(key);
    },
    /** The room closed: what still waits is never drawn. */
    clear() {
      held.forEach((h) => clearTimeout(h.timer));
      held.clear();
    },
  };
}
