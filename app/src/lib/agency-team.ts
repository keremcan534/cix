// Ekip › "Ekibe ekle" (owners, 29 Dec 2026): who of the agency's streamers can be given a role, searched by ID or name.
import { idQuery } from '@/lib/agency-assistant';

/** Rows drawn at once; the search reaches the rest (as in Özet's list). The screen's sentence says this number. */
export const TEAM_SHOWN = 50;

type Row = { id: string; name: string; no?: string | null; deleted?: boolean };

const fold = (s: string | null | undefined) => (s ?? '').toLocaleLowerCase('tr-TR');

/**
 * The streamers who can join the team, in the server's order: not on it yet (`staff`: their ids) and not a deleted
 * account, which the server refuses. Digits match the ID or a name with those digits; anything else the name.
 */
export function teamCandidates<T extends Row>(rows: T[], staff: string[], find: string): T[] {
  const on = new Set(staff);
  const no = idQuery(find);
  const t = fold(find.trim());
  return rows.filter((p) => !p.deleted && !on.has(p.id) && (!t || fold(p.name).includes(t) || (!!no && (p.no ?? '').includes(no))));
}
