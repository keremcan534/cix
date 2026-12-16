// Mağaza hediyesi (economy.mjs POST /api/shop/gift, migration 260) against a real Postgres: the payer's coins go as for
// a shop buy, the item into the recipient's Çantam (a term after theirs), and the recipient earns nothing at all; the
// refusals (self, blocked, deleted, not giftable, a VIP lock the payer lacks, moved price) move nothing; a replay is one
// gift; a deleted item and a store refund pay the payer back, never the recipient.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SVIP_XP } from '../catalog.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ TEST_TOPUP_DAILY: '10000000', LIVE_POLL_MS: '200', AGENCY_JOBS: '0' });
const { call, signUp } = h;
const DAY = 864e5;
const waitFor = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor: zaman doldu');
    await new Promise((r) => setTimeout(r, 100));
  }
};

const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j.error ?? ''}`);
  return j;
};
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const gift = (from, to, sku, price, days, extra = {}) => call('POST', '/api/shop/gift', { sku, to: to.user.id, price, days, ref: rnd(8), ...extra }, from.session);
const coins = async (u) => Number((await q('SELECT coins FROM users WHERE id = $1', [u.user.id]))[0].coins);
const rows = (u) => q('SELECT * FROM entitlements WHERE user_id = $1 ORDER BY id', [u.user.id]);
async function person(name, amount = 0) {
  const u = await signUp(name);
  if (amount) await h.credit(u.user.id, amount, { channel: 'test' });
  return u;
}
/** Everything that would be earnings: diamonds, diamond locks, ledger rows of any currency, income and gift events. */
async function earnings(u) {
  const [x] = await q(
    `SELECT u.diamonds, u.coins,
            (SELECT count(*) FROM ledger WHERE user_id = u.id)::int AS ledger,
            (SELECT count(*) FROM diamond_locks WHERE user_id = u.id)::int AS locks,
            (SELECT count(*) FROM income_events WHERE streamer_id = u.id)::int AS income,
            (SELECT count(*) FROM gift_events WHERE recipient = u.id)::int AS gifts
       FROM users u WHERE u.id = $1`,
    [u.user.id],
  );
  return x;
}

describe('Mağaza hediyesi', () => {
  test('ödeyenden jeton düşer, eşya alıcının çantasına gider; alıcıya hiçbir kazanç yazılmaz', async () => {
    const a = await person('Hediye Eden', 5000);
    const b = await person('Hediye Alan');
    const before = await earnings(b);
    const j = await ok(gift(a, b, 'fr-silver', 800, 30, { note: 'İyi kullan' }), 'hediye');
    assert.equal(j.replay, false);
    assert.equal(j.gift.to, b.user.id);
    assert.equal(await coins(a), 4200);
    // The recipient: an item and nothing else; not a coin, a diamond, a lock, an income or gift event, a ledger row.
    assert.deepEqual(await earnings(b), before);
    const [e] = await rows(b);
    assert.deepEqual([e.sku, e.source, e.giver, e.note, Number(e.price)], ['fr-silver', 'gift', a.user.id, 'İyi kullan', 800]);
    assert.ok(Math.abs(new Date(e.ends_at) - Date.now() - 30 * DAY) < 60_000);
    assert.equal((await rows(a)).length, 0, 'ödeyende eşya yok');
    // The payer's ledger row: a shop spend, no counterparty (nothing reads it as a gift that earns).
    const [l] = await q("SELECT amount, reason, counterparty, detail FROM ledger WHERE user_id = $1 AND currency = 'coin' AND amount < 0", [a.user.id]);
    assert.deepEqual([Number(l.amount), l.counterparty, l.detail.giftTo, l.detail.sku], [-800, null, b.user.id, 'fr-silver']);
    assert.match(l.reason, /^Mağaza hediyesi: /);
    // Not worn for them: they choose.
    assert.equal((await q('SELECT equipped FROM users WHERE id = $1', [b.user.id]))[0].equipped.frame, undefined);
    // Their Çantam says where it came from (new apps), an older app reads it as Çarşı's.
    const eco = await ok(call('GET', '/api/economy', null, b.session));
    const item = eco.items.find((x) => x.sku === 'fr-silver');
    assert.deepEqual([item.source, item.origin], ['gift', 'Hediye Eden']);
    // A card in their chat, the note under it, and a notice with a push.
    const [m] = await q('SELECT body, card, source FROM messages WHERE sender = $1 AND recipient = $2', [a.user.id, b.user.id]);
    assert.equal(m.card.kind, 'shopGift');
    assert.deepEqual([m.card.sku, m.card.days, m.card.note], ['fr-silver', 30, 'İyi kullan']);
    assert.match(m.body, /30 günlük .* hediye etti/);
    const n = await waitFor(async () => (await q("SELECT title, body, link FROM team_notices WHERE target = $1 AND category = 'bag_gift'", [b.user.id]))[0]);
    assert.equal(n.link, '/canta');
    assert.match(n.body, /Hediye Eden sana 30 günlük/);
    // Cömertlik counts it for the payer as any shop spend (bought coins).
    const me = await ok(call('GET', '/api/me', null, a.session));
    assert.equal(me.wealthXp ?? me.user?.wealthXp, 800);
  });

  test('bir süre seçeneği (7 gün) o fiyattan; alıcıda varsa süresi uzar', async () => {
    const a = await person('Süre Seçen', 5000);
    const b = await person('Süresi Uzayan', 2000);
    await ok(call('POST', '/api/shop/buy', { sku: 'fr-silver', price: 800, days: 30, ref: rnd(8) }, b.session), 'kendi alır');
    const cat = await ok(call('GET', '/api/catalog?shop=1&shopfree=1', null, a.session));
    const silver = cat.shop.items.find((x) => x.sku === 'fr-silver');
    const seven = silver.plans.find((p) => p.days === 7);
    await ok(gift(a, b, 'fr-silver', seven.price, 7), '7 gün');
    assert.equal(await coins(a), 5000 - seven.price);
    const eco = await ok(call('GET', '/api/economy', null, b.session));
    const until = new Date(eco.items.find((x) => x.sku === 'fr-silver').until).getTime();
    assert.ok(Math.abs(until - Date.now() - 37 * DAY) < 120_000, 'kendi 30 günü + 7 gün');
  });

  test('ret: kendine, engelli, silinmiş hesap, hediye edilemeyen tür, düşük fiyat, süre yok, ücretsiz; hiçbir şey kıpırdamaz', async () => {
    const a = await person('Reddedilen', 50_000);
    const b = await person('Engelleyen');
    const gone = await person('Giden Hesap');
    await q('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [b.user.id, a.user.id]);
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.user.id]);
    const c = await person('Normal Alıcı');
    const tries = [
      [gift(a, a, 'fr-silver', 800, 30), 400, 'self'],
      [gift(a, b, 'fr-silver', 800, 30), 403, 'blocked'],
      [gift(a, gone, 'fr-silver', 800, 30), 404, 'gone_user'],
      [gift(a, c, 'noble-1', 99_999, 30), 409, 'not_giftable'],
      [gift(a, c, 'fr-silver', 100, 30), 409, 'price_changed'],
      [gift(a, c, 'fr-silver', 800, 30, { note: 'ara beni 0532 123 45 67' }), 400, 'contact'],
    ];
    for (const [p, st, code] of tries) {
      const [s, j] = await p;
      assert.deepEqual([s, j.code], [st, code], j.error);
    }
    const [s2] = await call('POST', '/api/shop/gift', { sku: 'fr-silver', to: c.user.id, price: 800, ref: rnd(8) }, a.session);
    assert.equal(s2, 400, 'süre gönderilmezse');
    // The other way round too: the blocked person may not give to whoever blocked them, nor they to the blocked one.
    await h.credit(b.user.id, 2000, { channel: 'test' });
    assert.equal((await gift(b, a, 'fr-silver', 800, 30))[1].code, 'blocked');
    assert.equal(await coins(a), 50_000);
    assert.equal((await rows(c)).length + (await rows(b)).length + (await rows(gone)).length + (await rows(a)).length, 0);
  });

  test('VIP: mağazada VIP ile açılan eşyayı yalnız o seviyedeki gönderen hediye eder; alıcının VIP olması gerekmez, takmak için gerekir', async () => {
    const a = await person('VIP Değil', 20_000);
    const b = await person('Sıradan Alıcı');
    const [st, j] = await gift(a, b, 'fr-crown-silver', 4000, 30);
    assert.deepEqual([st, j.code], [403, 'vip_required']);
    assert.equal(await coins(a), 20_000);
    // The recipient's level never helps.
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [b.user.id, SVIP_XP[9]]);
    assert.equal((await gift(a, b, 'fr-crown-silver', 4000, 30))[1].code, 'vip_required');
    await q('UPDATE users SET svip_xp = 0 WHERE id = $1', [b.user.id]);
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [a.user.id, SVIP_XP[9]]);
    await ok(gift(a, b, 'fr-crown-silver', 4000, 30), 'VIP gönderen');
    // Theirs in Çantam, but worn only at its VIP level, as if bought (vip-lapse.mjs, owners 16 Dec 2026).
    const [st2, j2] = await call('POST', '/api/shop/equip', { slot: 'frame', sku: 'fr-crown-silver' }, b.session);
    assert.deepEqual([st2, j2.code], [403, 'vip_required']);
    assert.ok((await rows(b)).length, 'Çantam’da durur');
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [b.user.id, SVIP_XP[9]]);
    await ok(call('POST', '/api/shop/equip', { slot: 'frame', sku: 'fr-crown-silver' }, b.session), 'seviye gelince takar');
  });

  test('kalıcı eşya alıcıda zaten varsa "owned"; aynı ref tek hediye (replay)', async () => {
    const a = await person('Kalıcı Veren', 50_000);
    const b = await person('Kalıcı Sahibi');
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [a.user.id, SVIP_XP[9]]);
    const ref = rnd(8);
    const send = () => call('POST', '/api/shop/gift', { sku: 'fr-gold', to: b.user.id, price: 2500, days: 0, ref }, a.session);
    const [x, y] = await Promise.all([send(), send()]);
    assert.deepEqual([x[0], y[0]], [200, 200]);
    assert.deepEqual([x[1].replay, y[1].replay].sort(), [false, true]);
    assert.equal(await coins(a), 47_500);
    assert.equal((await rows(b)).length, 1);
    assert.equal((await q('SELECT count(*)::int AS n FROM messages WHERE sender = $1', [a.user.id]))[0].n, 1, 'tek kart');
    const [st, j] = await gift(a, b, 'fr-gold', 2500, 0);
    assert.deepEqual([st, j.code], [409, 'owned']);
    assert.equal(await coins(a), 47_500);
    // Someone else's ref under this payer isn't a gift's replay.
    const other = rnd(8);
    await ok(call('POST', '/api/shop/buy', { sku: 'fr-silver', price: 800, ref: other }, a.session), 'kendine');
    const [s3] = await call('POST', '/api/shop/gift', { sku: 'fr-silver', to: b.user.id, price: 800, days: 30, ref: other }, a.session);
    assert.equal(s3, 409);
  });

  test('panel: "Hediye edilebilir" kapalıyken hediye edilmez, kendine alınır; katalog noGift der', async () => {
    const admin = await h.account('Mağaza Hediye Yöneticisi', 'admin');
    const a = await person('Kapalı Veren', 5000);
    const b = await person('Kapalı Alıcı');
    const up = await ok(call('POST', '/api/admin/shop/update', { id: 'fr-frost', giftable: false }, admin.session), 'kapat');
    assert.equal(up.item.giftable, false);
    await waitFor(async () => (await call('GET', '/api/catalog?shop=1&shopfree=1', null, a.session))[1].shop.items.find((x) => x.sku === 'fr-frost')?.noGift);
    assert.equal((await gift(a, b, 'fr-frost', 1200, 30))[1].code, 'not_giftable');
    await ok(call('POST', '/api/shop/buy', { sku: 'fr-frost', price: 1200, days: 30, ref: rnd(8) }, a.session), 'kendine alır');
    // Not a yes/no: refused.
    const [st] = await call('POST', '/api/admin/shop/update', { id: 'fr-frost', giftable: 'evet' }, admin.session);
    assert.equal(st, 400);
    await ok(call('POST', '/api/admin/shop/reset', { id: 'fr-frost', fields: ['giftable'] }, admin.session), 'geri');
    const audit = await q("SELECT detail FROM audit_events WHERE action = 'shop.update' AND detail->>'item' = 'fr-frost' ORDER BY id DESC LIMIT 1");
    assert.equal(audit[0].detail.after.giftable, false);
  });

  test('silinen eşya: kalan kısmın jetonu ödeyene döner, alıcıya jeton gitmez; mağaza iadesi hediyeyi geri alır', async () => {
    const admin = await h.account('Silen Yönetici', 'admin');
    const item = (await ok(call('POST', '/api/admin/shop', { kind: 'bubble', name: `Hediye Balonu ${rnd(3)}`, price: 3000, days: 30, look: { colors: ['#0f172a', '#1e3a8a'] } }, admin.session), 'balon')).item;
    const a = await person('Silinende Ödeyen', 10_000);
    const b = await person('Silinende Alan');
    await waitFor(async () => (await call('GET', '/api/catalog?shop=1&shopfree=1', null, a.session))[1].shop.items.some((x) => x.sku === item.id));
    await ok(gift(a, b, item.id, 3000, 30), 'hediye');
    const before = await earnings(b);
    await ok(call('POST', '/api/admin/shop/delete', { id: item.id }, admin.session), 'sil');
    assert.ok((await coins(a)) > 9_900, 'ödeyen geri aldı');
    assert.deepEqual(await earnings(b), before, 'alıcıya jeton yok');
    assert.ok((await rows(b))[0].revoked_at);
    await waitFor(async () => (await q('SELECT 1 FROM team_notices WHERE target = $1 AND ref = $2', [b.user.id, `itemdel:${item.id}`]))[0]);
  });

  test('mağaza iadesi: hediyeyi ödeyen jetonlar iade edilince hediye alıcıdan geri alınır', async () => {
    const admin = await h.account('İade Yöneticisi', 'admin');
    const a = await signUp('İade Eden Ödeyen');
    const b = await person('İadede Alan');
    await ok(call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_5000', transactionId: rnd(8) }, a.session), 'jeton alır');
    await ok(gift(a, b, 'fr-silver', 800, 30), 'hediye');
    const before = await earnings(b);
    const p = (await q('SELECT id FROM purchases WHERE user_id = $1', [a.user.id]))[0];
    await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session), 'iade');
    assert.equal((await rows(b))[0].revoked_why, 'iade');
    assert.deepEqual(await earnings(b), before);
  });

  test('panel: satış raporu Kendine / Hediye ayırır; kişinin kaydında verdiği ve aldığı hediyeler', async () => {
    const admin = await h.account('Rapor Yöneticisi', 'admin');
    const a = await person('Raporlu Veren', 10_000);
    const b = await person('Raporlu Alan');
    const before = await ok(call('GET', '/api/admin/shop/sales?days=1', null, admin.session));
    const was = before.items.find((x) => x.sku === 'fr-rose') ?? { own: { count: 0, coins: 0 }, gift: { count: 0, coins: 0 } };
    await ok(call('POST', '/api/shop/buy', { sku: 'fr-rose', price: 1200, days: 30, ref: rnd(8) }, a.session), 'kendine');
    await ok(gift(a, b, 'fr-rose', 1200, 30, { note: 'Senin için' }), 'hediye');
    const now = await ok(call('GET', '/api/admin/shop/sales?days=1', null, admin.session));
    const rose = now.items.find((x) => x.sku === 'fr-rose');
    assert.deepEqual([rose.own.count - was.own.count, rose.gift.count - was.gift.count, rose.gift.coins - was.gift.coins], [1, 1, 1200]);
    assert.equal(now.total.gift.count - before.total.gift.count, 1);
    assert.equal((await call('GET', '/api/admin/shop/sales?days=1', null, a.session))[0], 403);
    const ga = (await ok(call('GET', `/api/admin/economy/user?id=${a.user.id}`, null, admin.session))).shopGifts;
    assert.deepEqual([ga.given.length, ga.received.length, ga.given[0].to.name, ga.given[0].note, ga.given[0].days], [1, 0, 'Raporlu Alan', 'Senin için', 30]);
    const gb = (await ok(call('GET', `/api/admin/economy/user?id=${b.user.id}`, null, admin.session))).shopGifts;
    assert.deepEqual([gb.given.length, gb.received.length, gb.received[0].from.name], [0, 1, 'Raporlu Veren']);
  });
});
