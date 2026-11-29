// Özel oda karşılama mesajı on the phone, pure (tests/room-welcome.test.ts): the server's answers read defensively
// (server/api/rank-room-welcome.mjs), the line a newcomer sees, the preview the editor shows and why the editor is
// locked. The server decides who may write it, whether it shows and to whom; this only shows what it said.
import { STATUS_TEXT, type RankStatus } from '@/lib/rank-core';

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const int = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);

/** Where the newcomer's name goes in the text. */
export const WELCOME_VAR = '{ad}';

/** The room's welcome as its editors see it. `showing`: whether newcomers get it now. */
export type RoomWelcome = { text: string; enabled: boolean; authorName: string; mine: boolean; showing: boolean };
/** The editor's view: the welcome (null: none yet), my right to write one, and the panel's limits. */
export type RoomWelcomeEditor = {
  welcome: RoomWelcome | null;
  right: { status: RankStatus; active: boolean; requiredRankName: string | null };
  maxChars: number;
  repeatHours: number;
};

const STATUSES = Object.keys(STATUS_TEXT) as RankStatus[];

/** GET /api/rooms/welcome's answer, or null (malformed). */
export function parseWelcomeEditor(x: unknown): RoomWelcomeEditor | null {
  const o = obj(x);
  const r = obj(o?.right);
  if (!o || !r) return null;
  const w = obj(o.welcome);
  const text = str(w?.text);
  const status = STATUSES.includes(r.status as RankStatus) ? (r.status as RankStatus) : 'soon';
  return {
    welcome: w && text ? { text, enabled: w.enabled === true, authorName: str(obj(w.author)?.name) ?? '', mine: w.mine === true, showing: w.showing === true } : null,
    right: { status, active: r.active === true && status === 'available', requiredRankName: str(r.requiredRankName) },
    maxChars: int(o.maxChars, 20, 300) ?? 120,
    repeatHours: int(o.repeatHours, 1, 168) ?? 24,
  };
}

/** POST /api/rooms/welcome/take's answer: the text to show (the server put my name in), or null. */
export function parseTakenWelcome(x: unknown): { text: string; by: string | null } | null {
  const w = obj(obj(x)?.welcome);
  const text = str(w?.text)?.trim();
  return text ? { text: text.slice(0, 400), by: str(obj(w?.by)?.name) } : null;
}

/** The chat line a newcomer sees on their own screen: a system line, never anyone's message. */
export const welcomeLine = (w: { text: string }) => `👋 ${w.text}`;

/** What the editor's preview shows for `name`. */
export const previewWelcome = (text: string, name: string) => text.trim().replace(/\{ad\}/gi, () => name);

/** Why I can't write or turn on a welcome now, or null when I can. */
export function welcomeLock(right: RoomWelcomeEditor['right']): string | null {
  if (right.active) return null;
  if (right.status === 'rank_required') return right.requiredRankName ? `Karşılama mesajı ${right.requiredRankName} ve üzeri rütbelerde açılır.` : 'Karşılama mesajı şu an hiçbir rütbede açık değil.';
  if (right.status === 'expired') return 'Rütbenin süresi bitti; karşılama mesajı için rütbeni yenile.';
  if (right.status === 'off') return "Karşılama mesajını Rütbe Ayrıcalıklarım'dan kapatmışsın; oradan açabilirsin.";
  return `Karşılama mesajı: ${STATUS_TEXT[right.status].label}.`;
}

/** Under the editor: what showing it means, in the panel's numbers. */
export const welcomeHelp = (repeatHours: number) =>
  `Odana girenlere kendi ekranlarında sistem mesajı olarak görünür; aynı kişiye ${repeatHours} saatte bir. ${WELCOME_VAR} yazdığın yere girenin adı gelir.`;
