// Ekip test hesabı (crew.mjs, crew-rule.mjs, migration 315) on a server with real money only: who may be one, what each
// role opens, every way money leaves the app, the wall between test accounts and real people, and that nothing of theirs
// reaches a ranking, bonus, commission, count or the finance panel. Ending the test keeps the wall.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

// The finance panel's stand-in: keeps what it is sent.
const sentEvents = [];
const srv = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const { events } = JSON.parse(raw);
    sentEvents.push(...events);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ results: events.map((e) => ({ key: e.idempotency_key, status: 'created' })) }));
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
after(() => srv.close());

const KEY = 'k'.repeat(64);
const h = startApi({
  PANEL_API_KEY: KEY,
  ALLOW_TEST_TOPUP: '0',
  LOCK_DAYS_STORE: '0',
  AGENCY_JOBS: '0',
  HOST_BONUS_JOBS: '0',
  HOST_BONUS_TEST_CLOCK: '1',
  LIVE_POLL_MS: '200',
  FINANCE_API_KEY: 'fc_test_key',
  FINANCE_INGEST_URL: `http://127.0.0.1:${srv.address().port}/api/ingest/events`,
  FINANCE_SYNC_MS: '200',
  FINANCE_SYNC_LAG_S: '0',
});
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const one = async (sql, vals) => (await q(sql, vals))[0];
const got = async (p, code, what = '') => {
  const [st, j] = await p;
  assert.equal(st, code, `${what}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
};
const ref = () => `t${rnd(8)}`;
const until = async (fn, what, ms = 8000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 50))) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`zaman aşımı: ${what}`);
};
const SUPER = { id: 71, email: 'super@panel.test', name: 'Süper Kişi', role: 'super_admin', perms: ['app.users'] };
const OPS = { id: 72, email: 'ops@panel.test', name: 'Operasyon', role: 'operations_manager', perms: ['app.users'] };
async function panel(method, path, body, who = SUPER) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify(who)).toString('base64url') },
    body: body ? JSON.stringify(body) : undefined,
  });
  return [r.status, await r.json()];
}
const card = (id, who) => panel('GET', `/api/admin/crew/user?id=${id}`, null, who);
const make = (user, role, who, reason = 'Yayıncı ekranı denemesi') => panel('POST', '/api/admin/crew/account', { user, role, reason }, who);
const end = (user, who, reason = 'Deneme bitti') => panel('POST', '/api/admin/crew/account/end', { user, reason }, who);

/** An account signed up on phone `hw`, with short calls of its own. */
async function person(name, { hw = rnd(8), gender = null } = {}) {
  const j = await got(call('POST', '/api/auth/dev', { deviceKey: rnd(24), name, deviceInfo: { installId: rnd(20), hardwareId: hw, platform: 'android', model: 'Pixel 9', os: 'Android 15', app: '1.0.0' } }), 200, `kayıt ${name}`);
  const id = j.user.id;
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [id, gender]);
  const s = j.session;
  return { id, name, hw, session: s, get: (p) => call('GET', p, null, s), post: (p, b) => call('POST', p, b, s), patch: (p, b) => call('PATCH', p, b, s) };
}
const userOf = async (p) => (await got(p.get('/api/me'), 200, 'me')).user;
const CREW_HW = rnd(8);
/** An account on the team's phone, already a test account in `role`. */
async function tester(name, role = 'member', opts = {}) {
  const p = await person(name, { hw: CREW_HW, ...opts });
  await got(make(p.id, role), 200, `test hesabı ${name}`);
  return p;
}
/** `count` Taç (g5, 500 coins) in the allowed counts. */
async function gifts(from, to, count, more = {}) {
  for (const n of [50, 10, 5, 1]) for (; count >= n; count -= n) await got(from.post('/api/gifts/send', { to: to.id, giftId: 'g5', count: n, ref: ref(), ...more }), 200, 'hediye');
}
const wall = async (p, what) => assert.equal((await got(p, 403, what)).code, 'crew_wall', what);
const noCash = async (p, what) => {
  const j = await got(p, 403, what);
  assert.equal(j.code, 'crew_account', what);
  return j;
};
/** The VIP month job, run here on the test's own database. */
async function vipJobs() {
  Object.assign(process.env, h.env);
  return import('../vip-month.mjs');
}
const IBAN = { holder: 'Deneme Kişi', account: 'TR330006100519786457841326' };

let admin, bank, real, real2, t1, t2;

describe('Ekip test hesabı: kim olabilir, kim yapar', () => {
  test('hazırlık: yönetici, Jeton Noktası, iki gerçek kişi ve Ekip cihazı', async () => {
    admin = await person('Merkez');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    bank = await person('Banka');
    await got(admin.post('/api/admin/jeton/bank', { user: bank.id, enabled: true }), 200, 'banka');
    real = await person('Gerçek Bir', { gender: 'Erkek' });
    real2 = await person('Gerçek İki', { gender: 'Kadın' });
    const opener = await person('Telefon Sahibi', { hw: CREW_HW });
    const d = (await got(card(opener.id), 200, 'kart')).devices[0].id;
    await got(panel('POST', '/api/admin/crew/device', { user: opener.id, device: d, on: true, reason: 'Ekibin telefonu' }), 200, 'işaret');
    // The one opened there before the mark may be one too: the phone is the team's now.
    assert.deepEqual((await got(card(opener.id), 200, 'kart')).may, { ok: true, why: [] });
  });

  test('yalnız Süper yönetici yapar, rolünü değiştirir ve kaldırır', async () => {
    const p = await person('Yetki Denemesi', { hw: CREW_HW });
    for (const [what, r] of [
      ['kart', card(p.id, OPS)],
      ['yap', make(p.id, 'host', OPS)],
      ['kaldır', end(p.id, OPS)],
      ['uygulamadan üye', p.post('/api/admin/crew/account', { user: p.id, role: 'host', reason: 'Kendim yaparım' })],
    ])
      assert.equal((await got(r, 403, what)).code, 'super_admin_required', what);
    assert.equal((await q('SELECT 1 FROM crew_accounts')).length, 0);
    await got(make(p.id, 'patron'), 400, 'olmayan rol');
    await got(make(p.id, 'constructor'), 400, 'olmayan rol 2');
    await got(make(p.id, 'host', SUPER, ''), 400, 'gerekçesiz');
    await got(end(p.id), 409, 'test yokken kaldır');
  });

  test('gerçek ödeme, çekim, ajans, hediye, bağ ya da aile geçmişi olan, Coins Bank ve başka telefonda açılan hesap olamaz', async () => {
    const refusedFor = async (p, re, what) => {
      const j = await got(make(p.id, 'member'), 409, what);
      assert.equal(j.code, 'crew_not_allowed', what);
      assert.match(j.error, re, what);
      const c = await got(card(p.id), 200, 'kart');
      assert.equal(c.may.ok, false);
      assert.ok(c.may.why.some((w) => re.test(w)), what);
    };
    const on = (name) => person(name, { hw: CREW_HW });
    await refusedFor(real, /Ekip cihazında açılmamış/, 'başka telefon');
    // First opened elsewhere, used on the team's phone later: still not one of the team's.
    const moved = await person('Sonradan Gelen');
    await q('INSERT INTO device_accounts (device_id, user_id) SELECT device_id, $1 FROM crew_devices WHERE ended_at IS NULL', [moved.id]);
    await refusedFor(moved, /Ekip cihazında açılmamış/, 'sonradan gelen');
    const b = await on('Banka Olan');
    await got(admin.post('/api/admin/jeton/bank', { user: b.id, enabled: true }), 200, 'banka');
    await refusedFor(b, /Coins Bank/, 'Coins Bank');
    const paid = await on('Ödeyen');
    await q("INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins) VALUES ($1, 'android', 'p', $2, 100)", [paid.id, ref()]);
    await refusedFor(paid, /gerçek ödeme/, 'ödeme');
    // A card payment on its way counts too: its coins would come later.
    const buying = await on('Siparişi Bekleyen');
    await q(`INSERT INTO store_orders (order_no, user_id, package_id, package_code, package_rev, coins, price_kurus, currency, provider, sandbox, expires_at, idem_key, consent)
             SELECT 'SC-0123456789', $1, id, 'p', 1, 100, 1000, 'TRY', 'stripe', false, now() + interval '1 hour', 'x', '{}' FROM store_packages LIMIT 1`, [buying.id]);
    assert.equal((await q('SELECT 1 FROM store_orders WHERE user_id = $1', [buying.id])).length, 1, 'mağaza paketi var');
    await refusedFor(buying, /gerçek ödeme/, 'bekleyen sipariş');
    const member = await on('Ajanslı');
    const ag = (await got(admin.post('/api/admin/agency/create', { name: `Gerçek Ajans ${rnd(3)}`, owner: real.id }), 200, 'ajans')).agency;
    await q("UPDATE agencies SET status = 'approved' WHERE id = $1", [ag.id]);
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method, ended_at, end_reason) VALUES ($1, $2, 'admin', now(), 'left')", [member.id, ag.id]);
    await refusedFor(member, /gerçek bir ajansla/, 'ajans');
    const gifted = await on('Hediye Alan');
    await h.credit(real.id, 200_000, { channel: 'google' });
    await gifts(real, gifted, 1);
    await refusedFor(gifted, /gerçek kişiler arasında/, 'hediye');
    // Leaves the phone clear for the test accounts below.
    await q('UPDATE users SET deleted_at = now() WHERE id = ANY($1::uuid[])', [[b.id, paid.id, buying.id, member.id, gifted.id]]);
  });
});

describe('Ekip test hesabı: para dışarı çıkmaz, gerçek kişiyle değer geçmez', () => {
  test('iki test hesabı birbirine hediye atar; elmas gelir ama çekilemez, bozdurulamaz; Çevir içeride kalır', async () => {
    t1 = await tester('Test Bir', 'member', { gender: 'Erkek' });
    t2 = await tester('Test İki', 'host');
    await h.credit(t1.id, 500_000, { channel: 'google' });
    await gifts(t1, t2, 100); // 50.000
    assert.equal((await userOf(t2)).diamonds, 50_000);

    const j = await noCash(t2.post('/api/wallet/withdraw', { diamonds: 50_000, method: 'iban', details: IBAN, ref: ref() }), 'para çek');
    assert.equal(j.error, 'Test hesabından para çıkmaz: çekim, elmas bozdurma ve ajans ödemesi kapalı. Buradaki jeton ve elmaslar yalnız deneme içindir.');
    await noCash(t2.post('/api/jeton/sell-diamonds', { bank: bank.id, diamonds: 50_000, ref: ref() }), 'Jeton Noktasına bozdur');
    // The app's own screens say it before the try.
    const w = await got(t2.get('/api/wallet/withdrawals'), 200, 'çekim ekranı');
    assert.deepEqual([w.cashOut.allowed, w.cashOut.code], [false, 'crew_account']);
    assert.equal((await q('SELECT 1 FROM withdrawals')).length, 0);
    assert.equal((await userOf(t2)).diamonds, 50_000);

    // Çevir: diamonds to coins of the same account, still behind the wall.
    const [cs, cj] = await t2.post('/api/wallet/exchange', { diamonds: 1000, ref: ref() });
    if (cs === 200) assert.ok((await userOf(t2)).coins > 0);
    else assert.notEqual(cj.code, 'crew_account');
  });

  test('jeton ve elmas geçiren her yol iki yönde de kapalı: hediye, mağaza hediyesi, bağ isteği, özel albüm, Şanslı, ücretli arama', async () => {
    await h.credit(real2.id, 100_000, { channel: 'google' });
    await h.credit(t2.id, 100_000, { channel: 'google' });
    await h.setLive({ lucky_gifts_on: 1 });
    await q("UPDATE users SET birth_date = '1990-01-01' WHERE id = ANY($1::uuid[])", [[t1.id, t2.id, real.id, real2.id]]);
    // Both women are streamers of an agency of their own side, with a photo in Özel albüm.
    const realAgency = (await one('SELECT id FROM agencies WHERE owner_id = $1', [real.id])).id;
    const testOwner = await tester('Albüm Ajansı', 'agency');
    const testAgency = (await one('SELECT id FROM agencies WHERE owner_id = $1', [testOwner.id])).id;
    for (const [who, ag] of [[real2, realAgency], [t2, testAgency]]) {
      await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [who.id, ag]);
      await q("INSERT INTO private_album_photos (user_id, url) VALUES ($1, 'https://cdn.example.com/x.jpg')", [who.id]);
    }
    await h.setLive({ private_album_price: 500 });
    const { room } = await got(real.post('/api/rooms', { title: 'Çanta Odası', topic: 'Sohbet' }), 200, 'oda');
    for (const w of [t1, real]) await q("INSERT INTO backpack_items (user_id, gift_id, count) VALUES ($1, 'g2', 5)", [w.id]);
    const before = await q('SELECT id, coins, diamonds FROM users WHERE id = ANY($1::uuid[]) ORDER BY id', [[t1.id, t2.id, real.id, real2.id]]);
    await wall(t1.post('/api/gifts/send', { to: real2.id, giftId: 'g5', count: 1, ref: ref() }), 'test → gerçek hediye');
    await wall(real.post('/api/gifts/send', { to: t2.id, giftId: 'g5', count: 1, ref: ref() }), 'gerçek → test hediye');
    const { gifts: lucky } = await got(t1.get('/api/lucky'), 200, 'Şanslı');
    for (const [from, to, way] of [
      [t1, real2, 'test → gerçek'],
      [real, t2, 'gerçek → test'],
    ]) {
      await wall(from.post('/api/bonds/request', { kind: 'kardes', price: 1000, to: to.id, ref: ref() }), `bağ isteği ${way}`);
      await wall(from.post('/api/shop/gift', { sku: 'fr-silver', to: to.id, price: 800, days: 30, ref: ref() }), `mağaza hediyesi ${way}`);
      await wall(from.post('/api/user/private-album/unlock', { user: to.id, price: 500, ref: ref() }), `özel albüm ${way}`);
      await wall(from.post('/api/lucky/send', { giftId: lucky[0].id, count: 1, to: [to.id], ref: ref() }), `Şanslı ${way}`);
      await wall(from.post('/api/backpack/send', { to: to.id, giftId: 'g2', count: 1, room: `oda-${room.id}`, ref: ref() }), `çanta ${way}`);
      const [ms, mj] = await from.post('/api/messages', { to: to.id, text: 'Merhaba nasılsın', ref: ref() });
      if (ms !== 200) assert.deepEqual([ms, mj.code], [403, 'crew_wall'], `mesaj ${way} ${JSON.stringify(mj).slice(0, 200)}`);
      await q("UPDATE calls SET status = 'ended', ended_at = now() WHERE status IN ('ringing', 'live')");
      const [ks, kj] = await from.post('/api/calls', { to: to.id, mode: 'voice', ref: ref() });
      if (ks === 200) assert.equal((await one('SELECT price FROM calls ORDER BY id DESC LIMIT 1')).price, 0, `ücretsiz arama ${way}`);
      else assert.ok(['crew_wall', 'locked'].includes(kj.code), `arama ${way} ${JSON.stringify(kj).slice(0, 200)}`);
    }
    await q("UPDATE calls SET status = 'ended', ended_at = now() WHERE status IN ('ringing', 'live')");
    assert.equal((await q('SELECT 1 FROM ledger l WHERE counterparty IS NOT NULL AND EXISTS (SELECT 1 FROM crew_accounts c WHERE c.user_id = l.user_id) <> EXISTS (SELECT 1 FROM crew_accounts c WHERE c.user_id = l.counterparty)')).length, 0);
    assert.equal((await q("SELECT 1 FROM backpack_items WHERE count <> 5 AND gift_id = 'g2'")).length, 0, 'çanta yerinde');
    assert.deepEqual(await q('SELECT id, coins, diamonds FROM users WHERE id = ANY($1::uuid[]) ORDER BY id', [[t1.id, t2.id, real.id, real2.id]]), before, 'hiçbir bakiye değişmedi');
  });

  test('Jeton Noktası ve yönetim yüklemesi test hesabına jeton veremez; test hesabı Coins Bank olamaz', async () => {
    await got(admin.post('/api/admin/jeton/bulk', { user: bank.id, coins: 100_000, priceTl: 100, ref: ref() }), 200, 'toptan').catch(() => h.credit(bank.id, 100_000, { channel: 'toptan' }));
    await wall(bank.post('/api/jeton/transfer', { to: t1.id, coins: 1000, ref: ref() }), 'Jeton Noktası satışı');
    await wall(admin.post('/api/admin/jeton/load', { bank: bank.id, to: t1.id, coins: 1000, valueTl: 10, ref: ref() }), 'yönetim yüklemesi');
    assert.equal((await q('SELECT 1 FROM coin_transfers WHERE to_user = $1', [t1.id])).length, 0);
    // As a Coins Bank its sales would go to the finance panel as money.
    assert.match((await got(admin.post('/api/admin/jeton/bank', { user: t1.id, enabled: true }), 409, 'banka yap')).error, /Coins Bank olamaz/);
    assert.equal((await one('SELECT role FROM users WHERE id = $1', [t1.id])).role, 'user');
  });

  test('veritabanı hangi yol yazarsa yazsın reddeder: hediye, defter, bağ, eşya, ücretli arama, davet, aile, ajans, çekim, gerçek satın alma, VIP aboneliği, Coins Bank', async () => {
    const refuses = async (code, sql, vals, what) => await assert.rejects(q(sql, vals), (e) => (assert.equal(e.code, code, `${what}: ${e.message}`), true), what);
    await refuses('CW001', "INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, ref) VALUES ($1, $2, 'g1', 1, 0, 0, $3)", [real.id, t1.id, ref()], 'hediye');
    await refuses('CW001', "INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, counterparty) VALUES ($1, 'coin', 1, 1, 'x', $3, $2)", [t1.id, real.id, ref()], 'defter');
    await refuses('CW001', "INSERT INTO coin_transfers (kind, from_user, to_user, coins, actor, ref) VALUES ('bank_sale', $1, $2, 1, $1, $3)", [bank.id, t1.id, ref()], 'jeton aktarımı');
    await refuses('CW001', 'INSERT INTO referrals (invitee_id, inviter_id) VALUES ($1, $2)', [t1.id, real.id], 'davet');
    await refuses('CW001', "INSERT INTO calls (kind, caller, callee, mode, price, ref) VALUES ('call', $1, $2, 'voice', 10, $3)", [real.id, t2.id, ref()], 'ücretli arama');
    await q("INSERT INTO calls (kind, caller, callee, mode, price, status, ended_at, ref) VALUES ('call', $1, $2, 'voice', 0, 'ended', now(), $3)", [real.id, t2.id, ref()]);
    const ag = (await one("SELECT id FROM agencies WHERE owner_id = $1", [real.id])).id;
    await refuses('CW001', "INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [t1.id, ag], 'gerçek ajansa test yayıncısı');
    await refuses('CW001', "INSERT INTO agency_requests (agency_id, user_id, kind, method, note, created_by) VALUES ($1, $2, 'invite', 'invite', '', $2)", [ag, t2.id], 'ajans daveti');
    await refuses('CW001', 'UPDATE agencies SET owner_id = $2 WHERE id = $1', [ag, t1.id], 'ajansın sahibi');
    await refuses('CW002', "INSERT INTO withdrawals (user_id, diamonds, usd, method, holder, account, play, ref) VALUES ($1, 1000, 1, 'iban', 'Deneme Kişi', 'TR330006100519786457841326', false, $2)", [t2.id, ref()], 'çekim');
    await refuses('CW002', "INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins) VALUES ($1, 'android', 'p', $2, 100)", [t1.id, ref()], 'gerçek satın alma');
    const vip = "INSERT INTO vip_subscriptions (user_id, platform, product_id, store_ref, order_id, expires_at, auto_renewing, test) VALUES ($1, 'android', 'vip', $2, $2, now() + interval '30 days', true, $3)";
    await refuses('CW002', vip, [t1.id, ref(), false], 'gerçek VIP aboneliği');
    await refuses('CW002', "UPDATE users SET role = 'coins_bank' WHERE id = $1", [t1.id], 'Coins Bank rolü');
    await refuses('CW002', "INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, payment_ref, actor, ref) VALUES ('wholesale', NULL, $1, 100, 0, 'x', $2, $3)", [t1.id, admin.id, ref()], 'Coins Bank stoğu');
    await assert.rejects(q('DELETE FROM crew_accounts WHERE user_id = $1', [t1.id]), /rows are kept/);
  });

  test('davet kodu iki yönde de kullanılmaz; aile kapıları kapalı', async () => {
    const code = (await got(real.get('/api/invite'), 200, 'davet')).code;
    const fresh = await person('Yeni Test', { hw: CREW_HW });
    await got(make(fresh.id, 'member'), 200, 'test yap');
    assert.equal((await got(fresh.post('/api/invite/redeem', { code }), 403, 'kod')).code, 'crew_account');
    await h.easyFamilies();
    const found = async (p, name) => (await got(p.post('/api/families', { name: `${name} ${rnd(3)}`, ref: ref(), price: 5000, access: 'open' }), 200, name)).family.id;
    const realFamily = await found(real, 'Gerçek Aile');
    const testFamily = await found(t1, 'Deneme Aile');
    await wall(t2.post('/api/family/join', { id: realFamily }), 'test hesabı gerçek aileye girmez');
    await wall(real2.post('/api/family/join', { id: testFamily }), 'gerçek kişi test ailesine girmez');
    await got(t2.post('/api/family/join', { id: testFamily }), 200, 'test hesabı test ailesine girer');
    await wall(t1.post('/api/family/invite', { userId: real2.id }), 'aile daveti');
    const seen = async (p) => (await got(p.get('/api/families'), 200, 'aileler')).families.map((f) => Number(f.id));
    await until(async () => (await seen(real2)).includes(Number(realFamily)), 'aile listesi');
    assert.ok(!(await seen(real2)).includes(Number(testFamily)), 'gerçek kişi test ailesini görmez');
    await until(async () => (await seen(t2)).includes(Number(testFamily)), 'test ailesi test hesabına görünür');
    // Aile Mücadelesi: the points of one side's gifts would decide the other's prizes.
    await h.setLive({ family_growth_on: 1, family_compete_on: 1 });
    await wall(t1.post('/api/family/challenges', { to: Number(realFamily), days: 3 }), 'test ailesinden mücadele');
    await wall(real.post('/api/family/challenges', { to: Number(testFamily), days: 3 }), 'test ailesine mücadele');
    assert.equal((await q('SELECT 1 FROM family_challenges')).length, 0);
    // The week's place: a test family above it doesn't move a real one down.
    await q('UPDATE family_stats SET points = CASE WHEN family_id = $1 THEN 100 ELSE 50 END WHERE family_id = ANY($2::bigint[])', [testFamily, [testFamily, realFamily]]);
    assert.equal((await got(real.get('/api/family/overview'), 200, 'aile')).rank, 1);
  });
});

describe('Ekip test hesabı: roller', () => {
  test('yayıncı: yüz doğrulaması istenmez, yayıncı ekranları hemen açılır; gerçek üyenin kuralı değişmez', async () => {
    const me = await userOf(t2);
    assert.equal(me.gender, 'Kadın');
    const c = await got(t2.get('/api/agency/me'), 200, 'yayıncı ekranı');
    assert.equal(c.streamer?.womanNeeded ?? false, false);
    // A real woman who hasn't shown her face yet stays unverified.
    assert.equal((await one('SELECT woman_verified_at FROM users WHERE id = $1', [real2.id])).woman_verified_at, null);
    assert.ok((await one('SELECT woman_verified_at FROM users WHERE id = $1', [t2.id])).woman_verified_at);
    const kind = await got(t2.get('/api/wallet/host-bonus'), 200, 'yayıncı merkezi');
    assert.equal(kind.eligible, false, 'bonus almaz');
  });

  test('ajans sahibi: onaylı ajansı olur, yalnız test yayıncısı alır; gerçek kişi kodla giremez, listelerde yok, ajans ödemesi yok', async () => {
    const owner = await tester('Test Ajans Sahibi', 'agency');
    const a = await one('SELECT * FROM agencies WHERE owner_id = $1', [owner.id]);
    assert.equal(a.status, 'approved');
    assert.match(a.name, /^Test Ajansı/);
    await got(real2.get(`/api/agency/lookup?code=${a.code}`), 404, 'gerçek kişi kodu göremez');
    await got(t2.get(`/api/agency/lookup?code=${a.code}`), 200, 'test hesabı görür');
    await wall(real2.post('/api/agency/join', { code: a.code, method: 'link' }), 'gerçek kişi katılamaz');
    await q("UPDATE agency_streamers SET ended_at = now(), end_reason = 'left' WHERE streamer_id = $1 AND ended_at IS NULL", [t2.id]);
    await got(t2.post('/api/agency/join', { code: a.code, method: 'link' }), 200, 'test yayıncısı katılır');
    const found = await got(owner.get(`/api/agency/invite/search?id=${a.id}&q=Gerçek`), 200, 'arama').catch((e) => (assert.match(e.message, /403/), { users: [] }));
    assert.equal(found.users.length, 0, 'gerçek kişiler davet aramasında çıkmaz');

    // Its streamer earns; the agency gets no commission, so there is nothing to pay. Every payout door says so.
    await gifts(t1, t2, 40);
    await got(admin.post('/api/admin/agency/jobs/run', {}), 200, 'ajans işleri');
    assert.deepEqual((await q('SELECT DISTINCT calc_status FROM income_events WHERE streamer_id = $1 AND occurred_at > (SELECT joined_at FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL)', [t2.id])).map((x) => x.calc_status), ['excluded']);
    assert.equal((await q('SELECT 1 FROM agency_ledger WHERE agency_id = $1', [a.id])).length, 0, 'komisyon yok');
    for (const [what, r] of [
      ['ödeme talebi', owner.post('/api/agency/payouts/request', { id: a.id, ref: ref(), currency: 'USD', method: 'iban', details: IBAN })],
      ['Jeton Noktasına', owner.post('/api/agency/payouts/bank', { id: a.id, bank: bank.id, ref: ref() })],
      ['kendi hesabına', owner.post('/api/agency/payouts/self', { id: a.id, ref: ref() })],
    ])
      await noCash(r, what);
    await assert.rejects(q("INSERT INTO agency_payouts (agency_id, amount, usd, currency, requested_by, ref) VALUES ($1, 1000, 1, 'USD', $2, $3)", [a.id, owner.id, ref()]), (e) => e.code === 'CW002');

    const tree = await got(admin.get('/api/admin/agency/tree'), 200, 'ağaç');
    const list = await got(admin.get('/api/admin/agency/list'), 200, 'liste');
    const roster = await got(admin.get('/api/admin/agency/finance-roster'), 200, 'finans listesi');
    for (const [what, rows] of [['ağaç', tree.nodes], ['liste', list.agencies], ['finans listesi', roster.agencies]]) {
      assert.ok(rows.length >= 1, `${what}: gerçek ajans var`);
      assert.ok(!rows.some((x) => x.id === a.id), `${what}: test ajansı yok`);
    }
    assert.ok(!roster.streamers.some((s) => s.id === t2.id));
    const o = await got(admin.get('/api/admin/agency/overview'), 200, 'özet');
    assert.deepEqual([o.tops + o.subs, o.streamers], [roster.agencies.filter((x) => x.status === 'approved').length, 1]);

    // Another role: the agency is suspended; back again: the same one opens.
    await got(make(owner.id, 'member'), 200, 'rol değişti');
    assert.equal((await one('SELECT status FROM agencies WHERE id = $1', [a.id])).status, 'suspended');
    await got(make(owner.id, 'agency'), 200, 'yeniden ajans');
    assert.equal((await one('SELECT status FROM agencies WHERE id = $1', [a.id])).status, 'approved');
    assert.equal((await q('SELECT 1 FROM agencies WHERE owner_id = $1', [owner.id])).length, 1);
  });

  test('VIP: en üst VIP; ay sonu işi düşürmez; rol değişince eski hâli', async () => {
    const v = await tester('Test VIP', 'vip');
    const xp = Number((await one('SELECT svip_xp FROM users WHERE id = $1', [v.id])).svip_xp);
    const top = await got(v.get('/api/vip/month'), 200, 'VIP ayı').catch(() => null);
    if (top) assert.equal(top.month?.next ?? top.next ?? null, null, 'üstünde seviye yok');
    assert.ok(xp > 0);
    // The month's end: judged like anyone it would drop (nothing was loaded); its date only moves on.
    await q("UPDATE users SET vip_first = false, vip_period_level = 5, vip_period_start = now() - interval '2 months', vip_eval_at = now() - interval '1 hour' WHERE id = $1", [v.id]);
    const { runVipMonth } = await vipJobs();
    await runVipMonth();
    const after = await one('SELECT svip_xp, vip_eval_at FROM users WHERE id = $1', [v.id]);
    assert.equal(Number(after.svip_xp), xp);
    assert.ok(new Date(after.vip_eval_at) > new Date());
    assert.equal((await q('SELECT 1 FROM vip_evaluations WHERE user_id = $1', [v.id])).length, 0);
    await got(make(v.id, 'vip'), 409, 'aynı rol');
    await got(make(v.id, 'host'), 200, 'rol değişti');
    const u = await one('SELECT svip_xp, gender, vip_eval_at FROM users WHERE id = $1', [v.id]);
    assert.deepEqual([Number(u.svip_xp), u.gender, u.vip_eval_at], [0, 'Kadın', null]);
    await got(make(v.id, 'member'), 200, 'normal üye');
    const m = await one('SELECT gender, woman_verified_at FROM users WHERE id = $1', [v.id]);
    assert.deepEqual([m.gender, m.woman_verified_at], [null, null]);
  });
});

describe('Ekip test hesabı: gerçek sayılara karışmaz', () => {
  test('sıralamalar, Keşfet, odalar ve oda katkısı', async () => {
    await gifts(real, real2, 10); // 5.000: the real ones' board isn't empty
    for (const board of ['wealth', 'charm', 'agency'])
      for (const period of ['day', 'week', 'month', 'total']) {
        const [st, j] = await real.get(`/api/rankings?board=${board}&period=${period}`);
        if (st === 400) continue;
        const ids = j.rows.map((r) => r.id ?? r.user?.id);
        assert.ok(!ids.some((x) => [t1.id, t2.id].includes(x)), `${board} ${period}`);
        if (board !== 'agency') assert.ok(ids.length >= 1, `${board} ${period}: gerçek kişi var`);
      }
    const seen = async (who, list) => (await got(who.get(`/api/discover?list=${list}`), 200, 'keşfet')).users.map((u) => u.id);
    await q("UPDATE users SET gender = NULL WHERE id = $1", [real.id]);
    for (const list of ['home', 'new']) assert.ok(!(await seen(real, list)).some((x) => [t1.id, t2.id].includes(x)), `gerçek kişi görmez: ${list}`);
    assert.ok((await seen(t1, 'home')).includes(t2.id), 'test hesabı test hesabını görür');
    assert.ok((await seen(t1, 'home')).includes(real2.id), 'test hesabı gerçekleri de görür');

    // The two who got gifts may post (Yankı Lv.5).
    const post = async (p) => (await got(p.post('/api/moments', { text: 'Bugün hava çok güzel', ref: ref() }), 200, 'an')).moment.id;
    const [testPost, realPost] = [await post(t2), await post(real2)];
    const feed = async (p) => (await got(p.get('/api/moments?tab=recent'), 200, 'anlar')).moments.map((m) => m.id);
    const [mine, theirs] = [await feed(t1), await feed(real)];
    assert.ok(mine.includes(testPost) && mine.includes(realPost));
    assert.ok(theirs.includes(realPost) && !theirs.includes(testPost), 'test hesabının anı gerçek kişinin akışında yok');

    const open = async (p, title) => (await got(p.post('/api/rooms', { title, topic: 'Sohbet' }), 200, 'oda')).room.id;
    const testRoom = await open(t1, 'Deneme Odası');
    const realRoom = (await one('SELECT id FROM rooms WHERE owner = $1 AND closed_at IS NULL', [real.id])).id;
    const rooms = async (p) => (await got(p.get('/api/rooms'), 200, 'odalar')).rooms.map((r) => r.id);
    assert.ok(!(await rooms(real2)).includes(testRoom), 'gerçek kişinin listesinde yok');
    assert.ok((await rooms(t2)).includes(testRoom), 'test hesabının listesinde var');
    assert.ok((await rooms(t2)).includes(realRoom));

    // PK between rooms: not listed to each other's staff, and refused either way.
    const pkRooms = async (p, room) => (await got(p.get(`/api/rooms/pk/cross/rooms?room=${room}`), 200, 'pk odaları')).rooms.map((r) => r.id);
    await q("INSERT INTO room_presence (room, identity) VALUES ($1, $3), ($2, $4)", [`oda-${testRoom}`, `oda-${realRoom}`, t1.id, real.id]);
    assert.ok(!(await pkRooms(real, realRoom)).includes(testRoom));
    assert.ok(!(await pkRooms(t1, testRoom)).includes(realRoom));
    await q('DELETE FROM room_presence WHERE identity = ANY($1)', [[t1.id, real.id]]);
    await wall(t1.post('/api/rooms/pk/cross', { room: testRoom, to: realRoom, durationMin: 15, ref: ref() }), 'test odasından PK');
    await wall(real.post('/api/rooms/pk/cross', { room: realRoom, to: testRoom, durationMin: 15, ref: ref() }), 'test odasına PK');

    // A gift between test accounts in a real room: they see it, the room's level, boards and rocket don't move.
    const state = async (id) => ({
      xp: Number((await one('SELECT u.room_xp FROM rooms r JOIN users u ON u.id = r.owner WHERE r.id = $1', [id])).room_xp),
      held: (await q('SELECT 1 FROM room_xp_pending WHERE owner = (SELECT owner FROM rooms WHERE id = $1)', [id]).catch(() => [])).length,
      rocket: (await q('SELECT fuel FROM room_rockets WHERE room_id = $1', [id])).length,
      boss: (await one('SELECT boss_id FROM rooms WHERE id = $1', [id])).boss_id,
    });
    const was = await state(realRoom);
    await gifts(t1, t2, 50, { room: `oda-${realRoom}` });
    assert.deepEqual(await state(realRoom), was, 'gerçek oda değişmedi');
    const contrib = async (p, id, side) => (await got(p.get(`/api/rooms/contrib?room=${id}&side=${side}&period=day`), 200, 'katkı')).rows.map((r) => r.user.id);
    assert.deepEqual(await contrib(real, realRoom, 'sent'), []);
    assert.deepEqual(await contrib(real, realRoom, 'received'), []);
    // Real people's gifts there count as ever.
    await gifts(real, real2, 1, { room: `oda-${realRoom}` });
    assert.deepEqual(await contrib(real2, realRoom, 'sent'), [real.id]);
    assert.ok((await state(realRoom)).xp + (await state(realRoom)).held > was.xp + was.held, 'gerçek hediye odaya yazılır');
    await gifts(t1, t2, 50, { room: `oda-${testRoom}` });
    assert.notDeepEqual(await state(testRoom), { xp: 0, held: 0, rocket: 0, boss: null }, 'test odası kendi içinde çalışır');
    assert.deepEqual(await contrib(t2, testRoom, 'sent'), [t1.id]);
    const xpBoard = await got(real.get('/api/rankings/room-xp?period=week'), 200, 'oda puanı');
    assert.ok(!JSON.stringify(xpBoard).includes(testRoom));
  });

  test('yayıncı bonusu ve kullanıcı özeti', async () => {
    await gifts(real, real2, 50);
    await gifts(real, real2, 50); // 50.000: she reaches a tier, as the test streamer did long ago
    await got(admin.post('/api/admin/host-bonus/run', { at: new Date(Date.now() + 7 * 86_400_000).toISOString() }), 200, 'bonus');
    assert.equal((await q('SELECT 1 FROM host_bonuses WHERE user_id = $1', [real2.id])).length, 1, 'gerçek yayıncı alır');
    assert.equal((await q('SELECT 1 FROM host_bonuses WHERE user_id = ANY($1::uuid[])', [[t1.id, t2.id]])).length, 0);
    const s = await got(admin.get('/api/admin/users/summary'), 200, 'özet');
    const realPeople = Number((await one("SELECT count(*) AS n FROM users u WHERE deleted_at IS NULL AND role = 'user' AND (gender IS NOT NULL OR birth_date IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM crew_accounts c WHERE c.user_id = u.id)")).n);
    assert.equal(s.total ?? s.users?.total ?? s.people?.total, realPeople, JSON.stringify(s).slice(0, 300));
  });

  test('finans paneline test hesabının hiçbir hareketi gitmez, gerçeklerinki gider; bekleyen boşluk kalmaz', async () => {
    const top = Number((await one('SELECT max(id) AS n FROM ledger')).n);
    await until(async () => Number((await one('SELECT last_id FROM finance_sync WHERE id = 1')).last_id) >= top, 'finans kuyruğu');
    await until(() => sentEvents.some((e) => JSON.stringify(e).includes(real.id)), 'gerçek hareket');
    const crew = (await q('SELECT user_id FROM crew_accounts')).map((x) => x.user_id);
    for (const e of sentEvents) for (const id of crew) assert.ok(!JSON.stringify(e).includes(id), `finansa gitti: ${JSON.stringify(e).slice(0, 200)}`);
    assert.equal((await q('SELECT 1 FROM finance_sync_failed')).length, 0);
  });

  test('test kalkınca rol gider ama duvar durur: elmas yine çekilemez, hediye yine geçmez, sıralamaya girmez', async () => {
    const had = (await userOf(t2)).diamonds;
    assert.ok(had > 50_000);
    await got(end(t2.id), 200, 'kaldır');
    const u = await one('SELECT gender, woman_verified_at FROM users WHERE id = $1', [t2.id]);
    assert.deepEqual([u.gender, u.woman_verified_at], [null, null]);
    assert.equal((await q('SELECT 1 FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [t2.id])).length, 0);
    const c = (await got(card(t2.id), 200, 'kart')).account;
    assert.ok(c.endedAt);
    assert.equal(c.endedBy, 'Süper Kişi');
    // Panel › Ekip ve test: the running ones first, an ended one stays in the list with its end (its wall stays too).
    const l = (await got(panel('GET', '/api/admin/crew'), 200, 'liste')).accounts;
    const rows0 = await q('SELECT ca.user_id, ca.role, ca.ended_at, u.name, u.public_no FROM crew_accounts ca JOIN users u ON u.id = ca.user_id WHERE u.deleted_at IS NULL');
    assert.deepEqual(l.map((x) => x.id).sort(), rows0.map((x) => x.user_id).sort());
    const ends = l.map((x) => !!x.endedAt);
    assert.deepEqual(ends, [...ends].sort(), 'süren testler önce');
    const mine = l.find((x) => x.id === t2.id);
    const row0 = rows0.find((x) => x.user_id === t2.id);
    assert.deepEqual([mine.name, mine.publicNo, mine.role, mine.roleName, mine.by, mine.endedBy], [row0.name, String(row0.public_no), 'host', 'Yayıncı', 'Süper Kişi', 'Süper Kişi']);
    assert.ok(mine.since && mine.roleAt && mine.note && mine.endedAt);
    // Even as a real streamer would be: a verified woman.
    await q("UPDATE users SET gender = 'Kadın', woman_verified_at = now() WHERE id = $1", [t2.id]);
    await noCash(t2.post('/api/wallet/withdraw', { diamonds: 50_000, method: 'iban', details: IBAN, ref: ref() }), 'çekim');
    await noCash(t2.post('/api/jeton/sell-diamonds', { bank: bank.id, diamonds: 50_000, ref: ref() }), 'bozdurma');
    await wall(real.post('/api/gifts/send', { to: t2.id, giftId: 'g5', count: 1, ref: ref() }), 'hediye');
    assert.equal((await userOf(t2)).diamonds, had);
    const rows = (await got(real.get('/api/rankings?board=charm&period=week'), 200, 'sıralama')).rows;
    assert.ok(!rows.some((r) => (r.id ?? r.user?.id) === t2.id));
    // A new test on it later: only the phone is asked.
    await got(make(t2.id, 'host'), 200, 'yeniden');
    const log = await q("SELECT action, detail FROM sanction_audit_logs WHERE target_user = $1 AND action LIKE 'crew%' ORDER BY id", [t2.id]);
    assert.deepEqual(log.map((l) => [l.action, l.detail.before, l.detail.after]), [
      ['crew_account', null, 'host'],
      ['crew_end', 'host', undefined],
      ['crew_account', null, 'host'],
    ]);
    assert.ok(log.every((l) => l.detail.panelUser.email === SUPER.email && l.detail.reason));
  });
});
