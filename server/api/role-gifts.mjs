// Ajans rol hediyeleri (docs/CANTA.md): items the team ties to an agency role in the finance panel (Seviye ve görev
// ödülleri › Ajans rolleri; owners, 13 Dec 2026). Whoever holds the role has them in Çantam for good and free
// (entitlements source 'role', origin the role's name; an older app reads the source as a staff gift); whoever loses the
// role, or the rule taken off, has them taken back (revoked_why 'rol bitti', taken off if worn), unless another role of
// theirs gives the same item. An item they own for good another way (bought, a staff gift) is never given twice and
// never taken. Roles: the owner of an approved or suspended agency; its team (staff_assignments with an agency); its
// assistants (agency_assistants, once they accepted the offer).
//
// Every change of a role, whatever the code path, puts the person in role_gift_queue (migration 253's triggers); the
// sweep here squares their bag with their roles every few seconds (ROLE_GIFT_SWEEP_MS). The panel's add and delete put
// the role's holders there too.
//
//   GET  /api/admin/role-gifts               → { rules, roles, items }
//   POST /api/admin/role-gifts      { role, sku } → { rule }
//   POST /api/admin/role-gifts/delete { id }      → { deleted }
import { env } from 'node:process';
import { HttpError, auth, clientIp, db, int, limit, readJson, tx } from './core.mjs';
import { SLOTS } from './catalog.mjs';
// economy.mjs gives the item; used only inside functions.
import { announceLook, grantInTx, pickReward, rewardChoices, rewardItem } from './economy.mjs';
import { panelDetail } from './panel.mjs';
import { refreshShopItems } from './shop-items.mjs';
import { itemNotice } from './system-notices.mjs';

/** The roles a gift can follow, and the name Çantam and the panel show. */
export const ROLES = Object.freeze({ agency_owner: 'Ajans sahibi', agency_staff: 'Ajans ekibi', agency_assistant: 'Ajans asistanı' });
const LIVE_AGENCY = "a.status IN ('approved', 'suspended')";
/** Who holds each role now (one SELECT of user ids, `$1` the role). */
const HOLDERS = {
  agency_owner: `SELECT DISTINCT a.owner_id AS user_id FROM agencies a WHERE ${LIVE_AGENCY} AND a.owner_id IS NOT NULL`,
  agency_staff: `SELECT DISTINCT s.user_id FROM staff_assignments s JOIN agencies a ON a.id = s.agency_id WHERE s.revoked_at IS NULL AND ${LIVE_AGENCY}`,
  agency_assistant: `SELECT DISTINCT s.user_id FROM agency_assistants s JOIN agencies a ON a.id = s.agency_id WHERE s.ended_at IS NULL AND s.accepted_at IS NOT NULL AND ${LIVE_AGENCY}`,
};
const RULES_MAX = 30;
const BATCH = 200;

/** The roles `uid` holds now. */
export async function rolesOf(q, uid) {
  const r = await q.query(
    `SELECT EXISTS (SELECT 1 FROM agencies a WHERE a.owner_id = $1 AND ${LIVE_AGENCY}) AS agency_owner,
            EXISTS (SELECT 1 FROM staff_assignments s JOIN agencies a ON a.id = s.agency_id WHERE s.user_id = $1 AND s.revoked_at IS NULL AND ${LIVE_AGENCY}) AS agency_staff,
            EXISTS (SELECT 1 FROM agency_assistants s JOIN agencies a ON a.id = s.agency_id WHERE s.user_id = $1 AND s.ended_at IS NULL AND s.accepted_at IS NOT NULL AND ${LIVE_AGENCY}) AS agency_assistant`,
    [uid],
  );
  return Object.keys(ROLES).filter((k) => r.rows[0][k]);
}

/**
 * Squares `uid`'s role items with their roles now, in one transaction under their lock: gives what a role of theirs
 * gives and they lack, takes back what no role of theirs gives any more. { given: [{ item, role }], taken: [sku] }.
 */
export async function syncRoleGifts(uid) {
  const out = await tx(async (c) => {
    const me = (await c.query('SELECT deleted_at FROM users WHERE id = $1 FOR UPDATE', [uid])).rows[0];
    const given = [];
    const taken = [];
    let off = false; // something they wore was taken off
    // A deleted account's items went with it (eraseAccount): nothing to give.
    const roles = me && !me.deleted_at ? await rolesOf(c, uid) : [];
    const rules = roles.length ? (await c.query('SELECT role, sku FROM role_gifts WHERE deleted_at IS NULL AND role = ANY($1::text[]) ORDER BY id', [roles])).rows : [];
    const want = new Map();
    for (const r of rules) if (!want.has(r.sku)) want.set(r.sku, r.role);
    const have = (await c.query("SELECT id, sku, kind FROM entitlements WHERE user_id = $1 AND source = 'role' AND revoked_at IS NULL ORDER BY id", [uid])).rows;
    for (const e of have) {
      if (want.has(e.sku)) continue;
      await c.query("UPDATE entitlements SET revoked_at = now(), revoked_why = 'rol bitti' WHERE id = $1", [e.id]);
      if (SLOTS.includes(e.kind) && (await c.query('UPDATE users SET equipped = equipped - $2::text WHERE id = $1 AND equipped ->> $2::text = $3', [uid, e.kind, e.sku])).rowCount) off = true;
      taken.push(e.sku);
    }
    const held = new Set(have.map((e) => e.sku));
    for (const [sku, role] of want) {
      if (held.has(sku)) continue;
      const item = rewardItem(sku);
      if (!item) continue;
      // Owned for good another way (bought, a staff gift): theirs already, never given twice.
      const own = await c.query('SELECT 1 FROM entitlements WHERE user_id = $1 AND sku = $2 AND ends_at IS NULL AND revoked_at IS NULL', [uid, sku]);
      if (own.rowCount) continue;
      // A new ref each time the role comes back (the old row stays, revoked).
      const n = Number((await c.query("SELECT count(*) AS n FROM entitlements WHERE user_id = $1 AND source = 'role' AND sku = $2", [uid, sku])).rows[0].n);
      await grantInTx(c, uid, item, { ref: `role:${sku}:${n + 1}`, source: 'role', price: 0, mode: 'reward', days: null, origin: ROLES[role] });
      given.push({ item, role, ref: `role:${sku}:${n + 1}` });
    }
    return { given, taken, off };
  });
  // In a room now: the others there see it gone at once, not after leaving and coming back.
  if (out.off) void announceLook(uid);
  for (const g of out.given) {
    await itemNotice({ target: uid, ref: g.ref, item: g.item, days: null, origin: ROLES[g.role], why: `${ROLES[g.role]} olduğun için ${g.item.name} hediye edildi!` }).catch(() => {});
  }
  return { given: out.given.map((g) => g.item.sku), taken: out.taken };
}

/** Squares the bags of those waiting in role_gift_queue (oldest first, BATCH at a time). The number done. */
export async function sweepRoleGifts() {
  const q = await db.query('SELECT user_id, queued_at::text AS at FROM role_gift_queue ORDER BY queued_at LIMIT $1', [BATCH]);
  if (!q.rowCount) return 0;
  // Just started (the shop's copy not read yet) or an item added a moment ago in another process: read it now, so a
  // rule's item is never skipped for not being known here yet.
  const skus = (await db.query('SELECT DISTINCT sku FROM role_gifts WHERE deleted_at IS NULL')).rows.map((x) => x.sku);
  if (skus.some((s) => !rewardItem(s))) await refreshShopItems();
  let done = 0;
  for (const x of q.rows) {
    try {
      await syncRoleGifts(x.user_id);
      // Queued again meanwhile (queued_at moved): stays for the next round. (Compared as text: a JS Date drops the
      // microseconds.)
      await db.query('DELETE FROM role_gift_queue WHERE user_id = $1 AND queued_at = $2::timestamptz', [x.user_id, x.at]);
      done++;
    } catch (e) {
      console.error('role gifts', e.message);
    }
  }
  return done;
}

let timer = null;
export function startRoleGifts() {
  if (timer) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    await sweepRoleGifts().catch((e) => console.error('role gift sweep', e.message));
    running = false;
  };
  const every = Number(env.ROLE_GIFT_SWEEP_MS);
  timer = setInterval(run, Number.isFinite(every) && every >= 100 ? every : 5_000);
  timer.unref();
  void run();
}
export function stopRoleGifts() {
  clearInterval(timer);
  timer = null;
}

// --- The panel -----------------------------------------------------------------------------------------------
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const audited = (c, a, action, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [a.id, action, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);
/** Everyone holding `role` goes to the queue (the sweep gives or takes back). */
const queueRole = (c, role) => c.query(`INSERT INTO role_gift_queue (user_id) SELECT user_id FROM (${HOLDERS[role]}) h ON CONFLICT (user_id) DO UPDATE SET queued_at = now()`);
const ruleView = (r, names) => ({
  id: Number(r.id),
  role: r.role,
  roleName: ROLES[r.role],
  sku: r.sku,
  name: names.get(r.sku)?.name ?? r.sku,
  kind: names.get(r.sku)?.kind ?? null,
  holders: Number(r.holders ?? 0),
  given: Number(r.given ?? 0),
  createdAt: r.created_at,
});

export const roleGiftRoutes = {
  async 'GET /api/admin/role-gifts'(req) {
    await admin(req);
    const items = rewardChoices();
    const names = new Map(items.map((x) => [x.sku, x]));
    const counts = {};
    for (const role of Object.keys(ROLES)) counts[role] = Number((await db.query(`SELECT count(*) AS n FROM (${HOLDERS[role]}) h`)).rows[0].n);
    // In the bag now: the role's holders who have it live, from the role or for good another way.
    const r = await db.query('SELECT * FROM role_gifts WHERE deleted_at IS NULL ORDER BY role, id');
    const rules = [];
    for (const x of r.rows) {
      const given = (
        await db.query(
          `SELECT count(*) AS n FROM (${HOLDERS[x.role]}) h
            WHERE EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id = h.user_id AND e.sku = $1 AND e.revoked_at IS NULL AND (e.ends_at IS NULL OR e.ends_at > now()))`,
          [x.sku],
        )
      ).rows[0].n;
      rules.push(ruleView({ ...x, holders: counts[x.role], given }, names));
    }
    return { rules, roles: Object.fromEntries(Object.entries(ROLES).map(([k, name]) => [k, { name, holders: counts[k] }])), items };
  },

  async 'POST /api/admin/role-gifts'(req) {
    const a = await admin(req);
    limit(`role-gifts:${a.id}`, 60, 'Çok fazla değişiklik, biraz bekle');
    const b = await readJson(req);
    if (!Object.hasOwn(ROLES, b.role)) throw new HttpError(400, 'Rol ajans sahibi, ajans ekibi ya da ajans asistanı olmalı');
    // For good always: a role's item lasts as long as the role.
    const { item } = pickReward(b.sku);
    const rule = await tx(async (c) => {
      const n = (await c.query('SELECT count(*)::int AS n FROM role_gifts WHERE deleted_at IS NULL')).rows[0].n;
      if (n >= RULES_MAX) throw new HttpError(400, `En fazla ${RULES_MAX} rol hediyesi olabilir`);
      const same = await c.query('SELECT 1 FROM role_gifts WHERE role = $1 AND sku = $2 AND deleted_at IS NULL', [b.role, item.sku]);
      if (same.rowCount) throw new HttpError(409, `${ROLES[b.role]} için bu eşya zaten var`);
      const r = (await c.query('INSERT INTO role_gifts (role, sku, created_by) VALUES ($1, $2, $3) RETURNING *', [b.role, item.sku, a.id])).rows[0];
      await queueRole(c, b.role);
      await audited(c, a, 'role_gift.create', { rule: Number(r.id), role: b.role, sku: item.sku }, req);
      return r;
    });
    return { rule: ruleView(rule, new Map(rewardChoices().map((x) => [x.sku, x]))) };
  },

  // Taken off: the role's holders lose it at the next sweep, unless another role of theirs gives it.
  async 'POST /api/admin/role-gifts/delete'(req) {
    const a = await admin(req);
    limit(`role-gifts:${a.id}`, 60, 'Çok fazla değişiklik, biraz bekle');
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (id === null) throw new HttpError(400, 'Geçersiz rol hediyesi');
    await tx(async (c) => {
      const r = (await c.query('UPDATE role_gifts SET deleted_at = now(), deleted_by = $2 WHERE id = $1 AND deleted_at IS NULL RETURNING *', [id, a.id])).rows[0];
      if (!r) throw new HttpError(404, 'Rol hediyesi bulunamadı');
      await queueRole(c, r.role);
      await audited(c, a, 'role_gift.delete', { rule: id, role: r.role, sku: r.sku }, req);
    });
    return { deleted: true };
  },
};
