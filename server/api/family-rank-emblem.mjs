// Gelişmiş Aile arması (Rütbe right RANK_FAMILY_EMBLEM, the owners' Rütbe şartnamesi §31; docs/RUTBE_MOTORU.md): someone
// whose Rütbe gives the right and whose family rank may change the family's look (Aile yetkileri › profile) may pick one
// of the Rütbe armaları (family-rules.mjs RANK_FAMILY_EMBLEMS) for their family, each from its own tier. Both are checked
// on the server when the emblem is picked (POST /api/family/settings, or founding with one: families.mjs); the app only
// shows what this answers.
//
// When the picker's Rütbe ends (or is suspended, or staff close the right) the family keeps the emblem it wears: it is
// the family's, chosen once, like its name; nobody can pick a Rütbe arması again without the right, and any manager may
// change it to an ordinary one. Saving the family's other settings with the emblem it already wears is never refused.
//
//   GET /api/family/rank-emblems → { status, available, requiredRank, requiredRankName, emblems: [{ id, name, minTier,
//                                    minTierName, from, fromName, unlocked }] }   (mine: whether my Rütbe opens each)
import { HttpError, auth, db } from './core.mjs';
import { RANK_FAMILY_EMBLEMS } from './family-rules.mjs';
import { privilegeOf, rankTierOf, tierName, validatePrivilegeAccess } from './rank-privileges.mjs';

const KEY = 'RANK_FAMILY_EMBLEM';
export const RANK_EMBLEM = new Map(RANK_FAMILY_EMBLEMS.map((e) => [e.id, e]));
const err = (status, message, code, extra = {}) => Object.assign(new HttpError(status, message), { extra: { code, ...extra } });

/** Whether `uid` may pick `id` for a family now; a 403 in words that say what is missing. Ordinary emblems: nothing. */
export async function assertRankEmblem(q, uid, id) {
  const e = RANK_EMBLEM.get(id);
  if (!e) return;
  await validatePrivilegeAccess(q, uid, KEY);
  if (e.minTier > (await rankTierOf(q, uid))) throw err(403, `${e.name} ${tierName(e.minTier)} ve üzeri rütbelerde açılır`, 'rank_required', { requiredRank: e.minTier });
}

export const familyRankEmblemRoutes = {
  async 'GET /api/family/rank-emblems'(req) {
    const me = await auth(req);
    const [v, tier] = await Promise.all([privilegeOf(db, me.id, KEY), rankTierOf(db, me.id)]);
    return {
      status: v.status,
      available: v.active,
      requiredRank: v.requiredRank,
      requiredRankName: v.requiredRankName,
      emblems: RANK_FAMILY_EMBLEMS.map((e) => {
        // The lowest tier that opens this one: its own, or the right's when that is higher (null: closed everywhere).
        const from = v.requiredRank ? Math.max(e.minTier, v.requiredRank) : null;
        return { id: e.id, name: e.name, minTier: e.minTier, minTierName: tierName(e.minTier), from, fromName: tierName(from), unlocked: v.active && e.minTier <= tier };
      }),
    };
  },
};
