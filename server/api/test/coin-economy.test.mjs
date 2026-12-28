// Jeton Ekonomisi ve Satış Tahmini (coin-economy.mjs) against a real Postgres: each coin row in its own line, Coins Bank,
// admin and test accounts nowhere, the running day apart, everything adding up to the balances, no server id.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { addDays, dayAt, startOf } from '../coin-economy-rules.mjs';
import { PANEL_ROUTES } from '../panel.mjs';

// The rows are written straight in, at past times, as each module leaves them: no money check.
const h = startApi({ COIN_ECONOMY_CACHE_MS: '0' }, { moneyCheck: false });
const { call } = h;
const sql = async (q, p) => (await h.sql.query(q, p)).rows;
const HOUR = 36e5;
let n = 0;

const purse = new Map();
/** A coin row of `amount` at `at` (ms), its balance kept; lots: { channel: coins } of a credit. */
async function row(user, at, amount, reason, { ref = `ce-${++n}`, channel = null, detail = {}, lots = null } = {}) {
  const balance = (purse.get(user) ?? 0) + amount;
  purse.set(user, balance);
  const d = lots ? { ...detail, lots: Object.entries(lots).map(([c, a], i) => ({ lot: ++n + i, channel: c, amount: a })) } : detail;
  await sql("INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail, created_at) VALUES ($1, 'coin', $2, $3, $4, $5, $6, $7, to_timestamp($8 / 1000.0))", [user, amount, balance, reason, ref, channel, JSON.stringify(d), at]);
  await sql('UPDATE users SET coins = $2 WHERE id = $1', [user, balance]);
}
async function buy(user, at, coins, tl, { bonus = 0, platform = 'android', sandbox = false, status = 'credited' } = {}) {
  const [{ id }] = await sql('INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, bonus, sandbox, status, price_tl, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, to_timestamp($10 / 1000.0)) RETURNING id', [user, platform, 'p', `ce-t${++n}`, coins, bonus, sandbox, status, tl, at]);
  const paid = sandbox || platform === 'test' ? 'test' : platform === 'ios' ? 'apple' : platform === 'web' ? 'web' : 'google';
  await row(user, at, coins + bonus, 'Jeton satın alma', { ref: `buy:${n}`, channel: bonus ? 'karma' : paid, detail: { purchase: Number(id) }, lots: { [paid]: coins, ...(bonus && { bonus }) } });
  return Number(id);
}
async function bankSale(bank, user, at, coins, tl, { kind = 'bank_sale', treat = false } = {}) {
  const [{ id }] = await sql('INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, actor, ref, created_at) VALUES ($1, $2, $3, $4, $5, $2, $6, to_timestamp($7 / 1000.0)) RETURNING id', [kind, bank, user, coins, tl, `ce-s${++n}`, at]);
  const key = `${kind === 'bank_sale' ? 'jeton-satis' : 'jeton-yukleme'}-${id}`;
  await sql('INSERT INTO finance_outbox (key, event) VALUES ($1, $2)', [key, { type: 'purchase', amount: String(tl) }]);
  if (treat) await sql('INSERT INTO finance_outbox (key, event) VALUES ($1, $2)', [`${key}-ikram`, { type: 'refund', amount: String(tl) }]);
  await row(bank, at, -coins, kind === 'bank_sale' ? 'Jeton Noktası satışı' : 'Yönetim jeton yüklemesi', { channel: 'toptan', detail: { transfer: Number(id) } });
  await row(user, at, coins, 'Jeton Noktası yüklemesi', { channel: 'jeton_noktasi', detail: { transfer: Number(id) }, lots: { jeton_noktasi: coins } });
  return Number(id);
}

/** A management load taken back, `coins` of it (jeton.mjs): its TL goes back by the same share. */
async function takeBack(id, user, at, coins, tl) {
  const [{ id: back }] = await sql("INSERT INTO coin_transfers (kind, from_user, to_user, coins, actor, ref, reverses, created_at) SELECT 'admin_reverse', to_user, from_user, $2, actor, $3, id, to_timestamp($4 / 1000.0) FROM coin_transfers WHERE id = $1 RETURNING id", [id, coins, `geri:${id}`, at]);
  if (tl) await sql('INSERT INTO finance_outbox (key, event) VALUES ($1, $2)', [`jeton-yukleme-geri-${id}`, { type: 'refund', amount: String(tl) }]);
  await row(user, at, -coins, 'Yanlış jeton yüklemesi geri alındı', { ref: `jeton-geri:${id}`, channel: 'jeton_noktasi', detail: { transfer: Number(back), reverses: id }, lots: { jeton_noktasi: coins } });
}

describe('Jeton Ekonomisi ve Satış Tahmini', () => {
  let admin;
  const ask = async (s = '') => {
    const [st, j] = await call('GET', `/api/admin/economy/analysis${s}`, null, admin.session);
    assert.equal(st, 200, j.error);
    return j;
  };

  test('yetki, bozuk dönem ve boş kayıt', async () => {
    assert.ok(PANEL_ROUTES.has('GET /api/admin/economy/analysis'));
    admin = await h.signUp('Yönetici');
    assert.equal((await call('GET', '/api/admin/economy/analysis', null, admin.session))[0], 403);
    assert.equal((await call('GET', '/api/admin/economy/analysis'))[0], 401);
    await sql("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    for (const s of ['?from=x', '?from=2026-12-20&to=2026-12-10', '?from=2020-01-01&to=2020-01-05']) {
      const [st, j] = await call('GET', `/api/admin/economy/analysis${s}`, null, admin.session);
      assert.equal(st, 400, s);
      assert.match(j.error, /tarih|önce|en erken/);
    }
    assert.deepEqual([(await ask()).ready, (await ask()).empty], [true, true]);
  });

  test('her hareket kendi satırında; hariç hesaplar yok; bitmeyen gün ayrı; hesap bakiyeyle tutar', async () => {
    const people = {};
    for (const k of ['ayse', 'berk', 'cem', 'bank', 'eski', 'test', 'crew', 'patron', 'silinen']) people[k] = (await h.signUp(k)).user.id;
    const { ayse, berk, cem, bank, eski, test: tester, crew, patron, silinen } = people;
    const today = dayAt(Date.now());
    /** Hour `hh` of the day `back` days ago. */
    const at = (back, hh = 12) => startOf(addDays(today, -back)) + hh * HOUR;
    const D = (back) => addDays(today, -back);

    await row(bank, at(10, 0.4), 50_000, 'Toptan jeton alımı', { channel: 'toptan', lots: { toptan: 50_000 } });
    // The first record falls in the first hour of its day: that day counts.
    await row(ayse, at(10, 0.5), 100, 'Hoş geldin hediyesi', { channel: 'hosgeldin', lots: { hosgeldin: 100 } });
    await buy(ayse, at(9), 1000, 220, { bonus: 200 });
    await row(ayse, at(9, 13), -300, 'Hediye gönderildi: Gül', { detail: { gift: 1 } });
    await row(ayse, at(8), -500, 'Uygulama içi: Zeus · tur (500)', { ref: 'gp:tst:1', detail: { game: 'api:tst-1' } });
    await row(ayse, at(8, 13), 400, 'Zeus kazancı', { ref: 'gp:tst:2', channel: 'oyun', detail: { game: 'api:tst-1' }, lots: { oyun: 400 } });
    // A turn cancelled two days later: its coins come back as a refund of that game, not as a win.
    await row(ayse, at(7), -100, 'Uygulama içi: Zeus · tur (100)', { ref: 'gp:tst:3', detail: { game: 'api:tst-1' } });
    await row(ayse, at(6), 100, 'Zeus: iade', { ref: 'gp:tst:4', detail: { stake: 'gp:tst:3' } });
    await buy(ayse, at(5), 500, 110, { platform: 'web' });

    const refunded = await buy(berk, at(9, 15), 1000, 220, { status: 'refunded' });
    await row(berk, at(6, 15), -1000, 'İade: satın alınan jeton geri alındı', { ref: `refund:${refunded}:c1`, channel: 'google', detail: { purchase: refunded }, lots: { google: 1000 } });
    await bankSale(bank, berk, at(5, 9), 2000, 400);
    await bankSale(bank, berk, at(5, 10), 300, 60, { treat: true });
    await row(berk, at(5, 11), -200, 'Uygulama içi: Şanslı hediye Yıldız', { ref: 'lucky:a-p' });
    await row(berk, at(5, 11.1), -50, 'Hediye gönderildi: Yıldız (Şanslı)', { ref: 'lucky:a-0', detail: { gift: 2 } });
    await row(berk, at(5, 11.2), 120, 'Şanslı ödülü: Yıldız', { ref: 'lucky:a-k', channel: 'ugurlu', lots: { ugurlu: 120 } });
    await row(berk, at(4), -80, 'Mesaj ücreti (cevap bekleniyor)', { ref: 'msg:7', detail: { oneOnOne: 'message', held: true } });
    await row(berk, at(3), 80, 'Mesaj ücreti iadesi', { ref: 'msg:7:iade', detail: { message: 7 } });
    await row(berk, at(3, 13), -400, 'Neon çerçeve (7 gün)', { detail: { sku: 'fr-neon', kind: 'frame' } });
    await row(berk, at(2), 70, 'Elmastan çevrildi', { channel: 'cevir', lots: { cevir: 70 } });

    // A test purchase is no purchase, its gift no bonus; a management load paid with money is one.
    await buy(cem, at(4), 5000, 999, { sandbox: true, bonus: 100 });
    await bankSale(bank, cem, at(4, 14), 600, 120, { kind: 'admin_load' });
    // Closed since: its past stays, its coins are out of circulation.
    await buy(silinen, at(9), 50, 11);
    await sql('UPDATE users SET deleted_at = to_timestamp($2 / 1000.0) WHERE id = $1', [silinen, at(7)]);

    // None of these counts, whatever they do.
    await sql("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank]);
    await sql("INSERT INTO coin_transfers (kind, to_user, coins, value_tl, actor, ref) VALUES ('wholesale', $1, 10, 1, $2, 'ce-w')", [eski, admin.user.id]);
    await sql("UPDATE users SET role = 'admin' WHERE id = $1", [patron]);
    const [{ no }] = await sql('SELECT public_no AS no FROM users WHERE id = $1', [tester]);
    const view = (await call('GET', '/api/admin/live-settings', null, admin.session))[1];
    const [set, why] = await call('POST', '/api/admin/live-settings', { changes: { test_ids: String(no) }, reason: 'Test', baseV: view.v, confirm: true }, admin.session);
    assert.equal(set, 200, why.error);
    await sql("INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, 'member', 'deneme', $2)", [crew, admin.user.id]);
    for (const id of [eski, tester, patron, crew]) {
      // The database itself refuses a test account's purchase (crew wall): its coins come as test coins.
      if (id === crew) await row(id, at(6), 9000, 'Test yüklemesi', { channel: 'test', lots: { test: 9000 } });
      else await buy(id, at(6), 9000, 1980);
      await row(id, at(5), -7000, 'Hediye gönderildi: Kale', { detail: { gift: 3 } });
    }
    // Today, one minute ago at the latest.
    const soon = Math.max(startOf(today), Date.now() - 60_000);
    await buy(ayse, soon, 700, 154);
    await row(ayse, soon, -70, 'Bilinmeyen yeni bir harcama');

    const j = await ask(`?from=${D(12)}&to=${today}`);
    assert.equal(j.ready, true);
    assert.deepEqual([j.firstDay, j.lastDay, j.days, j.today], [D(10), D(1), 10, today]);
    // Staff: the admin, patron and the panel's own account.
    assert.deepEqual(j.out, { bank: 2, staff: 3, test: 2 });

    const t = j.totals;
    assert.deepEqual([t.bought, t.tl], [1000 + 500 + 2000 + 600 + 50, 220 + 110 + 400 + 120 + 11], 'alım: hediyesi, ikram, deneme alımı ve iade edilen yok');
    assert.deepEqual([t.gross, t.returned, t.won], [300 + 500 + 100 + 250 + 80 + 400, 100 + 80, 400 + 120]);
    assert.equal(t.net, t.gross - t.returned - t.won);
    assert.deepEqual([t.played, t.gameWon, j.rtp, j.lucky.played, j.lucky.won, j.lucky.rtp], [500, 400, 80, 250, 120, 48]);
    assert.deepEqual(j.uses, { gift: 300, game: 100, lucky: 130, shop: 400, talk: 0, bond: 0, family: 0, other: 0 });
    assert.deepEqual([j.returns.game, j.returns.talk, t.voided, t.undoBought, t.converted, t.test], [100, 80, 1000, 1000, 70, 5100]);
    assert.deepEqual(Object.fromEntries(j.free.filter((x) => x.coins).map((x) => [x.key, x.coins])), { welcome: 100, purchase: 200, promo: 300 });
    assert.deepEqual(j.games.map((g) => [g.played, g.won, g.rtp]), [[500, 400, 80]]);

    // The sum of it all is what the accounts hold: opening + everything = closing, and closing + today = now.
    assert.deepEqual([j.bridge.from, j.bridge.to, j.bridge.opening], [D(10), D(1), 0]);
    assert.equal(j.bridge.closing, t.bought + t.voided + t.free + t.converted + t.test - t.undoBought - t.undoFree - t.net);
    const held = [ayse, berk, cem, silinen].reduce((s, id) => s + purse.get(id), 0);
    assert.equal(j.bridge.closing + 700 - 70, held);
    assert.deepEqual(j.check, { people: 0, coins: 0, unknownIn: 0, unknownOut: 70 }, 'tanınmayan harcama görünür');
    assert.equal(j.circulation.balance, held - purse.get(silinen));
    assert.equal(j.circulation.active, 3);

    // The running day stands apart; the days before it at the same hour.
    assert.equal(j.series.length, 10);
    assert.equal(j.series.at(-1).day, D(1));
    assert.equal(j.running.bought, 700);
    assert.equal(j.running.net, 70);
    const into = (Date.parse(j.asOf) - startOf(today)) / HOUR;
    const early = [[12, 500], [9, 2000], [14, 600]].reduce((sum, [hh, coins]) => sum + (hh < into ? coins : 0), 0);
    assert.deepEqual([j.running.sameTime.days, j.running.sameTime.bought], [7, Math.round(early / 7)]);
    const s = Object.fromEntries(j.series.map((x) => [x.day, x]));
    assert.deepEqual([s[D(9)].bought, s[D(9)].payersNew, s[D(9)].payersAgain, s[D(5)].payersNew, s[D(5)].payersAgain], [1050, 2, 0, 1, 1], 'iade edilen ilk alım ödeme sayılmaz');
    assert.deepEqual([s[D(9)].bought_3, s[D(8)].bought_3, s[D(8)].rtp, s[D(7)].ratio], [null, 350, 80, 0]);
    assert.equal(s[D(1)].bought_7, Math.round((2500 + 600) / 7));

    // Who buys when: refunded purchases aside.
    assert.deepEqual([j.before.n, j.gaps.n, j.repeat.buyers, j.repeat.again], [6, 2, 4, 1]);
    assert.deepEqual([j.top.payers, j.top.total, j.top.share], [4, 861 + 154, 100]);
    assert.deepEqual([j.top.rows[0].tl, j.top.rows[0].name], [484, 'ayse']);
    const raw = JSON.stringify(j);
    for (const id of [...Object.values(people), admin.user.id]) assert.ok(!raw.includes(id), 'sunucu kimliği yok');
    assert.deepEqual(j.forecast.map((f) => [f.hours, f.ok, f.coins]), [[24, false, null], [48, false, null], [72, false, null], [168, false, null]]);
    assert.deepEqual(j.forecast[0].need[0], { what: 'days', have: 10, need: 21 });

    // A shorter past span: its own days, no running day.
    const p = await ask(`?from=${D(9)}&to=${D(8)}`);
    assert.deepEqual([p.days, p.totals.bought, p.running, p.lastDay], [2, 1050, null, D(8)]);
    assert.equal(p.bridge.opening + 1050 + 1000 + 200 - p.totals.net, p.bridge.closing);
    // Only today: no whole day yet, nothing averaged.
    const o = await ask(`?from=${today}&to=${today}`);
    assert.deepEqual([o.days, o.series, o.bridge, o.running.bought], [0, [], null, 700]);

    // An account that becomes staff leaves the whole past at the next read.
    await sql("UPDATE users SET role = 'admin' WHERE id = $1", [cem]);
    assert.equal((await ask(`?from=${D(12)}&to=${today}`)).totals.bought, t.bought - 600);
  });

  test('geri alınan yükleme ve iade hiçbir satış sayısına girmez; kalan parça girer; geri alınan hediye ve deneme jetonu kendi satırında', async () => {
    const [deniz, ece, bank] = [(await h.signUp('Deniz')).user.id, (await h.signUp('Ece')).user.id, (await h.signUp('Banka')).user.id];
    const today = dayAt(Date.now());
    const at = (back, hh = 12) => startOf(addDays(today, -back)) + hh * HOUR;
    const of = async () => (await ask(`?from=${addDays(today, -12)}&to=${today}`));
    const was = await of();
    const diff = (j, k) => j.totals[k] - was.totals[k];
    await sql("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank]);
    await row(bank, at(4, 1), 3_000_000, 'Toptan jeton alımı', { channel: 'toptan', lots: { toptan: 3_000_000 } });
    // Two million loaded by mistake and all of it taken back the next day.
    const wrong = await bankSale(bank, deniz, at(3, 9), 2_000_000, 440_000, { kind: 'admin_load' });
    await takeBack(wrong, deniz, at(2, 9), 2_000_000, 440_000);
    // 600 of 1.000 spent before it was taken back: that part was sold.
    const part = await bankSale(bank, ece, at(3, 10), 1000, 220, { kind: 'admin_load' });
    await row(ece, at(3, 11), -600, 'Hediye gönderildi: Gül', { detail: { gift: 1 } });
    await takeBack(part, ece, at(2, 10), 400, 88);
    // A load at no price and a test purchase, taken back: no store refund.
    const free = await bankSale(bank, ece, at(3, 12), 70, 0, { kind: 'admin_load' });
    await takeBack(free, ece, at(2, 12), 70, 0);
    const trial = await buy(ece, at(3, 13), 500, 110, { sandbox: true, status: 'refunded' });
    await row(ece, at(2, 13), -500, 'İade: satın alınan jeton geri alındı', { ref: `refund:${trial}:c1`, channel: 'test', detail: { purchase: trial }, lots: { test: 500 } });
    // A refund takes the purchase's gift too, as a bonus taken back.
    const gifted = await buy(ece, at(3, 14), 1000, 220, { bonus: 150, status: 'refunded' });
    await row(ece, at(2, 14), -1000, 'İade: satın alınan jeton geri alındı', { ref: `refund:${gifted}:c1`, channel: 'google', detail: { purchase: gifted }, lots: { google: 1000 } });
    await row(ece, at(2, 14), -150, 'İade: satın alınan jeton geri alındı', { ref: `refund:${gifted}:c2`, channel: 'bonus', detail: { purchase: gifted }, lots: { bonus: 150 } });

    // The finished days are kept in memory, and these rows were written into them: read them again.
    await h.restart();
    const j = await of();
    assert.deepEqual(['bought', 'tl', 'voided', 'undoBought'].map((k) => diff(j, k)), [600, 132, 2_000_000 + 400 + 1000, 2_000_000 + 400 + 1000]);
    assert.deepEqual(['free', 'undoFree', 'test', 'undoTest'].map((k) => diff(j, k)), [70 + 150, 70 + 150, 500, 500]);
    assert.equal(diff(j, 'net'), 600);
    const day = j.series.find((x) => x.day === addDays(today, -3));
    assert.deepEqual([day.bought, day.tl, day.payersNew, day.payersAgain], [600, 132, 1, 0]);
    assert.deepEqual(j.top.rows.filter((x) => ['Deniz', 'Ece'].includes(x.name)).map((x) => [x.name, x.tl, x.coins]), [['Ece', 132, 600]]);
    assert.equal(j.repeat.buyers, was.repeat.buyers + 1);
    assert.deepEqual(j.check, was.check);
    const t = j.totals;
    assert.equal(j.bridge.opening + t.bought + t.voided + t.free + t.converted + t.test - t.undoBought - t.undoFree - t.undoTest - t.net, j.bridge.closing);
  });
});
