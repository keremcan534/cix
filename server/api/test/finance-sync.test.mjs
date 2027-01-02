// Finance Control feed (finance-sync.mjs) against a real Postgres and a stand-in for the panel's
// POST /api/ingest/events: which ledger rows become which events, the panel down, refused events retried.
//   PGHOST=127.0.0.1 PGPORT=5432 POSTGRES_USER=postgres POSTGRES_PASSWORD=… npm test
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';
import { commissionReversalOf, eventsOf } from '../finance-sync.mjs';

// The panel stand-in: keeps what it got, answers like the real one (created / duplicate / error per event).
const panel = { events: [], keys: new Set(), down: false, refuse: null, apiKeys: new Set() };
const srv = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    panel.apiKeys.add(req.headers['x-api-key']);
    if (panel.down) return res.writeHead(503).end('{}');
    const { events } = JSON.parse(raw);
    const results = events.map((e) => {
      if (panel.refuse === e.type) return { key: e.idempotency_key, status: 'error', error: 'Tanımsız ödeme kanalı' };
      if (panel.keys.has(e.idempotency_key)) return { key: e.idempotency_key, status: 'duplicate' };
      panel.keys.add(e.idempotency_key);
      panel.events.push(e);
      return { key: e.idempotency_key, status: 'created' };
    });
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ results }));
  });
});
const PANEL_PORT = 19000 + (process.pid % 1000);
srv.listen(PANEL_PORT, '127.0.0.1');
after(() => srv.close());

const stores = await fakeStores();
const h = startApi({
  ...stores.env,
  HOLD_SWEEP_MS: '200',
  FINANCE_API_KEY: 'fc_test_key',
  FINANCE_INGEST_URL: `http://127.0.0.1:${PANEL_PORT}/api/ingest/events`,
  FINANCE_SYNC_MS: '150',
  FINANCE_SYNC_LAG_S: '0',
});
const { call, signUp } = h;

async function until(fn, ms = 8000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('zaman aşımı');
    await new Promise((r) => setTimeout(r, 50));
  }
}
const of = (user) => panel.events.filter((e) => e.user_ref === user || e.sender_ref === user || e.publisher_ref === user);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
/** Resolves once the feed has read every ledger row committed so far. */
const caughtUp = async () => {
  const top = Number((await h.sql.query('SELECT coalesce(max(id), 0) AS n FROM ledger')).rows[0].n);
  await until(async () => Number((await h.sql.query('SELECT last_id FROM finance_sync WHERE id = 1')).rows[0].last_id) >= top);
  // One more round, so what that round read has been posted too.
  await new Promise((r) => setTimeout(r, 400));
};
/** An approved agency streamer (paid messages to her wait for her answer, message-holds.mjs), with her agency's id. */
async function streamer(name) {
  const a = await signUp(name);
  await h.sql.query("UPDATE users SET gender = 'Kadın' WHERE id = $1", [a.user.id]);
  const ag = (await h.sql.query("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`F${rnd(4).toUpperCase().slice(0, 7)}`, `Finans ${rnd(3)}`])).rows[0].id;
  await h.sql.query("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [a.user.id, ag]);
  return { ...a, agencyId: ag };
}
/** A real Google Play purchase of `productId` (fake-stores.mjs: a token not starting "test-" is paid); its purchases row. */
async function buy(who, productId = 'coins_1000') {
  await ok(call('POST', '/api/wallet/purchase', { platform: 'android', productId, token: `paid${rnd(10)}` }, who.session), 'satın alma');
  return (await h.sql.query('SELECT * FROM purchases WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [who.user.id])).rows[0];
}
const admin = async (name) => h.account(name, 'admin');

describe('Finans paneline aktarım', () => {
  test('yükleme, hediye, harcama, çeviri ve test satın alması panele doğru türde ve bir kez gider', async () => {
    const a = await signUp('A');
    const b = await signUp('B');
    await call('POST', '/api/wallet/test-topup', { amount: 5000, ref: rnd(6) }, a.session);
    await call('POST', '/api/gifts/send', { to: b.user.id, giftId: 'g1', count: 1, ref: rnd(6) }, a.session);
    assert.equal((await call('POST', '/api/shop/buy', { sku: 'fr-neon', price: 150, ref: rnd(6) }, a.session))[0], 200);
    await call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_1000', transactionId: `txn_${rnd(6)}` }, a.session);
    await call('POST', '/api/wallet/gift', { to: b.user.id, amount: 1500, ref: rnd(6) }, a.session);
    await h.sql.query('UPDATE diamond_locks SET unlock_at = now()');
    const [st, ex] = await call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 1000, ref: rnd(6) }, b.session);
    assert.equal(st, 200, ex.error);

    const got = await until(() => (of(b.user.id).some((e) => e.campaign_ref === 'elmas_cevirme') ? of(a.user.id) : null));
    assert.ok(panel.apiKeys.has('fc_test_key'));
    const types = got.map((e) => `${e.type}:${e.campaign_ref ?? e.item_ref ?? e.gift_ref ?? ''}`);
    assert.ok(types.includes('promotion:test_yukleme'), types.join());
    assert.ok(types.includes('coin_spend:fr-neon'), types.join());
    assert.ok(types.includes('promotion:test_satin_alma'), types.join());
    const gifts = got.filter((e) => e.type === 'gift');
    assert.equal(gifts.length, 2, 'hediye başına tek olay; gönderenin jeton satırı ayrıca gitmez');
    assert.ok(gifts.every((g) => g.sender_ref === a.user.id && g.publisher_ref === b.user.id));
    assert.ok(gifts.some((g) => g.gift_ref === 'g1') && gifts.some((g) => g.gift_ref === 'aktarim'));
    // Paid with test coins: the panel books nobody an earning or a commission for them; B is in no agency.
    assert.ok(gifts.every((g) => g.play_money === true && g.agency_ref === null), JSON.stringify(gifts));
    assert.ok(!got.some((e) => e.type === 'purchase'), 'test satın alması gerçek gelir sayılmaz');
    const conv = of(b.user.id).find((e) => e.campaign_ref === 'elmas_cevirme');
    assert.equal(conv.type, 'bonus_grant');
    assert.equal(conv.coins, ex.coins);
  });

  test('panel kapalıyken hiçbir şey kaybolmaz; reddedilen olay sonra yeniden denenir', async () => {
    const a = await signUp('A');
    panel.down = true;
    await call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, a.session);
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(of(a.user.id).length, 0);
    const [, admin] = await until(async () => {
      const [, s] = await h.sql.query('SELECT last_error FROM finance_sync').then((r) => [0, r.rows[0]]);
      return s.last_error ? [0, s] : null;
    });
    assert.match(admin.last_error, /503/);

    panel.down = false;
    panel.refuse = 'coin_spend';
    assert.equal((await call('POST', '/api/shop/buy', { sku: 'fr-neon', price: 150, ref: rnd(6) }, a.session))[0], 200);
    await until(() => of(a.user.id).some((e) => e.campaign_ref === 'test_yukleme'));
    const failed = await until(async () => (await h.sql.query("SELECT * FROM finance_sync_failed WHERE event->>'type' = 'coin_spend'")).rows[0]);
    assert.match(failed.error, /Tanımsız/);

    // An admin sees it; once the panel accepts it and its wait is over, it goes and leaves the list.
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [a.user.id]);
    const [code, status] = await call('GET', '/api/admin/finance-sync', null, a.session);
    assert.equal(code, 200);
    assert.ok(status.enabled && status.failed >= 1 && status.lastError === null);
    panel.refuse = null;
    await h.sql.query('UPDATE finance_sync_failed SET next_try = now()');
    await until(() => of(a.user.id).some((e) => e.type === 'coin_spend'));
    await until(async () => (await h.sql.query('SELECT count(*)::int AS n FROM finance_sync_failed')).rows[0].n === 0);
    const b = await signUp('B');
    assert.equal((await call('GET', '/api/admin/finance-sync', null, b.session))[0], 403);
  });

  test('üretim promosyon (stok), geri alınan üretim harcama olarak gider; bankanın satışı satış değeriyle gelir; takılı kalmış 0 TL satış yeniden kurulur', async () => {
    const admin = await signUp('Finans Yöneticisi');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const bank = await signUp('Finans Bankası');
    await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, admin.session), 'banka');
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 3000, paymentRef: 'BEDAVA-1', priceTl: 0, ref: rnd(6) }, admin.session), 'bedava üretim');
    // Owners, 17 Dec 2026: a coin is money when the bank sells it, so üretim has no price (one would count it twice).
    const [st, priced] = await call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 10_000, paymentRef: 'URETIM-F', priceTl: 1000, ref: rnd(6) }, admin.session);
    assert.equal(st, 400);
    assert.match(priced.error, /fiyatsız/);
    const paid = (await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 10_000, paymentRef: 'URETIM-F', ref: rnd(6) }, admin.session), 'üretim')).transfer;
    // The first lot was made first, so the 2.000 sold come out of it; all 10.000 of the second come back.
    const buyer = await signUp('Finans Alıcısı');
    await ok(call('POST', '/api/jeton/transfer', { to: buyer.user.id, coins: 2000, ref: rnd(8) }, bank.session), 'satış');
    // The sale reaches the panel as coins changing hands: out of the bank, into the buyer, no money.
    const moved = await until(() => of(buyer.user.id).find((e) => e.type === 'coin_transfer'));
    assert.deepEqual([moved.from_ref, moved.coins, moved.channel_ref], [bank.user.id, 2000, 'jeton_noktasi']);
    // Migration 243 notes the loads made before as gaps: the next rounds read them again and send the same event.
    await h.sql.query(await readFile(new URL('../migrations/243_coin_transfer_sync.sql', import.meta.url), 'utf8'));
    await until(async () => (await h.sql.query('SELECT count(*)::int AS n FROM finance_sync_gaps')).rows[0].n === 0);
    assert.equal(panel.events.filter((e) => e.idempotency_key === moved.idempotency_key).every((e) => JSON.stringify(e) === JSON.stringify(moved)), true);
    const back = await ok(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: paid.id, reason: 'Yanlış tutar' }, admin.session), 'geri al');
    assert.deepEqual([back.coins, back.priceTl], [10_000, 0]);
    const got = await until(() => {
      const e = of(bank.user.id);
      return e.some((x) => x.type === 'coin_spend' && x.item_ref === 'toptan_geri_alindi') && e.some((x) => x.type === 'purchase') ? e : null;
    });
    assert.deepEqual(got.filter((e) => e.type === 'promotion').map((e) => [e.campaign_ref, e.coins]), [['toptan_ucretsiz', 3000], ['toptan_ucretsiz', 10_000]]);
    assert.deepEqual(got.filter((e) => e.type === 'coin_spend').map((e) => [e.item_ref, e.coins]), [['toptan_geri_alindi', 10_000]]);
    // The sale, from the bank, no coins: 2.000 × 0,22 × 0,95 = 418 TL. Nothing of the üretim is a sale.
    const sales = got.filter((e) => e.type === 'purchase');
    assert.deepEqual(sales.map((e) => [e.idempotency_key.startsWith('jeton-satis-'), e.channel, e.amount, e.coins]), [[true, 'jeton_noktasi', '418.00', undefined]]);
    assert.equal(panel.events.some((x) => x.type === 'refund' && got.some((p) => p.idempotency_key === x.original_key)), false);

    // A 0 TL wholesale refused before the fix sits in finance_sync_failed as a purchase of 0.00: migration 208 rebuilds
    // it as the promotion the feed sends now, and it goes at once.
    const key = `ledger-${900_000_000 + Math.floor(Math.random() * 1e6)}`;
    const stuck = { idempotency_key: key, occurred_at: '2026-11-20T10:00:00.000Z', type: 'purchase', user_ref: bank.user.id, channel: 'jeton_noktasi', amount: '0.00', currency: 'TRY', coins: 777, product_ref: 'toptan' };
    await h.sql.query("INSERT INTO finance_sync_failed (key, ledger_id, event, error, next_try) VALUES ($1, NULL, $2, 'amount pozitif olmalı', now() + interval '1 day')", [key, JSON.stringify(stuck)]);
    await h.sql.query(await readFile(new URL('../migrations/208_jeton_toptan_ucretsiz.sql', import.meta.url), 'utf8'));
    const sent = await until(() => panel.events.find((e) => e.idempotency_key === key));
    assert.deepEqual(sent, { idempotency_key: key, occurred_at: '2026-11-20T10:00:00.000Z', type: 'promotion', user_ref: bank.user.id, coins: 777, campaign_ref: 'toptan_ucretsiz' });
    await until(async () => (await h.sql.query('SELECT 1 FROM finance_sync_failed WHERE key = $1', [key])).rowCount === 0);
  });

  test('uzun süren bir para işlemi, ondan sonra yazılan satırlar gönderilse de panelden kaçmaz', async () => {
    const a = await signUp('Uzun A');
    const b = await signUp('Uzun B');
    const c = await signUp('Uzun C');
    const d = await signUp('Uzun D');
    await h.credit(a.user.id, 1000);
    const ref = rnd(6);
    // The transfer writes its ledger rows, then waits on its agency income row, which this open transaction holds
    // (the same source_ref, not yet committed; another streamer, so none of its accounts is locked here): a money
    // transaction that stays open past the feed's rounds.
    const blocker = await h.sql.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query("INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds) VALUES ($1, 'gift', $2, 1)", [d.user.id, `test-gift:${a.user.id}:${ref}`]);
      const slow = call('POST', '/api/wallet/gift', { to: b.user.id, amount: 300, ref }, a.session);
      await until(async () => (await h.sql.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rowCount > 0);
      // Someone else's money moves meanwhile, with a higher id, and the feed reads it.
      await ok(call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, c.session), 'yükleme');
      await until(() => of(c.user.id).some((e) => e.campaign_ref === 'test_yukleme'));
      await caughtUp();
      assert.ok((await h.sql.query('SELECT count(*)::int AS n FROM finance_sync_gaps')).rows[0].n >= 2, 'açık işlemin satırları bekler');
      await blocker.query('ROLLBACK');
      await ok(slow, 'aktarım');
    } finally {
      blocker.release();
    }
    const gift = await until(() => of(b.user.id).find((e) => e.type === 'gift'));
    assert.deepEqual([gift.sender_ref, gift.coins, gift.gift_ref], [a.user.id, 300, 'aktarim']);
    const gaps = async () => (await h.sql.query('SELECT count(*)::int AS n FROM finance_sync_gaps')).rows[0].n;
    await until(async () => (await gaps()) === 0);
    // An id nobody commits (a write rolled back) waits while a transaction open at its time is open, then leaves.
    const open = await h.sql.connect();
    try {
      await open.query('BEGIN');
      await open.query('SELECT 1');
      await h.sql.query("SELECT nextval(pg_get_serial_sequence('ledger', 'id'))");
      await ok(call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, c.session), 'ikinci yükleme');
      await caughtUp();
      await new Promise((r) => setTimeout(r, 400));
      assert.equal(await gaps(), 1);
      await open.query('COMMIT');
    } finally {
      open.release();
    }
    await until(async () => (await gaps()) === 0);
  });

  test('hiçbir şey geri alınamayan mağaza iadesi de panele bir kez gider', async () => {
    const buyer = await signUp('İade Alıcı');
    const host = await signUp('İade Yayıncı');
    const admin = await h.account('İade Yöneticisi', 'admin');
    await ok(call('POST', '/api/wallet/purchase', { platform: 'android', productId: 'coins_1000', token: `paid${rnd(10)}` }, buyer.session), 'satın alma');
    const p = (await h.sql.query('SELECT id FROM purchases WHERE user_id = $1', [buyer.user.id])).rows[0];
    // Every coin of it goes as a gift whose diamonds are already unlocked: the refund can take nothing back.
    const coins = Number((await h.sql.query('SELECT coins FROM users WHERE id = $1', [buyer.user.id])).rows[0].coins);
    await ok(call('POST', '/api/wallet/gift', { to: host.user.id, amount: coins, ref: rnd(6) }, buyer.session), 'hediye');
    await h.sql.query("UPDATE diamond_locks SET unlock_at = now() - interval '1 minute' WHERE user_id = $1", [host.user.id]);
    await until(() => panel.keys.has(`purchase-${p.id}`));
    const r = await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session), 'iade');
    assert.deepEqual([r.coins, r.diamonds], [0, 0]);
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM ledger WHERE ref LIKE $1', [`refund:${p.id}:%`])).rows[0].n, 0, 'defterde iade satırı yok');
    await until(() => panel.keys.has(`refund-${p.id}`));
    await caughtUp();
    const sent = panel.events.filter((e) => e.type === 'refund' && e.original_key === `purchase-${p.id}`);
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0].idempotency_key, sent[0].reason, sent[0].coins_recovered], [`refund-${p.id}`, 'Mağaza iadesi', 0], 'hiç jeton geri alınmadı');
  });

  test('ücretli İlişki teklifi (hediyesi katalog kimliği) aktarımı durdurmaz; sonraki olaylar gider', async () => {
    const a = await signUp('Teklif A');
    const b = await signUp('Teklif B');
    const c = await signUp('Teklif C');
    // İlişki proposals need adults with accounts 3 days old (relationship-core.mjs).
    await h.sql.query("UPDATE users SET birth_date = '1990-01-01', created_at = now() - interval '10 days' WHERE id = ANY($1::uuid[])", [[a.user.id, b.user.id]]);
    await h.credit(a.user.id, 10_000);
    // An older app sends no gift: the default ring (bag-cift), paid; its coin row's detail.gift is that catalog id.
    await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'cift', ref: rnd(6) }, a.session), 'teklif');
    assert.equal((await h.sql.query("SELECT detail->>'gift' AS g FROM ledger WHERE user_id = $1 AND reason LIKE 'İlişki teklifi%'", [a.user.id])).rows[0].g, 'bag-cift');
    await ok(call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, c.session), 'sonraki yükleme');
    await until(() => of(c.user.id).some((e) => e.campaign_ref === 'test_yukleme'));
    await caughtUp();
    assert.equal((await h.sql.query('SELECT last_error FROM finance_sync WHERE id = 1')).rows[0].last_error, null);
  });

  test('hediyede yayıncının o anki ajansı gider; test jetonuyla ödenen hediye işaretlenir', async () => {
    const real = await signUp('Gerçek Alıcı');
    const play = await signUp('Test Alıcı');
    const star = await streamer('Ajans Yıldızı');
    const solo = await signUp('Ajanssız');
    await buy(real, 'coins_5000');
    await h.credit(play.user.id, 2000);
    const send = (who, to, giftId = 'g1') => ok(call('POST', '/api/gifts/send', { to, giftId, count: 1, ref: rnd(6) }, who.session), 'hediye');
    await send(real, star.user.id);
    await send(play, star.user.id);
    await send(real, solo.user.id);
    await caughtUp();
    // She leaves the agency: a later gift has no agency, the earlier ones keep theirs.
    await h.sql.query('UPDATE agency_streamers SET ended_at = now() WHERE streamer_id = $1', [star.user.id]);
    await send(real, star.user.id, 'g2');
    await caughtUp();
    const gifts = panel.events.filter((e) => e.type === 'gift' && [real.user.id, play.user.id].includes(e.sender_ref));
    const pick = (from, to, ref = 'g1') => gifts.find((g) => g.sender_ref === from.user.id && g.publisher_ref === to.user.id && g.gift_ref === ref);
    assert.deepEqual([pick(real, star).agency_ref, pick(real, star).play_money], [star.agencyId, undefined], 'mağaza jetonu: komisyonlu, ajansıyla');
    assert.deepEqual([pick(play, star).agency_ref, pick(play, star).play_money], [star.agencyId, true], 'test jetonu: kimseye kazanç yazılmaz');
    assert.deepEqual([pick(real, solo).agency_ref, pick(real, solo).play_money], [null, undefined], 'ajanssız yayıncı');
    assert.equal(pick(real, star, 'g2').agency_ref, null, 'ajanstan ayrıldıktan sonra');
  });

  test('iade geri aldığı jetonu söyler; hediyeden geri alınan elmas o hediyenin geri alınması olarak gider', async () => {
    const buyer = await signUp('Geri Alıcı');
    const host = await signUp('Geri Yayıncı');
    const boss = await admin('Geri Yönetici');
    const p = await buy(buyer);
    // 300 coins of it become the host's diamonds, still locked (the store lock): the refund takes them back.
    await ok(call('POST', '/api/wallet/gift', { to: host.user.id, amount: 300, ref: rnd(6) }, buyer.session), 'hediye');
    await caughtUp();
    const gift = panel.events.find((e) => e.type === 'gift' && e.sender_ref === buyer.user.id && e.publisher_ref === host.user.id);
    assert.ok(gift);
    const r = await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, boss.session), 'iade');
    assert.equal(r.diamonds, 300);
    await until(() => panel.keys.has(`refund-${p.id}`));
    await caughtUp();
    const refund = panel.events.find((e) => e.idempotency_key === `refund-${p.id}`);
    assert.deepEqual([refund.type, refund.coins_recovered], ['refund', r.coins]);
    const back = (await h.sql.query("SELECT id, created_at FROM ledger WHERE user_id = $1 AND currency = 'diamond' AND reason = 'İade: hediye elması geri alındı'", [host.user.id])).rows[0];
    const reversal = panel.events.find((e) => e.type === 'gift_reversal' && e.original_key === gift.idempotency_key);
    assert.deepEqual(reversal, { idempotency_key: `ledger-${back.id}`, occurred_at: new Date(back.created_at).toISOString(), type: 'gift_reversal', original_key: gift.idempotency_key, coins: 300, reason: 'refund' });
  });

  test('kilidi açılmış hediye elması iadede geri alınamazsa ajans payı panelde de geri alınır; yayıncının kazancı kalır', async () => {
    const buyer = await signUp('Geç İade Alıcı');
    const star = await streamer('Geç İade Yıldız');
    const solo = await signUp('Geç İade Ajanssız');
    const boss = await admin('Geç İade Yönetici');
    const p = await buy(buyer);
    await ok(call('POST', '/api/wallet/gift', { to: star.user.id, amount: 300, ref: rnd(6) }, buyer.session), 'açılacak hediye');
    await h.sql.query("UPDATE diamond_locks SET unlock_at = now() - interval '1 minute' WHERE user_id = $1", [star.user.id]);
    await ok(call('POST', '/api/wallet/gift', { to: star.user.id, amount: 200, ref: rnd(6) }, buyer.session), 'kilitli hediye');
    await ok(call('POST', '/api/wallet/gift', { to: solo.user.id, amount: 100, ref: rnd(6) }, buyer.session), 'ajanssız hediye');
    await h.sql.query("UPDATE diamond_locks SET unlock_at = now() - interval '1 minute' WHERE user_id = $1", [solo.user.id]);
    await caughtUp();
    const gifts = panel.events.filter((e) => e.type === 'gift' && e.sender_ref === buyer.user.id);
    const open = gifts.find((g) => g.publisher_ref === star.user.id && g.coins === 300);
    const locked = gifts.find((g) => g.publisher_ref === star.user.id && g.coins === 200);
    const r = await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, boss.session), 'iade');
    assert.deepEqual([r.diamonds, r.unrecoveredDiamonds], [200, 400]);
    await until(() => panel.keys.has(`refund-${p.id}`));
    await caughtUp();
    const back = panel.events.filter((e) => e.type === 'commission_reversal' && e.idempotency_key.startsWith(`refund-${p.id}-k`));
    assert.equal(back.length, 1, 'yalnız ajanslı yayıncının açılmış hediyesi');
    assert.deepEqual([back[0].original_key, back[0].coins, back[0].reason], [open.idempotency_key, 300, 'refund']);
    assert.ok(panel.events.some((e) => e.type === 'gift_reversal' && e.original_key === locked.idempotency_key && e.coins === 200), 'kilitli olan hediyenin geri alınması');
    // Sent once: a later round finds the refund sent.
    await caughtUp();
    assert.equal(panel.events.filter((e) => e.type === 'commission_reversal' && e.idempotency_key === back[0].idempotency_key).length, 1);
  });

  test("Google'ın ters ibrazı chargeback olarak gider", async () => {
    const buyer = await signUp('İbraz Alıcı');
    const boss = await admin('İbraz Yönetici');
    const p = await buy(buyer);
    await until(() => panel.keys.has(`purchase-${p.id}`));
    stores.voided.push({ orderId: p.transaction_id, purchaseToken: `x${rnd(20)}`, voidedTimeMillis: String(Date.now()), voidedReason: 7 });
    await ok(call('POST', '/api/admin/purchases/voided-sync', null, boss.session), 'iade turu');
    await until(() => panel.keys.has(`refund-${p.id}`));
    await caughtUp();
    const e = panel.events.find((x) => x.idempotency_key === `refund-${p.id}`);
    assert.deepEqual([e.type, e.original_key], ['chargeback', `purchase-${p.id}`]);
    assert.equal(panel.events.filter((x) => x.original_key === `purchase-${p.id}`).length, 1);
  });

  test("App Store'un aldığı fiyat ve para birimi satış tutarı olur; uygulamanın liste fiyatı yanında gider", async () => {
    const buyer = await signUp('Elma Alıcı');
    const tx = String(Date.now()) + String(Math.floor(Math.random() * 1000));
    stores.apple.prod.set(tx, { productId: 'coins_1000', price: 27990, currency: 'EUR' });
    await ok(call('POST', '/api/wallet/purchase', { platform: 'ios', productId: 'coins_1000', transactionId: tx }, buyer.session), 'satın alma');
    const p = (await h.sql.query('SELECT * FROM purchases WHERE user_id = $1', [buyer.user.id])).rows[0];
    const e = await until(() => panel.events.find((x) => x.idempotency_key === `purchase-${p.id}`));
    assert.deepEqual([e.channel, e.amount, e.currency, e.list_amount, e.list_currency], ['apple', '27.99', 'EUR', Number(p.price_tl).toFixed(2), 'TRY']);
  });

  test('cevap bekleyen ücretli mesaj kazanılınca hediye olarak bir kez gider; cevapsız kalan hiç gitmez', async () => {
    const fan = await signUp('Mesaj Fan');
    const star = await streamer('Mesaj Yıldız');
    await h.credit(fan.user.id, 5000);
    const dm = (s, to, text) => ok(call('POST', '/api/messages', { to, text, ref: rnd(6) }, s), text);
    const holdOf = async (id) => (await h.sql.query('SELECT * FROM message_holds WHERE message_id = $1', [id])).rows[0];
    // The first gets no answer in time: its coins go back.
    const a = await dm(fan.session, star.user.id, 'Selam, orada mısın?');
    assert.ok(a.hold, 'ücret cevabı bekler');
    await h.sql.query("UPDATE message_holds SET deadline_at = now() - interval '1 minute', delivered_at = now() - interval '6 minutes' WHERE message_id = $1", [a.message.id]);
    await until(async () => (await holdOf(a.message.id)).status === 'expired');
    // The second is answered: it is her gift.
    const b = await dm(fan.session, star.user.id, 'Bir daha yazıyorum');
    assert.deepEqual((await dm(star.session, fan.user.id, 'Buradayım, nasılsın?')).reward?.count, 1);
    await caughtUp();
    const gifts = of(fan.user.id).filter((e) => e.gift_ref === 'mesaj_ucreti');
    assert.equal(gifts.length, 1, gifts.map((g) => g.idempotency_key).join());
    const spend = (await h.sql.query("SELECT id, amount, created_at FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [fan.user.id, `msg:${b.message.id}`])).rows[0];
    assert.deepEqual(gifts[0], {
      idempotency_key: `ledger-${spend.id}`,
      occurred_at: new Date(spend.created_at).toISOString(),
      type: 'gift',
      sender_ref: fan.user.id,
      publisher_ref: star.user.id,
      coins: -Number(spend.amount),
      gift_ref: 'mesaj_ucreti',
      // Her agency then; the fan paid with test coins (h.credit), so it earns nobody anything in the panel.
      agency_ref: star.agencyId,
      play_money: true,
    });
  });

  test('biten günlerin konuşma, dinleme ve arama dakikaları panele kullanım olarak gider; panel reddederse gün bekler', async () => {
    const day = async (n) => (await h.sql.query("SELECT to_char((now() AT TIME ZONE 'Europe/Istanbul')::date - $1::int, 'YYYY-MM-DD') AS d", [n])).rows[0].d;
    const [d3, d2, d1, d0] = [await day(3), await day(2), await day(1), await day(0)];
    const sent = () => h.sql.query("SELECT to_char(usage_day, 'YYYY-MM-DD') AS day, usage_error, last_error FROM finance_sync WHERE id = 1").then((r) => r.rows[0]);
    // Two days ago: 10 minutes in voice rooms, 2 of them speaking, and a minute and a half of video call. Yesterday
    // nothing; today isn't over.
    await h.sql.query("INSERT INTO media_minutes (day, kind, seconds) VALUES ($1, 'room', 600), ($1, 'speaker', 120), ($1, 'call_video', 90), ($2, 'room', 60)", [d2, d0]);

    // The panel refuses (no such provider there yet): the day waits, the money feed stays healthy.
    panel.refuse = 'usage';
    await h.sql.query('UPDATE finance_sync SET usage_day = $1, usage_error = NULL WHERE id = 1', [d3]);
    const waiting = await until(async () => ((await sent()).usage_error ? sent() : null));
    assert.match(waiting.usage_error, new RegExp(`^${d2}: Tanımsız`));
    assert.deepEqual([waiting.day, waiting.last_error], [d3, null]);
    assert.ok(!panel.events.some((e) => e.type === 'usage'));

    panel.refuse = null;
    const usage = await until(() => {
      const u = panel.events.filter((e) => e.type === 'usage');
      return u.length >= 8 ? u : null;
    });
    const of = (d) => Object.fromEntries(usage.filter((e) => e.idempotency_key.endsWith(d)).map((e) => [e.service, e.quantity]));
    assert.deepEqual(of(d2), { oda_konusan_dk: '2.00', oda_dinleyen_dk: '8.00', sesli_gorusme_dk: '0.00', goruntulu_gorusme_dk: '1.50' });
    assert.deepEqual(of(d1), { oda_konusan_dk: '0.00', oda_dinleyen_dk: '0.00', sesli_gorusme_dk: '0.00', goruntulu_gorusme_dk: '0.00' }, 'ölçüldü, yok');
    assert.deepEqual(of(d0), {}, 'bugün bitmedi');
    const one = usage.find((e) => e.idempotency_key === `usage-oda_dinleyen_dk-${d2}`);
    assert.deepEqual([one.provider_code, one.period, one.occurred_at], ['oracle', d2.slice(0, 7), `${d2}T20:59:59Z`]);
    await until(async () => {
      const s = await sent();
      return s.day === d1 && s.usage_error === null;
    });

    // The admin sees where it stands; sent days go once.
    const a = await signUp('Bakan');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [a.user.id]);
    const [, status] = await call('GET', '/api/admin/finance-sync', null, a.session);
    assert.deepEqual([status.usageDay, status.usageError], [d1, null]);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(panel.events.filter((e) => e.type === 'usage').length, 8);
  });

  test('biten günlerin oyun net kalanı (bahis − kazanç) oyun sağlayıcısı başına panele kullanım olarak gider; panel reddederse gün bekler', async () => {
    const day = async (n) => (await h.sql.query("SELECT to_char((now() AT TIME ZONE 'Europe/Istanbul')::date - $1::int, 'YYYY-MM-DD') AS d", [n])).rows[0].d;
    const [d3, d2, d1, d0] = [await day(3), await day(2), await day(1), await day(0)];
    // The last day a round sends: yesterday, once an hour of today has gone (a bet given back just after midnight).
    const last = (await h.sql.query("SELECT to_char(((now() AT TIME ZONE 'Europe/Istanbul') - interval '1 hour')::date - 1, 'YYYY-MM-DD') AS d")).rows[0].d;
    const p = `tg${rnd(6).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
    await h.sql.query("INSERT INTO game_providers (id, name, launch_url, secret, player_salt, status) VALUES ($1, 'Oyun Ortağı', 'https://games.example.com/{token}', $2, $2, 'on')", [p, 's'.repeat(40)]);
    const who = await signUp('Oyuncu');
    const at = (d, hh) => `${d} ${hh}:00:00+03`;
    const tx = (id, kind, cents, created, state = 'ok') =>
      h.sql.query('INSERT INTO game_wallet_tx (provider, tx_id, kind, user_id, round_id, amount, cents, state, created_at) VALUES ($1, $2, $3, $4, $2, $5, $6, $7, $8)', [p, id, kind, who.user.id, Math.floor(cents / 100), cents, state, created]);
    // Two days ago: 1000 staked, 250.50 won, a 500 bet given back (it never stood). Yesterday the player won 300 more
    // than they staked. Today isn't over.
    await tx('a1', 'debit', 100000, at(d2, '00'));
    await tx('a2', 'credit', 25050, at(d2, '12'));
    await tx('a3', 'debit', 50000, at(d2, '23'), 'rolled_back');
    await tx('b1', 'debit', 10000, at(d1, '10'));
    await tx('b2', 'credit', 40000, at(d1, '10'));
    await tx('c1', 'debit', 99900, at(d0, '00'));
    const sent = () => h.sql.query("SELECT to_char(game_day, 'YYYY-MM-DD') AS day, game_error, last_error, usage_error FROM finance_sync WHERE id = 1").then((r) => r.rows[0]);

    // The panel refuses (no cost provider matched there yet): the day waits, the money feed stays healthy.
    panel.refuse = 'usage';
    await h.sql.query('UPDATE finance_sync SET game_day = $1, game_error = NULL WHERE id = 1', [d3]);
    const waiting = await until(async () => ((await sent()).game_error ? sent() : null));
    assert.match(waiting.game_error, new RegExp(`^${d2}: Tanımsız`));
    assert.deepEqual([waiting.day, waiting.last_error], [d3, null]);
    panel.refuse = null;

    const mine = () => panel.events.filter((e) => e.type === 'usage' && e.game_provider === p);
    await until(async () => (await sent()).day === last && (await sent()).game_error === null);
    const ev = Object.fromEntries(mine().map((e) => [e.idempotency_key, e]));
    assert.deepEqual(ev[`usage-oyun-${p}-${d2}`], {
      type: 'usage',
      idempotency_key: `usage-oyun-${p}-${d2}`,
      occurred_at: `${d2}T20:59:59Z`,
      game_provider: p,
      game_provider_name: 'Oyun Ortağı',
      service: 'oyun_net_kalan',
      period: d2.slice(0, 7),
      coins: '749.50',
      note: 'Similar Club: oyunların net kalanı (bahis − kazanç), jeton',
    });
    if (last === d1) assert.equal(ev[`usage-oyun-${p}-${d1}`].coins, '-300.00', 'a day the players won is below zero');
    assert.ok(!ev[`usage-oyun-${p}-${d0}`], 'bugün bitmedi');

    const a = await signUp('Bakan');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [a.user.id]);
    const [, status] = await call('GET', '/api/admin/finance-sync', null, a.session);
    assert.deepEqual([status.gameDay, status.gameError], [last, null]);
    const n = mine().length;
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(mine().length, n, 'sent days go once');
    // The rows were typed here, not played (no ledger rows): gone, so the harness's money audit sees none of them.
    await h.sql.query('DELETE FROM game_wallet_tx WHERE provider = $1', [p]);
    await h.sql.query("UPDATE game_providers SET status = 'off' WHERE id = $1", [p]);
  });
});

describe('Defter satırı → panel olayı', () => {
  const row = (x) => ({ id: 7, user_id: 'u1', counterparty: null, channel: null, detail: {}, created_at: '2026-11-01T10:00:00Z', ref: 'r', reason: '', ...x });

  test('mağaza satın alması: liste fiyatıyla satış + ilk alım hediyesi; iadesi aynı satışa bağlanır', () => {
    const buy = eventsOf(row({ currency: 'coin', amount: 2000, channel: 'mixed', detail: { purchase: 42 }, platform: 'android', product_id: 'coins_1000', p_coins: 1000, p_bonus: 1000 }));
    assert.deepEqual(
      buy.map((e) => [e.type, e.idempotency_key, e.channel ?? e.campaign_ref, e.amount, e.coins]),
      [
        ['purchase', 'purchase-42', 'google', '29.99', 1000],
        ['bonus_grant', 'purchase-42-bonus', 'ilk_alim_hediyesi', undefined, 1000],
      ],
    );
    const back = eventsOf(row({ currency: 'coin', amount: -800, reason: 'İade: satın alınan jeton geri alındı', detail: { purchase: 42 }, platform: 'ios' }));
    assert.deepEqual(back.map((e) => [e.type, e.idempotency_key, e.original_key]), [['refund', 'refund-42', 'purchase-42']]);
    // Coins already spent: only gift diamonds come back, and it is still the purchase's refund.
    const dia = eventsOf(row({ currency: 'diamond', amount: -500, reason: 'İade: hediye elması geri alındı', counterparty: 'u2', detail: { purchase: 42 }, platform: 'android' }));
    assert.deepEqual(dia.map((e) => [e.type, e.idempotency_key]), [['refund', 'refund-42']]);
  });

  test('oyun turu oyunun kimliğiyle gider (panel kullanımını sayar); paketin ek jetonu ayrı hediye; yönetim yüklemesi gönderilmez', () => {
    const [g] = eventsOf(row({ currency: 'coin', amount: -500, reason: 'Uygulama içi: Bulmaca · tur (500)', detail: { game: 'api:bulmaca' } }));
    assert.deepEqual([g.type, g.item_ref, g.coins], ['coin_spend', 'api:bulmaca', 500]);
    const [old] = eventsOf(row({ currency: 'coin', amount: -500, reason: 'Uygulama içi: Bulmaca · tur (500)' }));
    assert.equal(old.item_ref, 'Bulmaca · tur (500)');
    const buy = eventsOf(row({ currency: 'coin', amount: 5500, channel: 'mixed', detail: { purchase: 43 }, platform: 'android', product_id: 'coins_5000', p_coins: 5000, p_bonus: 0, p_extra: 500 }));
    assert.deepEqual(buy.map((e) => [e.type, e.idempotency_key, e.campaign_ref ?? e.channel, e.coins]), [
      ['purchase', 'purchase-43', 'google', 5000],
      ['bonus_grant', 'purchase-43-ek', 'paket_ek_jeton', 500],
    ]);
    // A management load and its take-back: the giver's row sends nothing, the receiving row a coin_transfer from it.
    for (const x of [
      { amount: -1000, reason: 'Yönetim jeton yüklemesi', channel: 'toptan', counterparty: 'u2', detail: { transfer: 1, valueTl: 50 } },
      { amount: -1000, reason: 'Yanlış jeton yüklemesi geri alındı', channel: 'jeton_noktasi', counterparty: 'bank', ref: 'jeton-geri:1', detail: { transfer: 2, reverses: 1 } },
    ])
      assert.deepEqual(eventsOf(row({ currency: 'coin', ...x })), [], x.reason);
    for (const [x, from] of [
      [{ amount: 1000, reason: 'Jeton yüklemesi (yönetim)', channel: 'jeton_noktasi', counterparty: 'bank', ref: 'r-in', detail: { transfer: 1, valueTl: 50 } }, 'bank'],
      [{ amount: 1000, reason: 'Geri alınan yönetim yüklemesi', channel: 'toptan', counterparty: 'u2', ref: 'jeton-geri:1-in', detail: { transfer: 2, reverses: 1 } }, 'u2'],
    ])
      assert.deepEqual(eventsOf(row({ currency: 'coin', ...x })), [{ idempotency_key: 'ledger-7', occurred_at: '2026-11-01T10:00:00.000Z', type: 'coin_transfer', from_ref: from, user_ref: 'u1', coins: 1000, channel_ref: 'jeton_noktasi' }], x.reason);
  });

  test('toptan alım satıştır; Jeton Noktası → kullanıcı aktarımı coin_transfer olarak (yalnız alanın satırından) gider; elmas düşüşleri gönderilmez', () => {
    const [w] = eventsOf(row({ currency: 'coin', amount: 100000, channel: 'toptan', detail: { priceTl: 2350.5 } }));
    assert.deepEqual([w.type, w.channel, w.amount, w.coins], ['purchase', 'jeton_noktasi', '2350.50', 100000]);
    const [t] = eventsOf(row({ currency: 'coin', amount: 500, channel: 'jeton_noktasi', reason: 'Jeton Noktası yüklemesi', counterparty: 'bank', ref: 'ab12-in', detail: { transfer: 9 } }));
    assert.deepEqual([t.type, t.from_ref, t.user_ref, t.coins], ['coin_transfer', 'bank', 'u1', 500]);
    assert.deepEqual(eventsOf(row({ currency: 'coin', amount: -500, reason: 'Jeton Noktası satışı', counterparty: 'u2', ref: 'ab12', detail: { transfer: 9 } })), []);
    // A credit with a '-in' ref but no transfer (a gift's receiving side is a diamond row; nothing else) stays as it was.
    assert.deepEqual(eventsOf(row({ currency: 'coin', amount: 500, channel: 'jeton_noktasi', counterparty: 'bank', ref: 'ab12-in' })), []);
    assert.deepEqual(eventsOf(row({ currency: 'diamond', amount: -500, reason: 'Jetona çevrildi' })), []);
    assert.deepEqual(eventsOf(row({ currency: 'game', amount: 50, reason: 'Oyun' })), []);
  });

  test('0 TL toptan üretim satış değil promosyondur (panel 0 tutarlı satışı reddeder); hep aynı olay kurulur', () => {
    const free = row({ currency: 'coin', amount: 50_000, channel: 'toptan', detail: { transfer: 3, priceTl: 0 } });
    assert.deepEqual(eventsOf(free), [{ idempotency_key: 'ledger-7', occurred_at: '2026-11-01T10:00:00.000Z', type: 'promotion', user_ref: 'u1', coins: 50_000, campaign_ref: 'toptan_ucretsiz' }]);
    assert.deepEqual(eventsOf(free), eventsOf(free));
    // A price of 1 kuruş is a sale.
    assert.equal(eventsOf(row({ currency: 'coin', amount: 10, channel: 'toptan', detail: { priceTl: 0.01 } }))[0].type, 'purchase');
  });

  test('geri alınan toptan üretim o satışın iadesidir (payı kadar); bedava üretiminki ve eski üretiminki ayrı', () => {
    const back = (detail) => row({ id: 9, currency: 'coin', amount: -6000, channel: 'toptan', reason: 'Toptan üretim geri alındı', detail: { transfer: 5, reverses: 3, lots: [], ...detail } });
    assert.deepEqual(eventsOf(back({ wholesaleLedger: 4, priceTl: 600, wholesalePriceTl: 1000 })), [
      { idempotency_key: 'ledger-9', occurred_at: '2026-11-01T10:00:00.000Z', type: 'refund', original_key: 'ledger-4', amount: '600.00', coins_recovered: 6000, reason: 'Toptan üretim geri alındı' },
    ]);
    // Free stock (sent as a promotion) or a share under a kuruş: the coins leave as a spend.
    for (const d of [{ wholesaleLedger: 4, priceTl: 0, wholesalePriceTl: 0 }, { wholesaleLedger: 4, priceTl: 0, wholesalePriceTl: 1000 }])
      assert.deepEqual(eventsOf(back(d)).map((e) => [e.type, e.item_ref, e.coins]), [['coin_spend', 'toptan_geri_alindi', 6000]]);
    // A wholesale made before its price went to finance sent nothing; neither does its take-back.
    assert.deepEqual(eventsOf(back({})), []);
  });

  test('ücretli mesaj hediye, arama dakikası arama olarak; kazananın elmas satırı ikinci kez gitmez', () => {
    const [m] = eventsOf(row({ currency: 'coin', amount: -240, counterparty: 'star', reason: 'Mesaj ücreti', ref: 'msg:5', detail: { oneOnOne: 'message', message: 5 } }));
    assert.deepEqual([m.type, m.sender_ref, m.publisher_ref, m.coins, m.gift_ref], ['gift', 'u1', 'star', 240, 'mesaj_ucreti']);
    const [k] = eventsOf(row({ currency: 'coin', amount: -2000, counterparty: 'star', reason: 'Görüntülü arama · 2. dakika', ref: 'call:9:2', detail: { oneOnOne: 'video_call', call: 9 } }));
    assert.deepEqual([k.type, k.user_ref, k.publisher_ref, k.coins, k.minutes, k.kind], ['call', 'u1', 'star', 2000, '1', 'video']);
    const [e] = eventsOf(row({ currency: 'coin', amount: -500, reason: 'Sesli eşleşme · 1. dakika', detail: { oneOnOne: 'match_voice' } }));
    assert.deepEqual([e.type, e.coins, e.item_ref], ['coin_spend', 500, 'match_voice'], 'kimse kazanmazsa harcama');
    assert.deepEqual(eventsOf(row({ currency: 'diamond', amount: 240, counterparty: 'u1', reason: 'Mesaj ücreti', ref: 'msg:5-in' })), []);
    // Held for the answer (message-holds.mjs): nothing while it waits, nothing when the coins go back; won, the
    // streamer's row sends the payer's row's gift (its key and time, so one sent from that row before is a duplicate).
    const held = row({ id: 8, currency: 'coin', amount: -240, counterparty: 'star', reason: 'Mesaj ücreti (cevap bekleniyor)', ref: 'msg:6', detail: { oneOnOne: 'message', message: 6, held: true } });
    assert.deepEqual(eventsOf(held), []);
    assert.deepEqual(eventsOf(row({ currency: 'coin', amount: 240, counterparty: 'star', reason: 'Mesaj ücreti iadesi (zamanında cevap gelmedi)', ref: 'msg:6:iade', detail: { message: 6 } })), []);
    const won = eventsOf(row({ id: 9, user_id: 'star', currency: 'diamond', amount: 240, counterparty: 'u1', reason: 'Mesaj ücreti', ref: 'msg:6-in', created_at: '2026-11-01T10:04:00Z', s_id: 8, s_amount: -240, s_detail: held.detail, s_created_at: held.created_at }));
    assert.deepEqual(won, eventsOf({ ...held, detail: { oneOnOne: 'message', message: 6 } }));
    assert.deepEqual([won[0].idempotency_key, won[0].occurred_at, won[0].publisher_ref], ['ledger-8', '2026-11-01T10:00:00.000Z', 'star']);
    // Özel albüm (private-album.mjs): a gift to the streamer named 'ozel_album'; the streamer's diamond row isn't sent again.
    const [a] = eventsOf(row({ currency: 'coin', amount: -500, counterparty: 'star', reason: 'Özel albüm: Yıldız', ref: 'alb1', detail: { privateAlbum: 'star' } }));
    assert.deepEqual([a.type, a.sender_ref, a.publisher_ref, a.coins, a.gift_ref], ['gift', 'u1', 'star', 500, 'ozel_album']);
    assert.deepEqual(eventsOf(row({ currency: 'diamond', amount: 500, counterparty: 'u1', reason: 'Özel albüm açıldı: Kaan', ref: 'alb1-in' })), []);
  });

  test('ödül jetonu kampanya, geri alınması harcama; uygulama içi harcamalar ve çanta hediyesi gider', () => {
    const grant = (reason) => eventsOf(row({ currency: 'coin', amount: 100, channel: 'odul', reason }))[0];
    assert.deepEqual(['Hoş geldin hediyesi', 'Davet ödülü: arkadaşın katıldı', 'Görev ödülü: 1 görüntülü arama yap', 'Aile sandığı: Bronz'].map((x) => [grant(x).type, grant(x).campaign_ref]), [
      ['bonus_grant', 'hos_geldin'],
      ['bonus_grant', 'davet_odulu'],
      ['bonus_grant', 'gorev_odulu'],
      ['bonus_grant', 'aile_sandigi'],
    ]);
    // Normal coins since 2 Jan 2027 (channel 'gorev'): the same campaigns.
    const normal = (reason) => eventsOf(row({ currency: 'coin', amount: 100, channel: 'gorev', reason }))[0].campaign_ref;
    assert.deepEqual([normal('Görev ödülü: 1 görüntülü arama yap'), normal('Aile sandığı: Bronz')], ['gorev_odulu', 'aile_sandigi']);
    const spend = (reason, detail = {}) => eventsOf(row({ currency: 'coin', amount: -500, reason, detail })).map((x) => [x.type, x.coins, x.item_ref]);
    assert.deepEqual(spend('Aile kurma: Kartallar'), [['coin_spend', 500, 'aile_kurma']]);
    assert.deepEqual(spend('Animasyon: Konfeti', { animation: 'confetti' }), [['coin_spend', 500, 'oda_animasyonu:confetti']]);
    assert.deepEqual(spend('Koltuk rengi: Pembe', { seatColor: 'pink' }), [['coin_spend', 500, 'koltuk_rengi:pink']]);
    assert.deepEqual(spend('Oda süslemesi: özel görsel (30 gün)'), [['coin_spend', 500, 'oda_ozel_gorsel']]);
    assert.deepEqual(spend('Davet ödülü geri alındı'), [['coin_spend', 500, 'davet_odulu_geri_alindi']]);
    // Held coins: a bond request changes hands later (the accepted bond is a gift).
    assert.deepEqual(spend('Bağ isteği: Kanka (Kanka)'), []);
  });

  test('hediye ve arama yayıncının o anki ajansını ve test jetonunu söyler', () => {
    const [g] = eventsOf(row({ user_id: 'star', currency: 'diamond', amount: 100, counterparty: 'u1', reason: 'Hediye alındı: Gül', ref: 'x-in', gift_id: 'g1', agency_ref: 'ag1', play: true }));
    assert.deepEqual(g, { idempotency_key: 'ledger-7', occurred_at: '2026-11-01T10:00:00.000Z', type: 'gift', sender_ref: 'u1', publisher_ref: 'star', coins: 100, gift_ref: 'g1', room_ref: null, agency_ref: 'ag1', play_money: true });
    const [k] = eventsOf(row({ currency: 'coin', amount: -2000, counterparty: 'star', reason: 'Sesli arama · 1. dakika', ref: 'call:9:1', detail: { oneOnOne: 'voice_call', call: 9 }, agency_ref: null, play: false }));
    assert.deepEqual(k, { idempotency_key: 'ledger-7', occurred_at: '2026-11-01T10:00:00.000Z', type: 'call', user_ref: 'u1', publisher_ref: 'star', coins: 2000, minutes: '1', kind: 'voice', agency_ref: null });
    const [m] = eventsOf(row({ currency: 'coin', amount: -240, counterparty: 'star', reason: 'Mesaj ücreti', ref: 'msg:5', detail: { oneOnOne: 'message', message: 5 }, agency_ref: 'ag2', play: true }));
    assert.deepEqual([m.agency_ref, m.play_money], ['ag2', true]);
    const [a] = eventsOf(row({ currency: 'coin', amount: -500, counterparty: 'star', reason: 'Özel albüm: Yıldız', ref: 'alb1', detail: { privateAlbum: 'star' }, agency_ref: 'ag2' }));
    assert.deepEqual([a.agency_ref, a.play_money], ['ag2', undefined]);
  });

  test('iade geri aldığı jetonu ve ters ibrazı söyler; geri alınan hediye elması o hediyenin geri alınmasıdır', () => {
    const at = '2026-11-01T10:00:00.000Z';
    const back = (x) => eventsOf(row({ currency: 'coin', amount: -800, reason: 'İade: satın alınan jeton geri alındı', detail: { purchase: 42 }, platform: 'android', ...x }));
    assert.deepEqual(back({ p_refund_coins: 800, p_refund_kind: 'chargeback' }), [
      { type: 'chargeback', idempotency_key: 'refund-42', occurred_at: at, original_key: 'purchase-42', reason: 'Ters ibraz', coins_recovered: 800 },
    ]);
    // A refund made before 197 (nothing written on the purchase): the event as it always was, so one sent stays a duplicate.
    assert.deepEqual(back({ p_refund_coins: null, p_refund_kind: null }), [{ type: 'refund', idempotency_key: 'refund-42', occurred_at: at, original_key: 'purchase-42', reason: 'Mağaza iadesi' }]);
    const dia = (x) =>
      eventsOf(row({ id: 50, currency: 'diamond', amount: -500, reason: 'İade: hediye elması geri alındı', counterparty: 'u2', detail: { purchase: 42, lock: 9 }, platform: 'android', p_refund_coins: 0, p_refund_kind: 'refund', ...x }));
    const gift = dia({ o_id: 31, o_reason: 'Hediye alındı: Gül', o_play: false });
    assert.deepEqual(gift[0], { type: 'refund', idempotency_key: 'refund-42', occurred_at: at, original_key: 'purchase-42', reason: 'Mağaza iadesi', coins_recovered: 0 });
    assert.deepEqual(gift[1], { idempotency_key: 'ledger-50', occurred_at: at, type: 'gift_reversal', original_key: 'ledger-31', coins: 500, reason: 'refund' });
    // A call minute's or a paid message's diamonds: the event is keyed by the payer's row.
    assert.equal(dia({ o_id: 33, o_reason: 'Görüntülü arama · 1. dakika', op_id: 32, op_detail: { oneOnOne: 'video_call', call: 9 }, o_play: false })[1].original_key, 'ledger-32');
    assert.equal(dia({ o_id: 35, o_reason: 'Özel albüm açıldı: Kaan', op_id: 34, op_detail: { privateAlbum: 'star' }, o_play: false })[1].original_key, 'ledger-34');
    // Paid with play money: the panel booked no earning, so there is none to take back.
    assert.deepEqual(dia({ o_id: 31, o_reason: 'Hediye alındı: Gül', o_play: true }).map((e) => e.type), ['refund']);
  });

  test('iadenin geri alamadığı hediye elması için yalnız ajans ve BD payı geri gider', () => {
    const at = '2026-11-01T10:00:00.000Z';
    const k = (x) => commissionReversalOf({ id: 9, amount: 500, taken: 0, o_id: 31, o_reason: 'Hediye alındı: Gül', o_play: false, ...x }, 42, at);
    // Its lock had opened: nothing taken back, all of it.
    assert.deepEqual(k(), { type: 'commission_reversal', idempotency_key: 'refund-42-k9', occurred_at: at, original_key: 'ledger-31', coins: 500, reason: 'refund' });
    // Still locked but the streamer had spent part: the rest (the part taken back went as gift_reversal).
    assert.equal(k({ taken: 350 }).coins, 150);
    assert.equal(k({ taken: 500 }), null, 'hepsi geri alındı');
    assert.equal(k({ o_play: true }), null, 'test jetonu: panel kazanç yazmadı');
    assert.equal(k({ o_id: null, o_reason: null }), null, 'kazanç olarak gitmemiş');
    assert.equal(k({ o_id: 33, o_reason: 'Görüntülü arama', op_id: 32, op_detail: { oneOnOne: 'video_call' } }).original_key, 'ledger-32');
  });

  test('test satın almasının iadesi geri alınan jetonu harcama olarak gönderir; hediye elması için bir şey gitmez', () => {
    for (const x of [{ platform: 'test' }, { platform: 'android', p_sandbox: true }]) {
      const [t] = eventsOf(row({ currency: 'coin', amount: -1500, reason: 'İade: satın alınan jeton geri alındı', detail: { purchase: 44 }, ...x }));
      assert.deepEqual([t.type, t.idempotency_key, t.user_ref, t.coins, t.item_ref], ['coin_spend', 'ledger-7', 'u1', 1500, 'test_satin_alma_iadesi'], x.platform);
    }
    assert.deepEqual(eventsOf(row({ currency: 'diamond', amount: -500, reason: 'İade: hediye elması geri alındı', counterparty: 'u2', detail: { purchase: 44, lock: 3 }, platform: 'test', o_id: 5, o_reason: 'Hediye alındı', o_play: true })), []);
  });

  test('çanta hediyesi gönderene verilip alana hediye edilmiş sayılır; VIP uzatma harcamadır; oyun bahsi iadesi jetonu geri verir', () => {
    const at = '2026-11-01T10:00:00.000Z';
    const bag = eventsOf(row({ id: 60, user_id: 'star', currency: 'diamond', amount: 300, counterparty: 'u1', reason: 'Çanta hediyesi alındı: Gül', ref: 'r1-in', gift_id: 'g1', gift_room: 'oda1', agency_ref: 'ag1', play: false }));
    assert.deepEqual(bag, [
      { type: 'bonus_grant', idempotency_key: 'ledger-60-canta', occurred_at: at, user_ref: 'u1', coins: 300, campaign_ref: 'canta_hediyesi' },
      // The app pays the agency nothing on a bag gift: the panel books her earning without agency or BD shares.
      { idempotency_key: 'ledger-60', occurred_at: at, type: 'gift', sender_ref: 'u1', publisher_ref: 'star', coins: 300, gift_ref: 'g1', room_ref: 'oda1', agency_ref: 'ag1', commission: false },
    ]);
    // A paid gift carries no such mark.
    assert.equal(eventsOf(row({ id: 61, user_id: 'star', currency: 'diamond', amount: 300, counterparty: 'u1', reason: 'Hediye alındı: Gül', ref: 'r2-in', gift_id: 'g1', agency_ref: 'ag1' }))[0].commission, undefined);
    const [v] = eventsOf(row({ currency: 'coin', amount: -5000, reason: 'VIP yükseltme koruma dönemi', detail: { vipExtend: { days: 7 } } }));
    assert.deepEqual([v.type, v.coins, v.item_ref], ['coin_spend', 5000, 'vip_uzatma']);
    const [g] = eventsOf(row({ currency: 'coin', amount: 400, reason: 'Bulmaca: bahis iadesi', ref: 'gp:prov1:tx9', detail: { lots: [{ lot: 3, channel: 'google', amount: 400 }] } }));
    assert.deepEqual(g, { idempotency_key: 'ledger-7', occurred_at: at, type: 'bonus_grant', user_ref: 'u1', coins: 400, campaign_ref: 'oyun_bahis_iadesi' });
  });

  test('oyun bahsi iadesi geri verdiği bahsin olayını söyler (panel oyunun gelirinden düşer); bahsi bilinmeyen eski satır eskisi gibi', () => {
    const at = '2026-11-01T10:00:00.000Z';
    const [g] = eventsOf(
      row({ id: 9, currency: 'coin', amount: 400, reason: 'Bulmaca: bahis iadesi', ref: 'gp:prov1:tx9', detail: { lots: [{ lot: 3, channel: 'google', amount: 400 }], stake: 'gp:prov1:tx8' }, stake_id: 8 }),
    );
    assert.deepEqual(g, { idempotency_key: 'ledger-9', occurred_at: at, type: 'bonus_grant', user_ref: 'u1', coins: 400, campaign_ref: 'oyun_bahis_iadesi', original_key: 'ledger-8' });
    const [old] = eventsOf(row({ id: 9, currency: 'coin', amount: 400, reason: 'Bulmaca: bahis iadesi', ref: 'gp:prov1:tx9', detail: { lots: [] }, stake_id: null }));
    assert.deepEqual(old, { idempotency_key: 'ledger-9', occurred_at: at, type: 'bonus_grant', user_ref: 'u1', coins: 400, campaign_ref: 'oyun_bahis_iadesi' });
  });

  test('haftalık yayıncı bonusu ve asistan payı yayıncının hediye dışı kazancı olarak gider; geri alınmaları ters kayıt', () => {
    const at = '2026-11-01T10:00:00.000Z';
    const bonus = (x) => eventsOf(row({ user_id: 'star', currency: 'diamond', channel: 'yayinci_bonus', ...x }));
    assert.deepEqual(bonus({ id: 70, amount: 10_000, reason: 'Haftalık yayıncı bonusu', ref: 'hbonus:2026-10-26:star', detail: { week: '2026-10-26', hostBonus: 3 }, bonus_agency: 'ag1' }), [
      { idempotency_key: 'ledger-70', occurred_at: at, type: 'publisher_bonus', publisher_ref: 'star', agency_ref: 'ag1', diamonds: 10_000, kind: 'host_bonus' },
    ]);
    // A yönetim yayıncısı's bonus: no agency.
    assert.equal(bonus({ amount: 20_000, reason: 'Haftalık yayıncı bonusu', detail: { hostBonus: 4 }, bonus_agency: null })[0].agency_ref, null);
    // Staff take it back, or a store refund of the week's gifts takes part of it (not "İade: …", but on a purchase).
    assert.deepEqual(bonus({ id: 71, amount: -4_000, reason: 'Haftalık yayıncı bonusu geri alındı', ref: 'hbonus:3:back', detail: { hostBonus: 3 }, bonus_agency: 'ag1' }), [
      { idempotency_key: 'ledger-71', occurred_at: at, type: 'publisher_bonus', publisher_ref: 'star', agency_ref: 'ag1', diamonds: 4_000, kind: 'host_bonus', reversal: true },
    ]);
    const [refund] = bonus({ amount: -2_000, reason: 'Haftalık yayıncı bonusu geri alındı: hediye iade edildi', detail: { hostBonus: 3, purchase: 42 }, platform: 'android', bonus_agency: 'ag1' });
    assert.deepEqual([refund.type, refund.diamonds, refund.reversal, refund.kind], ['publisher_bonus', 2_000, true, 'host_bonus']);
    // An agency assistant's whole diamonds of the agency's commission, and what a reversal takes back.
    const share = (x) => eventsOf(row({ id: 72, user_id: 'helper', currency: 'diamond', channel: 'asistan', ref: 'asistan:k5', ...x }));
    assert.deepEqual(share({ amount: 3, reason: 'Ajans asistanı payı', detail: { commission: 5, agency: 'ag2' }, bonus_agency: 'ag2' }), [
      { idempotency_key: 'ledger-72', occurred_at: at, type: 'publisher_bonus', publisher_ref: 'helper', agency_ref: 'ag2', diamonds: 3, kind: 'assistant_share' },
    ]);
    assert.deepEqual(share({ amount: -3, reason: 'Ajans asistanı payı geri alındı', detail: { commission: 5, reverses: 1 }, bonus_agency: 'ag2' })[0], {
      idempotency_key: 'ledger-72',
      occurred_at: at,
      type: 'publisher_bonus',
      publisher_ref: 'helper',
      agency_ref: 'ag2',
      diamonds: 3,
      kind: 'assistant_share',
      reversal: true,
    });
  });

  test("mağazanın aldığı fiyat bilindiğinde satış tutarı odur; uygulamanın liste fiyatı yanında gider", () => {
    const [p] = eventsOf(row({ currency: 'coin', amount: 1000, channel: 'apple', detail: { purchase: 45 }, platform: 'ios', product_id: 'coins_1000', p_coins: 1000, p_bonus: 0, p_price_tl: '29.99', p_store_price: '27.990', p_store_currency: 'EUR' }));
    assert.deepEqual([p.type, p.amount, p.currency, p.list_amount, p.list_currency], ['purchase', '27.99', 'EUR', '29.99', 'TRY']);
  });
});
