// Which of a chat's animated stickers move (components/ReactionArt). On an iPhone each one is unpacked and set up on the
// thread that draws the screen, and it keeps every one of its animations after it has played: a chat full of them holds
// the screen on opening, and on coming back to the app (measured 26 Dec 2026 on a fast Mac's virtual iPhone: 16 stickers
// some 0.4 s, 5 under 0.1 s; a warm phone takes longer). So only a new line's sticker moves there, and once it has played its picture takes its place.

/** A line older than this stands still. A minute, so a phone whose clock is a little off still plays the new ones. */
export const FRESH_MS = 60_000;

/** When a line was sent as ms (a room's line has ms, a private message ISO text), or undefined when it says nothing. */
const sentAt = (at: number | string | undefined) => {
  const t = typeof at === 'string' ? Date.parse(at) : at;
  return t === undefined || Number.isNaN(t) ? undefined : t;
};

/** Whether a sticker that plays once stands still from the start: only on an iPhone, for an old line or a hidden list. */
export function restsAtOnce({ platform, at, hidden, now }: { platform: string; at?: number | string; hidden: boolean; now: number }): boolean {
  if (platform !== 'ios') return false;
  if (hidden) return true;
  const sent = sentAt(at);
  return sent !== undefined && now - sent > FRESH_MS;
}
