// Rütbe ayrıcalıkları, the panel's side (rank-privileges.mjs is the engine; docs/RUTBE_MOTORU.md): the matrix staff
// edit (which tier gets which right, its quota and settings), its versions, and one person's Rütbe with their usage,
// choices and a suspension of their rights. Every write is an audit_events row; the matrix is saved whole as a new
// version (never edited), so any earlier one can be read back.
//
//   GET  /api/admin/ranks/privileges                       definitions, the matrix in effect, today's values, holders
//   POST /api/admin/ranks/privileges/save  {doc, rev, note?}  a new version; `rev` as read (409 stale otherwise)
//   POST /api/admin/ranks/privileges/reset {rev, note?}    back to today's values, saved as a version
//   GET  /api/admin/ranks/privileges/versions?limit=       the latest versions, who saved each, what changed
//   GET  /api/admin/ranks/user?id=                         one person: membership, terms, suspensions, usage, rights
//   POST /api/admin/ranks/suspend   {userId, reason}       their Rütbe rights stop (the membership keeps running)
//   POST /api/admin/ranks/unsuspend {userId, reason}       they come back
//
// Giving a promotional Rütbe or extending one with a reason is Ekonomi's (POST /api/admin/economy/grant with sku
// noble-N and days; source 'admin'), so the shop's chain rules apply to it as to a purchase.

import { HttpError, auth, clientIp, db, int, limit, readJson, text, tx, userId } from './core.mjs';
import { panelDetail } from './panel.mjs';
import { squareVip } from './vip-lapse.mjs';
import {
  CATEGORIES, DEFAULT_DOC, MERGES, PRIVILEGE, PRIVILEGES, QUOTA_TYPES, STATUSES, TIERS, validateDoc,
} from './rank-privilege-rules.mjs';
import { LIVE, rankItemChoices, rankItemOk } from './economy.mjs';
import {
  ITEM_RIGHTS,
  NOT_SUSPENDED,
  membershipOf,
  prefsOf,
  rankRightsChanged,
  privilegesOf,
  RANK_FRAMES,
  RANK_MIC_EFFECTS,
  rankItemLinks,
  rankItemOf,
  rankPrivilegeSettings,
  refreshRankItems,
  refreshRankPrivileges,
  ruleFor,
  tierName,
} from './rank-privileges.mjs';

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const audited = (c, a, action, target, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [a.id, action, target, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);
const conflict = (message, extra) => Object.assign(new HttpError(409, message), { extra });
/** Kademe eşyaları as the panel shows them. */
function itemsView() {
  const choices = rankItemChoices();
  const nameOf = (sku) => choices.find((x) => x.sku === sku)?.name ?? [...RANK_FRAMES, ...RANK_MIC_EFFECTS].find((x) => x.sku === sku)?.name ?? null;
  return {
    rights: Object.entries(ITEM_RIGHTS).map(([key, kind]) => {
      const links = rankItemLinks(key);
      return {
        key,
        name: PRIVILEGE.get(key).name,
        kind,
        tiers: links.map((sku, i) => {
          const worn = rankItemOf(key, i + 1);
          return { tier: i + 1, tierName: tierName(i + 1), sku, name: sku ? nameOf(sku) : null, worn, wornName: worn ? nameOf(worn) : null };
        }),
        ready: rankItemOf(key, 5) !== null,
      };
    }),
    choices,
  };
}
const iso = (t) => (t === null || t === undefined ? null : new Date(t).toISOString());
const noteOf = (v) => (v === undefined || v === null || v === '' ? null : text(v, 1, 200, 'Not'));
/** Equal as data, whatever the key order (jsonb keeps its own). */
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
/** The keys whose rule differs between two documents. */
const changedKeys = (a, b) => Object.keys(DEFAULT_DOC.privileges).filter((k) => !same(a?.privileges?.[k], b?.privileges?.[k]));

/** How many people hold each tier now, rights not suspended (the panel shows who a change reaches). */
async function holders() {
  const r = await db.query(
    `SELECT t.tier, count(*)::int AS n FROM (
       SELECT e.user_id, max(e.tier) AS tier FROM entitlements e WHERE e.kind = 'noble' AND ${LIVE} AND ${NOT_SUSPENDED('e.user_id')} GROUP BY e.user_id) t
      GROUP BY t.tier`,
  );
  return Object.fromEntries(r.rows.map((x) => [x.tier, x.n]));
}

async function view() {
  const { rev, doc, meta } = rankPrivilegeSettings();
  const count = await holders();
  return {
    rev,
    doc,
    defaults: DEFAULT_DOC,
    edited: rev > 0 && !same(doc, DEFAULT_DOC),
    savedAt: meta?.savedAt ?? null,
    savedBy: meta?.by ?? null,
    tiers: Array.from({ length: TIERS }, (_, i) => ({ level: i + 1, name: tierName(i + 1), holders: count[i + 1] ?? 0 })),
    categories: CATEGORIES,
    statuses: STATUSES,
    quotaTypes: Object.fromEntries(Object.entries(QUOTA_TYPES).map(([k, v]) => [k, { name: v.name, max: v.max, all: !!v.all }])),
    merges: MERGES,
    definitions: PRIVILEGES.map((p) => ({
      key: p.key,
      name: p.name,
      description: p.description,
      category: p.category,
      quotaType: p.quotaType,
      status: p.status,
      statusName: STATUSES[p.status],
      needs: p.needs,
      toggle: p.toggle,
      ownership: p.ownership,
      moderation: p.moderation,
      merge: p.merge,
      routeKey: p.route,
      params: p.params,
      // Read from Seviye ayarları (Rütbe › perk); shown, not set here.
      linked: p.linked ? { perk: p.linked, rule: ruleFor(p) } : null,
    })),
  };
}

/** Saves `next` as a new version after the checks; the new view. */
async function store(req, a, next, b, action) {
  const note = noteOf(b.note);
  await tx(async (c) => {
    // One save at a time: the second reads the first's version (stale).
    await c.query("SELECT pg_advisory_xact_lock(hashtext('rank_privilege_versions'))");
    const cur = (await c.query('SELECT rev, doc FROM rank_privilege_versions ORDER BY rev DESC LIMIT 1')).rows[0];
    const rev = cur ? Number(cur.rev) : 0;
    if (b.rev === undefined || b.rev === null || Number(b.rev) !== rev) throw conflict('Bu ayarı az önce başkası değiştirdi; sayfayı yenileyip tekrar dene', { code: 'stale' });
    const before = cur ? cur.doc : DEFAULT_DOC;
    const r = await c.query('INSERT INTO rank_privilege_versions (doc, action, note, saved_by) VALUES ($1, $2, $3, $4) RETURNING rev', [JSON.stringify(next), action, note, a.id]);
    await audited(c, a, `ranks.privileges.${action}`, null, { rev: Number(r.rows[0].rev), changed: changedKeys(before, next), before, after: next, note }, req);
  });
  await refreshRankPrivileges();
  return { ok: true, ...(await view()) };
}

const personOf = async (id) => {
  const r = await db.query('SELECT id, name, public_no, deleted_at FROM users WHERE id = $1', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
  const u = r.rows[0];
  return { id: u.id, name: u.name, publicNo: u.public_no === null ? null : String(u.public_no), deleted: u.deleted_at !== null };
};

export const rankPrivilegeAdminRoutes = {
  async 'GET /api/admin/ranks/privileges'(req) {
    await admin(req);
    return view();
  },

  async 'POST /api/admin/ranks/privileges/save'(req) {
    const a = await admin(req);
    limit(`ranks-admin:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    return store(req, a, validateDoc(b.doc), b, 'save');
  },

  async 'POST /api/admin/ranks/privileges/reset'(req) {
    const a = await admin(req);
    limit(`ranks-admin:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    return store(req, a, validateDoc(DEFAULT_DOC), b, 'reset');
  },

  async 'GET /api/admin/ranks/privileges/versions'(req, url) {
    await admin(req);
    const n = int(Number(url.searchParams.get('limit') ?? 30), 1, 200) ?? 30;
    const r = await db.query(
      `SELECT v.rev, v.doc, v.action, v.note, v.saved_at, u.name, u.public_no,
              (SELECT p.doc FROM rank_privilege_versions p WHERE p.rev < v.rev ORDER BY p.rev DESC LIMIT 1) AS before
         FROM rank_privilege_versions v LEFT JOIN users u ON u.id = v.saved_by ORDER BY v.rev DESC LIMIT $1`,
      [n],
    );
    return {
      versions: r.rows.map((x) => ({
        rev: Number(x.rev),
        action: x.action,
        note: x.note,
        at: x.saved_at,
        by: x.name ? { name: x.name, publicNo: x.public_no === null ? null : String(x.public_no) } : null,
        changed: changedKeys(x.before ?? DEFAULT_DOC, x.doc),
        doc: x.doc,
      })),
    };
  },

  async 'GET /api/admin/ranks/user'(req, url) {
    await admin(req);
    const id = userId(url.searchParams.get('id') ?? '');
    const user = await personOf(id);
    const [membership, privileges, prefs, terms, suspensions, events, welcomes] = await Promise.all([
      membershipOf(db, id),
      privilegesOf(db, id),
      prefsOf(db, id),
      db.query(
        `SELECT e.id, e.tier, e.price, e.starts_at, e.ends_at, e.source, e.revoked_at, e.revoked_why, a.name AS actor
           FROM entitlements e LEFT JOIN users a ON a.id = e.actor WHERE e.user_id = $1 AND e.kind = 'noble' ORDER BY e.starts_at DESC, e.id DESC LIMIT 50`,
        [id],
      ),
      db.query(
        `SELECT s.reason, s.created_at, s.lifted_at, s.lift_reason, a.name AS actor, l.name AS lifted_by
           FROM rank_suspensions s LEFT JOIN users a ON a.id = s.actor LEFT JOIN users l ON l.id = s.lifted_by WHERE s.user_id = $1 ORDER BY s.id DESC LIMIT 20`,
        [id],
      ),
      db.query('SELECT privilege, period, op_id, amount, created_at, refunded_at FROM rank_privilege_usage_events WHERE user_id = $1 ORDER BY id DESC LIMIT 30', [id]),
      // Özel oda karşılama mesajları they wrote (rank-room-welcome.mjs), each by its room's owner.
      db.query(
        `SELECT w.owner_id, o.name AS owner_name, o.public_no AS owner_no, w.text, w.enabled, w.updated_at
           FROM rank_room_welcomes w JOIN users o ON o.id = w.owner_id WHERE w.author_id = $1 ORDER BY w.updated_at DESC LIMIT 20`,
        [id],
      ),
    ]);
    return {
      user,
      membership: { ...membership, until: iso(membership.until), name: tierName(membership.tier) },
      privileges: privileges.privileges,
      day: privileges.day,
      prefs,
      terms: terms.rows.map((x) => ({
        id: Number(x.id),
        tier: x.tier,
        name: tierName(x.tier),
        price: Number(x.price),
        startsAt: x.starts_at,
        endsAt: x.ends_at,
        // buy: bought; admin: given by staff (a promotion, an extension); bridge / migrate: from older apps.
        source: x.source,
        actor: x.actor ?? null,
        revokedAt: x.revoked_at,
        revokedWhy: x.revoked_why,
      })),
      suspensions: suspensions.rows.map((x) => ({ reason: x.reason, at: x.created_at, actor: x.actor, liftedAt: x.lifted_at, liftReason: x.lift_reason, liftedBy: x.lifted_by })),
      usage: events.rows.map((x) => ({ key: x.privilege, day: x.period, opId: x.op_id, amount: x.amount, at: x.created_at, refundedAt: x.refunded_at })),
      welcomes: welcomes.rows.map((x) => ({
        owner: { id: x.owner_id, name: x.owner_name, publicNo: x.owner_no === null ? null : String(x.owner_no) },
        text: x.text,
        enabled: x.enabled,
        updatedAt: x.updated_at,
      })),
    };
  },

  /**
   * Staff take a room's Rütbe karşılama mesajı down (moderation; rank-room-welcome.mjs): the room owner's `owner` (an
   * account id), with why. Audited with the text and its author.
   */
  async 'POST /api/admin/ranks/welcome/remove'(req) {
    const a = await admin(req);
    limit(`ranks-admin:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const owner = userId(b.owner);
    const reason = text(b.reason, 3, 300, 'Gerekçe');
    await tx(async (c) => {
      const w = (await c.query('DELETE FROM rank_room_welcomes WHERE owner_id = $1 RETURNING author_id, text, enabled', [owner])).rows[0];
      if (!w) throw new HttpError(404, 'Bu odada karşılama mesajı yok');
      await audited(c, a, 'ranks.welcome_remove', owner, { reason, before: { author: w.author_id, text: w.text, enabled: w.enabled } }, req);
    });
    return { ok: true };
  },

  /**
   * Kademe eşyaları: which Mağaza item each tier wears for its frame, mic effect and entry animation rights (a right is
   * "Yakında" until one tier has an item), with the shop's items to pick from. `worn`: what each tier gets (its own or
   * the nearest lower tier's).
   */
  async 'GET /api/admin/ranks/items'(req) {
    await admin(req);
    return itemsView();
  },

  /** Links `sku` (null: none) to `tier` of `key`'s right. Audited with what it was. */
  async 'POST /api/admin/ranks/items/save'(req) {
    const a = await admin(req);
    limit(`ranks-admin:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const kind = ITEM_RIGHTS[b.key];
    if (!kind) throw new HttpError(400, 'Bu ayrıcalığa eşya bağlanmaz');
    const tier = int(b.tier, 1, 5);
    if (!tier) throw new HttpError(400, 'Kademe 1–5 olmalı');
    const sku = b.sku === null || b.sku === '' ? null : String(b.sku ?? '');
    if (sku !== null && !rankItemOk(sku, kind)) throw new HttpError(400, `${PRIVILEGE.get(b.key).name} için Mağaza'dan bir ${kind === 'frame' ? 'çerçeve' : kind === 'micfx' ? 'mikrofon efekti' : 'giriş efekti'} seç`);
    await tx(async (c) => {
      const before = (await c.query('SELECT sku FROM rank_items WHERE privilege = $1 AND tier = $2 FOR UPDATE', [b.key, tier])).rows[0]?.sku ?? null;
      if (sku === null) await c.query('DELETE FROM rank_items WHERE privilege = $1 AND tier = $2', [b.key, tier]);
      else
        await c.query(
          `INSERT INTO rank_items (privilege, tier, sku, actor) VALUES ($1, $2, $3, $4)
           ON CONFLICT (privilege, tier) DO UPDATE SET sku = $3, actor = $4, updated_at = now()`,
          [b.key, tier, sku, a.id],
        );
      await audited(c, a, 'ranks.item', null, { key: b.key, tier, before, after: sku }, req);
    });
    await refreshRankItems();
    return itemsView();
  },

  async 'POST /api/admin/ranks/suspend'(req) {
    const a = await admin(req);
    limit(`ranks-admin:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const id = userId(b.userId);
    const reason = text(b.reason, 3, 300, 'Gerekçe');
    await personOf(id);
    await tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [id]);
      const r = await c.query('INSERT INTO rank_suspensions (user_id, reason, actor) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id', [id, reason, a.id]);
      if (!r.rowCount) throw conflict('Bu kişinin rütbe ayrıcalıkları zaten askıda', { code: 'already_suspended' });
      await audited(c, a, 'ranks.suspend', id, { reason, membership: await membershipOf(c, id) }, req);
    });
    // What a right keeps for its life (an animated photo, a room's animated cover, a Rütbe background) stops showing now.
    rankRightsChanged(id);
    // A room locked only by the Rütbe right opens now (vip-lapse.mjs; the 10-minute sweep would too).
    await squareVip(id).catch((e) => console.error('rank suspend square', String(e?.message ?? e).slice(0, 200)));
    return { ok: true, membership: await membershipOf(db, id) };
  },

  async 'POST /api/admin/ranks/unsuspend'(req) {
    const a = await admin(req);
    limit(`ranks-admin:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const id = userId(b.userId);
    const reason = text(b.reason, 3, 300, 'Gerekçe');
    await personOf(id);
    await tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [id]);
      const r = await c.query('UPDATE rank_suspensions SET lifted_at = now(), lifted_by = $2, lift_reason = $3 WHERE user_id = $1 AND lifted_at IS NULL RETURNING reason', [id, a.id, reason]);
      if (!r.rowCount) throw conflict('Bu kişinin rütbe ayrıcalıkları askıda değil', { code: 'not_suspended' });
      await audited(c, a, 'ranks.unsuspend', id, { reason, was: r.rows[0].reason }, req);
    });
    rankRightsChanged(id);
    return { ok: true, membership: await membershipOf(db, id) };
  },
};
