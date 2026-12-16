// VIP düşüşü (owners, 16 Dec 2026: "Kaldırılsın"). What a VIP level gives stops when the level goes: the monthly
// evaluation drops it (vip-month.mjs judge), a refund takes points back, staff lower it, the Abonelik ends. Gizlilik
// was already put back (privacy.mjs); this does the rest:
// - Oda kilidi: an open room's password goes when its owner no longer may lock from any source (mayLockNow: a Lv.4
//   room, or the `room_password` right by VIP or Rütbe): a VIP drop, the Abonelik ending, a Rütbe ending, suspended or
//   down to a lower tier (rank-lifecycle.mjs squares those at once). The owner gets a Similar Ekibi note saying why.
// - VIP eşyaları: a worn item whose VIP level (its own minVip and at least the level Seviye ayarları open `vip_store`
//   at, levels.mjs vipItemNeed) is above the person's VIP level now comes off. It stays in Çantam (owned as before) and
//   can be worn again once the level is back. POST /api/shop/equip refuses it meanwhile (403 vip_required) and what
//   others see (economy.mjs looksOf) leaves it out, so a sweep not run yet shows nothing either. Only what their own VIP
//   opened (bought, a VIP level's reward: VIP_OWN); an item someone else gave them is worn at any level.
// The VIP level is vipLevelNow everywhere here: the purchase points' level, and VIP 1 while an Abonelik runs (the app's
// rule, app/src/store.tsx vipLevel).
// - VIP seti (vip-set.mjs, owners 16 Dec 2026): a new VIP level puts its set item on in each of its slots (frame, chat
//   bubble, entry effect) when the slot is empty or wears a lower level's set item; anything else the person chose
//   (bought, given, a Rütbe's) is left. A set item taken off for the level puts on the highest set item still allowed.
//   Only on a level change (users.vip_set_level): one taken off by hand isn't put back at the next read.
// When: right after an evaluation that lowered a level (vip-month.mjs) and every 10 minutes for every other way down
// (sweepVipLapse; POST /api/admin/vip/lapse/run runs it now); a level up at the economy read (syncVipSet, after the
// level rewards are given).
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
/**
 * The grants that come with the person's own VIP: bought by them (an old app's purchase too) or a VIP level's reward.
 * An item someone else gave (a Mağaza hediyesi: "alıcının VIP olması gerekmez", staff, an event, a task, a role, a
 * Cömertlik / Yankı reward) is worn whatever their level: the level gate is for what their own VIP opened.
 */
export const VIP_OWN = (a = 'e') => `(${a}.source IN ('buy', 'bridge', 'migrate') OR (${a}.source = 'level' AND ${a}.origin LIKE 'VIP %'))`;
const LIVE_GRANT = (a = 'e') => `${a}.revoked_at IS NULL AND ${a}.starts_at <= now() AND (${a}.ends_at IS NULL OR ${a}.ends_at > now())`;
/** The skus `uid` wears whatever the level (a live grant not of their own VIP; VIP_OWN). */
export async function givenSkus(q, uid, skus = null) {
  const r = await q.query(
    `SELECT DISTINCT e.sku FROM entitlements e WHERE e.user_id = $1 AND ${LIVE_GRANT()} AND NOT ${VIP_OWN()} AND ($2::text[] IS NULL OR e.sku = ANY($2::text[]))`,
    [uid, skus],
  );
  return new Set(r.rows.map((x) => x.sku));
}
/** A grant row (source, origin) of the person's own VIP (VIP_OWN, in JS). */
export const vipOwnGrant = (x) => ['buy', 'bridge', 'migrate'].includes(x.source) || (x.source === 'level' && typeof x.origin === 'string' && x.origin.startsWith('VIP '));
/** Whether `u` may wear `sku` by VIP level (`given`: someone else gave it, so any level). */
export const mayWearVip = (u, sku, given = false, now = Date.now()) => given || vipLevelNow(u, now) >= wearNeed(sku);

/** A password lock needs a Lv.4 room (app data/catalog LOCK_MIN_LEVEL) or the `room_password` right (VIP, Rütbe). */
export const LOCK_MIN_LEVEL = 4;
/** Whether `u` (a users row: room_xp, svip_xp) may lock a room now. */
export async function mayLockNow(u, q = db) {
  if (roomLevelOf(u.room_xp ?? 0) >= LOCK_MIN_LEVEL) return true;
  const { rankTierOf } = await import('./rank-privileges.mjs');
  return hasPerk('room_password', { svipXp: u.svip_xp, nobleTier: await rankTierOf(q, u.id) });
}

const LIVE_E = 'e.revoked_at IS NULL AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now())';
/** The VIP set items `uid` owns now, by slot: [{ sku, n }] highest level first (vip_set slot "frame-3" → n 3). */
async function setItemsOf(q, uid) {
  const r = await q.query(
    `SELECT DISTINCT v.slot, v.item_id FROM vip_set v JOIN entitlements e ON e.user_id = $1 AND e.sku = v.item_id AND ${LIVE_E} WHERE v.item_id IS NOT NULL`,
    [uid],
  );
  const out = new Map();
  for (const x of r.rows) {
    const m = /^(frame|bubble|entry)-(\d+)$/.exec(x.slot);
    if (!m) continue;
    if (!out.has(m[1])) out.set(m[1], []);
    out.get(m[1]).push({ sku: x.item_id, n: Number(m[2]) });
  }
  for (const list of out.values()) list.sort((a, b) => b.n - a.n);
  return out;
}
/** Puts `sku` on in `slot` if it still wears `was` (null: nothing). */
const putOn = async (q, uid, slot, sku, was) =>
  (await q.query("UPDATE users SET equipped = equipped || jsonb_build_object($2::text, $3::text) WHERE id = $1 AND coalesce(equipped ->> $2::text, '') = $4", [uid, slot, sku, was ?? '']))
    .rowCount > 0;

/**
 * VIP seti at a level change (`u`: the users row read now, `level` its VIP level, `freed`: slots a set item was just
 * taken off for the level). Up: each slot empty or wearing a lower set item gets the best set item allowed. Down:
 * a freed slot gets the best one still allowed. Answers the skus put on.
 */
async function wearSet(q, u, level, freed = []) {
  const was = u.vip_set_level === null || u.vip_set_level === undefined ? null : Number(u.vip_set_level);
  const up = was !== null && level > was;
  if (!up && !freed.length) {
    if (was !== level) await q.query('UPDATE users SET vip_set_level = $2 WHERE id = $1', [u.id, level]);
    return [];
  }
  const mine = await setItemsOf(q, u.id);
  const on = [];
  for (const [slot, list] of mine) {
    const best = list.find((x) => x.n <= level && wearNeed(x.sku) <= level);
    if (!best) continue;
    const cur = u.equipped?.[slot];
    const free = typeof cur !== 'string' || freed.includes(slot);
    const curN = list.find((x) => x.sku === cur)?.n;
    const lower = curN !== undefined && curN < best.n;
    if (!(free || (up && lower)) || cur === best.sku) continue;
    if (await putOn(q, u.id, slot, best.sku, freed.includes(slot) ? null : cur)) on.push(best.sku);
  }
  await q.query('UPDATE users SET vip_set_level = $2 WHERE id = $1', [u.id, level]);
  if (on.length) {
    const { announceLook } = await import('./economy.mjs');
    void announceLook(u.id).catch(() => {});
  }
  return on;
}

/** The economy read's part (after the level rewards): a VIP level above the last one puts its set items on. */
export async function syncVipSet(uid, q = db) {
  const u = (await q.query('SELECT id, svip_xp, vip_sub_until, equipped, vip_set_level FROM users WHERE id = $1 AND deleted_at IS NULL', [uid])).rows[0];
  if (!u) return [];
  const level = vipLevelNow(u);
  if (u.vip_set_level !== null && Number(u.vip_set_level) === level) return [];
  return wearSet(q, u, level);
}

const WHY = { vip: 'VIP seviyen düştüğü', rank_ended: 'Rütben sona erdiği', rank_suspended: 'Rütbe ayrıcalıkların askıya alındığı' };
/** Why the lock right went: a Rütbe suspended now, one that ended (or was taken back) in the last two days, else VIP. */
async function lockLostWhy(q, uid) {
  const { NOT_SUSPENDED } = await import('./rank-privilege-rules.mjs');
  const r = await q.query(
    `SELECT NOT ${NOT_SUSPENDED('$1')} AS suspended,
            EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id = $1 AND e.kind = 'noble'
                       AND ((e.revoked_at IS NULL AND e.ends_at <= now() AND e.ends_at > now() - interval '2 days') OR e.revoked_at > now() - interval '2 days')) AS ended`,
    [uid],
  );
  return r.rows[0].suspended ? 'rank_suspended' : r.rows[0].ended ? 'rank_ended' : 'vip';
}

/**
 * Takes off what `uid` may no longer have by VIP level: worn VIP items, their open rooms' passwords. Answers
 * { off: [slot…], unlocked: [roomId…] }. Safe to run any time: nothing changes for one whose level is enough.
 */
export async function squareVip(uid, q = db) {
  const u = (await q.query('SELECT id, svip_xp, vip_sub_until, room_xp, equipped, vip_set_level FROM users WHERE id = $1 AND deleted_at IS NULL', [uid])).rows[0];
  if (!u) return { off: [], unlocked: [], on: [] };
  const level = vipLevelNow(u);
  const off = [];
  const over = SLOTS.map((slot) => u.equipped?.[slot]).filter((sku) => typeof sku === 'string' && wearNeed(sku) > level);
  const given = over.length ? await givenSkus(q, uid, over) : new Set();
  for (const slot of SLOTS) {
    const sku = u.equipped?.[slot];
    if (typeof sku !== 'string' || wearNeed(sku) <= level || given.has(sku)) continue;
    // Only while it is still the one worn (the person may have changed it meanwhile).
    const r = await q.query('UPDATE users SET equipped = equipped - $2::text WHERE id = $1 AND equipped ->> $2::text = $3', [uid, slot, sku]);
    if (r.rowCount) off.push({ slot, sku, need: wearNeed(sku) });
  }
  // VIP seti: a set item taken off puts on the best one still allowed in its slot; the level is noted either way.
  const setSkus = off.length ? new Set((await q.query('SELECT item_id FROM vip_set WHERE item_id = ANY($1::text[])', [off.map((x) => x.sku)])).rows.map((x) => x.item_id)) : new Set();
  const on = await wearSet(q, u, level, off.filter((x) => setSkus.has(x.sku)).map((x) => x.slot));
  const unlocked = [];
  const rooms = (await q.query('SELECT id, title FROM rooms WHERE owner = $1 AND closed_at IS NULL AND password_hash IS NOT NULL', [uid])).rows;
  if (rooms.length && !(await mayLockNow(u, q))) {
    const why = await lockLostWhy(q, uid);
    for (const room of rooms) {
      const r = await q.query('UPDATE rooms SET password_hash = NULL WHERE id = $1 AND password_hash IS NOT NULL', [room.id]);
      if (!r.rowCount) continue;
      unlocked.push(room.id);
      await systemNotice({
        target: uid,
        category: 'vip',
        ref: `viplock:${room.id}:${Date.now()}`,
        title: 'Odanın şifresi kaldırıldı',
        body: `${WHY[why]} için odanın şifresi kaldırıldı.${room.title ? ` (${String(room.title).slice(0, 40)})` : ''} VIP ya da Rütbe ile ya da odan Lv.${LOCK_MIN_LEVEL} olunca yeniden şifre koyabilirsin.`,
        data: { room: room.id, reason: why },
        link: '/vip',
      });
    }
  }
  if (off.length || unlocked.length) {
    await q.query("INSERT INTO audit_events (actor, action, target, detail) VALUES (NULL, 'vip_lapse.square', $1, $2)", [
      uid,
      JSON.stringify({ level, off, unlocked, on }),
    ]);
  }
  if (off.length && !on.length) {
    // Taken off in the middle of a room (wearSet announces when it put something on): the others there see it now (economy.mjs imports this file).
    const { announceLook } = await import('./economy.mjs');
    void announceLook(uid).catch(() => {});
  }
  return { off: off.map((x) => x.slot), unlocked, on };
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
