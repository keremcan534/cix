// Rütbe ayrıcalıkları, the engine (docs/RUTBE_MOTORU.md; the owners' "Rütbe Sistemi Şartnamesi v1.0", §3, §5, §35,
// §36): the one place that says which Rütbe right someone has now. Every feature asks here (hasPrivilege,
// validatePrivilegeAccess, consumePrivilegeQuota) instead of reading the tier itself; the app only shows what this
// answers. The rules (which right, which tier, which quota) are rank-privilege-rules.mjs; staff change the matrix in
// the finance panel (rank-privileges-admin.mjs), each save a new row of rank_privilege_versions.
//
// Membership is what it always was: entitlements rows of kind 'noble' (economy.mjs: bought, or given by staff),
// live while they run, checked against now() on every read, so a right ends the moment the Rütbe does, with no job.
// Staff may suspend someone's Rütbe rights (rank_suspensions): the membership keeps running, the rights don't.
//
//   GET   /api/ranks/privilege-matrix        → { rev, tiers, categories, privileges }   (what each tier gets)
//   GET   /api/ranks/me                      → { currentRank, membershipStatus, expiresAt, source }
//   GET   /api/ranks/me/privileges           → { currentRank, membershipStatus, expiresAt, source, day, privileges }
//   GET   /api/ranks/me/usage                → { day, usage: [{ key, quotaType, quota, usedQuota, remainingQuota }] }
//   GET   /api/ranks/me/preferences          → { prefs, toggles }
//   PATCH /api/ranks/me/preferences { prefs } → { prefs }   (their own on/off; kept when the Rütbe ends)
//
// Nothing here moves money. A right with an extra coin fee (§22) has the fee at 0 and can't be saved otherwise until
// the owners decide (rank-privilege-rules.mjs FEE_HELP).

import { HttpError, auth, db, env, limit, readJson } from './core.mjs';
import { LIVE, announceLook, rankItemOk, rankItemSlot, statusOf } from './economy.mjs';
import { nobleTierOf, perkFrom } from './levels.mjs';
import {
  BUILT, CATEGORIES, CONSUMED, DEFAULT_DOC, ENTRY_MUSIC, NAME_STYLE, NAME_STYLES, NOT_SUSPENDED, OP_ID, PRIVILEGE, PRIVILEGES, TIERS, linkedRule, minTierOf, privilegeState, rankLook,
  validateDoc,
} from './rank-privilege-rules.mjs';

const positive = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};
export { NOT_SUSPENDED };
const POLL_MS = positive(env.RANK_PRIVILEGES_POLL_MS, 5000);
const clone = (x) => JSON.parse(JSON.stringify(x));
const iso = (t) => (t === null || t === undefined ? null : new Date(t).toISOString());
const err = (status, message, code, extra = {}) => Object.assign(new HttpError(status, message), { extra: { code, ...extra } });
/** Today in Europe/Istanbul (a daily quota's period; it turns at 00:00 there). */
export const TODAY = "to_char(now() AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD')";

// --- The matrix in effect, read again when another process saves --------------------------------------------------
let snap = { rev: 0, doc: clone(DEFAULT_DOC), meta: null };

/** Reads the latest saved version; none (or one this version can't read): the compiled matrix. */
export async function refreshRankPrivileges(q = db) {
  const r = await q.query(
    `SELECT v.rev, v.doc, v.action, v.note, v.saved_at, u.name, u.public_no
       FROM rank_privilege_versions v LEFT JOIN users u ON u.id = v.saved_by ORDER BY v.rev DESC LIMIT 1`,
  );
  const row = r.rows[0];
  let doc = clone(DEFAULT_DOC);
  if (row) {
    try {
      // A right a later version added (and this one doesn't know) is left out, not the whole matrix.
      const given = row.doc?.privileges && typeof row.doc.privileges === 'object' ? row.doc.privileges : {};
      doc = validateDoc({ privileges: Object.fromEntries(Object.entries(given).filter(([k]) => PRIVILEGE.has(k) && !PRIVILEGE.get(k).linked)) });
    } catch (e) {
      console.error('rank privileges unreadable', Number(row.rev), String(e?.message ?? e).slice(0, 200));
    }
  }
  // The tiers' Mağaza items (Kademe eşyaları) come with the matrix.
  await refreshRankItems(q);
  snap = {
    rev: row ? Number(row.rev) : 0,
    doc,
    meta: row ? { action: row.action, note: row.note ?? null, savedAt: row.saved_at, by: row.name ? { name: row.name, publicNo: row.public_no === null ? null : String(row.public_no) } : null } : null,
  };
  return snap;
}

let timer = null;
export function startRankPrivileges() {
  if (timer) return;
  let busy = false;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await db.query(
        'SELECT coalesce(max(rev), 0) AS rev, (SELECT count(*) || \':\' || coalesce(max(updated_at)::text, \'\') FROM rank_items) AS items FROM rank_privilege_versions',
      );
      if (Number(r.rows[0].rev) !== snap.rev) await refreshRankPrivileges();
      if (r.rows[0].items !== items.mark) await refreshRankItems();
    } catch (e) {
      console.error('rank privileges sync failed', String(e?.message ?? e).slice(0, 200));
    } finally {
      busy = false;
    }
  }, POLL_MS);
  timer.unref();
}
export function stopRankPrivileges() {
  clearInterval(timer);
  timer = null;
}
/** The matrix in effect (a copy), its version and who saved it. */
export const rankPrivilegeSettings = () => ({ rev: snap.rev, doc: clone(snap.doc), meta: snap.meta });

/** A right's rule now: a linked one from Seviye ayarları, the others from the matrix. */
export function ruleFor(p) {
  if (p.linked) return linkedRule(p, perkFrom('noble', p.linked));
  return snap.doc.privileges[p.key] ?? DEFAULT_DOC.privileges[p.key];
}
const defOf = (key) => {
  const p = PRIVILEGE.get(key);
  if (!p) throw new Error(`rank privilege: unknown key ${key}`);
  return p;
};
/** A tier's name as Seviye ayarları give it. */
export const tierName = (tier) => (tier ? (nobleTierOf(tier)?.name ?? `Rütbe ${tier}`) : null);

/** What each tier gets of every right (getRankPrivileges for all tiers at once; the Rütbe page and the panel). */
export function privilegeMatrix() {
  return {
    rev: snap.rev,
    tiers: Array.from({ length: TIERS }, (_, i) => ({ level: i + 1, name: tierName(i + 1) })),
    categories: CATEGORIES,
    privileges: PRIVILEGES.map((p) => {
      const rule = ruleFor(p);
      const from = minTierOf(rule);
      return {
        key: p.key,
        displayName: p.name,
        description: p.description,
        category: p.category,
        quotaType: p.quotaType,
        soon: !BUILT.includes(asBuilt(p).status),
        enabled: rule.enabled,
        requiredRank: from,
        requiredRankName: tierName(from),
        tiers: rule.tiers.map((t) => ({ on: rule.enabled && t.on, quota: t.quota })),
        toggle: p.toggle,
        routeKey: p.route,
      };
    }),
  };
}
/** One tier's rights (getRankPrivileges): the keys it opens, with their quotas. */
export const rankPrivileges = (tier) =>
  privilegeMatrix()
    .privileges.filter((p) => !p.soon && p.tiers[tier - 1]?.on)
    .map((p) => ({ key: p.key, quota: p.tiers[tier - 1].quota }));

// --- A person --------------------------------------------------------------------------------------------------
/**
 * Their Rütbe now (getEffectiveRank): the highest tier running, its end (the chain of terms back to back), where it
 * came from (buy, admin: given by staff), and the status: active, suspended, expired (none now, one ended before),
 * none. `tier` is the membership's even while suspended; `rankTierOf` is the one rights follow.
 */
export async function membershipOf(q, uid) {
  const st = await statusOf(q, uid);
  const x = (
    await q.query(
      `SELECT (SELECT json_build_object('reason', reason, 'at', created_at) FROM rank_suspensions WHERE user_id = $1 AND lifted_at IS NULL) AS suspension,
              (SELECT max(ends_at) FROM entitlements WHERE user_id = $1 AND kind = 'noble' AND revoked_at IS NULL AND ends_at <= now()) AS ended`,
      [uid],
    )
  ).rows[0];
  const tier = st.noble?.tier ?? 0;
  const item = tier ? st.items.get(`noble-${tier}`) : null;
  return {
    tier,
    status: tier ? (x.suspension ? 'suspended' : 'active') : x.ended ? 'expired' : 'none',
    until: tier ? st.noble.until : null,
    source: item?.source ?? null,
    suspension: x.suspension ?? null,
    endedAt: tier ? null : (x.ended ?? null),
  };
}

/**
 * The tier someone's rights follow now: the highest running, 0 without one or while suspended. What every check of a
 * Rütbe right reads (Seviye ayarları perks too: Gizlilik, oda şifresi, sessiz ziyaret, seviyeleri gizle).
 */
export async function rankTierOf(q, uid) {
  const r = await q.query(
    `SELECT (SELECT max(e.tier) FROM entitlements e WHERE e.user_id = $1 AND e.kind = 'noble' AND ${LIVE}) AS tier, ${NOT_SUSPENDED('$1')} AS free`,
    [uid],
  );
  return r.rows[0].free ? Number(r.rows[0].tier ?? 0) : 0;
}

/** Their own on/off choices (a right they never touched is on), from a stored `prefs` object. */
const prefsFrom = (raw) => Object.fromEntries(PRIVILEGES.filter((p) => p.toggle && typeof raw?.[p.key] === 'boolean').map((p) => [p.key, raw[p.key]]));
/** What they picked where a right has choices (the username style), from a stored `choices` object. */
const choicesFrom = (raw) => ({ nameStyle: NAME_STYLE.has(raw?.nameStyle) ? raw.nameStyle : null, entryMusic: ENTRY_MUSIC.has(raw?.entryMusic) ? raw.entryMusic : null });
/** Their own on/off choices (a right they never touched is on). */
export async function prefsOf(q, uid) {
  const r = await q.query('SELECT prefs FROM rank_user_preferences WHERE user_id = $1', [uid]);
  return prefsFrom(r.rows[0]?.prefs);
}
/** What they picked (Rütbe Ayrıcalıklarım): { nameStyle }. */
export async function choicesOf(q, uid) {
  const r = await q.query('SELECT choices FROM rank_user_preferences WHERE user_id = $1', [uid]);
  return choicesFrom(r.rows[0]?.choices);
}

/**
 * How many rooms carry an assignment of a right now (dinamik kapak, oda arka planı): a feature that assigns one
 * registers its counter here; until then nothing is assigned.
 */
const ASSIGNMENTS = new Map();
export const registerAssignments = (key, count) => ASSIGNMENTS.set(defOf(key).key, count);

/** What they used today of each daily quota, and how many assignments each assignment right carries. */
async function usedOf(q, uid) {
  const r = await q.query(`SELECT ${TODAY} AS day, (SELECT coalesce(json_object_agg(privilege, used), '{}') FROM rank_privilege_usage WHERE user_id = $1 AND period = ${TODAY}) AS used`, [uid]);
  const used = new Map(Object.entries(r.rows[0].used ?? {}).map(([k, v]) => [k, Number(v)]));
  for (const [key, count] of ASSIGNMENTS) used.set(key, Number(await count(q, uid)) || 0);
  return { day: r.rows[0].day, used };
}

/**
 * Tests only, called from a test's own process (no setting, variable or route reaches it): treat `keys` as built, so
 * the engine's quota paths can be checked before the first feature that uses them ships.
 */
const builtForTest = new Set();
export function buildForTest(keys) {
  builtForTest.clear();
  for (const k of keys) builtForTest.add(defOf(k).key);
}
/**
 * A right whose code is there but which needs the team's content to mean anything (the Rütbe gift shelf): built only
 * while `ready()` says the content is there (custom-gifts.mjs hasRankGifts, registered in index.mjs), so the Rütbe page
 * never offers an empty shelf. With `gate`, a right marked ready in the catalog is "Yakında" (soon) while it says no:
 * the team's Rütbe Hediyeleri come off the shelves until staff put them on (rank-gift-seed.mjs).
 */
const READY_WHEN = new Map();
const GATED = new Set();
export const registerReadiness = (key, ready, { gate = false } = {}) => {
  const k = defOf(key).key;
  READY_WHEN.set(k, ready);
  if (gate) GATED.add(k);
  else GATED.delete(k);
};
function asBuilt(p) {
  if (builtForTest.has(p.key)) return { ...p, status: 'ready' };
  const ready = READY_WHEN.get(p.key);
  if (!ready) return p;
  if (ready() === true) return { ...p, status: 'ready' };
  return GATED.has(p.key) && BUILT.includes(p.status) ? { ...p, status: 'soon' } : p;
}

/**
 * What others see of a person's Rütbe (economy.mjs looksOf `rank`), from their running unsuspended `tier` and their
 * stored prefs and choices (and `custom`: their approved custom entrance, rank_custom_entries live_*): null without a tier or when they hid their badge (then nothing of their Rütbe shows).
 */
export function rankLookOf(tier, prefs, choices, custom = null) {
  if (!tier || prefs?.RANK_BADGE === false) return null;
  return rankLook(Number(tier), prefsFrom(prefs), choicesFrom(choices), ruleFor, asBuilt, custom);
}
/**
 * Whether right `key` applies to someone whose running, unsuspended tier is `tier` with these stored prefs (a look read
 * for many people at once: economy.mjs looksOf; no quota is counted).
 */
export function rankRightOn(key, tier, prefs) {
  if (!tier) return false;
  const p = defOf(key);
  return privilegeState(asBuilt(p), ruleFor(p), { tier: Number(tier), status: 'active' }, { pref: prefsFrom(prefs)[key] }).active;
}

/**
 * Someone's Rütbe rights changed outside a term's end (their own on/off, a suspension, staff lifting it): what a
 * feature keeps for the right's life (rank-media.mjs: an animated photo, a room's animated cover, a Rütbe background)
 * is looked at again now. Best effort, never failing the caller.
 */
const changeListeners = [];
export const onRankRightsChanged = (fn) => void changeListeners.push(fn);
export function rankRightsChanged(uid) {
  for (const fn of changeListeners) void Promise.resolve().then(() => fn(uid)).catch((e) => console.error('rank rights change', String(e?.message ?? e).slice(0, 200)));
}

/** The username styles with whether `tier` (0: none) may wear each now. */
const stylesFor = (tier) => {
  const p = PRIVILEGE.get('RANK_USERNAME_STYLE');
  const open = tier > 0 && privilegeState(asBuilt(p), ruleFor(p), { tier, status: 'active' }).available;
  return NAME_STYLES.map((x) => ({ key: x.key, name: x.name, kind: x.kind, minTier: x.minTier, minTierName: tierName(x.minTier), unlocked: open && x.minTier <= tier }));
};

const viewOf = (p, rule, member, prefs, used) => {
  const s = privilegeState(asBuilt(p), rule, member, { pref: prefs[p.key], used: used.get(p.key) ?? 0 });
  const from = minTierOf(rule);
  return {
    key: p.key,
    // The switch's own words where the right has them (Rütbemi göster).
    displayName: p.switchName ?? p.name,
    description: p.switchDescription ?? p.description,
    category: p.category,
    requiredRank: from,
    requiredRankName: tierName(from),
    ...s,
    quotaType: p.quotaType,
    toggle: p.toggle,
    enabled: prefs[p.key] !== false,
    routeKey: p.route,
  };
};

/** Everything a person's Rütbe gives them now (getUserPrivileges; §36's answer). */
export async function privilegesOf(q, uid) {
  const [member, prefs, { day, used }] = await Promise.all([membershipOf(q, uid), prefsOf(q, uid), usedOf(q, uid)]);
  return {
    currentRank: member.tier ? { level: member.tier, name: tierName(member.tier) } : null,
    membershipStatus: member.status,
    expiresAt: iso(member.until),
    source: member.source,
    day,
    privileges: PRIVILEGES.map((p) => viewOf(p, ruleFor(p), member, prefs, used)),
  };
}

/** One right for one person now (getPrivilegeAvailability). */
export async function privilegeOf(q, uid, key) {
  const p = defOf(key);
  const [member, prefs, { used }] = await Promise.all([membershipOf(q, uid), prefsOf(q, uid), usedOf(q, uid)]);
  return viewOf(p, ruleFor(p), member, prefs, used);
}
/** Whether the right applies to them now (built, on, their tier, not used up, not turned off). */
export const hasPrivilege = async (q, uid, key) => (await privilegeOf(q, uid, key)).active;
/** Their quota of a right now (getPrivilegeQuota): null for an on/off one, or a catalog's "all". */
export const privilegeQuota = async (q, uid, key) => (await privilegeOf(q, uid, key)).quota;
/** What is left of it today (getRemainingQuota); null where nothing is used up. */
export const remainingQuota = async (q, uid, key) => (await privilegeOf(q, uid, key)).remainingQuota;

/** The refusal each state is, in words that say what to do. */
const REFUSALS = {
  soon: (v) => err(403, `${v.displayName} henüz açılmadı`, 'privilege_soon'),
  disabled: (v) => err(403, `${v.displayName} geçici olarak kullanılamıyor`, 'privilege_disabled'),
  suspended: () => err(403, 'Rütbe ayrıcalıkların geçici olarak durduruldu; destek ekibine yazabilirsin', 'rank_suspended'),
  expired: (v) => err(403, `Rütbenin süresi bitti; ${v.displayName} için rütbeni yenile`, 'rank_expired', { requiredRank: v.requiredRank }),
  rank_required: (v) =>
    err(403, v.requiredRank ? `${v.displayName} ${v.requiredRankName} ve üzeri rütbelerde açılır` : `${v.displayName} şu an hiçbir rütbede açık değil`, 'rank_required', { requiredRank: v.requiredRank }),
  quota_exhausted: (v) => err(409, `${v.displayName} için bugünkü hakkın doldu; 00:00'da yenilenir`, 'quota_exhausted', { quota: v.quota }),
  off: (v) => err(409, `${v.displayName} kapalı; Rütbe Ayrıcalıklarım'dan açabilirsin`, 'privilege_off'),
};
/**
 * The right for this person now, or the refusal (validatePrivilegeAccess). `owns`: for a right used on a resource
 * (a room's cover), whether they may change that resource; a right never lets anyone change what isn't theirs.
 */
export async function validatePrivilegeAccess(q, uid, key, { owns } = {}) {
  const v = await privilegeOf(q, uid, key);
  if (!v.active) throw REFUSALS[v.status](v);
  if (defOf(key).ownership && owns !== true) throw err(403, 'Bu işlem için bu odanın sahibi ya da yetkilisi olmalısın', 'not_owner');
  return v;
}

/**
 * Uses `amount` of a daily quota once per `opId` (consumePrivilegeQuota), in the caller's transaction `c` (never the
 * pool): a retry of the same operation answers `replay` and uses nothing more. Two at once never pass the quota: the
 * day's row is updated only while the sum stays within it (the second waits for the first's row). A refusal leaves
 * nothing behind, even when the caller goes on with its transaction (a savepoint). A feature calls it after its own work
 * succeeded, or calls refundPrivilegeQuota when it failed: a failed operation never costs a use.
 */
export async function consumePrivilegeQuota(c, uid, key, opId, amount = 1) {
  const p = defOf(key);
  if (!CONSUMED.includes(p.quotaType)) throw new Error(`rank privilege ${key}: nothing to use up`);
  if (typeof opId !== 'string' || !OP_ID.test(opId)) throw new HttpError(400, 'Geçersiz işlem kimliği');
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000) throw new HttpError(400, 'Geçersiz kullanım miktarı');
  await c.query('SAVEPOINT rank_quota');
  try {
    const out = await useQuota(c, uid, key, opId, amount);
    await c.query('RELEASE SAVEPOINT rank_quota');
    return out;
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT rank_quota');
    throw e;
  }
}
async function useQuota(c, uid, key, opId, amount) {
  const claimed = await c.query(
    `INSERT INTO rank_privilege_usage_events (user_id, privilege, period, op_id, amount) VALUES ($1, $2, ${TODAY}, $3, $4)
     ON CONFLICT (user_id, op_id) DO NOTHING RETURNING period`,
    [uid, key, opId, amount],
  );
  if (!claimed.rowCount) {
    const was = (await c.query('SELECT privilege, period, refunded_at FROM rank_privilege_usage_events WHERE user_id = $1 AND op_id = $2', [uid, opId])).rows[0];
    if (was.privilege !== key) throw err(409, 'Bu işlem kimliği başka bir işlemde kullanıldı', 'op_conflict');
    const row = (await c.query('SELECT used FROM rank_privilege_usage WHERE user_id = $1 AND privilege = $2 AND period = $3', [uid, key, was.period])).rows[0];
    return { replay: true, refunded: was.refunded_at !== null, used: Number(row?.used ?? 0) };
  }
  const period = claimed.rows[0].period;
  const v = await privilegeOf(c, uid, key);
  if (!v.available || v.status === 'off') throw REFUSALS[v.status](v);
  const quota = v.quota ?? 0;
  if (amount > quota) throw REFUSALS.quota_exhausted(v);
  const r = await c.query(
    `INSERT INTO rank_privilege_usage AS u (user_id, privilege, period, used) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, privilege, period) DO UPDATE SET used = u.used + EXCLUDED.used, updated_at = now() WHERE u.used + EXCLUDED.used <= $5
     RETURNING used`,
    [uid, key, period, amount, quota],
  );
  if (!r.rowCount) throw REFUSALS.quota_exhausted(v);
  const used = Number(r.rows[0].used);
  return { replay: false, used, remaining: Math.max(0, quota - used) };
}

/**
 * Rütbe Hediyeleri (§15): a gift of the Rütbe shelf goes only from a Rütbe of its tier and above whose gift right is
 * on; a tier-5 gift is the top tier's own catalog. In the gift's money transaction, after its ref claim (a retry of a
 * gift that went through gets its replay). The Rütbe never makes the gift free; the receiver needs none.
 */
export async function checkRankGift(c, uid, gift) {
  const need = Number(gift.minRank) || 0;
  if (!need) return;
  const v = await privilegeOf(c, uid, need >= 5 ? 'RANK_EXCLUSIVE_GIFT_CATALOG' : 'RANK_EXCLUSIVE_GIFT');
  // No Rütbe, an ended one or a lower tier: the gift's own tier is what they need to hear.
  if (['rank_required', 'expired'].includes(v.status) || (v.active && (await rankTierOf(c, uid)) < need)) {
    throw err(403, `${gift.name} ${tierName(need)} ve üzeri rütbelere özel`, 'rank_required', { requiredRank: need });
  }
  if (!v.active) throw REFUSALS[v.status](v);
}

/** Gives back a use of `opId` (refundPrivilegeQuota): once; true when it gave one back. */
export async function refundPrivilegeQuota(c, uid, opId) {
  const r = await c.query(
    'UPDATE rank_privilege_usage_events SET refunded_at = now() WHERE user_id = $1 AND op_id = $2 AND refunded_at IS NULL RETURNING privilege, period, amount',
    [uid, opId],
  );
  if (!r.rowCount) return false;
  const x = r.rows[0];
  await c.query('UPDATE rank_privilege_usage SET used = greatest(0, used - $4), updated_at = now() WHERE user_id = $1 AND privilege = $2 AND period = $3', [uid, x.privilege, x.period, x.amount]);
  return true;
}

// --- Routes -----------------------------------------------------------------------------------------------------
const rankView = (v) => ({ currentRank: v.currentRank, membershipStatus: v.membershipStatus, expiresAt: v.expiresAt, source: v.source });

export const rankPrivilegeRoutes = {
  async 'GET /api/ranks/privilege-matrix'(req) {
    await auth(req);
    return privilegeMatrix();
  },

  async 'GET /api/ranks/me'(req) {
    const u = await auth(req);
    const m = await membershipOf(db, u.id);
    return rankView({ currentRank: m.tier ? { level: m.tier, name: tierName(m.tier) } : null, membershipStatus: m.status, expiresAt: iso(m.until), source: m.source });
  },

  async 'GET /api/ranks/me/privileges'(req) {
    const u = await auth(req);
    return privilegesOf(db, u.id);
  },

  async 'GET /api/ranks/me/usage'(req) {
    const u = await auth(req);
    const v = await privilegesOf(db, u.id);
    return {
      day: v.day,
      usage: v.privileges
        .filter((p) => p.usedQuota !== null)
        .map(({ key, quotaType, quota, usedQuota, remainingQuota, status }) => ({ key, quotaType, quota, usedQuota, remainingQuota, status })),
    };
  },

  async 'GET /api/ranks/me/preferences'(req) {
    const u = await auth(req);
    const [prefs, choices, tier] = await Promise.all([prefsOf(db, u.id), choicesOf(db, u.id), rankTierOf(db, u.id)]);
    const music = PRIVILEGE.get('RANK_ROOM_ENTRY_MUSIC');
    const musicOpen = tier > 0 && privilegeState(asBuilt(music), ruleFor(music), { tier, status: 'active' }).available;
    return {
      prefs,
      toggles: PRIVILEGES.filter((p) => p.toggle).map((p) => p.key),
      choices,
      nameStyles: stylesFor(tier),
      // Oda giriş müzikleri: whether their tier may pick one now, and from which tier it opens.
      entryMusics: [...ENTRY_MUSIC.values()].map((x) => ({ key: x.key, name: x.name, unlocked: musicOpen })),
      entryMusicFrom: minTierOf(ruleFor(music)),
    };
  },

  async 'PATCH /api/ranks/me/preferences'(req) {
    const u = await auth(req);
    limit(`rank-prefs:${u.id}`, 30, 'Çok fazla değişiklik, biraz bekle');
    const b = await readJson(req);
    const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
    const given = obj(b?.prefs) ?? {};
    const picked = obj(b?.choices) ?? {};
    if (!Object.keys(given).length && !Object.keys(picked).length) throw new HttpError(400, 'Değiştirilecek ayar gerekli');
    for (const [k, v] of Object.entries(given)) {
      const p = PRIVILEGE.get(k);
      if (!p?.toggle) throw new HttpError(400, `Bu ayrıcalık açılıp kapatılamaz: ${String(k).slice(0, 40)}`);
      if (typeof v !== 'boolean') throw new HttpError(400, `${p.name}: açık / kapalı seçimi geçersiz`);
    }
    for (const k of Object.keys(picked)) if (k !== 'nameStyle' && k !== 'entryMusic') throw new HttpError(400, `Bilinmeyen seçim: ${String(k).slice(0, 40)}`);
    if (picked.entryMusic !== undefined && picked.entryMusic !== null) {
      // A tune is picked only while their Rütbe opens it; taking it off (null) is always allowed.
      if (!ENTRY_MUSIC.has(picked.entryMusic)) throw new HttpError(400, 'Bilinmeyen giriş müziği');
      const v = await privilegeOf(db, u.id, 'RANK_ROOM_ENTRY_MUSIC');
      if (!v.available) throw REFUSALS[v.status](v);
    }
    if (picked.nameStyle !== undefined && picked.nameStyle !== null) {
      // A style is picked only while their tier opens it (Rütbe Ayrıcalıklarım shows the rest locked); taking it off
      // (null) is always allowed.
      const style = NAME_STYLE.get(picked.nameStyle);
      if (!style) throw new HttpError(400, 'Bilinmeyen kullanıcı adı stili');
      const v = await privilegeOf(db, u.id, 'RANK_USERNAME_STYLE');
      if (!v.available) throw REFUSALS[v.status](v);
      const tier = await rankTierOf(db, u.id);
      if (style.minTier > tier) throw err(403, `${style.name} stili ${tierName(style.minTier)} ve üzeri rütbelerde açılır`, 'rank_required', { requiredRank: style.minTier });
    }
    await db.query(
      `INSERT INTO rank_user_preferences (user_id, prefs, choices) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET prefs = rank_user_preferences.prefs || EXCLUDED.prefs,
                                           choices = rank_user_preferences.choices || EXCLUDED.choices, updated_at = now()`,
      [u.id, JSON.stringify(given), JSON.stringify(picked)],
    );
    // Rooms they are in see the change at once (their badge, name style; economy.mjs looksOf).
    void announceLook(u.id);
    if (Object.keys(given).length) rankRightsChanged(u.id);
    return { prefs: await prefsOf(db, u.id), choices: await choicesOf(db, u.id) };
  },
};

// --- Kademe eşyaları (the owners' decisions 2 and 10, 29 Nov 2026) ---------------------------------------------------
/** The rights a tier wears a Mağaza item for, and the slot it goes in (economy.mjs looksOf). */
export const ITEM_RIGHTS = Object.freeze({ RANK_AVATAR_FRAME: 'frame', RANK_MIC_EFFECT: 'micfx', RANK_ENTRY_EFFECT: 'entry' });
let items = { mark: null, byKey: new Map() };
/** Reads the tiers' linked items (rank_items; panel › Rütbe ayrıcalıkları › Kademe eşyaları). */
export async function refreshRankItems(q = db) {
  const r = await q.query("SELECT privilege, tier, sku, (SELECT count(*) || ':' || coalesce(max(updated_at)::text, '') FROM rank_items) AS mark FROM rank_items");
  const byKey = new Map();
  for (const x of r.rows) {
    if (!ITEM_RIGHTS[x.privilege]) continue;
    const row = byKey.get(x.privilege) ?? Array(TIERS).fill(null);
    row[x.tier - 1] = x.sku;
    byKey.set(x.privilege, row);
  }
  items = { mark: r.rows[0]?.mark ?? '0:', byKey };
  return items;
}
/**
 * The tiers' own frames, compiled in the app (app data/frame-art fr-rutbe-N): worn unless staff linked a Mağaza frame to
 * that tier. Never in the Mağaza; an app without the picture draws no frame.
 */
export const RANK_FRAMES = Object.freeze(['Şövalye', 'Vikont', 'Kont', 'Markiz', 'Dük'].map((n, i) => ({ tier: i + 1, sku: `fr-rutbe-${i + 1}`, name: `${n} çerçevesi` })));
/**
 * The tiers' own mic effects (owners, 16 Dec 2026: "Yakında" no more), drawn in code by the app's speaking ring
 * (app components/room/voice-wave RANK_WAVES: Şövalye a rose ripple … Dük a gold aurora): worn unless staff linked a
 * Mağaza effect to the tier. An app from before them doesn't know the id and draws its plain ring.
 */
export const RANK_MIC_EFFECTS = Object.freeze(['Şövalye', 'Vikont', 'Kont', 'Markiz', 'Dük'].map((n, i) => ({ tier: i + 1, sku: `mf-rutbe-${i + 1}`, name: `${n} halkası` })));
const OWN_ITEMS = { RANK_MIC_EFFECT: RANK_MIC_EFFECTS };
/** What staff linked to each tier of `key` (null where nothing). */
export const rankItemLinks = (key) => [...(items.byKey.get(key) ?? Array(TIERS).fill(null))];
/** The item `tier` wears for `key`: a frame: its own tier's link, else its own frame; others: its own tier's link, else the nearest lower tier's; null for none (or a removed item). */
export function rankItemOf(key, tier) {
  const row = items.byKey.get(key) ?? [];
  const own = key === 'RANK_AVATAR_FRAME' ? RANK_FRAMES[Math.min(TIERS, Number(tier) || 0) - 1] : undefined;
  if (own) {
    const linked = row[own.tier - 1];
    return linked && rankItemOk(linked, 'frame') ? linked : own.sku;
  }
  const top = Math.min(TIERS, Number(tier) || 0);
  for (let t = top; t >= 1; t--) if (row[t - 1] && rankItemOk(row[t - 1], ITEM_RIGHTS[key])) return row[t - 1];
  // Nothing linked: the tier's own compiled one where the app has it (RANK_MIC_EFFECTS, RANK_ENTRY_EFFECTS).
  return (OWN_ITEMS[key]?.[top - 1]?.sku ?? null);
}
// Built (no longer "Yakında") once staff linked an item to any tier.
for (const key of Object.keys(ITEM_RIGHTS)) READY_WHEN.set(key, () => rankItemOf(key, TIERS) !== null);
/**
 * The Mağaza items someone's Rütbe puts on them now, by slot (economy.mjs looksOf wears each where they wear nothing of
 * their own): for each item right that is on at their tier and not turned off by them. `tier` their running one.
 */
export function rankItemsOf(tier, prefs) {
  const out = {};
  if (!tier) return out;
  const member = { tier: Number(tier), status: 'active' };
  const mine = prefsFrom(prefs);
  for (const [key, slot] of Object.entries(ITEM_RIGHTS)) {
    const p = PRIVILEGE.get(key);
    if (!privilegeState(asBuilt(p), ruleFor(p), member, { pref: mine[key] }).active) continue;
    const sku = rankItemOf(key, member.tier);
    if (sku) out[rankItemSlot(sku, slot)] = sku;
  }
  return out;
}
