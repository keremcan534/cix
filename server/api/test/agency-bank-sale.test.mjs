// Ajans hak edişi → Jeton Noktası (agency.mjs payouts/bank, owners 6 Dec 2026): the owner sends the agency's payable
// diamonds (closed periods) to a Jeton Noktası at once; the bank gets them as diamonds and pays the agency in TL outside
// the app. Only the owner; the payout request stays; a fraction of a diamond stays payable; the centre can turn it off.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ref = () => `t${rnd(8)}`;
const closePeriods = async () => {
  for (const { period } of await q('SELECT DISTINCT period FROM agency_ledger')) await q('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
};

async function account(name, gender = null) {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const diamondsOf = async (u) => (await u.get('/api/me'))[1].user.diamonds;

describe("Ajans hak edişi Jeton Noktası'na", () => {
  let admin, owner, clerk, stranger, star, bank, other, A;

  test('kurulum: %30 ajans, iki Jeton Noktası, ödeme yetkili personel', async () => {
    [admin, owner, clerk, stranger] = await Promise.all(['Merkez', 'Sahip', 'Finansçı', 'Yabancı'].map((n) => account(n)));
    star = await account('Yayıncı', 'Kadın');
    bank = await account('Banka Bir');
    other = await account('Banka İki');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    for (const b of [bank, other]) ok(await admin.post('/api/admin/jeton/bank', { user: b.id, enabled: true }));
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul', levels: [{ key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false }] },
        reason: 'Test',
      }),
    );
    A = ok(await admin.post('/api/admin/agency/create', { name: `Aktaran ${rnd(3)}`, owner: owner.id })).agency;
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
    ok(await star.post('/api/agency/join', { code, method: 'link' }));
    ok(await owner.post('/api/agency/staff/set', { id: A.id, user: clerk.id, extra: ['payouts.request', 'reports.commission'] }), 'personel');
    // 10.000 + 3.333 elmaslık gelir: %30 → 3.000 + 999,9 = 3.999,9 elmas.
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 10_000, ref: ref() }), 'gelir');
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 3_333, ref: ref() }), 'gelir 2');
  });

  test('dönem kapanmadan aktarılamaz; listede düğmenin bilgisi gelir', async () => {
    const d = ok(await owner.get(`/api/agency/payouts?id=${A.id}`));
    // Elmas bozdurma alt sınırı (Canlı ayarlar › sell_min_usd, 10 USD at 1.000 💎 = 1 USD).
    assert.deepEqual([d.bankSale.on, d.bankSale.owner, d.bankSale.min, d.bankSale.minUsd], [true, true, 10_000, 10]);
    assert.equal(ok(await clerk.get(`/api/agency/payouts?id=${A.id}`)).bankSale.owner, false);
    const r = refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 409, 'açık dönem');
    assert.match(r.error, /dönem kapanınca/);
  });

  test('yalnız sahip; Jeton Noktası olmayan hesaba ve engelliye olmaz', async () => {
    await closePeriods();
    // 3.999 elmas, 10 USD'nin altında: aktarılmaz. Sınır 0'a inince (yalnız 100 elmas) aşağıdaki akış sınanır.
    const under = refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 409, '10 USD altı');
    assert.equal(under.error, 'En az 10 USD (10.000 elmas) aktarılabilir');
    await h.setLive({ sell_min_usd: 0 });
    assert.deepEqual((({ min, minUsd }) => [min, minUsd])(ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).bankSale), [100, 0]);
    refused(await clerk.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 403, 'ödeme yetkili personel');
    refused(await stranger.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 403, 'yabancı');
    refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: stranger.id, ref: ref() }), 404, 'banka değil');
    refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: 'x', ref: ref() }), 400, 'geçersiz banka');
    ok(await other.post('/api/block', { to: owner.id, block: true }), 'engel');
    refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: other.id, ref: ref() }), 403, 'engelli banka');
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_payouts WHERE agency_id = $1', [A.id]))[0].n, 0);
  });

  test('sahip aktarır: tam elmas bankaya, küsurat kalır, aynı istek bir kez', async () => {
    const body = { id: A.id, bank: bank.id, ref: ref() };
    const r = ok(await owner.post('/api/agency/payouts/bank', body));
    assert.equal(r.replay, false);
    assert.deepEqual([r.payout.amount, r.payout.status, r.payout.bank.name], [3999, 'paid', 'Banka Bir']);
    assert.ok(r.payout.valueTl > 0);
    assert.equal(await diamondsOf(bank), 3999);
    const again = ok(await owner.post('/api/agency/payouts/bank', body));
    assert.deepEqual([again.replay, again.payout.id], [true, r.payout.id]);
    assert.equal(await diamondsOf(bank), 3999, 'tekrar gönderilen istek elmas taşımaz');
    // The bank hears of it, once, with the agency and what it owes.
    const heard = () => q("SELECT title, body, link FROM team_notices WHERE target = $1 AND ref LIKE 'bozdurma:%'", [bank.id]);
    for (let i = 0; i < 100 && !(await heard()).length; i++) await new Promise((r) => setTimeout(r, 20));
    const notes = await heard();
    assert.deepEqual([notes.length, notes[0].title, notes[0].link], [1, '💎 Yeni ajans hak edişi geldi', '/coins-bank']);
    assert.match(notes[0].body, /ajansı sana 3\.999 elmaslık hak edişini aktardı\. Ödeyeceğin tutar [\d.]+,\d\d TL\./);

    // 0,9 elmas sonraki ödemeye kaldı; ödenmiş sayılan 3.999.
    const d = ok(await owner.get(`/api/agency/payouts?id=${A.id}`));
    assert.deepEqual([d.balances.available, d.balances.paid], [0.9, 3999]);
    const p = d.payouts.find((x) => x.id === r.payout.id);
    assert.deepEqual([p.status, p.currency, p.bank.name, p.valueTl, p.note], ['paid', 'TRY', 'Banka Bir', r.payout.valueTl, "Jeton Noktası'na aktarıldı: Banka Bir"]);

    // The bank's record: a diamond sale from the owner, naming the agency; it owes the TL.
    const [t] = await q("SELECT kind, from_user, to_user, diamonds, value_tl, agency_id FROM coin_transfers WHERE agency_id = $1", [A.id]);
    assert.deepEqual([t.kind, t.from_user, t.to_user, Number(t.diamonds), Number(t.value_tl), t.agency_id], ['diamond_sale', owner.id, bank.id, 3999, r.payout.valueTl, A.id]);
    const seen = ok(await bank.get('/api/jeton/transfers?kinds=2')).rows;
    assert.ok(seen.some((x) => x.diamonds === 3999));
    // The owner's own wallet didn't move; the agency was told.
    assert.equal(await diamondsOf(owner), 0);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_notices WHERE agency_id = $1 AND title = 'Hak ediş Jeton Noktası''na aktarıldı'", [A.id]))[0].n, 1);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE action = 'payout.bank'"))[0].n, 1);
  });

  test('alt sınır, açık talep ve merkezin kapatması', async () => {
    // 0,9 elmas: aktarılacak tam elmas yok.
    refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 409, 'küsurat');
    // 50 elmas daha (%30 → 15): 15,9 < 100 alt sınır.
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 50, ref: ref() }));
    await closePeriods();
    const low = refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 409, 'alt sınır');
    assert.match(low.error, /En az 100 elmas/);
    // A pending payout request holds the rows: no sale meanwhile.
    ok(await admin.post('/api/admin/agency/settings', { key: 'payout_policy', value: { min_diamonds: 1 }, reason: 'Test' }));
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 1000, ref: ref() }));
    await closePeriods();
    const req = ok(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'TRY', ref: ref() }));
    refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 409, 'açık talep');
    ok(await owner.post('/api/agency/payouts/cancel', { id: A.id, payoutId: req.payout.id }));
    // The centre turns it off (Ajans ayarları › payout_policy.bank_sale): refused, and the app is told.
    ok(await admin.post('/api/admin/agency/settings', { key: 'payout_policy', value: { bank_sale: false }, reason: 'Test' }));
    assert.equal(ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).bankSale.on, false);
    refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 403, 'kapalı');
    ok(await admin.post('/api/admin/agency/settings', { key: 'payout_policy', value: { bank_sale: true }, reason: 'Test' }));
    const r = ok(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }));
    assert.equal(r.payout.amount, 315, '15,9 + 300 = 315,9 → 315');
    assert.equal(await diamondsOf(bank), 3999 + 315);
  });

  test('geri alınan kayıt düşülmeden aktarılmaz; dönem kapanınca düşülür', async () => {
    // 1.000 elmaslık gelir (%30 → 300) kapanmış dönemde; sonra haftalık dönemler: geri alım bu haftaya, açık döneme düşer.
    const k = ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 1000, ref: ref() })).commission;
    await closePeriods();
    ok(await admin.post('/api/admin/agency/settings', { key: 'commission_period', value: 'week', reason: 'Test' }));
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: k.id, reason: 'İade edilen hediye' }));
    assert.equal(ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).bankSale.debt, 300);
    const owed = refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 409, 'geri alım bekliyor');
    assert.deepEqual([owed.code, owed.debt], ['reversal_debt', 300]);
    assert.equal(await diamondsOf(bank), 3999 + 315, 'geri alım beklerken elmas gitmez');
    // Dönem kapanınca geri alım kazançtan düşülür: 300,9 − 300 = 0,9, aktarılacak tam elmas yok.
    await closePeriods();
    assert.equal(ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).bankSale.debt, 0);
    refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }), 409, 'borç düşüldü, kalan küsurat');
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 2000, ref: ref() }));
    await closePeriods();
    const r = ok(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }));
    assert.equal(r.payout.amount, 600, '0,9 + 600 = 600,9 → 600');
    assert.equal(await diamondsOf(bank), 3999 + 315 + 600);
  });

  test('banlı Jeton Noktası aktarım alamaz', async () => {
    ok(await other.post('/api/block', { to: owner.id, block: false }), 'engel kalktı');
    ok(await stranger.post('/api/report', { type: 'user', id: other.id, reason: 'Taciz', note: 'Odada herkese küfretti.' }));
    const rep = ok(await admin.get('/api/admin/reports')).reports.find((x) => x.target.id === other.id);
    ok(await admin.post('/api/admin/reports/handle', { id: rep.id, status: 'actioned', banDays: 7 }), 'ban');
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 1000, ref: ref() }));
    await closePeriods();
    const r = refused(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: other.id, ref: ref() }), 403, 'banlı banka');
    assert.match(r.error, /işlem yapamıyor/);
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_payouts WHERE agency_id = $1 AND bank_id = $2', [A.id, other.id]))[0].n, 0);
  });
  test('Reddet (18 Ara 2026): Jeton Noktası ajans hak edişini reddeder; ödeme reddedilir, kazanç ödenmemişe döner', async () => {
    const before = ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).balances;
    const r = ok(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }));
    assert.equal(r.payout.amount, 300, '0,9 + 300 = 300,9 → 300');
    const [t] = await q('SELECT id FROM coin_transfers WHERE agency_id = $1 ORDER BY id DESC LIMIT 1', [A.id]);
    const sale = Number(t.id);
    const listed = ok(await bank.get('/api/jeton/diamond-sales')).sales.find((x) => x.id === sale);
    assert.deepEqual([listed.agency, listed.returnable, listed.payable], [true, true, true]);
    const [b0, o0] = [await diamondsOf(bank), await diamondsOf(owner)];
    refused(await bank.post('/api/jeton/diamond-sales/return', { transfer: sale, reason: '' }), 400, 'neden zorunlu');
    const back = ok(await bank.post('/api/jeton/diamond-sales/return', { transfer: sale, reason: 'Ödeme bilgisi yanlış' }));
    assert.equal(back.diamonds, 300);
    assert.equal(await diamondsOf(bank), b0 - 300, 'elmas Jeton Noktası’ndan çıkar');
    assert.equal(await diamondsOf(owner), o0, 'sahibin cüzdanına gitmez');
    // The payout is rejected and its rows unpaid again: available back to what it was.
    const [p] = await q('SELECT status, bank_id FROM agency_payouts WHERE id = $1', [r.payout.id]);
    assert.deepEqual([p.status, p.bank_id], ['rejected', bank.id]);
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_ledger WHERE payout_id = $1', [r.payout.id]))[0].n, 0);
    const after = ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).balances;
    assert.equal(after.available, before.available);
    assert.equal(after.paid, before.paid);
    const hist = await q('SELECT from_status, to_status, actor_id, note FROM agency_payout_history WHERE payout_id = $1 ORDER BY id', [r.payout.id]);
    assert.deepEqual(hist.at(-1), { from_status: 'paid', to_status: 'rejected', actor_id: bank.id, note: 'Jeton Noktası reddetti: Ödeme bilgisi yanlış' });
    // The agency and its owner are told, with the reason.
    const n = await q("SELECT body FROM agency_notices WHERE agency_id = $1 AND title = 'Hak edişin Jeton Noktası tarafından reddedildi'", [A.id]);
    assert.equal(n.length, 1);
    assert.match(n[0].body, /Neden: Ödeme bilgisi yanlış/);
    const sys = await q('SELECT title, body FROM team_notices WHERE target = $1 AND ref = $2', [owner.id, `bozdurma-iade:${sale}`]);
    assert.equal(sys.length, 1);
    assert.match(sys[0].title, /Hak edişin Jeton Noktası tarafından reddedildi/);
    assert.match(sys[0].body, /Neden: Ödeme bilgisi yanlış/);
    // Once: again (bank or staff) refused; nothing moves.
    assert.equal(refused(await bank.post('/api/jeton/diamond-sales/return', { transfer: sale, reason: 'x' }), 409).code, 'already_returned');
    assert.equal(refused(await admin.post('/api/admin/jeton/diamond-sales/return', { transfer: sale, reason: 'x' }), 409).code, 'already_returned');
    assert.equal(await diamondsOf(bank), b0 - 300);

    // The earnings go again; Kabul et (ödendi) then no Reddet, by the bank or staff.
    const r2 = ok(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }));
    assert.equal(r2.payout.amount, 300);
    const [t2] = await q('SELECT id FROM coin_transfers WHERE agency_id = $1 ORDER BY id DESC LIMIT 1', [A.id]);
    // The panel's Ajans ödemeleri: the bank still owes it (paidAt null) until the mark, whatever the payout's status.
    const inPanel = async () => ok(await admin.get('/api/admin/agency/payouts')).payouts.find((x) => x.id === r2.payout.id);
    const owed = await inPanel();
    assert.equal(owed.status, 'paid');
    assert.deepEqual([owed.bank.sale, owed.bank.paidAt], [Number(t2.id), null]);
    ok(await bank.post('/api/jeton/diamond-sales/paid', { transfer: Number(t2.id) }));
    assert.ok((await inPanel()).bank.paidAt);
    assert.equal(refused(await bank.post('/api/jeton/diamond-sales/return', { transfer: Number(t2.id), reason: 'Geç kaldı' }), 409).code, 'already_paid');
    assert.equal(refused(await admin.post('/api/admin/jeton/diamond-sales/return', { transfer: Number(t2.id), reason: 'Geç kaldı' }), 409).code, 'already_paid');
    assert.equal((await q('SELECT status FROM agency_payouts WHERE id = $1', [r2.payout.id]))[0].status, 'paid');
  });

  test('Reddet: yönetim her zaman (7 günden eski de); Jeton Noktası 7 gün geçince ve elmas kalmayınca reddedemez', async () => {
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 1000, ref: ref() }));
    await closePeriods();
    const r = ok(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }));
    const [t] = await q('SELECT id FROM coin_transfers WHERE agency_id = $1 ORDER BY id DESC LIMIT 1', [A.id]);
    const sale = Number(t.id);
    // Eight days old (as written then): the bank no longer, staff yes.
    await q('ALTER TABLE coin_transfers DISABLE TRIGGER coin_transfers_append_only');
    await q("UPDATE coin_transfers SET created_at = now() - interval '8 days' WHERE id = $1", [sale]);
    await q('ALTER TABLE coin_transfers ENABLE TRIGGER coin_transfers_append_only');
    assert.match(refused(await bank.post('/api/jeton/diamond-sales/return', { transfer: sale, reason: 'Yanlış' }), 409).error, /7 günden eski/);
    const b0 = await diamondsOf(bank);
    ok(await admin.post('/api/admin/jeton/diamond-sales/return', { transfer: sale, reason: 'Ajans itiraz etti' }));
    assert.equal(await diamondsOf(bank), b0 - r.payout.amount);
    assert.equal((await q('SELECT status FROM agency_payouts WHERE id = $1', [r.payout.id]))[0].status, 'rejected');
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_notices WHERE agency_id = $1 AND title = 'Hak edişin yönetim tarafından reddedildi'", [A.id]))[0].n, 1);

    // The bank turned the diamonds into coins (as Çevir takes them): no Reddet, by the bank or staff; nothing moves.
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 1000, ref: ref() }));
    await closePeriods();
    const r4 = ok(await owner.post('/api/agency/payouts/bank', { id: A.id, bank: bank.id, ref: ref() }));
    const [t4] = await q('SELECT id FROM coin_transfers WHERE agency_id = $1 ORDER BY id DESC LIMIT 1', [A.id]);
    const left = 10;
    await q(
      `WITH x AS (UPDATE users SET diamonds = $2 WHERE id = $1 RETURNING diamonds)
       INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail) SELECT $1, 'diamond', $2 - $3::bigint, diamonds, 'Elmas çevrildi (test)', $4, 'cevir', '{}' FROM x`,
      [bank.id, left, await diamondsOf(bank), ref()],
    );
    const j = refused(await bank.post('/api/jeton/diamond-sales/return', { transfer: Number(t4.id), reason: 'Yanlış' }), 409);
    assert.equal(j.code, 'not_returnable');
    assert.match(j.error, /elmas kalmadı/);
    refused(await admin.post('/api/admin/jeton/diamond-sales/return', { transfer: Number(t4.id), reason: 'Yanlış' }), 409);
    assert.equal(await diamondsOf(bank), left);
    assert.equal((await q('SELECT status FROM agency_payouts WHERE id = $1', [r4.payout.id]))[0].status, 'paid');
  });
});
