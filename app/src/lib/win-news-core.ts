// Kazanç duyurusu (server/api/win-news.mjs): a big win of a gift with a draw or of a game, and a room's rocket launch,
// come on the live line (opened with ?wins=1, lib/api LIVE_LINE) to every phone of the winner's country, and join the
// banner line of the room I am in (lib/broadcast, components/fx/win-banner). Pure: the parsing and the words, for the
// unit tests. Anything malformed is left out, never thrown.
import { HIDDEN_NAME } from '@/lib/global-gift-core';

export type WinKind = 'gift' | 'game' | 'rocket';
export type WinItem = {
  /** The server's id ('l…', 'g…', 'r…'): each announcement once. */
  id: string;
  kind: WinKind;
  /** The winner; a hidden name has no id ("Bir kullanıcı"); a launch has none. */
  from: { id: string | null; name: string; avatar?: string } | null;
  gift?: { id: string; name: string; emoji: string; icon?: string };
  game?: { name: string; icon?: string };
  /** The biggest multiple (a gift), or the win over the round's stakes (a game, when ×2 or more). */
  mult: number | null;
  coins: number;
  /** A rocket's level, 1–5. */
  level: number | null;
  room: { id: string; title: string } | null;
  /** Wins of one person and one gift that waited for the same banner (merged). */
  wins: number;
};

const SERVER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GIFT_ID = /^[A-Za-z0-9_-]{1,40}$/;
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.replace(/\s+/g, ' ').trim() : null);
const sid = (v: unknown) => (typeof v === 'string' && SERVER_ID.test(v) ? v : null);
const https = (v: unknown) => (typeof v === 'string' && v.length <= 600 && /^https:\/\/[^\s"'<>\\]+$/.test(v) ? v : undefined);
const whole = (v: unknown, max = 1e12) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max ? v : null);

/** A 'win' line event as the phone shows it; null for any other event or a malformed one. */
export function winOfLine(e: unknown): WinItem | null {
  const x = obj(e);
  if (x.type !== 'win') return null;
  const id = typeof x.id === 'string' && /^[lgr][\w:.-]{1,63}$/.test(x.id) ? x.id : null;
  if (!id) return null;
  const r = obj(x.room);
  const roomId = sid(r.id);
  const title = text(r.title, 80);
  const room = roomId && title ? { id: roomId, title } : null;
  const mult = whole(x.mult, 100_000);
  if (x.kind === 'rocket') {
    const level = whole(x.level, 5);
    if (!level || !room) return null;
    return { id, kind: 'rocket', from: null, mult: null, coins: 0, level, room, wins: 1 };
  }
  const coins = whole(x.coins);
  if (!coins) return null;
  const p = obj(x.from);
  const pid = sid(p.id);
  const name = pid ? text(p.name, 60) : null;
  const avatar = pid && name ? https(p.avatar) : undefined;
  const from = pid && name ? { id: pid, name, ...(avatar ? { avatar } : {}) } : { id: null, name: HIDDEN_NAME };
  const base = { id, from, mult: mult && mult > 1 ? mult : null, coins, level: null, room, wins: 1 };
  if (x.kind === 'gift') {
    const g = obj(x.gift);
    const giftName = text(g.name, 40);
    if (typeof g.id !== 'string' || !GIFT_ID.test(g.id) || !giftName) return null;
    const icon = https(g.icon);
    return { ...base, kind: 'gift', gift: { id: g.id, name: giftName, emoji: text(g.emoji, 16) ?? '🎁', ...(icon ? { icon } : {}) } };
  }
  if (x.kind === 'game') {
    const g = obj(x.game);
    const gameName = text(g.name, 40);
    if (!gameName) return null;
    const icon = https(g.icon);
    return { ...base, kind: 'game', game: { name: gameName, ...(icon ? { icon } : {}) } };
  }
  return null;
}

/** Wins that merge while they wait: one named person, one gift (or one game). Hidden names and launches never do. */
export const winKey = (w: WinItem) => (w.from?.id && w.kind !== 'rocket' ? `${w.from.id}:${w.kind}:${w.gift?.id ?? w.game?.name}` : null);
/** Two waiting wins of the same key as one banner: the coins add up, the biggest multiple stays. */
export const mergeWins = (a: WinItem, b: WinItem): WinItem => ({ ...a, coins: a.coins + b.coins, mult: Math.max(a.mult ?? 0, b.mult ?? 0) || null, wins: a.wins + b.wins, room: b.room ?? a.room });

const fmt = (n: number) => n.toLocaleString('tr-TR');
/** "Altın Nal ×100", "Yıldız Slot", "Yıldız Slot ×6". */
export const winWhat = (w: WinItem) => `${w.gift?.name ?? w.game?.name ?? ''}${w.mult ? ` ×${fmt(w.mult)}` : ''}`;
/** The banner in one sentence, for screen readers. */
export function winText(w: WinItem) {
  if (w.kind === 'rocket') return `${w.room?.title} odasında ${w.level}. seviye roket patladı`;
  return `${w.from?.name} kazandı: ${winWhat(w)}, ${fmt(w.coins)} jeton${w.wins > 1 ? ` (${w.wins} kez)` : ''}${w.room ? `, ${w.room.title} odasında` : ''}`;
}
/** Someone this phone blocked won: not shown (the server leaves blocks out already). */
export const winBlocked = (w: WinItem, blocked: { has: (id: string) => boolean }) => !!w.from?.id && blocked.has(w.from.id);
