// The rules of iPhone's swipe to delete (components/swipe-row), plain logic: the unit tests import it.

/** The red button's width: how far a row opens. */
export const SWIPE_WIDTH = 104;

/** Where the row stands while the finger is `dx` from where it took the row: never right of its place, and only a
 *  little past the button. */
export function swipeAt(open: boolean, dx: number, width = SWIPE_WIDTH) {
  const x = (open ? -width : 0) + dx;
  if (x > 0) return 0;
  return x < -width ? -width + (x + width) / 4 : x;
}

/** Whether the row stays open once the finger lifts: past half the button, or a flick; a flick back closes it. */
export function swipeOpens(open: boolean, dx: number, vx: number, width = SWIPE_WIDTH) {
  if (Math.abs(vx) > 0.4) return vx < 0;
  return (open ? -width : 0) + dx < -width / 2;
}
