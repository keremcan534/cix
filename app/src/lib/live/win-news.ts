// Kazanç duyurusu on this phone (server/api/win-news.mjs, lib/win-news-core): a big win or a room's rocket launch comes
// on the live line, once however the line reconnects, and joins the banner line of the room I am in (lib/broadcast,
// components/fx/win-banner). The server leaves out phones of another country, anyone in a block with the winner and
// the Test hesapları; my own wins come too, so this phone shows them the moment the others do.
import { announceWin } from '@/lib/broadcast';
import { named } from '@/lib/live/catalog-live';
import type { LineEvent } from '@/lib/live/line-events';
import { winOfLine } from '@/lib/win-news-core';

const seen: string[] = [];
/** A live line event: a win joins the banners (once). True when it was a win event, handled here. */
export function takeWinEvent(e: LineEvent): boolean {
  if (e.type !== 'win') return false;
  const w = winOfLine(e);
  if (!w || seen.includes(w.id)) return true;
  seen.push(w.id);
  if (seen.length > 200) seen.shift();
  announceWin(w.gift ? { ...w, gift: named(w.gift) } : w);
  return true;
}
