// Panel › Kullanıcılar › Kişi kartı (user-card.mjs): one person's levels by the live Seviye ayarları, ties, money,
// loads, sanctions and checks in one read, admins only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

// The test writes purchases, transfers and a tally straight into the tables: no flow's money moved.
const h = startApi({}, { moneyCheck: 'why' });
const { call } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const q = (sql, args) => h.sql.query(sql, args).then((r) => r.rows);

describe('Kişi kartı', () => {
  test('yalnız yönetici; bilinmeyen kişi 404', async () => {
    const u = await h.signUp('Kart Sıradan');
    const mod = await h.account('Kart Moderatör', 'moderator');
    assert.equal((await call('GET', `/api/admin/users/card?id=${u.user.id}`, null, u.session))[0], 403);
    assert.equal((await call('GET', `/api/admin/users/card?id=${u.user.id}`, null, mod.session))[0], 403);
    const admin = await h.account('Kart Yöneticisi', 'admin');
    assert.equal((await call('GET', '/api/admin/users/card?id=00000000-0000-4000-8000-000000000000', null, admin.session))[0], 404);
    assert.equal((await call('GET', '/api/admin/users/card?id=abc', null, admin.session))[0], 400);
  });

  test('seviyeler canlı ayarlardan; rütbe, VIP, oda, aile, yüklemeler, yaptırım, doğrulama', async () => {
    const admin = await h.account(`Kart Yöneticisi ${rnd(3)}`, 'admin');
    const p = await h.signUp('Kart Kişi');
    const id = p.user.id;
    const partnerless = await ok(call('GET', `/api/admin/users/card?id=${id}`, null, admin.session), 'boş kart');
    assert.equal(partnerless.room, null);
    assert.equal(partnerless.ties.family, null);
    assert.equal(partnerless.ties.relationship, null);
    assert.equal(partnerless.levels.noble.tier, 0);
    assert.equal(partnerless.levels.noble.status, 'none');
    assert.equal(partnerless.loads.total.count, 0);
    assert.deepEqual(partnerless.sanctions.live, []);

    // Yankı's levels as the panel saved them (not the compiled table): 1.200 points sit at a level of the new steps.
    const levels = await ok(call('GET', '/api/admin/levels', null, admin.session), 'ayarlar');
    const charm = levels.systems.find((x) => x.system === 'charm');
    const doc = structuredClone(charm.doc);
    doc.levels = doc.levels.map((l) => ({ ...l, points: l.level === 0 ? 0 : l.level * 1000 }));
    let [st, j] = await call('POST', '/api/admin/levels/save', { system: 'charm', doc, rev: charm.rev }, admin.session);
    if (st === 409 && j.code === 'confirm') [st, j] = await call('POST', '/api/admin/levels/save', { system: 'charm', doc, rev: charm.rev, confirm: true }, admin.session);
    assert.equal(st, 200, j.error);
    const wealthDoc = levels.systems.find((x) => x.system === 'wealth').doc;
    const roomDoc = levels.systems.find((x) => x.system === 'room').doc;
    const vipDoc = levels.systems.find((x) => x.system === 'vip').doc;
    const nobleDoc = levels.systems.find((x) => x.system === 'noble').doc;

    // Points as the ledger's kept totals (wealth-points.mjs points_tally), VIP and room points on the account.
    await q('INSERT INTO points_tally (user_id, upto, wealth, charm, refunded, rule) VALUES ($1, 0, $2, 1200, 0, 4)', [id, wealthDoc.levels[3].points + 7]);
    // A VIP month running (vip-month.mjs): judged at VIP 1 next month; nothing loaded in it yet.
    await q(
      `UPDATE users SET svip_xp = $2, room_xp = $3, vip_period_start = now(), vip_eval_at = now() + interval '20 days', vip_period_level = 1, vip_first = false, vip_misses = 0
        WHERE id = $1`,
      [id, vipDoc.levels[1].points + 5, roomDoc.levels[2].points + 3],
    );
    await q("INSERT INTO rooms (owner, title) VALUES ($1, 'Kartın odası')", [id]);
    await q(
      `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, actor)
       VALUES ($1, 'noble-2', 'noble', 2, 0, now(), now() + interval '10 days', 'admin', $2, $3)`,
      [id, `admin:${rnd(8)}`, admin.user.id],
    );
    const leader = await h.signUp('Kart Reis');
    const [fam] = await q('INSERT INTO families (name, leader) VALUES ($1, $2) RETURNING id', [`Kart Ailesi ${rnd(3)}`, leader.user.id]);
    await q("INSERT INTO family_members (user_id, family_id, role) VALUES ($1, $2, 'member')", [id, fam.id]);
    // Loads: a Google Play purchase, a card (web store) one, a refunded and a sandbox one; a Jeton Noktası sale.
    const buy = (platform, coins, tl, extra = '') =>
      q(`INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, price_tl${extra ? ', status, sandbox' : ''}) VALUES ($1, $2, 'p', $3, $4, $5${extra})`, [id, platform, rnd(12), coins, tl]);
    await buy('android', 1000, 220);
    await buy('android', 5000, 1000);
    await buy('web', 2000, 400);
    await buy('android', 9000, 1800, ", 'refunded', false");
    await buy('android', 7000, 1400, ", 'credited', true");
    const bank = await h.account('Kart Bankası', 'coins_bank');
    await q("INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, actor, ref) VALUES ('bank_sale', $1, $2, 3000, 600, $1, $3)", [bank.user.id, id, rnd(10)]);
    await h.credit(id, 6200, { channel: 'google' });
    await h.credit(id, 1500, { channel: 'jeton_noktasi' });
    await h.credit(id, 40, { currency: 'diamond' });
    await ok(call('POST', '/api/admin/ban', { user: id, days: 3, reason: 'spam' }, admin.session), 'askı');

    const c = await ok(call('GET', `/api/admin/users/card?id=${id}`, null, admin.session), 'kart');
    assert.equal(c.user.id, id);
    assert.match(c.user.publicNo, /^\d+$/);
    assert.ok(c.user.createdAt && c.user.lastSeenAt, 'açılış ve son görülme');
    // Rütbe: the tier's name as Seviye ayarları set it, and its end.
    assert.equal(c.levels.noble.tier, 2);
    assert.equal(c.levels.noble.name, nobleDoc.levels.find((l) => l.level === 2).name);
    assert.equal(c.levels.noble.status, 'active');
    assert.ok(Math.abs(new Date(c.levels.noble.until) - Date.now() - 10 * 86_400_000) < 120_000, 'bitiş');
    // VIP: level 2 by its points, the next level's missing points.
    assert.equal(c.levels.vip.level, 2);
    assert.equal(c.levels.vip.points, vipDoc.levels[1].points + 5);
    assert.equal(c.levels.vip.next.need, vipDoc.levels[2].points - vipDoc.levels[1].points - 5);
    assert.deepEqual([c.levels.vip.month.periodLevel, c.levels.vip.month.points, c.levels.vip.month.keep], [1, 0, vipDoc.levels[0].keep], 'ayın koruma tutarı canlı ayardan');
    assert.equal(c.levels.vip.month.protection.bought, false);
    // Yankı by the saved steps: 1.200 points is Lv.1, Lv.2 at 2.000.
    assert.deepEqual([c.levels.charm.level, c.levels.charm.points, c.levels.charm.next], [1, 1200, { level: 2, points: 2000, need: 800 }]);
    const w = wealthDoc.levels[3];
    assert.deepEqual([c.levels.wealth.level, c.levels.wealth.points, c.levels.wealth.next.need], [w.level, w.points + 7, wealthDoc.levels[4].points - w.points - 7]);
    assert.ok(c.levels.wealth.group, 'Cömertlik grubunun adı');
    // Oda: Lv.3 by the live room levels; the timed ban only rests it (sanctions.mjs takeEffect), not closed for good.
    assert.deepEqual([c.room.level, c.room.open, c.room.title, c.room.code], [3, true, 'Kartın odası', c.user.publicNo]);
    assert.equal(c.room.next.need, roomDoc.levels[3].points - roomDoc.levels[2].points - 3);
    assert.equal(c.ties.family.name.startsWith('Kart Ailesi'), true);
    assert.equal(c.ties.family.rankName, 'Aile Üyesi');
    // Money: the balance by channel; the loads with their totals (refunded and sandbox ones left out of the totals).
    assert.equal(c.wallet.coins, c.wallet.channels.reduce((s, x) => s + x.remaining, 0));
    assert.equal(c.wallet.channels.find((x) => x.channel === 'google').remaining, 6200);
    assert.equal(c.wallet.channels.find((x) => x.channel === 'jeton_noktasi').label, 'Coins Bank');
    assert.equal(c.wallet.diamonds, 40);
    assert.deepEqual([c.loads.google.count, c.loads.google.coins, c.loads.google.tl, c.loads.google.refunded], [2, 6000, 1220, 1]);
    assert.deepEqual([c.loads.web.count, c.loads.web.coins, c.loads.web.tl], [1, 2000, 400]);
    assert.deepEqual([c.loads.jetonNoktasi.count, c.loads.jetonNoktasi.coins, c.loads.jetonNoktasi.tl], [1, 3000, 600]);
    assert.deepEqual(c.loads.total, { count: 4, coins: 11000, tl: 2220 });
    // The running ban, by its label and end.
    assert.equal(c.sanctions.live.length, 1);
    assert.equal(c.sanctions.live[0].type, 'account_ban');
    assert.equal(c.sanctions.count, 1);
    assert.deepEqual(c.verify, { face: null, id: null, badge: false, idVerified: false, genderVerified: false });
    // People by their own number only: no other account's server id anywhere in the card.
    const text = JSON.stringify(c);
    for (const other of [leader.user.id, bank.user.id, admin.user.id]) assert.ok(!text.includes(other), 'başkasının sunucu kimliği yok');
  });
});
