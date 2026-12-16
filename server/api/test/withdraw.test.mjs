// Diamond withdrawals (withdraw.mjs) against a real Postgres (harness.mjs), on a test server: play money is
// on (ALLOW_TEST_TOPUP=1), so requests work end to end but can never be marked paid. Paying out on a server
// with real money only is in hardening.test.mjs. The store lock is 0 days here, so gifted diamonds are unlocked.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { plainLatin, validIban } from '../withdraw.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ LOCK_DAYS_STORE: '0', TEST_TOPUP_DAILY: '1000000', AGENCY_JOBS: '0' });
const { call, signUp } = h;
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const ref = () => `w${rnd(8)}`;
const IBAN = 'GB82 WEST 1234 5698 7654 32';
const iban = (diamonds, r = ref()) => ({ diamonds, method: 'iban', details: { holder: 'Ada Yılmaz', account: IBAN }, ref: r });

let host, fan, admin, other;
const withdraw = (body, s = host.session) => call('POST', '/api/wallet/withdraw', body, s);
const diamonds = async (s = host.session) => (await ok(call('GET', '/api/me', null, s))).user.diamonds;

describe('para çekme', () => {
  test('hazırlık: yayıncıya 99.995 açık elmas', async () => {
    [host, fan, admin, other] = await Promise.all(['Yayıncı', 'Hayran', 'Yönetici', 'Başkası'].map((n) => signUp(n)));
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    await h.sql.query("UPDATE users SET gender = 'Kadın' WHERE id = ANY($1::uuid[])", [[host.user.id, other.user.id, admin.user.id]]); // streamer-rule.mjs: who may take money out
    for (let i = 0; i < 10; i++) await ok(call('POST', '/api/wallet/test-topup', { amount: 10_000, ref: ref() }, fan.session));
    await ok(call('POST', '/api/gifts/send', { to: host.user.id, giftId: 'g8', count: 5, ref: ref() }, fan.session));
    const e = await ok(call('GET', '/api/wallet/earnings', null, host.session));
    assert.equal(e.diamonds, 99_995);
    assert.equal(e.withdrawable, 99_995);
  });

  test('IBAN: her ülkeden, kontrol basamağıyla', () => {
    for (const v of ['GB82WEST12345698765432', 'GB82 WEST 1234 5698 7654 32', 'DE89370400440532013000', 'TR330006100519786457841326', 'fr1420041010050500013m02606']) assert.ok(validIban(v), v);
    for (const v of ['GB83WEST12345698765432', 'TR', 'TR330006100519786457841327', '1234567890123456', 'GB82-WEST-1234']) assert.ok(!validIban(v), v);
  });

  // Owners, 16 Dec 2026: "türkçe karakter yok ibanda boşluk yok" (the IBAN without spaces: the talep test below).
  test('ödeme bilgisi: Türkçe harfler düz Latin harfleriyle', () => {
    assert.equal(plainLatin('Çağrı Şükrü Öğüt İnce'), 'Cagri Sukru Ogut Ince');
    assert.equal(plainLatin('ışık IŞIK âîû ÂÎÛ'), 'isik ISIK aiu AIU');
    assert.equal(plainLatin('Papara: Gül, José Müller'), 'Papara: Gul, Jose Muller');
    assert.equal(plainLatin('Wise: ada@example.com'), 'Wise: ada@example.com');
  });

  test('kurallar: en az, en çok, yöntem, hesap bilgisi', async () => {
    assert.equal((await withdraw(iban(9_999)))[0], 400, 'en az 10.000');
    assert.equal((await withdraw(iban(1_000_001)))[0], 400, 'en çok 1.000.000');
    assert.equal((await withdraw({ ...iban(50_000), method: 'paypal' }))[0], 400, 'yöntem');
    assert.equal((await withdraw({ ...iban(50_000), details: { holder: 'Ada', account: 'TR330006100519786457841327' } }))[0], 400, 'IBAN kontrol basamağı');
    assert.equal((await withdraw({ ...iban(50_000), details: { holder: 'A', account: IBAN } }))[0], 400, 'ad kısa');
    assert.equal((await withdraw({ ...iban(50_000), method: 'other', details: { holder: 'Ada Yılmaz', account: 'abc' } }))[0], 400, 'hesap kısa');
    assert.equal((await withdraw({ ...iban(50_000), ref: 'kısa' }))[0], 400, 'istek kimliği');
    assert.equal(await diamonds(), 99_995, 'hiçbiri elmas almadı');
  });

  test('kilitli elmas çekilemez', async () => {
    await h.sql.query("UPDATE diamond_locks SET unlock_at = now() + interval '7 days' WHERE user_id = $1", [host.user.id]);
    const [st, j] = await withdraw(iban(50_000));
    assert.equal(st, 409);
    assert.match(j.error, /kilidi henüz açılmadı/);
    await h.sql.query('UPDATE diamond_locks SET unlock_at = now() WHERE user_id = $1', [host.user.id]);
  });

  let first;
  test('talep: elmaslar hemen tutulur, aynı istek bir kez işlenir, ikinci talep beklemede', async () => {
    const r = ref();
    const j = await ok(withdraw(iban(60_000, r)));
    first = j.withdrawal;
    assert.equal(j.replay, false);
    assert.equal(j.user.diamonds, 39_995);
    assert.deepEqual(
      { diamonds: first.diamonds, usd: first.usd, method: first.method, holder: first.holder, account: first.account, status: first.status, statusLabel: first.statusLabel },
      // Kept as staff copy it into a bank's or Payoneer's form (owners, 16 Dec 2026): plain Latin letters, an IBAN without spaces.
      { diamonds: 60_000, usd: 60, method: 'iban', holder: 'Ada Yilmaz', account: 'GB82WEST12345698765432', status: 'pending', statusLabel: 'Beklemede' },
    );
    const again = await ok(withdraw(iban(60_000, r)));
    assert.equal(again.replay, true);
    assert.equal(again.withdrawal.id, first.id);
    assert.equal(again.user.diamonds, 39_995);
    const rows = (await h.sql.query("SELECT amount, channel, detail FROM ledger WHERE user_id = $1 AND reason = 'Para çekme talebi'", [host.user.id])).rows;
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].amount), -60_000);
    assert.equal(rows[0].channel, 'cekim');
    assert.equal(rows[0].detail.withdrawal, first.id);

    const [st, e] = await withdraw(iban(50_000));
    assert.equal(st, 409, 'bekleyen talep varken');
    assert.match(e.error, /Bekleyen/);
    // The held diamonds can't be spent a second time.
    assert.equal((await call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 40_000, ref: ref() }, host.session))[0], 409);
    const list = await ok(call('GET', '/api/wallet/withdrawals', null, host.session));
    assert.equal(list.withdrawals[0].id, first.id);
    assert.equal(list.withdrawable, 39_995);
    assert.equal(list.rules.minDiamonds, 10_000);
    assert.equal(list.rules.weekUsed, 60_000);
    assert.equal((await ok(call('GET', '/api/wallet/withdrawals', null, other.session))).withdrawals.length, 0, 'başkasının talepleri görünmez');
  });

  test('iptal: yalnızca sahibi, yalnızca beklemedeyken; elmaslar geri gelir', async () => {
    assert.equal((await call('POST', '/api/wallet/withdrawals/cancel', { id: first.id }, other.session))[0], 404);
    const j = await ok(call('POST', '/api/wallet/withdrawals/cancel', { id: first.id }, host.session));
    assert.equal(j.withdrawal.status, 'cancelled');
    assert.equal(j.user.diamonds, 99_995);
    assert.equal((await call('POST', '/api/wallet/withdrawals/cancel', { id: first.id }, host.session))[0], 409, 'ikinci iptal');
    assert.equal(await diamonds(), 99_995);
    assert.equal((await ok(call('GET', '/api/wallet/withdrawals', null, host.session))).rules.weekUsed, 0);
  });

  test('yönetici: liste, ret elmasları geri verir; test parasıyla ödeme yapılamaz', async () => {
    const w = (await ok(withdraw({ diamonds: 50_000, method: 'other', details: { holder: 'Ada Yılmaz', account: 'Wise: ada@example.com' }, ref: ref() }))).withdrawal;
    assert.equal(w.account, 'Wise: ada@example.com');
    assert.equal(w.holder, 'Ada Yilmaz');
    assert.equal((await call('GET', '/api/admin/withdrawals', null, host.session))[0], 403);
    assert.equal((await call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: false, note: 'x' }, host.session))[0], 403);
    const list = await ok(call('GET', '/api/admin/withdrawals?status=pending', null, admin.session));
    assert.equal(list.playMoney, true);
    const row = list.rows.find((x) => x.id === w.id);
    assert.equal(row.user.id, host.user.id);
    assert.equal(row.play, true);
    assert.equal(row.payable, false);
    assert.equal((await call('GET', '/api/admin/withdrawals?status=x', null, admin.session))[0], 400);

    const [st, e] = await call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: true }, admin.session);
    assert.equal(st, 409, 'test parası ödenmez');
    assert.match(e.error, /test jetonu/);
    assert.equal((await call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: false }, admin.session))[0], 400, 'ret nedeni');
    const d = await ok(call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: false, note: 'Hesap bilgisi eksik' }, admin.session));
    assert.equal(d.withdrawal.status, 'rejected');
    assert.equal(d.withdrawal.note, 'Hesap bilgisi eksik');
    assert.equal(await diamonds(), 99_995, 'elmaslar geri döndü');
    assert.equal((await call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: false, note: 'tekrar' }, admin.session))[0], 409, 'ikinci karar');
    const audit = (await h.sql.query("SELECT actor, detail FROM audit_events WHERE action = 'withdrawal.reject' AND target = $1", [host.user.id])).rows;
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actor, admin.user.id);
    assert.equal(audit[0].detail.withdrawal, w.id);
  });

  test('kimse kendi talebine karar veremez; haftalık sınır', async () => {
    const w = (await ok(withdraw(iban(50_000)))).withdrawal;
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [host.user.id]);
    assert.equal((await call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: false, note: 'kendim' }, host.session))[0], 403);
    await h.sql.query("UPDATE users SET role = 'user' WHERE id = $1", [host.user.id]);
    await ok(call('POST', '/api/wallet/withdrawals/cancel', { id: w.id }, host.session));

    // 9.980.000 paid this week already: a new 50.000 is past the 10.000.000 a week.
    // Written straight into the table, with the diamonds it took as a request takes them (money-check.mjs withdrawals)
    // and the rate and TL a payment writes (wdmath: 1.996 USD × 49 = 97.804 TL).
    const paidRef = ref();
    const [paid] = (
      await h.sql.query(
        "INSERT INTO withdrawals (user_id, diamonds, usd, method, holder, account, status, ref, pay_usd_try, pay_tl) VALUES ($1, 9980000, 1996, 'other', 'Ada Yılmaz', 'önceki ödeme', 'paid', $2, 49, 97804) RETURNING id",
        [host.user.id, paidRef],
      )
    ).rows;
    await h.credit(host.user.id, 9_980_000, { currency: 'diamond' });
    await h.debit(host.user.id, 9_980_000, { currency: 'diamond', ref: paidRef, detail: { withdrawal: Number(paid.id) } });
    const [st, e] = await withdraw(iban(50_000));
    assert.equal(st, 409);
    assert.match(e.error, /Bu hafta en çok 10\.000\.000 elmas çekilebilir; kalan 20\.000 elmas\. Sınır Pazartesi 00:00'da yenilenir/);
    assert.equal(await diamonds(), 99_995);

    // The week is Monday 00:00 – Sunday 23:59:59, Turkey time (owners, 24 Nov 2026): a payment from before this
    // Monday 00:00 is last week's and leaves this week's limit whole; one a second after it counts.
    const monday = (await h.sql.query("SELECT date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul' AS t")).rows[0].t;
    await h.sql.query("UPDATE withdrawals SET created_at = $2::timestamptz - interval '1 second' WHERE user_id = $1 AND diamonds = 9980000", [host.user.id, monday]);
    assert.equal((await ok(call('GET', '/api/wallet/withdrawals', null, host.session))).rules.weekUsed, 0, 'geçen haftanın ödemesi bu haftaya sayılmaz');
    await h.sql.query("UPDATE withdrawals SET created_at = $2::timestamptz WHERE user_id = $1 AND diamonds = 9980000", [host.user.id, monday]);
    assert.equal((await ok(call('GET', '/api/wallet/withdrawals', null, host.session))).rules.weekUsed, 9_980_000, 'Pazartesi 00:00 bu haftanın');
  });

  test('Yayıncı Merkezi "Bu hafta": haftanın günleri Pazartesi–Pazar, Türkiye saatiyle; geçen haftanın geliri girmez', async () => {
    const w = await ok(call('GET', '/api/wallet/week', null, host.session));
    const [{ monday, today }] = (
      await h.sql.query(
        "SELECT to_char(date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul'), 'YYYY-MM-DD') AS monday, extract(isodow FROM now() AT TIME ZONE 'Europe/Istanbul')::int - 1 AS today",
      )
    ).rows;
    assert.deepEqual([w.start, w.today, w.days.length], [monday, today, 7]);
    assert.equal(w.days[today], 99_995, 'bugünkü hediye');
    assert.equal(w.days.reduce((a, b) => a + b, 0), 99_995);
    // The same gift moved to a second before this Monday: last week's, so not on the chart.
    await h.sql.query("UPDATE gift_events SET created_at = date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul' - interval '1 second' WHERE recipient = $1", [host.user.id]);
    assert.deepEqual((await ok(call('GET', '/api/wallet/week', null, host.session))).days, [0, 0, 0, 0, 0, 0, 0]);
    assert.equal((await call('GET', '/api/wallet/week', null, null))[0], 401);
  });

  test('bir IBAN tek hesaba bağlanır; yönetim aynı IBAN ve aynı ağdan gelen hesapları görür', async () => {
    // A second account (diamonds of its own) asks for a payout to the IBAN the first account already used.
    const second = await signUp('İkinci Hesap');
    await h.sql.query("UPDATE users SET gender = 'Kadın' WHERE id = $1", [second.user.id]);
    await h.credit(second.user.id, 20_000, { currency: 'diamond' });
    const [st, j] = await withdraw({ ...iban(10_000), details: { holder: 'Başka Ad', account: 'gb82west12345698765432' } }, second.session);
    assert.deepEqual([st, j.code], [409, 'iban_taken'], 'boşluk ve harf büyüklüğü fark etmez');
    // Another IBAN goes through; the list shows the warnings for staff.
    await ok(withdraw({ ...iban(10_000), details: { holder: 'Başka Ad', account: 'DE89370400440532013000' } }, second.session));
    await h.sql.query("UPDATE withdrawals SET ip = '10.0.0.7' WHERE user_id = ANY($1::uuid[])", [[host.user.id, second.user.id]]);
    const rows = (await ok(call('GET', '/api/admin/withdrawals?status=all', null, admin.session))).rows;
    const mine = rows.find((w) => w.user.id === second.user.id);
    assert.deepEqual(mine.sameIban, []);
    assert.ok(mine.sameNetwork.length >= 1, 'aynı ağdan başka hesap');
  });
  test('özet: test parası olan sunucuda ödenemeyen talep gerçek para sayılmaz', async () => {
    // Stored play = false (as on a database that later got play coins), but this server pays nothing: it is play.
    await h.credit(other.user.id, 10_000, { currency: 'diamond' });
    const w = (await ok(withdraw({ ...iban(10_000), details: { holder: 'Ada Yılmaz', account: 'TR330006100519786457841326' } }, other.session))).withdrawal;
    await h.sql.query('UPDATE withdrawals SET play = false WHERE id = $1', [w.id]);
    try {
      const s = await ok(call('GET', '/api/admin/withdrawals/summary', null, admin.session));
      assert.equal(s.playMoney, true);
      // The real side holds only paid requests: the earlier test's "paid this week" row sits at this Monday 00:00, which
      // is in this month from the first Monday of a month on, so it is counted as requested (and paid) like any payment.
      const [{ paid }] = (await h.sql.query("SELECT count(*)::int AS paid FROM withdrawals WHERE status = 'paid' AND NOT play AND created_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'")).rows;
      for (const k of ['pending', 'processing', 'requested', 'rejected', 'cancelled']) assert.equal(s.real[k].count, k === 'requested' ? paid : 0, k);
      const [{ n }] = (await h.sql.query("SELECT count(*)::int AS n FROM withdrawals WHERE status = 'pending' AND processing_at IS NULL")).rows;
      assert.equal(s.play.pending.count, n, 'hepsi test parası tarafında');
      assert.ok(n >= 1);
    } finally {
      await ok(call('POST', '/api/wallet/withdrawals/cancel', { id: w.id }, other.session));
    }
  });
});
