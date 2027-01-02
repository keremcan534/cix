// Ana panel › Ücretsiz verilen coin (free-coins.mjs): every free coin by its source, what is left of it, the diamonds it
// made, a paid game's wins apart with their stakes, Çantam's gifts; never a bought coin, a refund, a test purchase's extra
// coins or a Test hesabı's.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { PANEL_ROUTES } from '../panel.mjs';
import { GIFTS } from '../catalog.mjs';
import { FREE_SOURCES, itemValue } from '../free-coins.mjs';

// The rows are written straight in (each source as its module leaves it), not through the wallet: no money check.
const h = startApi({}, { moneyCheck: false });
const { call } = h;
const sql = (q, p) => h.sql.query(q, p);
let n = 0;

/** A coin lot and its ledger row, as creditCoins writes them; `remaining` what is still in the account. */
async function credit(user, channel, amount, reason, x = {}) {
  const ref = `fc-test-${++n}`;
  const at = x.at ?? 'now()';
  const lot = (
    await sql(
      `INSERT INTO coin_lots (user_id, channel, amount, remaining, lock_hours, purchase_id, source_lot, ref, created_at) VALUES ($1, $2, $3, $4, 0, $5, $6, $7, ${at}) RETURNING id`,
      [user, channel, amount, x.remaining ?? amount, x.purchaseId ?? null, x.sourceLot ?? null, ref],
    )
  ).rows[0].id;
  await sql(`INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, created_at) VALUES ($1, 'coin', $2, $2, $3, $4, $5, ${at})`, [user, amount, reason, ref, channel]);
  return lot;
}
const diamonds = (user, lot, amount, status = 'active', gift = null) =>
  sql("INSERT INTO diamond_locks (user_id, amount, channel, unlock_at, coin_lot, ref, status, gift_event) VALUES ($1, $2, 'x', now(), $3, $4, $5, $6)", [user, amount, lot, `dl-${++n}`, status, gift]);

describe('Ücretsiz verilen coin', () => {
  test('kaynaklar, kalan, elmas, oyun ayrı; satın alınan, iade, test alımı ve test hesabı sayılmaz', async () => {
    assert.ok(PANEL_ROUTES.has('GET /api/admin/economy/free-coins'));
    const admin = await h.signUp('Yönetici');
    await sql("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const a = (await h.signUp('Ayşe')).user.id;
    const b = (await h.signUp('Berk')).user.id;
    const host = (await h.signUp('Yayıncı')).user.id;
    const tester = (await h.signUp('Deneme')).user.id;

    const welcome = await credit(a, 'hosgeldin', 100, 'Hoş geldin hediyesi', { remaining: 40 });
    // A 100-coin gift, 60 of it from the welcome coins: the agency's half and the BD's 10 % of it follow the 60.
    const agency = (await sql("INSERT INTO agencies (code, name, level, owner_id, status) VALUES ('FCAJ01', 'Ajans', 1, $1, 'approved') RETURNING id", [b])).rows[0].id;
    const giftEv = (await sql("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, ref) VALUES ($1, $2, 'g', 1, 100, 100, 'fc-g1') RETURNING id", [a, host])).rows[0].id;
    const income = (await sql("INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, calc_status) VALUES ($1, 'gift', $2, 100, 'done') RETURNING id", [host, `gift:${giftEv}`])).rows[0].id;
    const com = (
      await sql(
        `INSERT INTO agency_commissions (income_event_id, txn, streamer_id, agency_id, top_agency_id, chain, base_diamonds, income_type, pool_cap, total_rate, agency_rate, agency_amount, usd, period, rule_version, occurred_at)
         VALUES ($1, 'fc-t', $2, $3, $3, ARRAY[$3]::uuid[], 100, 'gift', 0.5, 0.5, 0.5, 50, 0.05, '2026-12', 'v1', now()) RETURNING id`,
        [income, host, agency],
      )
    ).rows[0].id;
    await sql("INSERT INTO bd_ledger (bd_id, agency_id, commission_id, basis, rate, amount, period) VALUES ($1, $2, $3, 100, 0.1, 10, '2026-12')", [b, agency, com]);
    await diamonds(host, welcome, 60, 'active', giftEv);
    await diamonds(host, welcome, 5, 'reversed'); // taken back by a refund: not diamonds any more
    await credit(b, 'hosgeldin', 100, 'Hoş geldin hediyesi');
    await credit(a, 'davet', 200, 'Davet ödülü: arkadaşın katıldı');
    await credit(a, 'gorev', 30, 'Aile sandığı: Bronz', { remaining: 30 });
    await credit(b, 'odul', 25, 'Görev ödülü: 1 görüntülü arama yap', { remaining: 0 });
    const rocket = await credit(b, 'ugurlu', 460, 'Oda roketi Lv.2 ödülü', { remaining: 60 });
    await diamonds(host, rocket, 400);
    // This week's bonus: 120 on 600 earned (20 %), of which 30 taken back by a refund: 15 % of each free diamond.
    const week = "(date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul'))::date";
    await sql(`INSERT INTO host_bonus_runs (week_start, is_on, tiers) VALUES (${week}, true, '[]') ON CONFLICT DO NOTHING`);
    await sql(`INSERT INTO host_bonuses (user_id, week_start, kind, agency_id, earned, tier_from, bonus, ref, refund_taken) VALUES ($1, ${week}, 'agency', $2, 600, 500, 120, 'fc-hb', 30)`, [host, agency]);
    await credit(a, 'ugurlu', 900, 'Şanslı ödülü: Kayan Yıldız (Şanslı)', { remaining: 100 });
    await credit(b, 'oyun', 1250, 'Zeus kazancı', { remaining: 0 });
    // A purchase's extra coins count; a test purchase's never.
    const buy = async (platform, sandbox, t) => (await sql("INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, status, sandbox) VALUES ($1, $2, 'coins_1000', $3, 1000, 'credited', $4) RETURNING id", [a, platform, t, sandbox])).rows[0].id;
    await credit(a, 'bonus', 250, 'Jeton satın alma (+250 hediye jeton)', { purchaseId: await buy('android', false, 'fc-t1') });
    await credit(a, 'bonus', 999, 'Jeton satın alma (+999 hediye jeton)', { purchaseId: await buy('android', true, 'fc-t2') });
    // Not free: bought coins, Çevir, a refund given back on a free channel (the same coins again).
    await credit(a, 'google', 5000, 'Jeton satın alma');
    await credit(a, 'cevir', 700, 'Elmastan çevrildi');
    await credit(a, 'hosgeldin', 100, 'Mesaj ücreti iadesi (zamanında cevap gelmedi)', { sourceLot: welcome });
    // Before this month: only in `all`.
    await credit(b, 'davet', 200, 'Davet ödülü: davetle katıldın', { at: "'2000-01-15T12:00:00Z'" });
    // A Test hesabı's coins: apart.
    await credit(tester, 'hosgeldin', 100, 'Hoş geldin hediyesi');
    // Şanslı hediye's stakes.
    await sql("INSERT INTO lucky_sends (user_id, ref, gift_id, count, recipients, unit_price, cost, shared, payout, draws, config_version, odds) VALUES ($1, 'ls1', 'g', 1, $2, 1200, 1200, 120, 900, '{0}', 1, '{}')", [a, [host]]);
    // Çantam: 3 given, 1 sent on (its gift event's coins).
    const [gid, gift] = [...GIFTS.entries()].find(([, g]) => g.price > 0 && !g.id.startsWith('bond'));
    await sql("INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref) VALUES ($1, $2, 3, 'call_task', 'bp1')", [b, gid]);

    const no = (await sql('SELECT public_no FROM users WHERE id = $1', [tester])).rows[0].public_no;
    const [, view] = await call('GET', '/api/admin/live-settings', null, admin.session);
    const [set, why] = await call('POST', '/api/admin/live-settings', { changes: { test_ids: String(no), coin_value_tl: 200 }, reason: 'Test', baseV: view.v, confirm: true }, admin.session);
    assert.equal(set, 200, JSON.stringify(why));

    const get = async (period) => {
      const [st, j] = await call('GET', `/api/admin/economy/free-coins${period ? `?period=${period}` : ''}`, null, admin.session);
      assert.equal(st, 200, JSON.stringify(j));
      return j;
    };
    const d = await get('month');
    assert.equal(d.period, 'month');
    assert.equal(d.value.coinTl, 200);
    assert.deepEqual(d.sources.map((x) => x.key), FREE_SOURCES.map(([k]) => k));
    const by = Object.fromEntries(d.sources.map((x) => [x.key, x]));
    assert.deepEqual([by.welcome.coins, by.welcome.left, by.welcome.spent, by.welcome.diamonds, by.welcome.people, by.welcome.count], [200, 140, 60, 60, 2, 2]);
    assert.deepEqual([by.invite.coins, by.family.coins, by.task.coins, by.rocket.coins, by.rocket.diamonds, by.purchase.coins], [200, 30, 25, 460, 400, 250]);
    assert.deepEqual([by.lucky.coins, by.lucky.group, by.game.coins, by.game.group], [900, 'play', 1250, 'play']);
    assert.equal(by.welcome.tl, 40);
    // Cost: the 60 diamonds, the agency's 30 and the BD's 6 of them, 9 of the bonus (15 %); the rocket's 400 and 60.
    assert.deepEqual(by.welcome.cost.parts, { diamonds: 60, agency: 30, bd: 6, bonus: 9 });
    assert.deepEqual(by.rocket.cost.parts, { diamonds: 400, agency: 0, bd: 0, bonus: 60 });
    assert.deepEqual([d.totals.gift.cost.diamonds, d.totals.gift.cost.tl, d.totals.gift.cost.partsTl.agency], [565, 28.6, 1.52]);
    // Given away: 200 + 200 + 30 + 25 + 460 + 250 = 1.165 coins, 233 TL at 200 TL per 1.000.
    assert.deepEqual([d.totals.gift.coins, d.totals.gift.left, d.totals.gift.diamonds, d.totals.gift.tl, d.totals.gift.people], [1165, 680, 460, 233, 2]);
    assert.deepEqual([d.totals.play.coins, d.totals.all.coins], [2150, 3315]);
    assert.deepEqual(d.play.lucky, { won: 900, staked: 1200, net: 300 });
    assert.deepEqual(d.play.game, { won: 1250, staked: 0, net: -1250 });
    assert.deepEqual([d.items.backpack.given, d.items.backpack.givenCoins, d.items.backpack.sent], [3, 3 * gift.price, 0]);
    assert.deepEqual(d.test, { people: 1, coins: 100, ids: 1 });
    assert.equal(d.days.length, 1);
    assert.deepEqual([d.days[0].gift, d.days[0].play], [1165, 2150]);

    const all = await get('all');
    assert.equal(all.totals.gift.coins, 1365);
    assert.equal(all.days.length, 2);
    assert.equal((await get('')).period, 'month');
    assert.equal((await get('today')).totals.gift.coins, 1165);

    const [bad, why2] = await call('GET', '/api/admin/economy/free-coins?period=year', null, admin.session);
    assert.deepEqual([bad, why2.error], [400, 'Dönem today, week, month ya da all olmalı']);
    const [no403] = await call('GET', '/api/admin/economy/free-coins', null, (await h.signUp('Biri')).session);
    assert.equal(no403, 403);
  });

  test('eşya değeri: Çarşı fiyatı, başka gün sayısına oranla', () => {
    assert.equal(itemValue({ price: 700, days: 7 }, 7), 700);
    assert.equal(itemValue({ price: 700, days: 7 }, 1), 100);
    assert.equal(itemValue({ price: 500, days: null }, 3), 500);
    assert.equal(itemValue(undefined, 3), 0);
  });
});
