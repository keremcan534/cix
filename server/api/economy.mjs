// Ekonomi: the server owns what people buy in Mağaza (frames, entries, rides, bubbles, special IDs, sticker packs,
// mic effects) and noble rank. One entitlements row per grant (migrations/020_economy.sql); a row is live while it
// is not revoked, has started and has not ended, checked against now() on every read, with no job. What someone
// owns is their Çantam (docs/CANTA.md): bought in Çarşı, given by the staff, or a reward (grantReward: an event they
// attended, a task, a level or VIP reached; 085 `source` and `origin`), each item with where it came from.
//
//   GET  /api/economy                                   → economy (below)
//   POST /api/shop/buy     { sku, price, days?, ref }   → { user, replay, economy }   (days: a Rütbe tier's, as shown)
//   POST /api/shop/equip   { slot, sku | null }         → { economy }
//   GET  /api/looks?ids=a,b                             → { looks: { [id]: look + { name, avatarUrl } } }   (what others
//                                                         see; at most 50; no name or photo of someone who blocked me)
//   POST /api/wallet/spend { amount, reason, ref }      → { user, replay }   (old apps: their item spends become buys)
//   GET  /api/admin/economy/user?id=                    (admin) → { user, items, rewardCoins, rewards, reviews }
//   POST /api/admin/economy/grant  { userId, sku, days?, reason, ref }   (admin) → { replay, item }
//   POST /api/admin/economy/revoke { id, reason }                        (admin) → { item }
//   GET  /api/admin/economy/reviews                     (admin) → { rows }   (refund reviews of the last 90 days)
//
// A buy is one transaction: the row, the charge and the equip land together or not at all, so a refusal never
// charges and a charge always leaves the item on the server. Reward coins ('odul') pay for the shop first; special
// IDs take only bought coins. Timed items stack: a re-buy starts where the last term ends, never more than 365 days
// ahead. A higher noble tier runs at the same time as a lower one; a lower one can't be bought over a higher one.
// Feature 'shop' (features.mjs ROUTES) stops buys and the old-app spend; reads, equip and looks stay open.
//
// Rütbe tiers sell at the name, price and days Seviye ayarları give them (levels.mjs nobleItem); frames and entry
// effects at what Yönetim › Mağaza gives them (shop-items.mjs: the app's own as changed there, and the admins' own). A
// phone that reads those sends the price and days it showed (POST /api/shop/buy `price`, `days`; 0 for good): a
// moved one is a 409 price_changed and nothing moves. One that shows the compiled rows (the old-app spend, a buy
// without `days`) gets update_required once the item differs from its compiled row, so nobody pays for other days or
// another price than shown.
import { itemNotice, systemNotice } from './system-notices.mjs';
import { HttpError, REF, UUID, anyId, auth, blockedBetween, claimRef, clientIp, db, env, idsValue, int, limit, once, readJson, subActive, text, tx, userId } from './core.mjs';
import { FREE_MICFX, MAX_AHEAD_DAYS, PAID_ONLY, SHOP, SHOP_PAUSED, SLOTS, labelOf } from './catalog.mjs';
import { hasPerk, nobleItem, vipItemNeed, vipLevelOf } from './levels.mjs';
import { GIFT_KINDS, allShopItems, holdShopItem, ownShopSkus, shopItem } from './shop-items.mjs';
import { dmRefusal } from './privacy.mjs';
import { assertMay } from './sanctions.mjs';
import { CONTACT_MESSAGE, checkText } from './contact-filter.mjs';
import { lineMessage } from './live-line.mjs';
import { claimLevelRewards } from './level-rewards.mjs';
import { birthdaysOf } from './birthday.mjs';
import { allPacks, holdPack, packByName, packItem, packSkus } from './emoji.mjs';
import { live } from './live-settings.mjs';
// live.mjs imports rooms.mjs, which imports this file; the functions are only used inside handlers.
import { roomPacket, roomService, voiceRoomsOf } from './live.mjs';
import { creditCoins, paidCoins, spendCoins } from './wallet.mjs';
import { marksView } from './profile-marks.mjs';
import { marksAllow, marksRuleOf } from './profile-mark-rules.mjs';
import { NOT_SUSPENDED } from './rank-privilege-rules.mjs';
import { wealthPoints } from './wealth-points.mjs';
import { plansNow } from './shop-plan-rules.mjs';
import { seasonalOff } from './calendar.mjs';
import { shownGender } from './woman-rule.mjs';
import { mayWearVip, syncVipSet, wearNeed } from './vip-lapse.mjs';
import { notCrew } from './crew-rule.mjs';

const DAY = 86_400_000;
const SPEND_MAX = 10_000_000;
const fmt = (n) => n.toLocaleString('tr-TR');
const err = (status, message, code, extra = {}) => Object.assign(new HttpError(status, message), { extra: { code, ...extra } });
const daysLeft = (until, now) => Math.max(1, Math.ceil((until - now) / DAY));

/** A row that counts now (alias e). */
export const LIVE = 'e.revoked_at IS NULL AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now())';

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const audit = (c, actor, action, target, detail, ip) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5)', [actor, action, target, JSON.stringify(detail), ip]);

// --- What a person has -----------------------------------------------------------------------------------------
/**
 * The person's unrevoked rows that have not ended, by sku, and what is live now: each live sku with the end of its
 * chain (rows back to back from the live one; a revoked middle term leaves a gap, and the chain stops there), and
 * the highest live noble tier. `now` is the database's.
 */
export async function statusOf(q, uid) {
  const r = await q.query(
    `SELECT n.now, e.sku, e.kind, e.tier, e.starts_at, e.ends_at, e.source, e.origin, e.giver FROM (SELECT now() AS now) n
       LEFT JOIN entitlements e ON e.user_id = $1 AND e.revoked_at IS NULL AND (e.ends_at IS NULL OR e.ends_at > n.now)
      ORDER BY e.starts_at, e.id`,
    [uid],
  );
  const now = r.rows[0].now.getTime();
  const bySku = new Map();
  for (const x of r.rows) if (x.sku) bySku.set(x.sku, [...(bySku.get(x.sku) ?? []), x]);
  const items = new Map();
  for (const [sku, rows] of bySku) {
    const at = rows.findIndex((x) => x.starts_at.getTime() <= now);
    if (at < 0) continue;
    let until = rows[at].ends_at?.getTime() ?? null;
    // Where it came from (Çantam): the last grant that makes up the term now.
    let last = rows[at];
    for (const x of rows.slice(at + 1)) {
      if (until === null || x.starts_at.getTime() > until) break;
      until = x.ends_at === null ? null : Math.max(until, x.ends_at.getTime());
      last = x;
    }
    items.set(sku, { sku, kind: rows[at].kind, tier: rows[at].tier, until, source: last.source, origin: last.origin ?? null, giver: last.giver ?? null });
  }
  const top = [...items.values()].filter((x) => x.kind === 'noble').sort((a, b) => b.tier - a.tier)[0];
  return { now, bySku, items, noble: top ? { tier: top.tier, until: top.until } : null };
}

/**
 * When a grant of `item` (for `days`) starts, or a 409: a permanent item already owned, a lower noble tier over a
 * higher live one (mode 'buy' only), an end further than 365 days ahead (not for 'migrate', which keeps every
 * term a person paid for). A timed item starts where its latest term ends, or now.
 */
function startOf(item, st, mode, days = item.days) {
  const rows = st.bySku.get(item.sku) ?? [];
  if (days === null) {
    if (rows.some((x) => x.ends_at === null)) throw err(409, 'Zaten sahipsin', 'owned');
    return st.now;
  }
  if (item.kind === 'noble' && mode === 'buy' && st.noble && st.noble.tier > item.tier) {
    throw err(409, `Daha yüksek bir rütben zaten var (${daysLeft(st.noble.until, st.now)} gün kaldı)`, 'higher_rank');
  }
  const start = Math.max(st.now, ...rows.map((x) => x.ends_at?.getTime() ?? 0));
  if (mode !== 'migrate' && start + days * DAY > st.now + MAX_AHEAD_DAYS * DAY) throw err(409, `En fazla ${MAX_AHEAD_DAYS} gün ileriye alınabilir`, 'too_far');
  return start;
}

/**
 * Writes one entitlement in the caller's transaction and returns its id. The only writer besides the revokes.
 * Locks the person first, so two grants never read the same chain end. The start is worked out again in SQL from
 * the stored ends (no rounding to milliseconds). A special ID someone else got first is 'taken': the partial
 * unique index makes the second insert wait, and DO NOTHING then skips it.
 */
export async function grantInTx(c, uid, item, { ref, source, price, mode = 'buy', actor = null, days = item.days, origin = null, giver = null, note = null }) {
  await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [uid]);
  startOf(item, await statusOf(c, uid), mode, days);
  const taken = () => err(409, 'Bu numara başka birinde', 'taken');
  if (item.kind === 'specialId') {
    const other = await c.query("SELECT 1 FROM entitlements WHERE sku = $1 AND kind = 'specialId' AND revoked_at IS NULL AND user_id <> $2", [item.sku, uid]);
    if (other.rowCount) throw taken();
  }
  const r = await c.query(
    `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, actor, origin, giver, note)
     SELECT $1, $2, $3, $4, $5, s, CASE WHEN $6::int IS NULL THEN NULL ELSE s + make_interval(days => $6::int) END, $7, $8, $9, $10, $11, $12
       FROM (SELECT CASE WHEN $6::int IS NULL THEN now()
                    ELSE greatest(now(), (SELECT max(ends_at) FROM entitlements WHERE user_id = $1 AND sku = $2 AND revoked_at IS NULL)) END AS s) x
     ON CONFLICT DO NOTHING RETURNING id`,
    [uid, item.sku, item.kind, item.tier, price, days, source, ref, actor, origin, giver, note],
  );
  if (!r.rowCount) throw item.kind === 'specialId' ? taken() : err(409, 'Zaten sahipsin', 'owned');
  return Number(r.rows[0].id);
}

/** Where a reward comes from (entitlements.source; Çarşı's are buy, bridge, migrate, the staff's admin). */
export const REWARD_SOURCES = Object.freeze(['event', 'task', 'level']);
/** What a reward can give: what the shop has, as it is now (the admins' own, one off the shelf too), and sticker packs. */
const REWARD_KINDS = new Set(['frame', 'entry', 'ride', 'bubble', 'wave', 'micfx', 'sticker']);
/** The item a reward of `sku` gives, or null: never a special ID, a noble rank or a room's background. */
export function rewardItem(sku) {
  if (typeof sku !== 'string') return null;
  const pack = packItem(sku, { any: true });
  const item = pack !== undefined ? pack : (shopItem(sku) ?? SHOP.get(sku));
  return item && REWARD_KINDS.has(item.kind) ? item : null;
}

/**
 * A reward into someone's Çantam (docs/CANTA.md): `sku` for `days` (left out: the shop's term; an item sold for good
 * stays for good), at no cost, in the caller's transaction, after the term they already have. Once per `ref`
 * (server-made, with a ':'): a replay adds nothing. Nothing either when they have it for good already or the term
 * would reach past MAX_AHEAD_DAYS. `origin`: a few words for the bag (the event's title, "VIP 5"). True when given.
 */
export async function grantReward(c, uid, sku, { days, source, ref, origin = null }) {
  if (!REWARD_SOURCES.includes(source)) throw new Error(`grantReward: unknown source ${source}`);
  const item = rewardItem(sku);
  if (!item) return false;
  if ((await c.query('SELECT 1 FROM entitlements WHERE user_id = $1 AND ref = $2', [uid, ref])).rowCount) return false;
  // A term the panel gave wins, an item sold for good too (owners, 4 Dec 2026); none: the shop's term. A sticker pack
  // is for good.
  const term = item.kind === 'sticker' ? null : (days ?? item.days);
  try {
    await grantInTx(c, uid, item, { ref, source, price: 0, mode: 'reward', days: term, origin: origin ? String(origin).trim().slice(0, 60) || null : null });
    return true;
  } catch (e) {
    if (['owned', 'too_far'].includes(e?.extra?.code)) return false;
    throw e;
  }
}

/**
 * What the panel may give as a reward (Seviye ödülleri, an event's reward), and how it names each kind. No rides
 * (owners, 23 Dec 2026: an entry effect is the one name): the app's three stay in SHOP, off the shelf, for older apps.
 */
const PICKABLE = ['frame', 'entry', 'bubble', 'wave', 'sticker'];
export const REWARD_KIND_NAME = Object.freeze({ frame: 'Çerçeve', entry: 'Giriş efekti', ride: 'Giriş efekti', bubble: 'Sohbet balonu', wave: 'Ses dalgası', micfx: 'Mikrofon efekti', sticker: 'Çıkartma paketi' });
/**
 * The panel's choices for a reward: the shop's frames, entry effects, bubbles and waves and the emoji packs (not a room's
 * own), as they are now, on sale or not.
 */
export function rewardChoices() {
  const out = new Map();
  for (const x of allShopItems()) out.set(x.sku, x);
  for (const x of SHOP.values()) if (!out.has(x.sku)) out.set(x.sku, x);
  for (const p of allPacks()) if (!p.roomOnly || p.stage) out.set(`pack-${p.id}`, { sku: `pack-${p.id}` });
  return [...out.values()]
    .map((x) => rewardItem(x.sku))
    .filter((x) => x && PICKABLE.includes(x.kind))
    .map((x) => ({ sku: x.sku, kind: x.kind, kindName: REWARD_KIND_NAME[x.kind], name: x.name, days: x.days ?? null }));
}
/** Kademe eşyaları (rank-privileges.mjs): the shop's frames, mic effects and entry effects a Rütbe tier may wear. */
const RANK_ITEM_KINDS = ['frame', 'micfx', 'entry'];
export function rankItemChoices() {
  const out = new Map();
  for (const x of allShopItems()) out.set(x.sku, x);
  for (const x of SHOP.values()) if (!out.has(x.sku)) out.set(x.sku, x);
  return [...out.values()]
    .map((x) => rewardItem(x.sku))
    .filter((x) => x && (RANK_ITEM_KINDS.includes(x.kind) || x.kind === 'wave'))
    // A voice wave is a tier's mic effect too (rank-waves.mjs: the tiers' own moving ones), listed with them.
    .map((x) => ({ sku: x.sku, kind: x.kind === 'wave' ? 'micfx' : x.kind, kindName: REWARD_KIND_NAME[x.kind], name: x.name }));
}
/** Whether `sku` is a shop item of `kind` now (a removed one isn't worn); a voice wave counts as a mic effect. */
export const rankItemOk = (sku, kind) => {
  const k = rewardItem(sku)?.kind;
  return k === kind || (kind === 'micfx' && k === 'wave');
};
/** The slot a tier's item of `kind` is worn in: a voice wave linked as a mic effect goes in the wave slot. */
export const rankItemSlot = (sku, kind) => (kind === 'micfx' && rewardItem(sku)?.kind === 'wave' ? 'wave' : kind);
/** The panel's reward of `sku` for `days` (empty: the shop's term): the item and the days to keep, or a 400 saying what to fix. */
export function pickReward(sku, days) {
  const item = rewardItem(sku);
  if (!item || !PICKABLE.includes(item.kind)) throw new HttpError(400, 'Ödül bir çerçeve, giriş efekti, sohbet balonu, ses dalgası ya da emoji paketi olmalı');
  if (days === undefined || days === null || days === 0 || days === '') return { item, days: null };
  // Days on an item sold for good: a reward for that long (owners, 4 Dec 2026). A sticker pack is always for good.
  if (item.kind === 'sticker') throw new HttpError(400, `${item.name} emoji paketi süresiz verilir; gün boş bırakın`);
  const n = int(days, 1, MAX_AHEAD_DAYS);
  if (n === null) throw new HttpError(400, `Gün 1–${MAX_AHEAD_DAYS} arasında olmalı (boş: mağazadaki süresi)`);
  return { item, days: n };
}

/**
 * The compiled catalog row an app that doesn't read the settings shows for `item`: a Rütbe tier's, one of the app's own
 * frames' or entry effects'. Null for what only the server sells as it is now (an admin's item, a sticker pack, …).
 */
const compiledOf = (item) => (item.kind === 'noble' || shopItem(item.sku)?.builtin ? (SHOP.get(item.sku) ?? null) : null);
/** Whether a Rütbe tier is sold for another price or other days than the compiled row says. */
const movedFrom = (item, base) => !!base && (item.price !== base.price || item.days !== base.days);

/**
 * A shop buy in once()'s transaction: `shown` is the price the app showed (the server's price is charged), `days`
 * the Rütbe days it showed (a phone that reads Seviye ayarları), `compiled` the compiled row an older app showed
 * instead. The person's row is locked first, so their buys run one after the other; claimRef comes before every
 * check, so a retry of a buy that went through answers "replay", not "Zaten sahipsin" (nor a moved price).
 */
async function buyInTx(c, uid, item, ref, shown, source, { days, compiled } = {}) {
  const me = (await c.query('SELECT coins, svip_xp FROM users WHERE id = $1 FOR UPDATE', [uid])).rows[0];
  await claimRef(c, uid, 'coin', ref);
  // A free item (price 0) writes no ledger row, so claimRef can't see its buy: an item of this ref is how a retry of
  // one that went through is known, answered as its replay ahead of "Zaten sahipsin" and the moved-price checks.
  if ((await c.query('SELECT 1 FROM entitlements WHERE user_id = $1 AND ref = $2', [uid, ref])).rowCount) throw Object.assign(new Error('replay'), { code: '23505' });
  // An admin's item or pack the panel deleted (in another process too, whose list here lags) isn't sold, and its row
  // is held till this commits, so a delete under way waits for this buy and refunds it (holdShopItem, holdPack).
  if (!(await (item.kind === 'sticker' ? holdPack(c, item.sku) : holdShopItem(c, item.sku)))) throw err(409, 'Bu ürün artık satışta değil', 'gone');
  if (movedFrom(item, compiled)) throw updateRequired();
  if (!(Number.isSafeInteger(shown) && shown >= item.price)) throw err(409, `Fiyat değişti: şimdi ${fmt(item.price)} jeton`, 'price_changed', { price: item.price, days: item.days ?? 0 });
  if (days !== undefined && days !== (item.days ?? 0)) {
    throw err(409, item.days ? `Süre değişti: şimdi ${item.days} gün` : 'Süre değişti: artık süresiz', 'price_changed', { price: item.price, days: item.days ?? 0 });
  }
  const st = await statusOf(c, uid);
  // Its own VIP level, and at least the one Seviye ayarları open `vip_store` at.
  const needVip = vipItemNeed('vip_store', item.minVip);
  if (needVip && vipLevelOf(me.svip_xp, st.noble?.tier) < needVip) throw err(403, `Bu ürün VIP ${needVip} ve üzeri için`, 'vip_required');
  startOf(item, st, 'buy');
  // A Rütbe whose rights staff suspended gives nothing until they lift it: not sold meanwhile (rank-privileges.mjs).
  if (item.kind === 'noble' && (await c.query(`SELECT NOT ${NOT_SUSPENDED('$1')} AS held`, [uid])).rows[0].held) {
    throw err(409, 'Rütbe ayrıcalıkların şu an askıda; destek ekibine yazabilirsin', 'rank_suspended');
  }
  if (Number(me.coins) < item.price) throw err(409, 'Yetersiz jeton', 'insufficient');
  const use = PAID_ONLY.includes(item.kind) ? 'paid' : 'items';
  if (use === 'paid' && (await paidCoins(c, uid)) < item.price) throw err(409, 'Özel numara sadece satın alınan jetonla alınır', 'reward_coins_only');
  await grantInTx(c, uid, item, { ref, source, price: item.price });
  // A free item (price 0, the panel's choice) takes nothing: no ledger row of 0.
  if (item.price > 0) await spendCoins(c, uid, item.price, labelOf(item), ref, null, { use, detail: { sku: item.sku, kind: item.kind, days: item.days } });
  // Worn at once, as the app always did.
  if (SLOTS.includes(item.kind)) await c.query('UPDATE users SET equipped = equipped || jsonb_build_object($2::text, $3::text) WHERE id = $1', [uid, item.kind, item.sku]);
}

// --- Mağaza hediyesi --------------------------------------------------------------------------------------------
/**
 * The item row of a shop gift: the server's ref `gift:<payer>:<payer's ref>`, so no phone's own ref (no ':') can take
 * it first in the recipient's rows. `spendRefOf` reads the payer's ledger ref back from it (a refund pays them).
 */
export const giftRefOf = (giver, ref) => `gift:${giver}:${ref}`;
export const spendRefOf = (e) => (e.source === 'gift' && typeof e.ref === 'string' ? e.ref.split(':').slice(2).join(':') : e.ref);
/** A gift's note: up to 60 characters, one line, nothing but spaces is none. */
export const GIFT_NOTE_MAX = 60;
const noteOf = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw new HttpError(400, 'Not yazı olmalı');
  const t = v.replace(/\s+/g, ' ').trim();
  if (t.length > GIFT_NOTE_MAX) throw new HttpError(400, `Not en fazla ${GIFT_NOTE_MAX} karakter olabilir`);
  return t || null;
};
/** Whether `item` (as sold now) may be bought for someone else: its kind, and the panel's Hediye edilebilir. */
export const giftable = (item) => GIFT_KINDS.includes(item.kind) && (shopItem(item.sku)?.giftable ?? true) !== false;
/** "30 günlük Parıltı" / "kalıcı Parıltı". */
const giftWhat = (item, days) => (days ? `${days} günlük ${item.name}` : `kalıcı ${item.name}`);

/**
 * A shop gift in once()'s transaction (the payer's ref claimed there): `item` (with the days and price of the
 * duration the phone showed) for `to`. The two accounts are locked in id order first, as a gift locks them, so two
 * people giving to each other never wait on one another. The payer pays as for their own buy (reward coins first,
 * Cömertlik counts it as any shop spend); the item goes into the recipient's Çantam after the term they already have.
 * The recipient earns nothing: no diamonds, no Yankı, no agency or host income (owners, 15 Dec 2026). The VIP level
 * an item opens at (its mağaza kilidi) is the payer's to have, never the recipient's. A chat line for both of them
 * (a card in new apps; its words in older ones), unless the recipient doesn't take messages from the payer.
 */
async function giftInTx(c, uid, to, item, ref, shown, days, note) {
  await c.query('SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[uid, to]]);
  const me = (await c.query('SELECT coins, svip_xp FROM users WHERE id = $1', [uid])).rows[0];
  await claimRef(c, uid, 'coin', ref);
  const giftRef = giftRefOf(uid, ref);
  if ((await c.query('SELECT 1 FROM entitlements WHERE user_id = $1 AND ref = $2', [to, giftRef])).rowCount) throw Object.assign(new Error('replay'), { code: '23505' });
  // Checks that can change come after the ref claim, so a retry of a gift that went through gets its replay.
  const peer = (await c.query('SELECT name, deleted_at FROM users WHERE id = $1', [to])).rows[0];
  if (!peer || peer.deleted_at) throw err(404, 'Bu hesap artık yok', 'gone_user');
  if (await blockedBetween(uid, to, c)) throw err(403, 'Bu kişiye hediye gönderemezsin', 'blocked');
  if (!giftable(item)) throw err(409, `${item.name} hediye edilemez; kendin için alabilirsin`, 'not_giftable');
  if (!(await holdShopItem(c, item.sku))) throw err(409, 'Bu ürün artık satışta değil', 'gone');
  if (!(Number.isSafeInteger(shown) && shown >= item.price)) throw err(409, `Fiyat değişti: şimdi ${fmt(item.price)} jeton`, 'price_changed', { price: item.price, days: item.days ?? 0 });
  if (days !== (item.days ?? 0)) throw err(409, item.days ? `Süre değişti: şimdi ${item.days} gün` : 'Süre değişti: artık süresiz', 'price_changed', { price: item.price, days: item.days ?? 0 });
  // A free item is no gift: nothing paid, only a line in someone's chat.
  if (!(item.price > 0)) throw err(409, 'Ücretsiz eşya hediye edilmez; kendisi alabilir', 'free_item');
  // Mağaza kilidi: an item VIP level N opens in the shop is given by someone at VIP N; the recipient needs none.
  const myNoble = (await statusOf(c, uid)).noble;
  const needVip = vipItemNeed('vip_store', item.minVip);
  if (needVip && vipLevelOf(me.svip_xp, myNoble?.tier) < needVip) throw err(403, `Bu ürünü VIP ${needVip} ve üzeri hediye edebilir`, 'vip_required');
  if (Number(me.coins) < item.price) throw err(409, 'Yetersiz jeton', 'insufficient');
  // The recipient's term after the one they have (365 days ahead at most: 'too_far'); never a for-good one twice.
  try {
    await grantInTx(c, to, item, { ref: giftRef, source: 'gift', price: item.price, giver: uid, note });
  } catch (e) {
    if (e?.extra?.code === 'owned') throw err(409, `${peer.name} bu eşyaya zaten kalıcı olarak sahip`, 'owned');
    if (e?.extra?.code === 'too_far') throw err(409, `${peer.name} bu eşyayı zaten uzun süreliğine almış; en fazla ${MAX_AHEAD_DAYS} gün ileriye eklenebilir`, 'too_far');
    throw e;
  }
  // The payer's spend: no counterparty, so nothing reads it as a gift that earns (diamonds, Yankı, rankings).
  await spendCoins(c, uid, item.price, `Mağaza hediyesi: ${item.name}${item.days ? ` (${item.days} gün)` : ''}`, ref, null, {
    use: 'items',
    detail: { sku: item.sku, kind: item.kind, days: item.days, giftTo: to },
  });
  return { to, name: peer.name, what: giftWhat(item, item.days), line: await giftLine(c, uid, to, item, `shopgift:${ref}`, note) };
}

/** The gift's card in the chat between the two, unless the recipient takes no messages from the giver. True when written. */
async function giftLine(c, from, to, item, ref, note = null) {
  if (await dmRefusal(c, from, to)) return false;
  const card = { kind: 'shopGift', sku: item.sku, itemKind: item.kind, name: item.name, days: item.days ?? null, ...(note ? { note } : {}) };
  const r = await c.query(
    `INSERT INTO messages (sender, recipient, body, ref, source, card) VALUES ($1, $2, $3, $4, 'manual', $5) ON CONFLICT (sender, ref) DO NOTHING RETURNING id`,
    [from, to, `🎁 Sana ${giftWhat(item, item.days)} hediye etti${note ? `\n“${note}”` : ''}`, ref, JSON.stringify(card)],
  );
  return r.rowCount > 0;
}

/** Tells the recipient of a gift that went through (`done`: giftInTx's or passItOn's answer): a notice with a push, and the chat's line. */
export function tellGift(from, done, item, ref, note = null) {
  const sender = from.name ?? 'Biri';
  void systemNotice({
    target: done.to,
    category: 'bag_gift',
    ref: `shopgift:${from.id}:${ref}`,
    push: true,
    title: `🎁 ${sender} sana hediye gönderdi`,
    body: [`${sender} sana ${done.what} hediye etti 🎁`, ...(note ? [`“${note}”`] : []), 'Hediyen Çantam bölümünde; dilediğinde kullanmaya başlayabilirsin.'].join('\n'),
    data: { sku: item.sku, name: item.name, kind: item.kind, kindName: REWARD_KIND_NAME[item.kind] ?? item.kind, days: item.days ?? null, from: from.id, status: 'done' },
    link: '/canta',
  });
  if (!done.line) return;
  try {
    lineMessage([done.to], { from: from.id });
  } catch (e) {
    console.error('shop gift line', String(e?.message ?? e).slice(0, 200));
  }
}

/**
 * An item `from` has just won (wind.mjs: their entitlement `id`, a timed one nothing was added after) goes to `to`
 * instead: taken back from the one and given to the other as a Mağaza hediyesi for the same days, with its card in
 * their chat. No coins: the recipient earns nothing from it, as from any shop gift. In the caller's transaction, which
 * locked both accounts in id order. 409 `used` when more of it was added since (the terms run one after the other).
 */
export async function passItOn(c, { from, to, id, item, days, ref }) {
  const peer = (await c.query('SELECT name, deleted_at FROM users WHERE id = $1', [to])).rows[0];
  if (!peer || peer.deleted_at) throw err(404, 'Bu hesap artık yok', 'gone_user');
  if (await blockedBetween(from, to, c)) throw err(403, 'Bu kişiye hediye gönderemezsin', 'blocked');
  if (!giftable(item)) throw err(409, `${item.name} hediye edilemez`, 'not_giftable');
  if (!(await holdShopItem(c, item.sku))) throw err(409, 'Bu ürün artık yok', 'gone');
  const taken = await c.query(
    `UPDATE entitlements e SET revoked_at = now(), revoked_why = 'hediye edildi'
      WHERE e.id = $1 AND e.user_id = $2 AND e.revoked_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM entitlements n WHERE n.user_id = e.user_id AND n.sku = e.sku AND n.id > e.id AND n.revoked_at IS NULL)`,
    [id, from],
  );
  if (!taken.rowCount) throw err(409, `${item.name} artık çantanda kullanılıyor, gönderilemez`, 'used');
  const given = { ...item, days };
  if ((await statusOf(c, to)).bySku.get(item.sku)?.some((x) => x.ends_at === null)) throw err(409, `${peer.name} bu eşyaya zaten kalıcı olarak sahip`, 'owned');
  let got;
  try {
    got = await grantInTx(c, to, given, { ref: giftRefOf(from, ref), source: 'gift', price: 0, mode: 'admin', giver: from });
  } catch (e) {
    if (e?.extra?.code === 'too_far') throw err(409, `${peer.name} bu eşyayı zaten uzun süreliğine almış; en fazla ${MAX_AHEAD_DAYS} gün ileriye eklenebilir`, 'too_far');
    throw e;
  }
  return { to, id: got, name: peer.name, what: giftWhat(given, days), line: await giftLine(c, from, to, given, `shopgift:${ref}`) };
}

/** A ref once() answered as a replay is this buy's only when an item came with it (gifts and bonds share refs). */
const boughtWith = async (uid, ref) =>
  (
    await db.query(
      `SELECT 1 FROM entitlements WHERE user_id = $1 AND ref = $2
       UNION ALL SELECT 1 FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2 AND reason LIKE 'Uygulama içi:%'`,
      [uid, ref],
    )
  ).rowCount > 0;

/**
 * What may be bought now: the catalog minus the live shop_hidden set and the items no longer sold (catalog.mjs
 * SHOP_PAUSED); special IDs only once SHOP_SPECIAL_IDS=1. A sticker pack ('pack-<id>') as Yönetim › Emojiler has it
 * now (emoji.mjs packItem: its price there, the admins' own packs too); a Rütbe tier as Seviye ayarları have it.
 */
export function sellable(sku) {
  const pack = packItem(sku);
  // A frame, entry effect, chat bubble or voice wave as Yönetim › Mağaza has it (on the shelf or not there; the app's
  // paused ones count as off).
  const own = pack === undefined ? shopItem(sku) : undefined;
  const item = pack !== undefined ? pack : own !== undefined ? own : typeof sku === 'string' ? SHOP.get(sku) : undefined;
  if (!item || live().shopHidden.has(sku) || (own ? !own.enabled || own.soon : SHOP_PAUSED.has(sku))) return null;
  if (item.kind === 'specialId' && env.SHOP_SPECIAL_IDS !== '1') return null;
  return nobleItem(item);
}

const wornOf = (equipped, owns) => {
  const out = {};
  for (const slot of SLOTS) {
    const sku = equipped?.[slot];
    if (typeof sku === 'string' && ((slot === 'micfx' && FREE_MICFX.includes(sku)) || owns(slot, sku))) out[slot] = sku;
  }
  return out;
};

/** The person's own view (GET /api/economy and every shop write). */
export async function economyOf(uid, q = db) {
  const st = await statusOf(q, uid);
  const u = (
    await q.query(
      `SELECT u.svip_xp, u.vip_sub_until, u.equipped,
              (SELECT coalesce(sum(remaining), 0) FROM coin_lots WHERE user_id = u.id AND channel = 'odul' AND remaining > 0) AS reward
         FROM users u WHERE u.id = $1`,
      [uid],
    )
  ).rows[0];
  const recent = await q.query(
    "SELECT sku, created_at FROM entitlements WHERE user_id = $1 AND source IN ('buy', 'bridge') AND created_at > now() - interval '10 minutes' ORDER BY created_at DESC, id DESC",
    [uid],
  );
  const iso = (t) => (t === null ? null : new Date(t).toISOString());
  // Mağaza hediyesi: who gave it, by their name now (a deleted account's is its pseudonym).
  const givers = [...new Set([...st.items.values()].filter((x) => x.source === 'gift' && x.giver).map((x) => x.giver))];
  const giverName = new Map(givers.length ? (await q.query('SELECT id, name FROM users WHERE id = ANY($1::uuid[])', [givers])).rows.map((x) => [x.id, x.name]) : []);
  const originOf = (x) => (x.source === 'gift' ? (giverName.get(x.giver) ?? null) : x.origin);
  return {
    serverNow: iso(st.now),
    shop: [...[...SHOP.keys()].filter((sku) => !sku.startsWith('pack-')), ...ownShopSkus(), ...packSkus()]
      .map(sellable)
      // A seasonal one (calendar.mjs) only in its season.
      .filter((x) => x && !seasonalOff('shop', x.sku))
      .map(({ sku, kind, name, price, days, minVip }) => ({ sku, kind, name, price, days, minVip })),
    // source and origin: where it came from, for Çantam (an older app reads sku, kind and until only).
    // A role's item (role-gifts.mjs) reads as a staff gift with the role's name ("Yetkili hediyesi · Ajans sahibi"): every
    // app knows that source, so none needs an update to show it.
    // Rüzgâr's prize (wind.mjs) the same way: "Etkinlik ödülü · Rüzgâr".
    // A gift (Mağaza hediyesi): source 'gift' and its giver's name as the origin; an older app reads an unknown source
    // as Çarşı's (app lib/bag-core parseBag).
    items: [...st.items.values()].map((x) => ({ sku: x.sku, kind: x.kind, until: iso(x.until), source: x.source === 'role' ? 'admin' : x.source === 'wind' ? 'event' : x.source, ...(originOf(x) ? { origin: String(originOf(x)).slice(0, 60) } : {}) })),
    // A VIP item past my VIP level now isn't worn (vip-lapse.mjs takes it off; till then it reads as off here too).
    equipped: wornOf(u.equipped, (slot, sku) => st.items.get(sku)?.kind === slot && mayWearVip(u, sku)),
    noble: st.noble && { tier: st.noble.tier, until: iso(st.noble.until) },
    // Their Rütbe runs, but staff suspended its rights (rank-privileges.mjs); an older app doesn't read it.
    rankSuspended: (await q.query(`SELECT NOT ${NOT_SUSPENDED('$1')} AS held`, [uid])).rows[0].held,
    vipLevel: vipLevelOf(u.svip_xp, st.noble?.tier),
    wealthXp: await wealthPoints(q, uid),
    rewardCoins: Number(u.reward),
    recent: recent.rows.map((x) => ({ sku: x.sku, at: x.created_at.toISOString() })),
  };
}

/**
 * What others see of each person in `ids`: the worn items that are live, the highest live noble tier, the VIP level,
 * the gender that colors their speaking ring and their photo (rooms draw their mic and Balkon face with it), the
 * profile marks on that photo (`marks`), who may leave one (`marksFrom`: everyone, following, nobody) and `noMarks`
 * when a new one would be refused (Profil izleri): for `viewer` (GET /api/looks: someone they don't follow, under
 * "following"), else (a room's look packet, heard by everyone there) only when nobody may.
 */
export async function looksOf(ids, q = db, viewer = null) {
  if (!ids.length) return {};
  const r = await q.query(
    `SELECT u.id, u.name, u.equipped, u.svip_xp, u.vip_sub_until, u.gender, u.gender_hidden, u.woman_verified_at, u.woman_check_open, u.avatar_url, u.avatar_anim_url,
            -- Rütbe as others see it: none while staff suspended their Rütbe rights (rank-privileges.mjs).
            (SELECT max(e.tier) FROM entitlements e WHERE e.user_id = u.id AND e.kind = 'noble' AND ${LIVE} AND ${NOT_SUSPENDED('u.id')}) AS noble,
            (SELECT coalesce(array_agg(e.kind || ':' || e.sku), '{}') FROM entitlements e WHERE e.user_id = u.id AND e.kind = ANY($2::text[]) AND ${LIVE}) AS owned,
            (SELECT json_agg(json_build_object('kind', m.kind, 'gift_id', m.gift_id, 'expires_at', m.expires_at) ORDER BY m.id) FROM profile_marks m
              WHERE m.user_id = u.id AND m.cleared_at IS NULL AND m.expires_at > now()) AS marks,
            p.profile_marks, p.marks_from, p.vip_icon, p.vip_frame, rp.prefs AS rank_prefs, rp.choices AS rank_choices,
            (SELECT json_build_object('template', ce.live_template, 'color', ce.live_color, 'line', ce.live_line) FROM rank_custom_entries ce
              WHERE ce.user_id = u.id AND ce.live_template IS NOT NULL) AS rank_custom,
            ($3::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM follows f WHERE f.follower = u.id AND f.followee = $3)) AS follows_viewer
       FROM users u LEFT JOIN privacy_settings p ON p.user_id = u.id LEFT JOIN rank_user_preferences rp ON rp.user_id = u.id
      WHERE ${anyId('u.id', 1, ids)}`,
    [idsValue(ids), SLOTS, viewer],
  );
  const out = {};
  // Doğum günü (birthday.mjs): who is celebrated today; their arrival in a room says so (an older app ignores it).
  const birthdays = await birthdaysOf(r.rows.map((x) => x.id), q);
  // Imported here: rank-privileges.mjs reads this module (statusOf); its look helper runs only inside the call.
  const { rankLookOf, rankItemsOf, rankRightOn } = await import('./rank-privileges.mjs');
  for (const x of r.rows) {
    // A VIP item past their VIP level now is left out (vip-lapse.mjs takes it off; a sweep not run yet shows nothing).
    const worn = wornOf(x.equipped, (slot, sku) => x.owned.includes(`${slot}:${sku}`) && mayWearVip(x, sku));
    // Rütbe as others see it (rank-privileges.mjs): nothing of it when they hid their badge (old apps' `noble` too).
    const rank = x.noble === null ? null : rankLookOf(Number(x.noble), x.rank_prefs ?? {}, x.rank_choices ?? {}, x.rank_custom);
    // Kademe eşyaları: their tier's frame, mic effect and entry effect where they wear nothing of their own.
    // A tier's voice wave (its mic effect) only where they wear no mic effect of their own either.
    if (rank)
      for (const [slot, sku] of Object.entries(rankItemsOf(rank.tier, x.rank_prefs ?? {}))) {
        if (slot === 'wave' && worn.micfx) continue;
        worn[slot] ??= sku;
      }
    const noble = rank === null ? null : Number(x.noble);
    const marksFrom = marksRuleOf(x.profile_marks ?? true, x.marks_from);
    const refused = marksFrom === 'nobody' || (viewer !== null && viewer !== x.id && !marksAllow(marksFrom, x.follows_viewer));
    // The gender colors their speaking ring in rooms (pink, blue); a hidden one is none, as on the profile.
    out[x.id] = {
      ...Object.fromEntries(SLOTS.map((s) => [s, worn[s] ?? null])),
      noble,
      // What new apps draw of it: { tier, badge, style, listed, card } or null (rank-privileges.mjs rankLookOf).
      rank,
      vipLevel: vipLevelOf(x.svip_xp, noble),
      // Their VIP level's icon on their photo and its colored ring, turned off (Ayarlar › VIP ayrıcalıklarım; privacy.mjs
      // ON_PERKS): sent only when off, so an older app (which draws both from vipLevel) reads nothing new.
      ...(x.vip_icon === false && { vipIcon: false }),
      ...(x.vip_frame === false && { vipFrame: false }),
      // Their Abonelik runs: its badge beside their levels (levels.mjs sub_badge); an older app doesn't read it.
      ...(hasPerk('sub_badge', { sub: subActive(x) }) && { sub: true }),
      gender: shownGender(x),
      // Their name and photo: a room knows its people from the voice connection by id and name only, so someone no
      // screen has read yet (a new account) would sit on a mic without their photo.
      name: x.name,
      avatarUrl: x.avatar_url ?? null,
      // Hareketli profil fotoğrafı (Rütbe, rank-media.mjs): decided on this read (their running unsuspended tier gives it,
      // they didn't turn it off), else null and the still photo shows. An added field: older apps read avatarUrl only.
      avatarAnimUrl: x.avatar_anim_url && x.noble !== null && rankRightOn('RANK_ANIMATED_AVATAR', Number(x.noble), x.rank_prefs ?? {}) ? x.avatar_anim_url : null,
      // Profil izleri (profile-marks.mjs): the marks on their photo now, who may leave one, and whether a new one
      // would be refused (an app before marksFrom greys its mark gifts by noMarks alone).
      marks: marksView(x.marks ?? []),
      marksFrom,
      ...(refused && { noMarks: true }),
      ...(birthdays.has(x.id) && { birthday: true }),
    };
  }
  return out;
}

/**
 * The person's look changed (a frame worn or taken off, a bought item, a new photo, a new name): every voice room
 * they are in now hears it at once, so the other phones there redraw their mic and Balkon face without anyone
 * leaving and coming back (app lib/live/looks). The packet carries the look itself (what GET /api/looks would
 * answer), so nobody has to ask; it comes from the server, so a phone can't fake anyone's look. A new name also
 * becomes their LiveKit name, which the phones show. Best effort: never fails the caller.
 */
export async function announceLook(uid, name) {
  try {
    // Not room_presence alone: without LiveKit's webhooks it is empty and nobody would hear of the change (live.mjs).
    const rooms = await voiceRoomsOf(uid);
    if (!rooms.length) return;
    const look = (await looksOf([uid]))[uid];
    if (!look) return;
    for (const room of rooms) {
      if (name) await roomService('UpdateParticipant', { room, identity: uid, name }, { roomAdmin: true, room }).catch((e) => console.error('livekit UpdateParticipant name', room, String(e).slice(0, 200)));
      await roomPacket(room, { type: 'look', user: uid, look });
    }
  } catch (e) {
    console.error('look news', uid, String(e).slice(0, 200));
  }
}

// --- Refunds and account deletion --------------------------------------------------------------------------------
/**
 * Account deletion (social.mjs DELETE /api/me, same transaction): every row is revoked, which frees a special ID.
 * The rows stay with the pseudonymised account (accounting records); users.equipped is cleared there.
 */
/**
 * What a removed purchase gives back (owners, 4 Dec 2026: the panel may delete what people own): a term's unused part,
 * by time left (one not begun yet: all of it); an item for good, all it cost. 0 for a grant (price 0).
 */
export function unusedPart(price, startsAt, endsAt, now = Date.now()) {
  const p = Number(price);
  if (!(p > 0)) return 0;
  if (!endsAt) return p;
  const s = new Date(startsAt).getTime();
  const e = new Date(endsAt).getTime();
  if (e <= now) return 0;
  if (s >= now) return p;
  return Math.floor((p * (e - now)) / (e - s));
}

/**
 * Gives `coins` back to `uid` for the purchase whose spend was `spendRef` (their ledger row), into the channels that
 * paid it and in their shares, each a lot that points to the lot it came from (coin_lots.source_lot), so a store
 * refund still follows it and its diamonds keep their lock. In the caller's transaction, the account locked; once per
 * `ref` (server-made, with ':'). The coins given.
 */
export async function refundSpend(c, { uid, spendRef, coins, reason, ref, actor = null, detail = {} }) {
  if (!(coins > 0)) return 0;
  if ((await c.query("SELECT 1 FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [uid, ref])).rowCount) return 0;
  const spend = (await c.query("SELECT -amount AS amount, detail FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2 AND amount < 0 ORDER BY id LIMIT 1", [uid, spendRef])).rows[0];
  const parts = Array.isArray(spend?.detail?.lots) && spend.detail.lots.length ? spend.detail.lots : [{ lot: null, channel: 'legacy', amount: coins }];
  const paid = parts.reduce((s, x) => s + Number(x.amount), 0) || coins;
  let left = coins;
  const portions = parts.map((x, i) => {
    const amount = i === parts.length - 1 ? left : Math.min(left, Math.floor((coins * Number(x.amount)) / paid));
    left -= amount;
    return { channel: x.channel, amount, ...(x.lockHours ? { lockHours: Number(x.lockHours) } : {}), ...(x.lot ? { sourceLot: Number(x.lot) } : {}) };
  });
  await creditCoins(c, uid, portions, reason, ref, null, { actor, detail: { ...detail, refundOf: spendRef } });
  return coins;
}

/**
 * Every live entitlement of `sku` taken back, each owner given back its unused part (unusedPart, refundSpend), for an
 * item the panel deletes. The owners' rows locked in id order first (as a gift locks them). Returns { people, coins,
 * paid: [{ uid, coins }] } for the notices sent after the commit.
 */
export async function refundOwners(c, sku, { name, actor }) {
  const rows = (
    await c.query("SELECT id, user_id, price, starts_at, ends_at, ref, source, giver FROM entitlements WHERE sku = $1 AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now()) ORDER BY id", [sku])
  ).rows;
  if (!rows.length) return { people: 0, coins: 0, paid: [] };
  // A gift's unused part goes back to whoever paid it (Mağaza hediyesi), never to its recipient: their account is
  // locked with the owners'.
  await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[...new Set(rows.flatMap((r) => (r.giver ? [r.user_id, r.giver] : [r.user_id])))]]);
  const per = new Map();
  for (const e of rows) {
    // One taken back while this waited for the owners (by staff, or a store refund: each locks the owner first, so
    // it is seen here) went before the delete: left as they left it (a row is revoked once, 020), nothing given back.
    if (!(await c.query("UPDATE entitlements SET revoked_at = now(), revoked_why = 'iade' WHERE id = $1 AND revoked_at IS NULL", [e.id])).rowCount) continue;
    const coins = unusedPart(e.price, e.starts_at, e.ends_at);
    const payer = e.giver ?? e.user_id;
    const got = await refundSpend(c, { uid: payer, spendRef: spendRefOf(e), coins, reason: `İade: ${name} kaldırıldı`, ref: `itemdel:${e.id}`, actor, detail: { sku, entitlement: Number(e.id) } });
    per.set(payer, (per.get(payer) ?? 0) + got);
    // The recipient of a gift hears that it is gone too (with no coins: they paid none).
    if (e.giver) per.set(e.user_id, per.get(e.user_id) ?? 0);
  }
  const paid = [...per].map(([uid, coins]) => ({ uid, coins }));
  return { people: per.size, coins: paid.reduce((s, x) => s + x.coins, 0), paid };
}

/** After the commit: each owner of a deleted item hears it (SimilarClub Sistem), with the coins given back. */
export async function refundNotices(paid, { name, key }) {
  for (const { uid, coins } of paid) {
    await systemNotice({
      target: uid,
      category: 'bonus',
      ref: `itemdel:${key}`,
      title: `${name} kaldırıldı`,
      body: coins > 0 ? `${name} artık uygulamada yok. Kullanmadığın kısmın karşılığı ${coins.toLocaleString('tr-TR')} jeton cüzdanına iade edildi.` : `${name} artık uygulamada yok.`,
      link: '/cuzdan',
    });
  }
}

export const revokeAllForDelete = (c, uid) =>
  c.query("UPDATE entitlements SET revoked_at = now(), revoked_why = 'hesap silindi' WHERE user_id = $1 AND revoked_at IS NULL", [uid]);

/**
 * A store refund (jeton.mjs refundPurchase, same transaction, every account on the trail locked): marks the trail
 * lots, then finds the item spends paid from them. The refunding buyer's items go ('iade': any part paid with the
 * refunded coins takes the whole item). Anyone else on the trail (a Jeton Noktası customer who paid the bank) keeps
 * theirs; each item is written for staff review.
 */
export async function refundItems(c, { purchase, buyer, lots, held, actor, ip }) {
  await c.query('UPDATE coin_lots SET refunded_by = $1 WHERE id = ANY($2::bigint[])', [purchase, lots]);
  const spends = await c.query(
    `SELECT l.id, l.user_id, l.ref, x.tainted FROM ledger l
      CROSS JOIN LATERAL (SELECT sum((p->>'amount')::bigint) AS tainted FROM jsonb_array_elements(coalesce(l.detail->'lots', '[]'::jsonb)) p
                           WHERE (p->>'lot')::bigint = ANY($2::bigint[])) x
      WHERE l.user_id = ANY($1::uuid[]) AND l.currency = 'coin' AND l.amount < 0 AND (l.detail ? 'sku' OR l.reason LIKE 'Uygulama içi: %') AND x.tainted > 0
      ORDER BY l.id`,
    [[...held], lots],
  );
  let revokedItems = 0;
  let reviewItems = 0;
  for (const s of spends.rows) {
    // A shop gift it paid sits in its recipient's Çantam (ref gift:<payer>:<ref>): it goes with the payer's refund.
    const items = await c.query(
      `SELECT id, sku, price FROM entitlements
        WHERE ((user_id = $1 AND ref IN ($2, 'migrate:' || $3::text)) OR (giver = $1 AND ref = 'gift:' || $1::text || ':' || $2)) AND revoked_at IS NULL`,
      [s.user_id, s.ref, s.id],
    );
    for (const e of items.rows) {
      if (s.user_id === buyer) {
        await c.query("UPDATE entitlements SET revoked_at = now(), revoked_why = 'iade' WHERE id = $1", [e.id]);
        revokedItems++;
      } else {
        await audit(c, actor, 'economy.refund_review', s.user_id, { purchase, user: s.user_id, entitlement: Number(e.id), sku: e.sku, price: Number(e.price), taintedCoins: Number(s.tainted) }, ip);
        reviewItems++;
      }
    }
  }
  return { revokedItems, reviewItems };
}

// --- Old apps --------------------------------------------------------------------------------------------------
const PREFIX = [
  ['Mağaza: ', ['frame', 'entry', 'ride', 'bubble', 'specialId', 'wave']],
  ['Çıkartma paketi: ', ['sticker']],
  ['Mikrofon efekti: ', ['micfx']],
  ['Rütbe: ', ['noble']],
];
/** Rütbe names before the rename (app versions up to preview-89 still send them in the spend reason). */
const OLD_NOBLE = {
  Gemici: 'noble-1',
  Dümenci: 'noble-2',
  Lostromo: 'noble-3',
  Amiral: 'noble-4',
  'Kaptan-ı Derya': 'noble-5',
  // The names until 21 Nov 2026 (APKs before Şövalye … Dük still send them).
  Çavuş: 'noble-1',
  Yüzbaşı: 'noble-2',
  Binbaşı: 'noble-3',
  Albay: 'noble-4',
  Paşa: 'noble-5',
};
/** Shop item names before the rename away from sea names (older apps still send them in the spend reason). */
const OLD_SHOP = { 'Ses Dalgası': 'fr-neon', 'Melek Kalp · Mercan': 'fr-wing-coral' };
/** The catalog row an old app's spend reason names ("Mağaza: Ses Halkası", "Rütbe: Yüzbaşı (30 gün)"), or null. */
export function itemOfReason(reason) {
  for (const [p, kinds] of PREFIX) {
    if (!reason.startsWith(p)) continue;
    const name = reason.slice(p.length).replace(/\s*\(\d+ gün\)$/, '').trim();
    // A sticker pack by its name now (Yönetim › Emojiler) or the app's name for it: what this server sells it at.
    if (kinds.includes('sticker')) return packByName(name);
    const renamed = kinds.includes('noble') ? OLD_NOBLE : OLD_SHOP;
    const old = Object.hasOwn(renamed, name) ? SHOP.get(renamed[name]) : null;
    return (old && kinds.includes(old.kind) ? old : null) ?? [...SHOP.values()].find((x) => kinds.includes(x.kind) && x.name === name) ?? null;
  }
  return null;
}
const updateRequired = () => err(409, 'Bu işlem için uygulamayı güncelle', 'update_required');

// --- Admin -----------------------------------------------------------------------------------------------------
const stateOf = (e, now) => (e.revoked_at ? 'revoked' : e.starts_at > now ? 'upcoming' : e.ends_at && e.ends_at <= now ? 'ended' : 'live');
const itemOf = (e, now) => ({
  id: Number(e.id),
  userId: e.user_id,
  sku: e.sku,
  kind: e.kind,
  name: shopItem(e.sku)?.name ?? nobleItem(SHOP.get(e.sku))?.name ?? packItem(e.sku, { any: true })?.name ?? e.sku,
  tier: e.tier,
  price: Number(e.price),
  startsAt: e.starts_at,
  endsAt: e.ends_at,
  source: e.source,
  origin: e.origin ?? null,
  ref: e.ref,
  actor: e.actor,
  revokedAt: e.revoked_at,
  revokedWhy: e.revoked_why,
  createdAt: e.created_at,
  state: stateOf(e, now),
});
const dbNow = async (q) => (await q.query('SELECT now() AS now')).rows[0].now;
/** A person's shop gifts for the panel: `given` (they paid, with the recipient) and `received` (with the payer). */
async function giftsOf(id, now) {
  const r = await db.query(
    `SELECT e.*, g.name AS giver_name, u.name AS user_name FROM entitlements e
       JOIN users g ON g.id = e.giver JOIN users u ON u.id = e.user_id
      WHERE e.source = 'gift' AND (e.giver = $1 OR e.user_id = $1) ORDER BY e.id DESC LIMIT 400`,
    [id],
  );
  const view = (e) => ({ ...itemOf(e, now), days: e.ends_at ? Math.round((e.ends_at - e.starts_at) / DAY) : null, note: e.note ?? null });
  return {
    given: r.rows.filter((e) => e.giver === id).map((e) => ({ ...view(e), to: { id: e.user_id, name: e.user_name } })),
    received: r.rows.filter((e) => e.user_id === id).map((e) => ({ ...view(e), from: { id: e.giver, name: e.giver_name } })),
  };
}

export const economyRoutes = {
  async 'GET /api/economy'(req) {
    const u = await auth(req);
    const now = await economyOf(u.id);
    // Seviye ödülleri: a level reached since the last read puts its items in Çantam first (level-rewards.mjs). A
    // failure there never keeps someone from their own items: the next read tries again.
    let again = false;
    try {
      if (await claimLevelRewards(u.id, now.vipLevel)) again = true;
    } catch (e) {
      console.error('level rewards failed', String(e?.message ?? e).slice(0, 200));
    }
    // VIP seti: a VIP level reached since the last read (an Abonelik, a level back) puts its set items on (vip-lapse.mjs).
    try {
      if ((await syncVipSet(u.id)).length) again = true;
    } catch (e) {
      console.error('vip set wear failed', String(e?.message ?? e).slice(0, 200));
    }
    return again ? economyOf(u.id) : now;
  },

  async 'POST /api/shop/buy'(req) {
    const u = await auth(req);
    limit(`buy:${u.id}`, 30);
    const b = await readJson(req);
    const sold = sellable(b.sku);
    // "Yakında" (Yönetim › Mağaza): on the shelf, not sold yet.
    const waiting = !sold ? (packItem(b.sku, { any: true }) ?? shopItem(b.sku)) : null;
    if (waiting?.soon && waiting.enabled !== false) throw new HttpError(409, `${waiting.name} yakında satışa çıkacak`);
    if (!sold) throw new HttpError(400, 'Bu ürün artık satışta değil');
    // A Rütbe package (7, 30 or 90 days, Seviye ayarları) or a shop item's other duration (Yönetim › Mağaza,
    // Güncelleme 8; or the automatic 7 and 15 days of a 30-day item, shop-plan-rules.mjs): the one of the days the
    // phone showed; any other days get the main term (and a 409 below).
    const plan = sold.kind !== 'noble' && Number.isSafeInteger(b.days) && b.days > 0 && b.days !== sold.days ? plansNow(sold, live()).find((p) => p.days === b.days) : undefined;
    const item =
      sold.kind === 'noble' && Number.isSafeInteger(b.days) && b.days > 0
        ? nobleItem(SHOP.get(b.sku), b.days)
        : plan
          ? Object.freeze({ ...sold, price: plan.price, days: plan.days })
          : sold;
    // The days the phone showed (0: for good), or none sent: it showed the compiled row (a Rütbe tier, one of the
    // app's own frames or entry effects), which must still be what is sold.
    const base = compiledOf(item);
    const shownDays = b.days === undefined ? undefined : Number.isSafeInteger(b.days) && b.days >= 0 ? b.days : -1;
    const how = shownDays !== undefined ? { days: shownDays } : base ? { compiled: base } : {};
    const r = await once(u.id, 'coin', b.ref, (c) => {
      // A seasonal item (calendar.mjs) only in its season: inside the ref claim, so a retry of a purchase that went
      // through just before the season closed gets its replay.
      if (seasonalOff('shop', item.sku)) throw Object.assign(new HttpError(409, `${item.name} dönemi dışında; dönemi gelince yeniden satışa çıkar`), { extra: { code: 'off_season' } });
      return buyInTx(c, u.id, item, b.ref, b.price, 'buy', how);
    });
    if (r.replay && !(await boughtWith(u.id, b.ref))) throw new HttpError(409, 'Geçersiz istek kimliği');
    // A bought item is worn at once (and a noble rank or VIP can change the frame): the room the buyer is in sees it.
    if (!r.replay) void announceLook(u.id);
    // SimilarClub Sistem: a Rütbe renewed or upgraded (rank-lifecycle.mjs), after the purchase committed.
    if (!r.replay && item.kind === 'noble') void import('./rank-lifecycle.mjs').then((m) => m.noteRankBuy(u.id, b.ref));
    return { ...r, economy: await economyOf(u.id) };
  },

  /**
   * Mağaza hediyesi: `sku` for `to`, at the duration (`days`, 0 for good) and `price` the phone showed, with an optional
   * `note` (60 characters, the contact filter's rules). The payer's coins pay as for their own buy; the item goes into
   * the recipient's Çantam (worn when they choose). The recipient can't refuse one (owners, 15 Dec 2026) and earns
   * nothing from it. They hear it: a SimilarClub Sistem notice with a push, and a card in the chat between them.
   */
  async 'POST /api/shop/gift'(req) {
    const u = await auth(req);
    limit(`buy:${u.id}`, 30);
    limit(`shopgift:${u.id}`, 10, 'Çok hızlı hediye gönderiyorsun, biraz bekle');
    const b = await readJson(req);
    const to = typeof b.to === 'string' && UUID.test(b.to) ? b.to : null;
    if (!to) throw new HttpError(400, 'Kime hediye edeceğini seç');
    if (to === u.id) throw err(400, 'Kendine hediye edemezsin; kendin için satın al', 'self');
    const note = noteOf(b.note);
    if (note) {
      // A muted person writes no note (their chat is closed); the gift itself goes without one.
      await assertMay(u, 'dm');
      if (!checkText(note).ok) throw err(400, CONTACT_MESSAGE, 'contact');
    }
    const sold = sellable(b.sku);
    const waiting = !sold ? shopItem(b.sku) : null;
    if (waiting?.soon && waiting.enabled !== false) throw new HttpError(409, `${waiting.name} yakında satışa çıkacak`);
    if (!sold) throw new HttpError(400, 'Bu ürün artık satışta değil');
    if (!GIFT_KINDS.includes(sold.kind)) throw err(409, `${sold.name} hediye edilemez`, 'not_giftable');
    // Every phone that gifts shows the days (0: for good): one of its durations, as the buy reads them.
    if (!(Number.isSafeInteger(b.days) && b.days >= 0)) throw new HttpError(400, 'Süreyi seç');
    const plan = b.days > 0 && b.days !== sold.days ? plansNow(sold, live()).find((p) => p.days === b.days) : undefined;
    const item = plan ? Object.freeze({ ...sold, price: plan.price, days: plan.days }) : sold;
    let done = null;
    const r = await once(u.id, 'coin', b.ref, async (c) => {
      if (seasonalOff('shop', item.sku)) throw err(409, `${item.name} dönemi dışında; dönemi gelince yeniden satışa çıkar`, 'off_season');
      done = await giftInTx(c, u.id, to, item, b.ref, b.price, b.days, note);
    });
    if (r.replay && !(await db.query('SELECT 1 FROM entitlements WHERE giver = $1 AND ref = $2', [u.id, giftRefOf(u.id, b.ref)])).rowCount) throw new HttpError(409, 'Geçersiz istek kimliği');
    if (done) tellGift(u, done, item, b.ref, note);
    return { ...r, gift: done ? { to, name: done.name, sku: item.sku, days: item.days ?? 0 } : null, economy: await economyOf(u.id) };
  },

  async 'POST /api/shop/equip'(req) {
    const u = await auth(req);
    limit(`equip:${u.id}`, 30);
    const { slot, sku } = await readJson(req);
    if (!SLOTS.includes(slot)) throw new HttpError(400, 'Geçersiz yuva');
    if (sku === null) {
      await db.query('UPDATE users SET equipped = equipped - $2::text WHERE id = $1', [u.id, slot]);
    } else {
      const free = slot === 'micfx' && FREE_MICFX.includes(sku);
      const owns = typeof sku === 'string' && (free || (await db.query(`SELECT 1 FROM entitlements e WHERE e.user_id = $1 AND e.kind = $2 AND e.sku = $3 AND ${LIVE}`, [u.id, slot, sku])).rowCount);
      if (!owns) throw new HttpError(403, 'Bu ürün sende yok ya da süresi doldu');
      // A VIP item stays in Çantam when the level drops, but is worn only at its level (vip-lapse.mjs).
      const me = (await db.query('SELECT svip_xp, vip_sub_until FROM users WHERE id = $1', [u.id])).rows[0];
      if (!free && !mayWearVip(me, sku)) {
        const need = wearNeed(sku);
        throw err(403, `Bu ürünü takmak için VIP ${need} olmalısın; VIP seviyen yükselince yeniden takabilirsin`, 'vip_required', { need });
      }
      await db.query('UPDATE users SET equipped = equipped || jsonb_build_object($2::text, $3::text) WHERE id = $1', [u.id, slot, sku]);
    }
    // Worn or taken off in the middle of a room: the others there see it now, not after leaving and coming back.
    void announceLook(u.id);
    return { economy: await economyOf(u.id) };
  },

  async 'GET /api/looks'(req, url) {
    const me = await auth(req);
    const ids = [...new Set(String(url.searchParams.get('ids') ?? '').split(',').map((x) => x.trim()).filter(Boolean))];
    if (ids.length > 50 || !ids.every((x) => UUID.test(x))) throw new HttpError(400, 'En çok 50 geçerli kullanıcı kimliği');
    // noMarks for me: whether a gift that leaves a mark would be refused from me now (their Gizlilik, whom they follow).
    const looks = await looksOf(ids, db, me.id);
    // Someone who blocked me: their look stays (it is on their mic anyway), their name and photo don't come, as
    // GET /api/user doesn't show them.
    const hidden = await db.query('SELECT b.blocker FROM blocks b WHERE b.blocker = ANY($1::uuid[]) AND b.blocked = $2', [ids, me.id]);
    for (const x of hidden.rows) {
      if (!looks[x.blocker]) continue;
      delete looks[x.blocker].name;
      delete looks[x.blocker].avatarUrl;
      delete looks[x.blocker].avatarAnimUrl;
    }
    return { looks };
  },

  /**
   * Old apps (before the shop moved to the server) spend coins with a free-text reason and keep the item on the
   * phone. Their four item reasons now buy on the server at the server's price, so updating the app later keeps
   * the item. Anything else (a lower amount, an unknown name, profile gifts, games, VIP) is refused with nothing
   * charged. Special IDs wait for the step-2 backfill (SHOP_SPECIAL_IDS). The answer keeps the old shape.
   */
  async 'POST /api/wallet/spend'(req) {
    const u = await auth(req);
    const { amount, reason, ref } = await readJson(req);
    const n = int(amount, 1, SPEND_MAX);
    if (!n) throw new HttpError(400, 'Geçersiz miktar');
    const why = typeof reason === 'string' ? reason.trim().slice(0, 80) : '';
    if (!why) throw new HttpError(400, 'Harcama nedeni gerekli');
    // The compiled row the app showed: the amount is checked against it here (it never moves), against what the
    // server sells it at now (a Rütbe tier as Seviye ayarları have it) after the ref claim.
    const base = itemOfReason(why);
    if (!base || n < base.price || (base.kind === 'specialId' && env.SHOP_SPECIAL_IDS !== '1')) throw updateRequired();
    // What the server sells it as now: a Rütbe tier by Seviye ayarları, a frame, entry effect, bubble or wave by
    // Yönetim › Mağaza.
    const own = shopItem(base.sku);
    if (live().shopHidden.has(base.sku) || (own ? !own.enabled : SHOP_PAUSED.has(base.sku))) throw new HttpError(409, 'Bu ürün artık satışta değil');
    if (own?.soon) throw new HttpError(409, `${own.name} yakında satışa çıkacak`);
    const item = own ?? nobleItem(base);
    const r = await once(u.id, 'coin', ref, (c) => buyInTx(c, u.id, item, ref, n, 'bridge', { compiled: compiledOf(base) }));
    if (r.replay && !(await boughtWith(u.id, ref))) throw new HttpError(409, 'Geçersiz istek kimliği');
    if (!r.replay) void announceLook(u.id);
    return r;
  },

  /**
   * Mağaza satış raporu: the shop's sales of the last `days` (1–366, 30 by default) by item, each split into Kendine
   * (bought for oneself, the old-app bridge too) and Hediye (Mağaza hediyesi): how many and the coins; staff grants and
   * rewards (no coins) aren't sales, nor what the test accounts buy (crew-rule.mjs). Revoked ones (a refund, a deleted item) count as sold and are shown apart.
   */
  async 'GET /api/admin/shop/sales'(req, url) {
    await admin(req);
    const days = int(Number(url.searchParams.get('days') ?? 30), 1, 366);
    if (!days) throw new HttpError(400, 'Gün 1–366 arasında olmalı');
    const r = await db.query(
      `SELECT sku, kind, source = 'gift' AS gift, count(*)::int AS n, coalesce(sum(price), 0)::bigint AS coins,
              count(*) FILTER (WHERE revoked_at IS NOT NULL)::int AS revoked
         FROM entitlements e WHERE source IN ('buy', 'bridge', 'gift') AND price > 0 AND created_at > now() - make_interval(days => $1) AND ${notCrew('e.user_id')}
        GROUP BY sku, kind, source = 'gift'`,
      [days],
    );
    const by = new Map();
    for (const x of r.rows) {
      const row = by.get(x.sku) ?? { sku: x.sku, kind: x.kind, name: itemOf({ sku: x.sku }, new Date()).name, own: { count: 0, coins: 0, revoked: 0 }, gift: { count: 0, coins: 0, revoked: 0 } };
      const side = x.gift ? row.gift : row.own;
      side.count += x.n;
      side.coins += Number(x.coins);
      side.revoked += x.revoked;
      by.set(x.sku, row);
    }
    const items = [...by.values()].sort((a, b) => b.own.coins + b.gift.coins - (a.own.coins + a.gift.coins));
    const sum = (k) => items.reduce((t, x) => ({ count: t.count + x[k].count, coins: t.coins + x[k].coins, revoked: t.revoked + x[k].revoked }), { count: 0, coins: 0, revoked: 0 });
    return { days, items, total: { own: sum('own'), gift: sum('gift') } };
  },

  async 'GET /api/admin/economy/user'(req, url) {
    await admin(req);
    const id = userId(url.searchParams.get('id'));
    const p = (await db.query('SELECT id, name, deleted_at FROM users WHERE id = $1', [id])).rows[0];
    if (!p) throw new HttpError(404, 'Kullanıcı bulunamadı');
    const now = await dbNow(db);
    const items = await db.query('SELECT * FROM entitlements WHERE user_id = $1 ORDER BY id DESC LIMIT 500', [id]);
    const reward = await db.query("SELECT coalesce(sum(remaining), 0) AS n FROM coin_lots WHERE user_id = $1 AND channel = 'odul' AND remaining > 0", [id]);
    const rewards = await db.query("SELECT id, amount, reason, ref, detail, created_at FROM ledger WHERE user_id = $1 AND currency = 'coin' AND channel = 'odul' ORDER BY id DESC LIMIT 200", [id]);
    const reviews = await db.query(
      `SELECT a.id, a.detail, a.created_at, e.revoked_at FROM audit_events a LEFT JOIN entitlements e ON e.id = (a.detail->>'entitlement')::bigint
        WHERE a.action = 'economy.refund_review' AND a.target = $1 ORDER BY a.id DESC LIMIT 100`,
      [id],
    );
    return {
      user: { id: p.id, name: p.name, deleted: !!p.deleted_at },
      items: items.rows.map((e) => itemOf(e, now)),
      rewardCoins: Number(reward.rows[0].n),
      rewards: rewards.rows.map((x) => ({ id: Number(x.id), amount: Number(x.amount), reason: x.reason, ref: x.ref, detail: x.detail, createdAt: x.created_at })),
      reviews: reviews.rows.filter((x) => !x.revoked_at).map((x) => ({ id: Number(x.id), ...x.detail, createdAt: x.created_at })),
      // Mağaza hediyeleri: what they gave (to whom) and what they got (from whom), newest first; an older panel reads none.
      shopGifts: await giftsOf(id, now),
      // What a staff grant may give (POST /api/admin/economy/grant): the shop's items and the sticker packs, with
      // their own length (days null: for good), for editors outside the app (the finance panel).
      grantable: [
        ...[...SHOP.values()].filter((s) => s.kind !== 'ride').map((s) => shopItem(s.sku) ?? nobleItem(s)).map((s) => ({ sku: s.sku, kind: s.kind, name: s.name, days: s.days })),
        ...ownShopSkus().map(shopItem).map((s) => ({ sku: s.sku, kind: s.kind, name: s.name, days: s.days })),
        ...packSkus().map((sku) => packItem(sku, { any: true })).filter(Boolean).map((s) => ({ sku: s.sku, kind: s.kind, name: s.name, days: s.days })),
      ],
    };
  },

  /** A staff grant (support, a lost purchase, a prize): price 0, the staff member and reason in the audit row. */
  async 'POST /api/admin/economy/grant'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = userId(b.userId);
    // A sticker pack as Yönetim › Emojiler has it (the admins' own too, a free one too); anything else from the shop.
    const pack = packItem(b.sku, { any: true });
    const item = pack !== undefined ? pack : typeof b.sku === 'string' ? (shopItem(b.sku) ?? nobleItem(SHOP.get(b.sku))) : undefined;
    if (!item) throw new HttpError(400, 'Bilinmeyen ürün');
    let days = item.days;
    if (b.days !== undefined && b.days !== null) {
      if (item.days === null) throw new HttpError(400, 'Bu ürün süresiz; gün verilmez');
      days = int(b.days, 1, MAX_AHEAD_DAYS);
      if (!days) throw new HttpError(400, `Gün 1–${MAX_AHEAD_DAYS} arasında olmalı`);
    }
    const reason = text(b.reason, 3, 300, 'Neden');
    if (!REF.test(b.ref ?? '')) throw new HttpError(400, 'Geçersiz istek kimliği');
    const ref = `admin:${b.ref}`;
    const out = await tx(async (c) => {
      const p = (await c.query('SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
      if (!p) throw new HttpError(404, 'Kullanıcı bulunamadı');
      const now = await dbNow(c);
      const seen = (await c.query('SELECT * FROM entitlements WHERE user_id = $1 AND ref = $2', [id, ref])).rows[0];
      if (seen) return { replay: true, item: itemOf(seen, now) };
      const eid = await grantInTx(c, id, item, { ref, source: 'admin', price: 0, mode: 'admin', actor: a.id, days });
      await audit(c, a.id, 'economy.grant', id, { entitlement: eid, sku: item.sku, days, reason }, clientIp(req));
      return { replay: false, item: itemOf((await c.query('SELECT * FROM entitlements WHERE id = $1', [eid])).rows[0], now) };
    });
    if (!out.replay) {
      void announceLook(id);
      // SimilarClub Sistem: the gift is in their Çantam (the staff's reason stays in the audit, not in the notice).
      void itemNotice({ target: id, ref, item, days, origin: 'SimilarClub yönetimi', why: `SimilarClub yönetiminden sana ${item.name} hediye edildi!` });
    }
    return out;
  },

  /** Takes an item back (support): revoked_why 'destek'; the staff member's reason goes to the audit row. */
  async 'POST /api/admin/economy/revoke'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz kayıt');
    const reason = text(b.reason, 3, 300, 'Neden');
    const out = await tx(async (c) => {
      // The owner's account first, then the item, as every other route that takes items back (room-bgs takeBack,
      // refunds): the other way round deadlocked with a background's delete refunding the same person.
      const owner = (await c.query('SELECT user_id FROM entitlements WHERE id = $1', [id])).rows[0];
      if (!owner) throw new HttpError(404, 'Kayıt bulunamadı');
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [owner.user_id]);
      const e = (await c.query('SELECT * FROM entitlements WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!e) throw new HttpError(404, 'Kayıt bulunamadı');
      if (e.revoked_at) throw new HttpError(409, 'Bu ürün zaten geri alınmış');
      const r = (await c.query("UPDATE entitlements SET revoked_at = now(), revoked_why = 'destek' WHERE id = $1 RETURNING *", [id])).rows[0];
      await audit(c, a.id, 'economy.revoke', e.user_id, { entitlement: id, sku: e.sku, reason }, clientIp(req));
      return { item: itemOf(r, await dbNow(c)) };
    });
    // A worn item taken back leaves the person's look in the room they are in.
    void announceLook(out.item.userId);
    return out;
  },

  async 'GET /api/admin/economy/reviews'(req) {
    await admin(req);
    const now = await dbNow(db);
    const r = await db.query(
      `SELECT a.id, a.target, a.detail, a.created_at, u.name FROM audit_events a JOIN users u ON u.id = a.target
        WHERE a.action = 'economy.refund_review' AND a.created_at > now() - interval '90 days' ORDER BY a.id DESC LIMIT 300`,
    );
    const ids = r.rows.map((x) => Number(x.detail.entitlement)).filter(Number.isSafeInteger);
    const items = new Map((await db.query('SELECT * FROM entitlements WHERE id = ANY($1::bigint[])', [ids])).rows.map((e) => [Number(e.id), e]));
    return {
      rows: r.rows.map((x) => {
        const e = items.get(Number(x.detail.entitlement));
        return {
          id: Number(x.id),
          user: { id: x.target, name: x.name },
          purchase: x.detail.purchase,
          taintedCoins: x.detail.taintedCoins,
          createdAt: x.created_at,
          item: e ? itemOf(e, now) : null,
        };
      }),
    };
  },
};
