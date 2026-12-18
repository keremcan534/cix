// Elmas bozdurma iadesi (jeton.mjs reverseDiamondSale, migration 290): a host sold diamonds to a Jeton Noktası by
// mistake; the bank sees who sold (name and number), and gives the sale back in full, once, while it still holds the
// diamonds and within its days; staff (the panel's Jeton Noktası page) at any time. The diamonds reach the seller
// again unlocked; an audit row, a finance log entry and the seller's system notice are written.
//
// The sales here are written as POST /api/jeton/sell-diamonds writes them (transfer row, both ledger rows): the real
// route needs a server with no test coins and a seller who may cash out (test/hardening.test.mjs runs it).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { rnd, startApi } from './harness.mjs';
import { PANEL_ROUTES } from '../panel.mjs';
import { EXPORTED } from '../my-data-tables.mjs';

const h = startApi({ ALLOW_TEST_TOPUP: '0' });
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ref = () => `t${rnd(8)}`;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const diamondsOf = async (u) => Number((await q('SELECT diamonds FROM users WHERE id = $1', [u.user.id]))[0].diamonds);
const noOf = async (u) => String((await q('SELECT public_no FROM users WHERE id = $1', [u.user.id]))[0].public_no);
/** A diamond ledger row with the balance after it, as core.mjs move writes it. */
const credit = (u, amount, reason, r = ref(), channel = null) =>
  q(
    `WITH x AS (UPDATE users SET diamonds = diamonds + $2 WHERE id = $1 RETURNING diamonds)
     INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail) SELECT $1, 'diamond', $2, diamonds, $3, $4, $5, '{}' FROM x`,
    [u.user.id, amount, reason, r, channel],
  );
/** A finished sale of `diamonds` from `seller` to `bank` (the seller earned them first), `daysAgo` days ago. */
async function sale(seller, bank, diamonds, { daysAgo = 0, agency = null } = {}) {
  await credit(seller, diamonds, 'Test: kazanç');
  const r = ref();
  const id = Number(
    (
      await q(
        `INSERT INTO coin_transfers (kind, from_user, to_user, coins, diamonds, value_tl, actor, ip, ref, created_at, agency_id)
         VALUES ('diamond_sale', $1, $2, 0, $3, $4, $1, '', $5, now() - make_interval(days => $6), $7) RETURNING id`,
        [seller.user.id, bank.user.id, diamonds, (diamonds * 49) / 1000, r, daysAgo, agency],
      )
    )[0].id,
  );
  await credit(seller, -diamonds, "Jeton Noktası'na bozduruldu", r, 'bozdurma');
  await credit(bank, diamonds, 'Elmas bozdurma: alınan elmas', `${r}-in`, 'bozdurma');
  return id;
}
const giveBack = (who, transfer, reason = 'Yanlışlıkla bozduruldu') => call('POST', '/api/jeton/diamond-sales/return', { transfer, reason }, who.session);
const staffBack = (transfer, reason = 'Coins Bank ödemediğini yazdı') => call('POST', '/api/admin/jeton/diamond-sales/return', { transfer, reason }, admin.session);

let admin, bank, other, seller, stranger;

describe('Elmas bozdurma iadesi', () => {
  test('kurulum: iki Jeton Noktası, satıcı', async () => {
    admin = await h.account('Merkez', 'admin');
    [bank, other, seller, stranger] = await Promise.all(['Banka Bir', 'Banka İki', 'Satıcı', 'Yabancı'].map((n) => h.account(n)));
    for (const b of [bank, other]) ok(await call('POST', '/api/admin/jeton/bank', { user: b.user.id, enabled: true }, admin.session));
  });

  test('banka kimden geldiğini görür: ad, ID, elmas, TL, zaman; iade edilebilir', async () => {
    const id = await sale(seller, bank, 1000);
    const d = ok(await call('GET', '/api/jeton/diamond-sales', null, bank.session));
    assert.equal(d.returnDays, 7);
    const s = d.sales.find((x) => x.id === id);
    assert.deepEqual([s.from.id, s.from.name, s.from.publicNo, s.diamonds, s.valueTl, s.returnable, s.returned], [seller.user.id, 'Satıcı', await noOf(seller), 1000, 49, true, null]);
    assert.ok(Date.parse(s.createdAt) > Date.now() - 60_000);
    // İşlemlerim too: the seller's number on each side.
    const t = ok(await call('GET', '/api/jeton/transfers?kinds=3', null, bank.session)).rows.find((x) => x.id === id);
    assert.deepEqual([t.from.publicNo, t.returnedBy], [await noOf(seller), null]);
    // Staff see the same with the bank named (the panel's Jeton Noktası page).
    const a = ok(await call('GET', `/api/admin/jeton/diamond-sales?bank=${bank.user.id}`, null, admin.session)).sales.find((x) => x.id === id);
    assert.deepEqual([a.from.publicNo, a.bank.id, a.bank.publicNo, a.returnable], [await noOf(seller), bank.user.id, await noOf(bank), true]);
    // Only a bank reads its own list.
    refused(await call('GET', '/api/jeton/diamond-sales', null, stranger.session), 403);
  });

  test('banka iade eder: elmaslar satıcıya kilitsiz döner, kayıtlar yazılır, yalnız bir kez', async () => {
    const id = await sale(seller, bank, 2000);
    const [s0, b0] = [await diamondsOf(seller), await diamondsOf(bank)];
    // Another bank's sale, and a plain account: no.
    refused(await giveBack(other, id), 404, 'başka banka');
    refused(await giveBack(stranger, id), 403, 'sıradan hesap');
    refused(await giveBack(bank, id, ''), 400, 'neden zorunlu');
    // Two presses at once: one return.
    const both = await Promise.all([giveBack(bank, id), giveBack(bank, id)]);
    assert.deepEqual(both.map(([st]) => st).sort(), [200, 409]);
    const r = both.find(([st]) => st === 200)[1];
    assert.deepEqual([r.sale, r.diamonds, r.valueTl], [id, 2000, 98]);
    assert.deepEqual([await diamondsOf(seller), await diamondsOf(bank)], [s0 + 2000, b0 - 2000], 'iki tarafın bakiyesi');
    // Unlocked: no lock was written for the seller.
    assert.equal((await q('SELECT count(*)::int AS n FROM diamond_locks WHERE user_id = $1', [seller.user.id]))[0].n, 0);
    const back = await q('SELECT * FROM coin_transfers WHERE reverses = $1', [id]);
    assert.equal(back.length, 1);
    assert.deepEqual([back[0].kind, back[0].from_user, back[0].to_user, Number(back[0].diamonds), Number(back[0].coins), back[0].note, back[0].actor], [
      'diamond_sale_reverse',
      bank.user.id,
      seller.user.id,
      2000,
      0,
      'Yanlışlıkla bozduruldu',
      bank.user.id,
    ]);
    assert.deepEqual(
      (await q("SELECT user_id, amount, reason, channel FROM ledger WHERE ref LIKE $1 ORDER BY id", [`bozdurma-iade:${id}%`])).map((x) => [x.user_id, Number(x.amount), x.reason, x.channel]),
      [
        [bank.user.id, -2000, 'Elmas bozdurma iade edildi', 'bozdurma'],
        [seller.user.id, 2000, 'Elmas bozdurma iadesi', 'bozdurma'],
      ],
    );
    const audit = await q("SELECT actor, target, detail FROM audit_events WHERE action = 'jeton.diamond_sale_reverse' AND detail->>'sale' = $1", [String(id)]);
    assert.deepEqual([audit.length, audit[0].actor, audit[0].target, audit[0].detail.by, audit[0].detail.reason], [1, bank.user.id, seller.user.id, 'bank', 'Yanlışlıkla bozduruldu']);
    const log = await q("SELECT detail FROM finance_log WHERE action = 'sale.diamonds_reverse' AND target = $1", [`transfer:${id}`]);
    assert.equal(log.length, 1);
    const notice = await q('SELECT body, category FROM team_notices WHERE target = $1 AND ref = $2', [seller.user.id, `bozdurma-iade:${id}`]);
    assert.equal(notice.length, 1);
    assert.equal(notice[0].category, 'coins_bank');
    assert.match(notice[0].body, /^2\.000 elmas iade edildi: Banka Bir/);
    assert.match(notice[0].body, /Neden: Yanlışlıkla bozduruldu/);
    // Again, by the bank or by staff: refused, nothing moves.
    assert.equal(refused(await giveBack(bank, id), 409).code, 'already_returned');
    assert.equal(refused(await staffBack(id), 409).code, 'already_returned');
    assert.deepEqual([await diamondsOf(seller), await diamondsOf(bank)], [s0 + 2000, b0 - 2000]);
    // The lists say so; an older app (kinds=2) doesn't get the return row, a newer one does, on both sides.
    const s = ok(await call('GET', '/api/jeton/diamond-sales', null, bank.session)).sales.find((x) => x.id === id);
    assert.deepEqual([s.returnable, s.returned.byBank, s.returned.reason], [false, true, 'Yanlışlıkla bozduruldu']);
    const old = ok(await call('GET', '/api/jeton/transfers?kinds=2', null, seller.session)).rows;
    assert.ok(!old.some((x) => x.kind === 'diamond_sale_reverse'));
    const now = ok(await call('GET', '/api/jeton/transfers?kinds=3', null, seller.session)).rows;
    assert.equal(now.find((x) => x.reverses === id)?.kind, 'diamond_sale_reverse');
    assert.equal(now.find((x) => x.id === id)?.returnedBy, back[0].id * 1);
  });

  test('bankanın elmasları harcanmışsa (Çevir) iade reddedilir, hiçbir şey kımıldamaz', async () => {
    const id = await sale(seller, bank, 3000);
    // The bank turned what it holds into coins but 1.000 (as Çevir takes the diamonds).
    const keep = 1000;
    await credit(bank, keep - (await diamondsOf(bank)), 'Elmas çevrildi (test)', ref(), 'cevir');
    const [s0, b0] = [await diamondsOf(seller), await diamondsOf(bank)];
    const listed = ok(await call('GET', '/api/jeton/diamond-sales', null, bank.session)).sales.find((x) => x.id === id);
    assert.equal(listed.returnable, false);
    assert.match(listed.why, /elmas kalmadı/);
    const j = refused(await giveBack(bank, id), 409, 'banka');
    assert.equal(j.code, 'not_returnable');
    assert.match(j.error, /elmas kalmadı/);
    refused(await staffBack(id), 409, 'yönetim de');
    assert.deepEqual([await diamondsOf(seller), await diamondsOf(bank)], [s0, b0]);
    assert.equal((await q('SELECT count(*)::int AS n FROM coin_transfers WHERE reverses = $1', [id]))[0].n, 0);
  });

  test('7 günden eski bozdurmayı banka değil yönetim iade eder; ajans aktarımı iade edilmez', async () => {
    const id = await sale(seller, other, 1500, { daysAgo: 8 });
    const s0 = await diamondsOf(seller);
    assert.match(refused(await giveBack(other, id), 409).error, /7 günden eski/);
    const r = ok(await staffBack(id));
    assert.equal(r.diamonds, 1500);
    assert.equal(await diamondsOf(seller), s0 + 1500);
    // Staff's return tells the bank too.
    assert.equal((await q('SELECT count(*)::int AS n FROM team_notices WHERE target = $1 AND ref = $2', [other.user.id, `bozdurma-iade:${id}`]))[0].n, 1);
    const listed = ok(await call('GET', '/api/admin/jeton/diamond-sales', null, admin.session)).sales.find((x) => x.id === id);
    assert.equal(listed.returned.byBank, false);

    // An agency's earnings sent to a bank are given back only with the payout they were booked as (a real one:
    // test/agency-bank-sale.test.mjs); a sale row with none is refused.
    const A = ok(await call('POST', '/api/admin/agency/create', { name: `Aktaran ${rnd(3)}`, owner: stranger.user.id }, admin.session)).agency;
    const ag = await sale(stranger, other, 1000, { agency: A.id });
    assert.match(refused(await staffBack(ag), 409).error, /ajans aktarımının ödeme kaydı/);
    assert.equal(ok(await call('GET', '/api/jeton/diamond-sales', null, other.session)).sales.find((x) => x.id === ag).agency, true);
  });

  test("dönem rakamları iadeyi ayrı sayar; panel uçları PANEL_ROUTES'ta; veri kopyası listesi aynı", async () => {
    const s = ok(await call('GET', '/api/admin/jeton/summary', null, admin.session));
    assert.equal(s.total.diamondBack.count, 2);
    assert.equal(s.total.diamondBack.diamonds, 3500);
    for (const r of ['GET /api/admin/jeton/diamond-sales', 'POST /api/admin/jeton/diamond-sales/return']) assert.ok(PANEL_ROUTES.has(r), r);
    // No new table: the return is a coin_transfers row, already in the data copy and the reset (reset-data.mjs).
    assert.ok(EXPORTED.includes('coin_transfers'));
  });

  test('Ödendi: banka kendi gelen bozdurmasını bir kez işaretler; sonra iade edilmez, listeler ve rakamlar söyler', async () => {
    const id = await sale(seller, bank, 4000);
    const paid = (who, transfer, note) => call('POST', '/api/jeton/diamond-sales/paid', { transfer, ...(note !== undefined && { note }) }, who.session);
    const s0 = ok(await call('GET', '/api/jeton/diamond-sales', null, bank.session)).sales.find((x) => x.id === id);
    assert.deepEqual([s0.paidAt, s0.paidBy, s0.payable], [null, null, true]);
    const before = ok(await call('GET', '/api/admin/jeton/summary', null, admin.session)).banks.find((b) => b.id === bank.user.id);
    // Another bank's sale, a plain account: no.
    refused(await paid(other, id), 404, 'başka banka');
    refused(await paid(stranger, id), 403, 'sıradan hesap');
    // Two presses at once: one mark.
    const both = await Promise.all([paid(bank, id, 'IBAN ile ödendi'), paid(bank, id, 'IBAN ile ödendi')]);
    assert.deepEqual(both.map(([st]) => st).sort(), [200, 409]);
    const r = both.find(([st]) => st === 200)[1];
    assert.equal(r.sale, id);
    assert.ok(Date.parse(r.paidAt) > Date.now() - 60_000);
    assert.equal(refused(await paid(bank, id), 409).code, 'already_paid');
    assert.equal(refused(await call('POST', '/api/admin/jeton/diamond-sales/paid', { transfer: id }, admin.session), 409).code, 'already_paid');
    // Nothing moved: diamonds stay where they are.
    const rows = await q('SELECT * FROM diamond_sale_paid WHERE transfer = $1', [id]);
    assert.deepEqual([rows.length, rows[0].paid_by, rows[0].note], [1, bank.user.id, 'IBAN ile ödendi']);
    // Append-only: the mark is not changed or taken away.
    await assert.rejects(h.sql.query('UPDATE diamond_sale_paid SET note = $2 WHERE transfer = $1', [id, 'x']));
    await assert.rejects(h.sql.query('DELETE FROM diamond_sale_paid WHERE transfer = $1', [id]));
    const audit = await q("SELECT actor, target, detail FROM audit_events WHERE action = 'jeton.diamond_sale_paid' AND detail->>'sale' = $1", [String(id)]);
    assert.deepEqual([audit.length, audit[0].actor, audit[0].target, audit[0].detail.by], [1, bank.user.id, seller.user.id, 'bank']);
    assert.equal((await q("SELECT count(*)::int AS n FROM finance_log WHERE action = 'sale.diamonds_paid' AND target = $1", [`transfer:${id}`]))[0].n, 1);
    // A paid sale is not given back, by the bank or by staff.
    const b0 = await diamondsOf(bank);
    assert.equal(refused(await giveBack(bank, id), 409).code, 'already_paid');
    assert.equal(refused(await staffBack(id), 409).code, 'already_paid');
    assert.equal(await diamondsOf(bank), b0);
    // The lists say so: when, by whom (the bank), the note; not returnable.
    const s1 = ok(await call('GET', '/api/jeton/diamond-sales', null, bank.session)).sales.find((x) => x.id === id);
    assert.deepEqual([s1.paidBy.byBank, s1.paidBy.name, s1.paidBy.publicNo, s1.paidNote, s1.payable, s1.returnable], [true, 'Banka Bir', await noOf(bank), 'IBAN ile ödendi', false, false]);
    assert.match(s1.why, /ödendi/);
    const a1 = ok(await call('GET', '/api/admin/jeton/diamond-sales', null, admin.session)).sales.find((x) => x.id === id);
    assert.equal(a1.paidAt, s1.paidAt);
    // Figures: paid leaves "Elmas için ödenecek" and is counted apart.
    const after = ok(await call('GET', '/api/admin/jeton/summary', null, admin.session)).banks.find((b) => b.id === bank.user.id);
    assert.deepEqual([after.diamondPaid.count - before.diamondPaid.count, after.diamondPaid.diamonds - before.diamondPaid.diamonds, after.diamondPaid.tl - before.diamondPaid.tl], [1, 4000, 196]);
    assert.deepEqual([after.diamondOwed.count - before.diamondOwed.count, after.diamondOwed.diamonds - before.diamondOwed.diamonds], [-1, -4000]);
  });

  test('Ödendi: yönetim her bankanınkini işaretler (ajans aktarımı da); iade edilmiş olan işaretlenmez', async () => {
    const staffPaid = (transfer, note) => call('POST', '/api/admin/jeton/diamond-sales/paid', { transfer, note }, admin.session);
    // An agency's earnings sent to a bank: paid outside the app too.
    const A = ok(await call('POST', '/api/admin/agency/create', { name: `Ödenen ${rnd(3)}`, owner: seller.user.id }, admin.session)).agency;
    const ag = await sale(seller, other, 1200, { agency: A.id });
    ok(await staffPaid(ag, 'Banka dekontu geldi'));
    const s = ok(await call('GET', '/api/jeton/diamond-sales', null, other.session)).sales.find((x) => x.id === ag);
    assert.deepEqual([s.agency, s.paidBy.byBank, s.paidNote, s.payable], [true, false, 'Banka dekontu geldi', false]);
    const audit = await q("SELECT detail FROM audit_events WHERE action = 'jeton.diamond_sale_paid' AND detail->>'sale' = $1", [String(ag)]);
    assert.deepEqual([audit[0].detail.by, audit[0].detail.agency], ['staff', true]);
    // Given back first: no mark.
    const id = await sale(seller, bank, 800);
    ok(await giveBack(bank, id));
    assert.equal(refused(await staffPaid(id), 409).code, 'already_returned');
    assert.equal(refused(await call('POST', '/api/jeton/diamond-sales/paid', { transfer: id }, bank.session), 409).code, 'already_returned');
    assert.equal(ok(await call('GET', '/api/jeton/diamond-sales', null, bank.session)).sales.find((x) => x.id === id).payable, false);
    // Not a staff account: no.
    refused(await call('POST', '/api/admin/jeton/diamond-sales/paid', { transfer: id }, bank.session), 403);
    refused(await staffPaid(0), 400);
    refused(await staffPaid(999_999_999), 404);
    assert.ok(PANEL_ROUTES.has('POST /api/admin/jeton/diamond-sales/paid'));
  });

  test("Kasa'nın Coins Bank'ı (kasa_bank_ids): bekleyen bozdurma ödenecektir, Kabul et panele ödeme gönderir; başka banka göndermez", async () => {
    const setKasa = async (v) => {
      const [, view] = await call('GET', '/api/admin/live-settings', null, admin.session);
      const [st, j] = await call('POST', '/api/admin/live-settings', { changes: { kasa_bank_ids: v }, reason: 'Kasa testi', baseV: view.v, confirm: true }, admin.session);
      assert.ok(st === 200 || j.error === 'Değişiklik yok', `canlı ayar ${j.error ?? ''}`);
    };
    const owed = async () => ok(await call('GET', '/api/admin/withdrawals/summary', null, admin.session)).kasaSales;
    const outbox = async (id) => (await q('SELECT event FROM finance_outbox WHERE key = $1', [`diamond-sale-${id}`])).map((r) => (typeof r.event === 'string' ? JSON.parse(r.event) : r.event));
    await setKasa(await noOf(bank));
    try {
      const k0 = await owed();
      assert.deepEqual(k0.banks, [await noOf(bank)]);
      const boss = await h.account('Kasa ajans sahibi');
      const A = ok(await call('POST', '/api/admin/agency/create', { name: `Kasa ${rnd(3)}`, owner: boss.user.id }, admin.session)).agency;
      const own = await sale(seller, bank, 2000);
      const ag = await sale(boss, bank, 1000, { agency: A.id });
      const elsewhere = await sale(seller, other, 3000);
      // Waiting: owed, the agency's apart; another bank's is not the company's.
      const k1 = await owed();
      assert.deepEqual([k1.count - k0.count, k1.diamonds - k0.diamonds, Math.round((k1.tl - k0.tl) * 100), k1.agency.count - k0.agency.count, Math.round((k1.agency.tl - k0.agency.tl) * 100)], [2, 3000, 14700, 1, 4900]);
      // Kabul et: the payout goes to the panel once, the person's as a publisher's, the agency's as the agency's.
      ok(await call('POST', '/api/jeton/diamond-sales/paid', { transfer: own }, bank.session));
      ok(await call('POST', '/api/admin/jeton/diamond-sales/paid', { transfer: ag }, admin.session));
      ok(await call('POST', '/api/jeton/diamond-sales/paid', { transfer: elsewhere }, other.session));
      const [e1] = await outbox(own);
      assert.deepEqual([e1.type, e1.beneficiary_type, e1.party_ref, e1.amount, e1.currency, e1.diamonds, e1.via], ['payout', 'publisher', seller.user.id, '98.00', 'TRY', 2000, 'coins_bank']);
      const [e2] = await outbox(ag);
      assert.deepEqual([e2.beneficiary_type, e2.party_ref, e2.amount], ['agency', A.id, '49.00']);
      assert.equal((await outbox(elsewhere)).length, 0, 'başka Jeton Noktası kasaya girmez');
      const k2 = await owed();
      assert.deepEqual([k2.count, k2.diamonds], [k0.count, k0.diamonds]);
      // Given back instead of paid: owed no more, nothing sent.
      const back = await sale(seller, bank, 500);
      assert.equal((await owed()).count, k0.count + 1);
      ok(await giveBack(bank, back));
      assert.equal((await owed()).count, k0.count);
      // Empty setting: no bank is the company's.
      await setKasa('');
      assert.deepEqual((await owed()).banks, []);
      const later = await sale(seller, bank, 700);
      ok(await call('POST', '/api/jeton/diamond-sales/paid', { transfer: later }, bank.session));
      assert.equal((await outbox(later)).length, 0);
    } finally {
      await setKasa(null);
    }
  });

  test('elle iade edilmiş bozdurma (manual-refund defter satırı): göç 290 iade satırını yazar, ikinci iade olmaz', async () => {
    // As done by hand on 17 Dec 2026: the sale, then the seller's +diamonds and the bank's -diamonds ledger rows, no
    // coin_transfers row.
    const id = await sale(seller, bank, 342);
    const manual = await sale(seller, bank, 500);
    await credit(seller, 342, 'Elle iade', `manual-refund:diamond_sale:${id}`, 'bozdurma');
    await credit(bank, -342, 'Elle iade', `manual-refund:diamond_sale:${id}-out`, 'bozdurma');
    // Before the backfill (a hand refund made after the deploy): already refused.
    const s0 = (await call('GET', '/api/jeton/diamond-sales', null, bank.session))[1].sales.find((x) => x.id === id);
    assert.deepEqual([s0.returnable, s0.why], [false, 'Bu bozdurma zaten iade edildi']);
    assert.equal(refused(await staffBack(id), 409).code, 'already_returned');
    // The migration, run again here (the test database ran it before these rows), twice: one return row.
    const sql = fs.readFileSync(new URL('../migrations/290_bozdurma_iade.sql', import.meta.url), 'utf8');
    const [sd, bd] = [await diamondsOf(seller), await diamondsOf(bank)];
    await h.sql.query(sql);
    await h.sql.query(sql);
    const back = await q('SELECT * FROM coin_transfers WHERE reverses = $1', [id]);
    assert.equal(back.length, 1);
    assert.deepEqual([back[0].kind, back[0].from_user, back[0].to_user, Number(back[0].diamonds), back[0].ref], ['diamond_sale_reverse', bank.user.id, seller.user.id, 342, `manual-refund:diamond_sale:${id}`]);
    assert.deepEqual([await diamondsOf(seller), await diamondsOf(bank)], [sd, bd], 'bakiyelere dokunmaz');
    assert.equal((await q('SELECT count(*)::int AS n FROM coin_transfers WHERE reverses = $1', [manual]))[0].n, 0, 'elle iade edilmeyen dokunulmaz');
    const s1 = (await call('GET', '/api/jeton/diamond-sales', null, bank.session))[1].sales.find((x) => x.id === id);
    assert.deepEqual([s1.returnable, !!s1.returned], [false, true]);
    assert.equal(refused(await giveBack(bank, id), 409).code, 'already_returned');
    assert.equal(refused(await staffBack(id), 409).code, 'already_returned');
  });
});
