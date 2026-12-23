// İlişki's checks that bonds.mjs runs inside a proposal's and an accept's transaction (relationship-rules.mjs has the
// rules; relationships.mjs the routes). Kept apart from relationships.mjs so bonds.mjs can import it without a cycle.
import { HttpError, ageOf, liveBan, text, assertClean } from './core.mjs';
import { builtinGift, checkShownPrice, giftSoon, proposalGiftOf } from './custom-gifts.mjs';
import { live } from './live-settings.mjs';
import { DEFAULT_PROPOSAL_GIFT, FREE_PROPOSAL, FREE_PROPOSAL_NAME, eligibility, relRulesOf } from './relationship-rules.mjs';
import { queueXp } from './relationship-xp.mjs';

/** İlişki's numbers now (Canlı ayarlar › İlişki). */
export const relRules = (s = live()) => relRulesOf(s);

const refusal = (status, message, code, extra = {}) => Object.assign(new HttpError(status, message), { extra: { code, ...extra } });

/** The person's relationship (its bond's id) or null, on `q` (a transaction's connection when it holds locks). */
export async function relationshipOf(q, uid) {
  const r = await q.query('SELECT bond_id FROM relationship_members WHERE user_id = $1', [uid]);
  return r.rows[0] ? Number(r.rows[0].bond_id) : null;
}

/**
 * A proposal's gift from the request (POST /api/bonds/request, kind cift), checked after the ref claim:
 *   - no `gift` (an older app): the Çift bond gift as before (bag-cift, Kalbim Seninle in the panel);
 *   - 'free': İlk Bağ, while Canlı ayarlar allow it (no coins);
 *   - else one of the panel's proposal gifts (custom-gifts.mjs proposalGifts), at the price the phone showed.
 * → { id, name, price, free, stored } (stored: what bonds.proposal_gift keeps).
 */
export function proposalPick(body, shown, rules = relRules()) {
  if (body.gift === undefined || body.gift === null) {
    const g = builtinGift(DEFAULT_PROPOSAL_GIFT);
    const gift = { id: DEFAULT_PROPOSAL_GIFT, name: g?.name ?? 'Bağ Yüzüğü', price: g?.price ?? 5000 };
    checkShownPrice(gift, shown);
    if (giftSoon(gift.id)) throw refusal(409, 'İlişki teklifi yakında açılacak', 'soon');
    return { ...gift, free: false, stored: null };
  }
  if (body.gift === FREE_PROPOSAL) {
    if (!rules.relFreeProposal) throw refusal(409, 'Ücretsiz teklif şu an kapalı; bir teklif hediyesi seç', 'free_off');
    return { id: FREE_PROPOSAL, name: FREE_PROPOSAL_NAME, price: 0, free: true, stored: FREE_PROPOSAL };
  }
  if (typeof body.gift !== 'string') throw new HttpError(400, 'Geçersiz teklif hediyesi');
  const g = proposalGiftOf(body.gift);
  if (!g) throw refusal(409, 'Bu hediye artık teklifte kullanılmıyor; listeyi yenile', 'proposal_gift');
  checkShownPrice(g, shown);
  return { id: g.id, name: g.name, price: g.price, free: false, stored: g.id === DEFAULT_PROPOSAL_GIFT ? null : g.id };
}

/** The proposal's note (optional): trimmed, at most Canlı ayarlar' length, no contact details. → the note or null. */
export async function proposalNote(v, user, rules = relRules()) {
  if (v === undefined || v === null || v === '') return null;
  if (rules.relNoteMax === 0) throw new HttpError(400, 'Teklif mesajı şu an kapalı');
  const note = text(v, 1, rules.relNoteMax, 'Teklif mesajı');
  return assertClean(note, user, 'relationship.note', 'note');
}

/**
 * Inside a proposal's transaction, both accounts locked: neither may be in a relationship, the requester may have only
 * one proposal out, the recipient's last refusal of them must be old enough, both must be adults with accounts old
 * enough, and the recipient may not be banned. `rows`: the two users' rows (birth_date, created_at, name).
 */
export async function checkProposal(c, me, to, rows, rules = relRules()) {
  if (await relationshipOf(c, me.id)) throw refusal(409, 'Zaten bir ilişkin var; yeni teklif için önce onu bitirmelisin', 'in_relationship');
  if (await relationshipOf(c, to)) throw refusal(409, 'Bu kişinin zaten bir ilişkisi var', 'partner_taken');
  const out = await c.query(`SELECT 1 FROM bonds WHERE a = $1 AND kind = 'cift' AND status = 'pending'`, [me.id]);
  if (out.rowCount) throw refusal(409, 'Bekleyen bir ilişki teklifin var; yenisi için önce onu geri al', 'proposal_out');
  if (rules.relRefuseCooldownDays > 0) {
    const refused = await c.query(
      `SELECT 1 FROM bonds WHERE a = $1 AND b = $2 AND kind = 'cift' AND status = 'refused' AND ended_at > now() - make_interval(days => $3::int)`,
      [me.id, to, rules.relRefuseCooldownDays],
    );
    if (refused.rowCount) throw refusal(409, `Bu kişi teklifini reddetti; ${rules.relRefuseCooldownDays} gün sonra yeniden gönderebilirsin`, 'refused_recently');
  }
  const mine = eligibility(rows.get(me.id), rules, ageOf);
  if (mine?.code === 'age_needed') throw refusal(409, 'İlişki teklifi için önce profilinde doğum tarihini girmelisin', 'age_needed');
  if (mine?.code === 'too_young') throw refusal(403, `İlişki için ${rules.relMinAge} yaşından büyük olmalısın`, 'too_young');
  if (mine?.code === 'account_new') throw refusal(409, `Hesabın çok yeni: ${mine.days} gün sonra ilişki teklifi gönderebilirsin`, 'account_new', { days: mine.days });
  const theirs = eligibility(rows.get(to), rules, ageOf);
  if (theirs) throw refusal(409, 'Bu kişiye şu an ilişki teklifi gönderilemez', 'partner_not_eligible');
  if (await liveBan(c, to)) throw refusal(409, 'Bu kişiye şu an ilişki teklifi gönderilemez', 'partner_not_eligible');
}

/** Inside an accept's transaction, both accounts locked: neither may have started a relationship meanwhile. */
export async function checkAccept(c, bond) {
  if (await relationshipOf(c, bond.b)) throw refusal(409, 'Zaten bir ilişkin var; bu teklifi kabul etmek için önce onu bitirmelisin', 'in_relationship');
  if (await relationshipOf(c, bond.a)) throw refusal(409, 'Teklifi gönderen kişinin artık bir ilişkisi var', 'partner_taken');
}

/**
 * Inside an accept's transaction, before the bond becomes active: a Kardeş/Kanka… bond the two still have closes
 * quietly (owners' decision 9: its points don't carry over), then both become the relationship's members.
 */
/**
 * İlişki Hediyesi (Faz 5, spec §23): a gift staff marked with a Kalp Seviyesi goes only to the sender's partner, from
 * that level. Inside the gift's transaction, after its ref is claimed (a retry of a sent one gets its replay).
 */
export async function checkRelationshipGift(c, from, to, level) {
  const r = await c.query(
    `SELECT x.heart_level FROM relationship_members m1 JOIN relationship_members m2 ON m2.bond_id = m1.bond_id AND m2.user_id = $2
       JOIN bonds x ON x.id = m1.bond_id AND x.status = 'active' WHERE m1.user_id = $1`,
    [from, to],
  );
  if (!r.rowCount) throw Object.assign(new HttpError(409, 'Bu İlişki Hediyesi yalnız partnerine gönderilir'), { extra: { code: 'partner_needed' } });
  if (r.rows[0].heart_level < level) throw Object.assign(new HttpError(409, `Bu İlişki Hediyesi Kalp Seviyesi ${level}’te açılır`), { extra: { code: 'heart_level_needed', level } });
}

export async function startRelationship(c, bond) {
  await c.query(
    // Their rows in id order, as every write of a pair's bonds takes them (bonds.mjs PAIR_ACTIVE).
    `WITH held AS (SELECT id FROM bonds WHERE pair_lo = $1 AND pair_hi = $2 AND status = 'active' AND kind <> 'cift' ORDER BY id FOR NO KEY UPDATE)
     UPDATE bonds x SET status = 'ended', ended_at = now(), end_reason = 'upgrade', told_status = 'ended' FROM held WHERE x.id = held.id`,
    [bond.pair_lo, bond.pair_hi],
  );
  await c.query('INSERT INTO relationship_members (user_id, bond_id) VALUES ($1, $3), ($2, $3)', [bond.a, bond.b, bond.id]);
  // The proposal's gift was a gift to the partner: its coins count for the first day's İDP (relationship-xp.mjs).
  if (Number(bond.held_coins) > 0) await queueXp(c, { bondId: Number(bond.id), source: 'gift', key: `gift:proposal:${bond.id}`, amount: Number(bond.held_coins), byA: true });
  // Anılarımız begins with its first card (Faz 4).
  await c.query(
    `INSERT INTO relationship_memories (bond_id, kind, data, approved_at, ref) VALUES ($1, 'start', $2, now(), 'sys:start') ON CONFLICT (bond_id, ref) DO NOTHING`,
    [bond.id, JSON.stringify({ gift: bond.proposal_gift ?? null })],
  );
}
