// Abonelik's renewal round (vip.mjs recheckSubscriptionsOnce) when many Google subscriptions sit on account hold or
// pause: those stay due (still renewing, up to 100 days) and are read again every round, at most ROUND_MAX (200) per
// round. The ones Google renews now (ending within the hour, or just ended) must come first, or a round full of held
// ones never reaches them and a paying subscriber's perks lapse. Its own file: 250 held rows would slow the timer
// tests in vip-subscription.test.mjs.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

const stores = await fakeStores();
const h = startApi({ ...stores.env, VIP_RECHECK_MIN: '0.01', GOOGLE_VOIDED_POLL_MIN: '0' });
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const DAY = 86_400_000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

describe('Abonelik yenileme turu', () => {
  test('askıdaki 250 abonelik turu doldurmaz: bitmek üzere olan ve az önce biten önce okunur, yenilenir', async () => {
    const held = await h.signUp('Askıdakiler');
    const soon = await h.signUp('Bitmek Üzere');
    const just = await h.signUp('Az Önce Biten');
    const tag = rnd(6);
    // On hold for three days or more (Google: ON_HOLD, renewing, its end in the past); last read an hour ago.
    const holds = Array.from({ length: 250 }, (_, i) => `hold${tag}x${i}xxxxxxxxxxxx`);
    for (const t of holds) stores.subs.set(t, { productId: 'vip_30d', expiry: Date.now() - 3 * DAY, state: 'SUBSCRIPTION_STATE_ON_HOLD', account: sha(held.user.id) });
    // Google renewed both: one ends in 20 minutes (last read at its previous renewal), one ended 10 minutes ago
    // (read in the last round, before Google had renewed it).
    const soonRef = `soon${tag}xxxxxxxxxxxxxxxx`;
    const justRef = `just${tag}xxxxxxxxxxxxxxxx`;
    for (const [t, u] of [
      [soonRef, soon],
      [justRef, just],
    ])
      stores.subs.set(t, { productId: 'vip_30d', expiry: Date.now() + 30 * DAY, account: sha(u.user.id) });
    const rows = [
      ...holds.map((r, i) => [held.user.id, r, 3 * 1440 + i, 60 + (i % 50)]),
      [soon.user.id, soonRef, -20, 7 * 1440],
      [just.user.id, justRef, 10, 25],
    ];
    // One statement: the round that reads them sees them all at once.
    await q(
      `INSERT INTO vip_subscriptions (user_id, platform, product_id, store_ref, order_id, expires_at, auto_renewing, checked_at)
       SELECT u, 'android', 'vip_30d', r, 'GPA.' || r, now() - e * interval '1 minute', true, now() - ck * interval '1 minute'
         FROM unnest($1::uuid[], $2::text[], $3::int[], $4::int[]) AS t(u, r, e, ck)`,
      [rows.map((x) => x[0]), rows.map((x) => x[1]), rows.map((x) => x[2]), rows.map((x) => x[3])],
    );
    const renewed = async () => (await q("SELECT count(*)::int AS n FROM vip_subscriptions WHERE store_ref = ANY($1) AND expires_at > now() + interval '1 day'", [[soonRef, justRef]]))[0].n === 2;
    const end = Date.now() + 30_000;
    while (!(await renewed()) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    assert.ok(await renewed(), 'ikisi de yenilendi');

    // The held ones come later in the same round: the first is waited for.
    const log = stores.subLog;
    const heldAt = () => log.findIndex((t) => t.startsWith(`hold${tag}`));
    const end1 = Date.now() + 30_000;
    while (heldAt() < 0 && Date.now() < end1) await new Promise((r) => setTimeout(r, 20));
    const firstHold = heldAt();
    assert.ok(firstHold >= 0, 'askıdakiler de okundu');
    assert.ok(log.indexOf(soonRef) < firstHold, `bitmek üzere olan askıdakilerden önce (${log.indexOf(soonRef)} / ${firstHold})`);
    assert.ok(log.indexOf(justRef) < firstHold, `az önce biten askıdakilerden önce (${log.indexOf(justRef)} / ${firstHold})`);
    const until = async (id) => (await q('SELECT vip_sub_until FROM users WHERE id = $1', [id]))[0].vip_sub_until;
    assert.ok((await until(soon.user.id)) > new Date(Date.now() + DAY), 'bitmek üzere olanın aboneliği uzadı');
    assert.ok((await until(just.user.id)) > new Date(Date.now() + DAY), 'az önce bitenin aboneliği uzadı');
    // Every held one is read too (the next round), and stays ended and still renewing. Waiting for it also lets the
    // rounds finish before the API stops.
    const heldRead = async () => (await q("SELECT bool_and(checked_at > now() - interval '5 minutes') AS ok FROM vip_subscriptions WHERE store_ref LIKE $1", [`hold${tag}%`]))[0].ok;
    const end2 = Date.now() + 30_000;
    while (!(await heldRead()) && Date.now() < end2) await new Promise((r) => setTimeout(r, 50));
    assert.ok(await heldRead(), 'askıdakilerin hepsi de okundu');
    const [hold] = await q("SELECT bool_and(expires_at < now()) AS ended, bool_and(auto_renewing) AS renewing FROM vip_subscriptions WHERE store_ref LIKE $1", [`hold${tag}%`]);
    assert.deepEqual(hold, { ended: true, renewing: true });
  });
});
