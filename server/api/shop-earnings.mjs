// Ana panel › Çarşı kazancı (owners, 2 Jan 2027: "çarşıda satılan ürünlerden kazançlarımızı göreceğimiz bir yer …
// açılış yaptığımız tarihten bu yana"): the coins people spent in Çarşı, since the opening or in a period, by item.
//
//   GET /api/admin/shop/earnings?period=all|today|yesterday|7d|30d|month   (admin; all by default)
//     → { period, from, to, totals, kinds, items, unsold, days, top }
//
// Read off the ledger, so it is every coin Çarşı took, as Jeton Ekonomisi counts it (coin-economy-rules.mjs kindSql
// spend:shop): frames, entry effects, bubbles, waves, emoji packs, Özel ID, Rütbe, seat colours, room looks and
// animations, VIP's protection period, bought for oneself or for someone else (Mağaza hediyesi). `spent` is before what
// was given back for an item staff removed (`refunded`, back:shop); `net` is what stayed. `sources` says what the net
// coins were: bought with money, turned from one's own diamonds, or given and won (free). The gifts people send, games,
// bonds and the Abonelik (real money, not coins) are not here. The Test hesapları and the team's test accounts are left
// out. `unsold`: what is on the shelf now for coins and nobody bought in the period. `all` starts at the ledger's first row, which is the opening. Read only; names and app IDs, never our ids.
import { HttpError, auth, db, publicNoOf } from './core.mjs';
import { PAID_CHANNELS, kindSql } from './coin-economy-rules.mjs';
import { notCrew } from './crew-rule.mjs';
import { SUMMARY_PERIODS } from './game-providers.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { shopCatalog } from './shop-items.mjs';

const TZ = 'Europe/Istanbul';
const PERIODS = Object.freeze({ all: ['coalesce((SELECT min(created_at) FROM ledger), now())', 'now()'], ...SUMMARY_PERIODS });
const KIND_NAME = Object.freeze({
  frame: 'Çerçeve', entry: 'Giriş efekti', ride: 'Giriş efekti', bubble: 'Sohbet balonu', wave: 'Ses dalgası', micfx: 'Mikrofon efekti', sticker: 'Çıkartma paketi',
  specialId: 'Özel ID', noble: 'Rütbe', seat: 'Koltuk rengi', decor: 'Oda süslemesi', roombg: 'Oda süslemesi', animation: 'Oda animasyonu', vip: 'VIP koruma dönemi',
});
const MAX_ITEMS = 300;
const MAX_TOP = 20;

/** Çarşı's rows of [$2, $3); the WHERE's first part is migration 364's index, word for word. */
const ROWS = `
  WITH r AS MATERIALIZED (
    SELECT g.id, g.user_id, g.amount, g.reason, g.created_at, g.channel, g.detail, ${kindSql('g')} AS what
      FROM ledger g
     WHERE g.currency = 'coin' AND g.detail ?| ARRAY['sku', 'decor', 'animation', 'seatColor', 'vipExtend', 'refundOf', 'refund']
       AND g.created_at >= $2 AND g.created_at < $3),
  s AS MATERIALIZED (
    SELECT r.id, r.user_id, r.amount, r.reason, r.created_at, r.detail ? 'giftTo' AS gift,
           (r.created_at AT TIME ZONE '${TZ}')::date AS day, r.what = 'back:shop' AS back,
           CASE WHEN r.detail ? 'sku' THEN coalesce(r.detail->>'kind', 'other') WHEN r.detail ? 'seatColor' THEN 'seat' WHEN r.detail ? 'decor' THEN 'decor'
                WHEN r.detail ? 'animation' THEN 'animation' WHEN r.detail ? 'vipExtend' THEN 'vip' ELSE 'other' END AS kind,
           coalesce(r.detail->>'sku', r.detail->>'seatColor', r.detail->>'decor', r.detail->>'animation', 'vip') AS item,
           CASE WHEN jsonb_typeof(r.detail->'lots') = 'array' THEN r.detail->'lots' ELSE jsonb_build_array(jsonb_build_object('channel', r.channel, 'amount', abs(r.amount))) END AS lots
      FROM r JOIN users u ON u.id = r.user_id
     WHERE r.what IN ('spend:shop', 'back:shop') AND NOT (coalesce(u.public_no::text, '') = ANY($1::text[])) AND ${notCrew('r.user_id')})`;
const list = (sql) => `(SELECT coalesce(json_agg(x), '[]'::json) FROM (${sql}) x)`;
const SUMMARY = `${ROWS}
  SELECT (SELECT json_build_object(
            'spent', coalesce(-sum(amount) FILTER (WHERE NOT back), 0), 'refunded', coalesce(sum(amount) FILTER (WHERE back), 0), 'count', count(*) FILTER (WHERE NOT back),
            'people', count(DISTINCT user_id) FILTER (WHERE NOT back), 'gift_count', count(*) FILTER (WHERE gift AND NOT back), 'gift_coins', coalesce(-sum(amount) FILTER (WHERE gift AND NOT back), 0)) FROM s) AS totals,
         ${list(`SELECT CASE WHEN l->>'channel' = ANY('{${PAID_CHANNELS.join(',')}}'::text[]) THEN 'paid' WHEN l->>'channel' IN ('cevir', 'bozdurma') THEN 'converted' ELSE 'free' END AS source,
                        sum((l->>'amount')::bigint * CASE WHEN s.back THEN -1 ELSE 1 END) AS coins FROM s, jsonb_array_elements(s.lots) l GROUP BY 1`)} AS sources,
         ${list(`SELECT kind, item, (array_agg(reason ORDER BY id DESC))[1] AS reason, count(*) AS count, count(DISTINCT user_id) AS people, -sum(amount) AS coins,
                        count(*) FILTER (WHERE gift) AS gifts, max(created_at) AS last FROM s WHERE NOT back GROUP BY kind, item`)} AS items,
         ${list(`SELECT day::text AS day, count(*) FILTER (WHERE NOT back) AS count, -sum(amount) AS net FROM s GROUP BY s.day ORDER BY s.day DESC`)} AS days,
         ${list(`SELECT u.public_no, u.name, t.coins, t.count FROM (SELECT user_id, -sum(amount) AS coins, count(*) AS count FROM s WHERE NOT back GROUP BY user_id) t
                   JOIN users u ON u.id = t.user_id ORDER BY t.coins DESC, u.public_no LIMIT ${MAX_TOP}`)} AS top`;

const n = (v) => Number(v ?? 0);
const kindName = (k) => (Object.hasOwn(KIND_NAME, k) ? KIND_NAME[k] : 'Diğer');
/** "Mağaza: Çita (30 gün)" → "Çita": the item as the buyer's history names it, by its latest sale. */
export const itemName = (reason) => String(reason ?? '').replace(/^[^:]+: /, '').replace(/ \(\d+ gün\)$/, '');

export const shopEarningRoutes = {
  async 'GET /api/admin/shop/earnings'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const period = url.searchParams.get('period') ?? 'all';
    if (!Object.hasOwn(PERIODS, period)) throw new HttpError(400, 'Dönem all, today, yesterday, 7d, 30d ya da month olmalı');
    const [from, to] = PERIODS[period];
    const range = (await db.query(`SELECT ${from} AS from_at, ${to} AS to_at`)).rows[0];
    const r = (await db.query(SUMMARY, [testIdsOf(live().testIds) ?? [], range.from_at, range.to_at])).rows[0];
    const t = r.totals;
    const src = Object.fromEntries(r.sources.map((x) => [x.source, n(x.coins)]));
    const items = r.items
      .map((x) => ({ id: `${x.kind}:${x.item}`, kind: x.kind, kindName: kindName(x.kind), name: itemName(x.reason), count: n(x.count), people: n(x.people), coins: n(x.coins), gifts: n(x.gifts), last: x.last }))
      .sort((a, b) => b.coins - a.coins || a.name.localeCompare(b.name, 'tr'));
    const kinds = new Map();
    for (const x of items) {
      const k = kinds.get(x.kindName) ?? { name: x.kindName, count: 0, coins: 0, items: 0 };
      kinds.set(x.kindName, { ...k, count: k.count + x.count, coins: k.coins + x.coins, items: k.items + 1 });
    }
    const sold = new Set(items.map((x) => x.id));
    const unsold = shopCatalog(live(), { free: true, looks: true })
      .items.filter((x) => !x.off && !x.soon && x.price > 0 && !sold.has(`${x.kind}:${x.sku}`))
      .map((x) => ({ id: `${x.kind}:${x.sku}`, name: x.name, kindName: kindName(x.kind), price: x.price, days: x.days ?? null }));
    return {
      period,
      from: range.from_at,
      to: range.to_at,
      totals: {
        spent: n(t.spent), refunded: n(t.refunded), net: n(t.spent) - n(t.refunded), count: n(t.count), people: n(t.people),
        gifts: { count: n(t.gift_count), coins: n(t.gift_coins) },
        sources: { paid: src.paid ?? 0, converted: src.converted ?? 0, free: src.free ?? 0 },
      },
      kinds: [...kinds.values()].sort((a, b) => b.coins - a.coins || a.name.localeCompare(b.name, 'tr')),
      items: items.slice(0, MAX_ITEMS),
      unsold,
      days: r.days.map((x) => ({ day: x.day, count: n(x.count), net: n(x.net) })),
      top: r.top.map((x) => ({ publicNo: publicNoOf(x), name: x.name ?? '', coins: n(x.coins), count: n(x.count) })),
    };
  },
};
