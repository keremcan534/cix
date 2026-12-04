// A server room's Moderasyon geçmişi (server/api/room-modlog.mjs, GET /api/room/modlog): what the room's owner and
// admins did, newest first, a page of 50 at a time. The answer is read defensively: a malformed row is dropped, a
// malformed page reads as an empty last page, never a crash.
import { trCalendar, trDateTime } from '@/lib/tr';

export type ModlogPerson = {
  id: string | null;
  name: string;
  publicNo: string | null;
};
export type ModlogRow = {
  id: string;
  at: number;
  action: string;
  text: string;
  by: ModlogPerson | null;
  target: ModlogPerson | null;
};
export type ModlogPage = { rows: ModlogRow[]; next: string | null };

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const CURSOR = /^[1-9][0-9]{0,17}$/;

function personOf(v: unknown): ModlogPerson | null {
  const p = obj(v);
  if (!p) return null;
  const name = str(p.name, 60).trim();
  if (!name) return null;
  const no = typeof p.publicNo === 'string' || typeof p.publicNo === 'number' ? String(p.publicNo) : '';
  return {
    id: typeof p.id === 'string' && p.id ? p.id : null,
    name,
    publicNo: /^[0-9]{1,18}$/.test(no) ? no : null,
  };
}

function rowOf(v: unknown): ModlogRow | null {
  const r = obj(v);
  if (!r) return null;
  const id = typeof r.id === 'number' ? String(r.id) : str(r.id, 20);
  const at = typeof r.at === 'string' ? Date.parse(r.at) : NaN;
  const text = str(r.text, 300).trim();
  if (!CURSOR.test(id) || !Number.isFinite(at) || !text) return null;
  return {
    id,
    at,
    action: str(r.action, 40),
    text,
    by: personOf(r.by),
    target: personOf(r.target),
  };
}

/** One page of the answer; anything malformed reads as an empty last page. */
export function parseModlogPage(raw: unknown): ModlogPage {
  const o = obj(raw);
  if (!o || !Array.isArray(o.rows)) return { rows: [], next: null };
  const rows = o.rows.map(rowOf).filter((r): r is ModlogRow => r !== null);
  const next = typeof o.next === 'string' && CURSOR.test(o.next) ? o.next : null;
  return { rows, next };
}

/** The rows so far with the next page's after them; a row already shown (by id) is not shown twice. */
export function addModlogPage(was: readonly ModlogRow[], page: readonly ModlogRow[]): ModlogRow[] {
  const seen = new Set(was.map((r) => r.id));
  return [...was, ...page.filter((r) => !seen.has(r.id))];
}

/** "14:05" today in Türkiye, else "3 Ara 14:05". */
export function modlogTime(at: number, now: number = Date.now()): string {
  const a = trCalendar(at);
  const n = trCalendar(now);
  if (a.y === n.y && a.m === n.m && a.d === n.d) return `${String(a.h).padStart(2, '0')}:${String(a.min).padStart(2, '0')}`;
  return trDateTime(at);
}

/** "Ayşe (ID 1234567)", or the name alone when there is no number. */
export const modlogName = (p: ModlogPerson) => (p.publicNo ? `${p.name} (ID ${p.publicNo})` : p.name);

/** One row as the sheet writes it: "14:05 · Ayşe (ID 1234567) → Odadan 30 dakika çıkardı · Mehmet (ID 7654321)". */
export function modlogLine(r: ModlogRow, now: number = Date.now()): string {
  const who = r.by ? modlogName(r.by) : 'Bilinmiyor';
  return `${modlogTime(r.at, now)} · ${who} → ${r.text}${r.target ? ` · ${modlogName(r.target)}` : ''}`;
}
