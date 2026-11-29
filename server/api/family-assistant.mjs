// Aile Asistanı (the owners' family spec §14, Aile Faz 2): the family chat's own system lines, never shown as a
// person. It greets a new member, tells a promotion and a new leader, a level reached, the week's summary and the
// family's anniversary. Each kind can be switched off and its words changed in Canlı ayarlar › Aile Asistanı
// (family-rules.mjs ASSISTANT_KINDS). A line is a family_messages row with no author (kind 'assistant'); the system's own
// lines (a disband under way, taken back) are kind 'system' and always written.
//
// Written in the caller's transaction; the phones hear of it on the live line right after (a line for a write that
// then rolled back only makes them read the chat again). Older apps never see these lines: their chat reads only
// lines with an author.
import { db } from './core.mjs';
import { fillText } from './family-rules.mjs';
import { familyRulesOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { lineFamily } from './live-line.mjs';
import { notify } from './push.mjs';

/** The members of family `id` (for the line). */
const memberIds = async (q, id) => (await q.query('SELECT user_id FROM family_members WHERE family_id = $1', [id])).rows.map((x) => x.user_id);

/** Tells family `id`'s newer phones its chat changed (after the caller's write). */
export function chatChanged(id, extra = {}) {
  setImmediate(() =>
    memberIds(db, id)
      .then((ids) => lineFamily(ids, { family: String(id), ...extra }))
      .catch(() => {}),
  );
}

/**
 * Aile Asistanı says `about` (one of ASSISTANT_KINDS) in family `id`, its words filled from `vars`; nothing when that
 * kind is switched off. `push`: also a notification to the members who want the assistant's news (family_prefs).
 */
export async function assistantSay(c, id, about, vars = {}, { push = false } = {}) {
  const r = familyRulesOf(live()).assistant;
  if (r.off.has(about)) return null;
  const body = fillText(r.texts[about], vars).slice(0, 500);
  const m = await c.query("INSERT INTO family_messages (family_id, author, body, kind, about) VALUES ($1, NULL, $2, 'assistant', $3) RETURNING id", [id, body, about]);
  chatChanged(id);
  if (push) {
    const f = (await c.query('SELECT name FROM families WHERE id = $1', [id])).rows[0];
    const ids = (
      await c.query('SELECT fm.user_id FROM family_members fm LEFT JOIN family_prefs p ON p.user_id = fm.user_id WHERE fm.family_id = $1 AND COALESCE(p.assistant, true)', [id])
    ).rows.map((x) => x.user_id);
    setImmediate(() => notify(ids, { title: f?.name ?? 'Aile', body, data: { type: 'family_chat', family: String(id) } }));
  }
  return String(m.rows[0].id);
}

/** A system line in family `id` (always written: a disband under way, taken back). */
export async function systemSay(c, id, body, about) {
  await c.query("INSERT INTO family_messages (family_id, author, body, kind, about) VALUES ($1, NULL, $2, 'system', $3)", [id, body.slice(0, 500), about]);
  chatChanged(id);
}
