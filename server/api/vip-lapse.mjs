// VIP düşüşü (owners, 16 Dec 2026: "Kaldırılsın"). What a VIP level gives stops when the level goes: the monthly
// evaluation drops it (vip-month.mjs judge), a refund takes points back, staff lower it, the Abonelik ends. Gizlilik
// was already put back (privacy.mjs); this does the rest:
// - Oda kilidi: an open room's password goes when its owner no longer may lock (mayLockNow: a Lv.4 room, or the
//   `room_password` right by VIP or Rütbe). The owner gets a Similar Ekibi note.
// - VIP eşyaları: a worn item whose VIP level (its own minVip and at least the level Seviye ayarları open `vip_store`
//   at, levels.mjs vipItemNeed) is above the person's VIP level now comes off. It stays in Çantam (owned as before) and
//   can be worn again once the level is back. POST /api/shop/equip refuses it meanwhile (403 vip_required) and what
//   others see (economy.mjs looksOf) leaves it out, so a sweep not run yet shows nothing either.
// The VIP level is vipLevelNow everywhere here: the purchase points' level, and VIP 1 while an Abonelik runs (the app's
// rule, app/src/store.tsx vipLevel).
// When: right after an evaluation that lowered a level (vip-month.mjs) and every 10 minutes for every other way down
// (sweepVipLapse; POST /api/admin/vip/lapse/run runs it now).
import { HttpError, auth, db, env, subActive } from './core.mjs';
import { SHOP, SLOTS } from './catalog.mjs';
import { hasPerk, pointsAt, roomLevelOf, svipLevel, vipItemNeed } from './levels.mjs';
import { allShopItems, shopItem } from './shop-items.mjs';
import { systemNotice } from './system-notices.mjs';

/** The person's VIP level now (`u`: a users row with svip_xp and vip_sub_until): the Abonelik counts as VIP 1. */
export const vipLevelNow = (u, now = Date.now()) => Math.max(svipLevel(u?.svip_xp ?? 0), subActive(u, now) ? 1 : 0);
/** The VIP level wearing `sku` needs (0: none). */
export function wearNeed(sku) {
  const item = shopItem(sku) ?? (typeof sku === 'string' ? SHOP.get(sku) : undefined);
  return item ? vipItemNeed('vip_store', item.minVip) : 0;
}
/** Whether `u` may wear `sku` by VIP level. */
export const mayWearVip = (u, sku, now = Date.now()) => vipLevelNow(u, now) >= wearNeed(sku);

/** A password lock needs a Lv.4 room (app data/catalog LOCK_MIN_LEVEL) or the `room_password` right (VIP, Rütbe). */
export const LOCK_MIN_LEVEL = 4;
/** Whether `u` (a users row: room_xp, svip_xp) may lock a room now. */
export async function mayLockNow(u, q = db) {
  if (roomLevelOf(u.room_xp ?? 0) >= LOCK_MIN_LEVEL) return true;
  const { rankTierOf } = await import('./rank-privileges.mjs');
  return hasPerk('room_password', { svipXp: u.svip_xp, nobleTier: await rankTierOf(q, u.id) });
}

/**
 * Takes off what `uid` may no longer have by VIP level: worn VIP items, their open rooms' passwords. Answers
 * { off: [slot…], unlocked: [roomId…] }. Safe to run any time: nothing changes for one whose level is enough.
 */
export async function squareVip(uid, q = db) {
  const u = (await q.query('SELECT id, svip_xp, vip_sub_until, room_xp, equipped FROM users WHERE id = $1 AND deleted_at IS NULL', [uid])).rows[0];
  if (!u) return { off: [], unlocked: [] };
  const level = vipLevelNow(u);
  const off = [];
  for (const slot of SLOTS) {
    const sku = u.equipped?.[slot];
    if (typeof sku !== 'string' || wearNeed(sku) <= level) continue;
    // Only while it is still the one worn (the person may have changed it meanwhile).
    const r = await q.query('UPDATE users SET equipped = equipped - $2::text WHERE id = $1 AND equipped ->> $2::text = $3', [uid, slot, sku]);
    if (r.rowCount) off.push({ slot, sku, need: wearNeed(sku) });
  }
  const unlocked = [];
  const rooms = (await q.query('SELECT id, title FROM rooms WHERE owner = $1 AND closed_at IS NULL AND password_hash IS NOT NULL', [uid])).rows;
  if (rooms.length && !(await mayLockNow(u, q))) {
    for (const room of rooms) {
      const r = await q.query('UPDATE rooms SET password_hash = NULL WHERE id = $1 AND password_hash IS NOT NULL', [room.id]);
      if (!r.rowCount) continue;
      unlocked.push(room.id);
      await systemNotice({
        target: uid,
        category: 'vip',
        ref: `viplock:${room.id}:${Date.now()}`,
        title: 'Odanın şifresi kaldırıldı',
        body: `VIP seviyen düştüğü için odanın şifresi kaldırıldı.${room.title ? ` (${String(room.title).slice(0, 40)})` : ''} VIP seviyen yükselince ya da odan Lv.${LOCK_MIN_LEVEL} olunca yeniden şifre koyabilirsin.`,
        data: { room: room.id, reason: 'vip_lapse' },
        link: '/vip',
      });
    }
  }
  if (off.length || unlocked.length) {
    await q.query("INSERT INTO audit_events (actor, action, target, detail) VALUES (NULL, 'vip_lapse.square', $1, $2)", [
      uid,
      JSON.stringify({ level, off, unlocked }),
    ]);
  }
  if (off.length) {
    // Taken off in the middle of a room: the others there see it now (economy.mjs imports this file).
    const { announceLook } = await import('./economy.mjs');
    void announceLook(uid).catch(() => {});
  }
  return { off: off.map((x) => x.slot), unlocked };
}

/** The items worn in a slot that need a VIP level, with the purchase points that level starts at. */
function gatedItems() {
  const out = new Map();
  for (const x of [...allShopItems(), ...SHOP.values()]) {
    if (out.has(x.sku) || !SLOTS.includes(x.kind)) continue;
    const need = wearNeed(x.sku);
    if (need > 0) out.set(x.sku, pointsAt('vip', need));
  }
  return out;
}

const BATCH = 500;
/**
 * Every account that may wear or lock past its VIP level: squared (the job). Who wears a gated item with fewer
 * points than it needs (a running Abonelik is looked at per person), and every open locked room's owner.
 */
export async function sweepVipLapse(q = db) {
  const gated = gatedItems();
  const out = { checked: 0, off: 0, unlocked: 0 };
  const ids = new Set();
  if (gated.size) {
    const r = await q.query(
      `SELECT u.id FROM users u
        WHERE u.deleted_at IS NULL AND u.equipped <> '{}'::jsonb
          AND EXISTS (SELECT 1 FROM jsonb_each_text(u.equipped) e(k, v) JOIN unnest($1::text[], $2::numeric[]) g(sku, pts) ON g.sku = e.v WHERE u.svip_xp < g.pts)
        LIMIT ${BATCH * 10}`,
      [[...gated.keys()], [...gated.values()]],
    );
    for (const x of r.rows) ids.add(x.id);
  }
  const locked = await q.query('SELECT DISTINCT owner FROM rooms WHERE closed_at IS NULL AND password_hash IS NOT NULL LIMIT 5000');
  for (const x of locked.rows) ids.add(x.owner);
  for (const id of ids) {
    const d = await squareVip(id, q).catch((e) => (console.error('vip lapse', id, String(e?.message ?? e).slice(0, 200)), null));
    if (!d) continue;
    out.checked++;
    out.off += d.off.length;
    out.unlocked += d.unlocked.length;
  }
  return out;
}

let timer = null;
export function startVipLapse() {
  if (timer || env.VIP_LAPSE_JOBS === '0') return;
  timer = setInterval(() => void sweepVipLapse().catch((e) => console.error('vip lapse sweep', String(e?.message ?? e).slice(0, 200))), 10 * 60_000);
  timer.unref();
}
export function stopVipLapse() {
  clearInterval(timer);
  timer = null;
}

export const vipLapseRoutes = {
  /** Staff: squares every account now (the job does it every 10 minutes). */
  async 'POST /api/admin/vip/lapse/run'(req) {
    const u = await auth(req);
    if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const out = await sweepVipLapse();
    await db.query("INSERT INTO audit_events (actor, action, target, detail) VALUES ($1, 'vip_lapse.run', NULL, $2)", [u.id, JSON.stringify(out)]);
    return { ok: true, ...out };
  },
};
