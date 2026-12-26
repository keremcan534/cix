// The rules of iPhone's row swipes (components/swipe-row), plain logic: the unit tests import it.

/** A button behind a row: one with a picture is narrow, one with words only is wide enough for them. */
export const swipeWidth = (buttons: readonly { icon?: unknown }[]) => buttons.reduce((w, b) => w + (b.icon ? 78 : 104), 0);

/**
 * Where the row stands while the finger is `dx` from where it took the row. `from`: where the row rested (minus
 * `trail` with its right-hand buttons out, `lead` with its left-hand ones, 0 closed). It goes only a little past its
 * buttons, never to a side without any, and an open row stops at its place instead of opening the other side.
 */
export function swipeAt(from: number, dx: number, lead: number, trail: number) {
  const x = from + dx;
  const max = from < 0 ? 0 : lead;
  const min = from > 0 ? 0 : -trail;
  if (x > max) return max ? max + (x - max) / 4 : 0;
  if (x < min) return min ? min + (x - min) / 4 : 0;
  return x;
}

/** Where the row comes to rest once the finger lifts: past half its buttons, or a flick; a flick back closes it. */
export function swipeRest(from: number, dx: number, vx: number, lead: number, trail: number) {
  const x = swipeAt(from, dx, lead, trail);
  if (Math.abs(vx) > 0.4) {
    if (vx < 0) return x > 0 || from > 0 || !trail ? 0 : -trail;
    return x < 0 || from < 0 ? 0 : lead;
  }
  if (trail && x < -trail / 2) return -trail;
  if (lead && x > lead / 2) return lead;
  return 0;
}

/** Swipe to answer (components/swipe-reply): how far a message goes with the finger, and from where it answers. */
export const REPLY_AT = 52;
export const replyAt = (dx: number) => (dx <= 0 ? 0 : dx <= REPLY_AT ? dx : REPLY_AT + (dx - REPLY_AT) / 5);
