// Questions about an assistantship, asked and answered in SimilarClub Sistem (owners, 24 Dec 2026: "oradan onaylasın, her
// şeyi başka yerden yapıyoruz"): the offer and the removal request (agency-assistants.mjs). The message is the only place
// the app asks, so it is written with the record itself (same transaction) and no switched-off category holds it back.
// Its data says what is asked ({ ask: 'offer' | 'removal', id, agency }); where the question stands is read with the list
// (team.mjs), never kept in the message. An older app has no buttons there: its card on Ben, which the link opens, stays.
import { db } from './core.mjs';

export const CATEGORY = 'agency_assistant';
/** An offer's message; it goes with the offer when that is taken back. */
export const offerRef = (assistant) => `asistan:${assistant}:teklif`;
export const removalRef = (request) => `asistan-cikarma:${request}:istek`;

/** Writes one question in `c`'s transaction, once per `ref`. */
export const putAsk = (c, { to, ref, title, body, ask, id, agency }) =>
  c.query(
    `INSERT INTO team_notices (kind, title, body, link, target, category, ref, data) VALUES ('notice', $1, $2, '/(tabs)/profil', $3, $4, $5, $6)
     ON CONFLICT (target, ref) WHERE ref IS NOT NULL DO NOTHING`,
    [title, body, to, CATEGORY, ref, JSON.stringify({ ask, id: Number(id), agency })],
  );
export const dropOffer = (c, to, assistant) => c.query('UPDATE team_notices SET removed_at = now() WHERE target = $1 AND ref = $2 AND removed_at IS NULL', [to, offerRef(assistant)]);

/**
 * Where the questions among these messages stand: message id → 'pending' (waits for my answer), 'accepted', 'rejected',
 * 'disputed' (I disputed) or 'closed' (no answer is wanted any more).
 */
export async function askStates(rows) {
  const asked = rows.filter((r) => r.category === CATEGORY && r.data?.ask);
  const out = new Map(asked.map((r) => [r.id, 'closed']));
  const ids = (ask) => asked.filter((r) => r.data.ask === ask).map((r) => r.data.id);
  const put = (ask, id, state) => {
    for (const r of asked) if (r.data.ask === ask && r.data.id === Number(id)) out.set(r.id, state);
  };
  const [offers, removals] = [ids('offer'), ids('removal')];
  if (offers.length)
    for (const x of (await db.query('SELECT id, accepted_at, ended_at, end_reason FROM agency_assistants WHERE id = ANY($1::bigint[])', [offers])).rows)
      put('offer', x.id, x.accepted_at ? 'accepted' : !x.ended_at ? 'pending' : x.end_reason === 'declined' ? 'rejected' : 'closed');
  if (removals.length)
    for (const x of (await db.query('SELECT r.id, r.status, r.disputed_by, a.ended_at FROM agency_assistant_removals r JOIN agency_assistants a ON a.id = r.assistant_id WHERE r.id = ANY($1::bigint[])', [removals])).rows)
      put('removal', x.id, x.status === 'pending' ? (x.ended_at ? 'closed' : 'pending') : x.status === 'accepted' ? 'accepted' : x.disputed_by === 'assistant' ? 'disputed' : x.status === 'rejected' || x.disputed_by === 'owner' ? 'rejected' : 'closed');
  return out;
}
