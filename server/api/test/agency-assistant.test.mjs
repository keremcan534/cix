// Ajans asistanı (agency-assistants.mjs, agency-lib.mjs calcEvent; docs/AJANS_ASISTANI.md) against a real Postgres:
// the owner names an assistant among the agency's own people; a streamer the assistant brought in gives the
// assistant a share of the agency's own commission, moved out of the owner's commission into the assistant's
// wallet in the same transaction; a change of share starts next Monday and comes once a week; a refund and the
// centre's reversal take the share back; removal stops it. Amounts: 1/10,000 diamond exact on the ledgers, rounded
// toward zero (the owner keeps the fraction); the wallet gets whole diamonds once the exact total reaches them.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

// Test top-ups on: the centre may date an income (occurredAt), so next week's share can be tried today.
const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '1', AGENCY_INVITES: '1' }); // the invite flow, closed by default (agency-invite-closed.test.mjs)
const { call, signUp } = h;

async function account(name) {
  const s = await signUp(name);
  return { id: s.user.id, name, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const ref = () => `t${rnd(8)}`;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const num = (v) => Number(v);
/** Monday 00:00 in Türkiye (UTC+3 all year) of the week `t` is in, and the next one: computed here on its own. */
const monday = (t) => {
  const d = new Date(t.getTime() + 3 * 3600e3);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back) - 3 * 3600e3);
};
const nextMonday = (t) => new Date(monday(t).getTime() + 7 * 86400e3);

let admin, owner, helper, a1, a2, a3, outsider, owner2, helper2, b1, gifter;
let T, T2;
let H; // the assistant record of `helper` in T
const income = async (streamer, diamonds, extra = {}) => ok(await admin.post('/api/admin/agency/income', { streamer: streamer.id, type: 'gift', diamonds, ref: ref(), ...extra }), 'gelir');
const diamondsOf = async (u) => num((await q('SELECT diamonds FROM users WHERE id = $1', [u.id]))[0].diamonds);
const ledgerOf = (commissionId) => q('SELECT agency_id, kind, amount, rate FROM agency_ledger WHERE commission_id = $1 ORDER BY id', [commissionId]);
const shareOf = async (commissionId) => (await q('SELECT * FROM agency_assistant_ledger WHERE commission_id = $1', [commissionId]))[0];
const codeOf = async (agencyId) => (await q('SELECT code FROM agencies WHERE id = $1', [agencyId]))[0].code;

describe('Ajans asistanı', () => {
  test('kurulum: ajans, yayıncılar ve %20 ajans oranı', async () => {
    [admin, owner, helper, a1, a2, a3, outsider, owner2, helper2, b1, gifter] = await Promise.all(
      ['Merkez', 'Sahip', 'Asistan Ayşe', 'Yayıncı Bir', 'Yayıncı İki', 'Yayıncı Üç', 'Yabancı', 'Sahip İki', 'Asistan Elif', 'Yayıncı Be', 'Hediyeci'].map(account),
    );
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    await q("UPDATE users SET gender = 'Kadın' WHERE id = ANY($1::uuid[])", [[helper, a1, a2, a3, outsider, helper2, b1].map((x) => x.id)]);
    T = ok(await admin.post('/api/admin/agency/create', { name: 'Asistan Ajans', owner: owner.id })).agency;
    T2 = ok(await admin.post('/api/admin/agency/create', { name: 'İkinci Ajans', owner: owner2.id })).agency;
    // The owner's commission in the example: 20 % of the streamer's income (the weekly levels' level 0 here, no new
    // agency weeks; the weeks are not closed in this file: agency-levels.test.mjs).
    ok(await admin.post('/api/admin/agency/settings', {
      key: 'weekly_levels',
      value: { min_active: 20, active_usd: 10, new_weeks: 0, new_level: 'ust', levels: [{ key: 'ornek', name: 'Örnek', rate: 0.2, from: 0, shown: false }, { key: 'ust', name: 'Üst', rate: 0.5, from: 1e9, shown: true }] },
      reason: 'Örnek oran',
    }));
    ok(await helper.post('/api/agency/join', { code: await codeOf(T.id), method: 'link' }), 'asistan adayı yayıncı olur');
    ok(await helper2.post('/api/agency/join', { code: await codeOf(T2.id), method: 'link' }));
  });

  test('yalnız sahip, yalnız ajansın kendi insanlarından birini ve en fazla 1 asistan atar', async () => {
    refused(await outsider.post('/api/agency/assistants/add', { id: T.id, user: helper.id, pct: 80 }), 403, 'sahip olmayan');
    // Someone from outside the agency may be named since 15 Dec 2026 (agency-assistant-outside.test.mjs), but not a
    // streamer of another agency: she belongs to her own.
    refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: helper2.id, pct: 80 }), 409, 'başka ajansın yayıncısı');
    refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: owner.id, pct: 80 }), 400, 'sahip kendisi');
    refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: helper.id, pct: 101 }), 400, 'pay sınırı');
    refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: helper.id, pct: 12.5 }), 400, 'tam sayı');
    H = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: helper.id, pct: 80 }), 'asistan atanır').assistant;
    // The person named accepts first (owners, 26 Nov 2026): until then it is an offer, its code doesn't work.
    assert.deepEqual([H.pending, H.active], [true, false]);
    refused(await a3.get(`/api/agency/lookup?code=${H.code}`), 404, 'teklifteyken kod çalışmaz');
    refused(await outsider.post('/api/agency/assistants/offer/answer', { assistantId: H.id, answer: 'accept' }), 404, 'başkası onaylayamaz');
    H = ok(await helper.post('/api/agency/assistants/offer/answer', { assistantId: H.id, answer: 'accept' }), 'asistan onaylar').assistant;
    assert.deepEqual([H.pending, H.active], [false, true]);
    assert.equal(H.share.pct, 80);
    assert.equal(H.upcoming, null);
    assert.match(H.code, /^[A-Z0-9]{4}$/);
    assert.notEqual(H.code, await codeOf(T.id));
    // The limit (assistant_policy.max, 1 by default): a second member can't be named while the first one is there.
    ok(await a2.post('/api/agency/join', { code: await codeOf(T.id), method: 'link' }));
    refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: a2.id, pct: 50 }), 409, 'en fazla 1');
    const list = ok(await owner.get(`/api/agency/assistants?id=${T.id}`));
    assert.equal(list.max, 1);
    assert.equal(list.canAdd, false);
    assert.deepEqual(list.assistants.map((x) => x.user.id), [helper.id]);
    refused(await helper.get(`/api/agency/assistants?id=${T.id}`), 403, 'asistan listeyi göremez');
    // Candidates: the agency's own people, not the owner, not an assistant already.
    const cands = ok(await owner.get(`/api/agency/assistants/candidates?id=${T.id}`)).users.map((u) => u.id);
    assert.ok(cands.includes(a2.id) && !cands.includes(helper.id) && !cands.includes(owner.id) && !cands.includes(outsider.id));
    // The centre raises the limit by hand (1, then 3, then 5), at most 10.
    const limit = (max) => admin.post('/api/admin/agency/settings', { key: 'assistant_policy', value: { max }, reason: 'Asistan sınırı' });
    refused(await limit(11), 400, 'en çok 10');
    for (const max of [3, 5, 10]) {
      ok(await limit(max), `sınır ${max}`);
      const now = ok(await owner.get(`/api/agency/assistants?id=${T.id}`));
      assert.equal(now.max, max);
      assert.equal(now.canAdd, true);
    }
    ok(await limit(1), 'sınır geri');
  });

  test('asistanın kodu: katılan yayıncı asistanın getirdiği olarak kaydedilir', async () => {
    const look = ok(await a1.get(`/api/agency/lookup?code=${H.code}`));
    assert.equal(look.agency.id, T.id);
    assert.equal(look.assistant.name, helper.name);
    ok(await a1.post('/api/agency/join', { code: H.code, method: 'link' }));
    const m = (await q('SELECT agency_id, invited_by FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [a1.id]))[0];
    assert.equal(m.agency_id, T.id);
    assert.equal(m.invited_by, helper.id);
    // The agency's own code records nobody.
    assert.equal((await q('SELECT invited_by FROM agency_streamers WHERE streamer_id = $1', [a2.id]))[0].invited_by, null);
  });

  test('örnek: 100 elmas, ajans %20 = 20, asistan %80 = 16, sahip 4; elmas aynı işlemde asistanın hesabına geçer', async () => {
    const before = await diamondsOf(helper);
    const r = await income(a1, 100);
    const com = r.commission;
    assert.equal(com.agencyAmount, 20, 'ajansın komisyonu değişmez: 20');
    const rows = await ledgerOf(com.id);
    assert.deepEqual(
      rows.map((x) => [x.kind, num(x.amount), num(x.rate)]),
      [
        ['direct', 20, 0.2],
        ['assistant', -16, 0.16],
      ],
    );
    assert.equal(rows.reduce((s, x) => s + num(x.amount), 0), 4, 'sahibe kalan 4');
    const share = await shareOf(com.id);
    assert.equal(num(share.amount), 16);
    assert.equal(num(share.basis), 20);
    assert.equal(share.pct, 80);
    assert.equal(num(share.wallet), 16);
    assert.equal(await diamondsOf(helper), before + 16);
    const led = await q("SELECT amount, reason, channel, counterparty FROM ledger WHERE user_id = $1 AND currency = 'diamond' AND ref = $2", [helper.id, `asistan:k${com.id}`]);
    assert.deepEqual(led.map((x) => [num(x.amount), x.reason, x.channel, x.counterparty]), [[16, 'Ajans asistanı payı', 'asistan', null]]);
    // Locked as store-coin gift diamonds are: they count in the balance, they can't leave yet.
    const lock = await q("SELECT amount, unlock_at > now() + interval '6 days' AS week FROM diamond_locks WHERE user_id = $1 AND channel = 'asistan'", [helper.id]);
    assert.deepEqual(lock.map((x) => [num(x.amount), x.week]), [[16, true]]);
    assert.equal(num((await q('SELECT assistant_amount FROM agency_commissions WHERE id = $1', [com.id]))[0].assistant_amount), 16);
    // A streamer nobody brought: the agency keeps all of it.
    const r2 = await income(a2, 100);
    assert.deepEqual((await ledgerOf(r2.commission.id)).map((x) => x.kind), ['direct']);
    assert.equal(await shareOf(r2.commission.id), undefined);
  });

  test('yuvarlama: payın küsuratı birikir, tam elmas olunca hesaba geçer; sahip ile asistanın toplamı komisyonun kendisi', async () => {
    const start = await diamondsOf(helper);
    const steps = [
      // income → commission (20 %) → share (80 %), exact; wallet = floor(running exact total) − what went before
      [7, 1.4, 1.12, 1], // 16 + 1.12 = 17.12 → +1
      [3, 0.6, 0.48, 0], // 17.60 → +0
      [2, 0.4, 0.32, 0], // 17.92 → +0
      [1, 0.2, 0.16, 1], // 18.08 → +1
    ];
    for (const [diamonds, commission, part, wallet] of steps) {
      const com = (await income(a1, diamonds)).commission;
      const rows = await ledgerOf(com.id);
      assert.equal(num(rows.find((x) => x.kind === 'direct').amount), commission);
      assert.equal(num(rows.find((x) => x.kind === 'assistant').amount), -part);
      const share = await shareOf(com.id);
      assert.equal(num(share.amount), part, `${diamonds} elmas: pay`);
      assert.equal(num(share.wallet), wallet, `${diamonds} elmas: cüzdana geçen`);
    }
    assert.equal(await diamondsOf(helper), start + 2);
    const all = await q("SELECT sum(amount) AS s FROM agency_assistant_ledger WHERE user_id = $1", [helper.id]);
    const wallet = await q("SELECT sum(amount) AS s FROM ledger WHERE user_id = $1 AND channel = 'asistan'", [helper.id]);
    assert.equal(num(all[0].s), 18.08);
    assert.equal(num(wallet[0].s), Math.floor(18.08), 'cüzdana geçen hiçbir zaman kesin toplamı aşmaz');
  });

  test('pay haftada bir değişir ve gelecek pazartesi 00:00’dan (Türkiye) geçerli olur', async () => {
    const now = new Date();
    // The share is agreed once (owners, 26 Nov 2026): the owner can't change it; management may.
    refused(await owner.post('/api/agency/assistants/share', { id: T.id, assistantId: H.id, pct: 50 }), 403, 'sahip payı değiştiremez');
    const changed = ok(await admin.post('/api/agency/assistants/share', { id: T.id, assistantId: H.id, pct: 50 }), 'değişiklik').assistant;
    assert.equal(changed.share.pct, 80, 'bu hafta eski pay');
    assert.equal(changed.upcoming.pct, 50);
    assert.equal(new Date(changed.upcoming.from).getTime(), nextMonday(now).getTime());
    assert.equal(changed.canChange, false);
    // A double tap is the same change; another change this week is refused.
    assert.equal(ok(await admin.post('/api/agency/assistants/share', { id: T.id, assistantId: H.id, pct: 50 })).replay, true);
    refused(await admin.post('/api/agency/assistants/share', { id: T.id, assistantId: H.id, pct: 60 }), 409, 'haftada bir');
    refused(await helper.post('/api/agency/assistants/share', { id: T.id, assistantId: H.id, pct: 100 }), 403, 'asistan kendi payını değiştiremez');
    // Income now: still 80 %. Income next Monday 01:00: 50 %.
    const nowCom = (await income(a1, 100)).commission;
    assert.equal(num((await shareOf(nowCom.id)).amount), 16);
    const later = new Date(nextMonday(now).getTime() + 3600e3);
    const nextCom = (await income(a1, 100, { occurredAt: later.toISOString() })).commission;
    assert.equal(num((await shareOf(nextCom.id)).amount), 10, '20 × %50');
    // One minute before Monday 00:00: the old share.
    const justBefore = new Date(nextMonday(now).getTime() - 60e3);
    const beforeCom = (await income(a1, 100, { occurredAt: justBefore.toISOString() })).commission;
    assert.equal(num((await shareOf(beforeCom.id)).amount), 16);
  });

  test('%0 ve %100; geçen hafta yapılan değişiklik bu haftayı kilitlemez', async () => {
    let H2 = ok(await owner2.post('/api/agency/assistants/add', { id: T2.id, user: helper2.id, pct: 0 })).assistant;
    H2 = ok(await helper2.post('/api/agency/assistants/offer/answer', { assistantId: H2.id, answer: 'accept' })).assistant;
    ok(await b1.post('/api/agency/join', { code: H2.code, method: 'link' }));
    const zero = (await income(b1, 100)).commission;
    assert.deepEqual((await ledgerOf(zero.id)).map((x) => [x.kind, num(x.amount)]), [['direct', 20]], '%0: bütün komisyon sahibin');
    assert.equal(await shareOf(zero.id), undefined);
    // A change made last week (written straight into the table, as it would have been then) does not count this week.
    const lastWeek = new Date(monday(new Date()).getTime() - 2 * 86400e3);
    await q('INSERT INTO agency_assistant_shares (assistant_id, streamer_pct, effective_from, created_at) VALUES ($1, 0, $2, $3)', [H2.id, monday(new Date()), lastWeek]);
    const full = ok(await admin.post('/api/agency/assistants/share', { id: T2.id, assistantId: H2.id, pct: 100 }), 'bu hafta değişebilir').assistant;
    assert.equal(full.upcoming.pct, 100);
    const before = await diamondsOf(helper2);
    const com = (await income(b1, 100, { occurredAt: new Date(nextMonday(new Date()).getTime() + 60e3).toISOString() })).commission;
    const rows = await ledgerOf(com.id);
    assert.deepEqual(rows.map((x) => [x.kind, num(x.amount)]), [['direct', 20], ['assistant', -20]]);
    assert.equal(rows.reduce((s, x) => s + num(x.amount), 0), 0, '%100: sahibe bu gelirden bir şey kalmaz');
    assert.equal(await diamondsOf(helper2), before + 20);
  });

  test('iade: payı aynı yoldan geri alır; bakiye yetmezse eksik sonraki paylardan düşülür', async () => {
    // A refund is dated at its gift's time (jeton.mjs refundPurchase), so it meets the same share.
    const at = new Date().toISOString();
    const gift = (await income(a1, 100, { occurredAt: at })).commission;
    assert.equal(num((await shareOf(gift.id)).amount), 16);
    const before = await diamondsOf(helper);
    const back = (await income(a1, -100, { type: 'refund', occurredAt: at })).commission;
    const rows = await ledgerOf(back.id);
    assert.deepEqual(rows.map((x) => [x.kind, num(x.amount)]), [['direct', -20], ['assistant', 16]]);
    const share = await shareOf(back.id);
    assert.equal(num(share.amount), -16);
    assert.equal(num(share.wallet), -16);
    assert.equal(await diamondsOf(helper), before - 16);
    assert.equal((await q("SELECT reason FROM ledger WHERE user_id = $1 AND ref = $2", [helper.id, `asistan:k${back.id}`]))[0].reason, 'Ajans asistanı payı geri alındı');

    // The assistant already spent their diamonds: what the balance can't pay stays owed and the next share pays it.
    const gift2 = (await income(a1, 100, { occurredAt: at })).commission;
    assert.equal(num((await shareOf(gift2.id)).wallet), 16);
    const spent = await diamondsOf(helper);
    // Spent: only diamonds whose lock is open can leave the account.
    await q("UPDATE diamond_locks SET unlock_at = now() - interval '1 second' WHERE user_id = $1", [helper.id]);
    await h.debit(helper.id, spent - 10, { currency: 'diamond' });
    const back2 = (await income(a1, -100, { type: 'refund', occurredAt: at })).commission;
    assert.equal(num((await shareOf(back2.id)).wallet), -10, 'bakiyedeki 10 geri alınır');
    assert.equal(await diamondsOf(helper), 0);
    const next = (await income(a1, 100)).commission;
    assert.equal(num((await shareOf(next.id)).amount), 16);
    assert.equal(num((await shareOf(next.id)).wallet), 10, '16 − 6 borç = 10');
    assert.equal(await diamondsOf(helper), 10);
    assert.ok(spent > 10);
  });

  test('merkezin ters kaydı asistan payını da geri alır; ikinci kez yapılamaz', async () => {
    const com = (await income(a1, 100)).commission;
    const before = await diamondsOf(helper);
    const r = ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: com.id, reason: 'Hatalı gelir' }));
    assert.equal(r.reversed, 2);
    assert.equal(r.assistants, 1);
    const rev = await q("SELECT o.kind AS of, r.kind, r.amount FROM agency_ledger r JOIN agency_ledger o ON o.id = r.reverses WHERE o.commission_id = $1 ORDER BY o.kind", [com.id]);
    assert.deepEqual(rev.map((x) => [x.of, x.kind, num(x.amount)]), [['assistant', 'reversal', 16], ['direct', 'reversal', -20]]);
    const orig = await shareOf(com.id);
    const back = (await q('SELECT amount, wallet, agency_ledger_id FROM agency_assistant_ledger WHERE reverses = $1', [orig.id]))[0];
    assert.equal(num(back.amount), -16);
    assert.equal(num(back.wallet), -16);
    assert.ok(back.agency_ledger_id, 'sahibin ters kaydına bağlı');
    assert.equal(await diamondsOf(helper), before - 16);
    refused(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: com.id, reason: 'Tekrar' }), 404);
  });

  test('para yaratılmaz: sahibin asistan satırları ile asistanın hesabı her zaman sıfırlanır; cüzdana geçen kesin toplamı aşmaz', async () => {
    const own = await q(
      `SELECT coalesce(sum(l.amount), 0) AS s FROM agency_ledger l
        WHERE l.kind = 'assistant' OR l.reverses IN (SELECT id FROM agency_ledger WHERE kind = 'assistant')`,
    );
    const side = await q('SELECT coalesce(sum(amount), 0) AS s FROM agency_assistant_ledger');
    assert.equal(num(own[0].s) + num(side[0].s), 0);
    for (const u of [helper, helper2]) {
      const x = (await q('SELECT coalesce(sum(amount), 0) AS exact, coalesce(sum(wallet), 0) AS wallet FROM agency_assistant_ledger WHERE user_id = $1', [u.id]))[0];
      const moved = (await q("SELECT coalesce(sum(amount), 0) AS s FROM ledger WHERE user_id = $1 AND channel = 'asistan'", [u.id]))[0];
      assert.equal(num(moved.s), num(x.wallet), 'cüzdan defteri ile asistan hesabı aynı');
      assert.ok(num(x.wallet) <= Math.floor(num(x.exact)), 'cüzdana geçen ≤ kesin toplam');
    }
    // The rows can't be edited or deleted.
    await assert.rejects(h.sql.query('UPDATE agency_assistant_ledger SET amount = 1'), /never changed/);
    await assert.rejects(h.sql.query('DELETE FROM agency_assistant_ledger'), /never deleted/);
  });

  test('davet yoluyla getirilen yayıncı da sayılır; asistan kendi kartında payını ve kazancını görür', async () => {
    const roles = Object.fromEntries(ok(await admin.get('/api/agency/roles')).roles.map((r) => [r.name, r.id]));
    ok(await owner.post('/api/agency/staff/set', { id: T.id, user: helper.id, roleId: roles['Yayıncı asistanı'] }));
    const inv = ok(await helper.post('/api/agency/invite', { id: T.id, user: a3.id }));
    ok(await a3.post('/api/agency/requests/respond', { requestId: inv.request.id, accept: true }));
    assert.equal((await q('SELECT invited_by FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [a3.id]))[0].invited_by, helper.id);
    const com = (await income(a3, 50)).commission;
    assert.equal(num((await shareOf(com.id)).amount), 8, '10 × %80');

    const me = ok(await helper.get('/api/agency/me')).assistant;
    assert.equal(me.agency.id, T.id);
    assert.equal(me.code, H.code);
    assert.equal(me.share.pct, 80);
    assert.equal(me.upcoming.pct, 50);
    assert.equal(me.invited.total, 2, 'kodla bir, davetle bir');
    assert.ok(me.week.streamerIncome >= 150);
    assert.ok(me.rows.length > 0 && me.rows[0].amount === 8);
    const src = ok(await helper.get('/api/wallet/income?period=all')).sources.find((s) => s.key === 'assistant');
    assert.equal(src.label, 'Ajans asistanı payı');
    const wallet = (await q('SELECT coalesce(sum(wallet), 0) AS s FROM agency_assistant_ledger WHERE user_id = $1', [helper.id]))[0];
    assert.equal(src.diamonds, num(wallet.s));
    // Someone who never was an assistant sees no such line.
    assert.equal(ok(await a1.get('/api/wallet/income?period=all')).sources.some((s) => s.key === 'assistant'), false);
    assert.equal(ok(await a1.get('/api/agency/me')).assistant, null);
    // The owner's panel: the share leaves the owner's totals.
    const ov = ok(await owner.get(`/api/agency/overview?id=${T.id}`)).earnings;
    assert.ok(ov.assistant30 < 0);
    assert.ok(ov.balances.assistant < 0);
  });

  test('gerçek hediye: hediyenin komisyonu ile asistan payı aynı işlemde yazılır', async () => {
    ok(await gifter.post('/api/wallet/test-topup', { amount: 1000, ref: ref() }));
    const before = await diamondsOf(helper);
    ok(await gifter.post('/api/wallet/gift', { to: a1.id, amount: 50, ref: ref() }));
    const com = (await q("SELECT k.id FROM agency_commissions k JOIN income_events e ON e.id = k.income_event_id WHERE e.source_ref LIKE 'test-gift:%' AND k.streamer_id = $1", [a1.id]))[0];
    assert.ok(com, 'hediyenin komisyonu');
    assert.equal(num((await shareOf(com.id)).amount), 8, '50 × %20 × %80');
    assert.equal(await diamondsOf(helper), before + 8);
  });

  test('ayrılan asistan pay almaz; sahip çıkarınca pay durur, getirdikleri ajansta kalır; aynı hafta yeniden eklenemez', async () => {
    // Elif leaves the agency (the centre ends her membership): no share from then on.
    ok(await admin.post('/api/admin/agency/assign', { streamer: helper2.id, reason: 'Ajanstan ayrıldı' }));
    const gone = (await income(b1, 100)).commission;
    assert.equal(await shareOf(gone.id), undefined, 'ajanstan ayrılan asistan');
    assert.equal(ok(await owner2.get(`/api/agency/assistants?id=${T2.id}`)).assistants[0].member, false);

    // Asistan merkezi: the streamers she brought, by their 8-digit ID, with when they joined and what they earned.
    const brought = ok(await helper.get('/api/agency/me')).assistant.streamers;
    const mine = brought.find((x) => x.name === a1.name);
    assert.ok(mine, 'getirdiği yayıncı listede');
    assert.match(mine.no, /^\d{8}$/);
    assert.ok(mine.total > 0 && mine.joinedAt);
    // The owner asks; it ends only when the assistant accepts (owners, 25 Nov 2026).
    const asked = ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: H.id, ask: true }));
    assert.deepEqual([asked.removed, asked.request.status], [false, 'pending']);
    assert.equal(ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: H.id, ask: true })).request.id, asked.request.id, 'ikinci dokunuş aynı istek');
    const pending = ok(await helper.get('/api/agency/me')).assistant.removal;
    assert.deepEqual([pending.id, pending.status, pending.owner.name], [asked.request.id, 'pending', owner.name]);
    assert.equal(ok(await owner.get(`/api/agency/assistants?id=${T.id}`)).assistants.find((x) => x.id === H.id).removal.status, 'pending');
    refused(await outsider.post('/api/agency/assistants/removal/answer', { requestId: pending.id, answer: 'accept' }), 404, 'başkası cevaplayamaz');
    ok(await helper.post('/api/agency/assistants/removal/answer', { requestId: pending.id, answer: 'accept' }));
    ok(await helper.post('/api/agency/assistants/removal/answer', { requestId: pending.id, answer: 'accept' }), 'çift dokunuş');
    const after = (await income(a1, 100)).commission;
    assert.deepEqual((await ledgerOf(after.id)).map((x) => [x.kind, num(x.amount)]), [['direct', 20]], 'komisyonun tamamı sahibin');
    assert.equal((await q('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [a1.id]))[0].agency_id, T.id, 'yayıncı ajansta kalır');
    refused(await a2.get(`/api/agency/lookup?code=${H.code}`), 404, 'eski kod çalışmaz');
    refused(await admin.post('/api/agency/assistants/share', { id: T.id, assistantId: H.id, pct: 30 }), 404);
    refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: helper.id, pct: 80 }), 409, 'aynı hafta yeniden');
    // Another member can be named at once; the slot is free.
    let next = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: a2.id, pct: 40 })).assistant;
    next = ok(await a2.post('/api/agency/assistants/offer/answer', { assistantId: next.id, answer: 'accept' })).assistant;
    assert.equal(next.share.pct, 40);
    // The former assistant still sees what she earned.
    const me = ok(await helper.get('/api/agency/me')).assistant;
    assert.equal(me.active, false);
    assert.ok(me.total.wallet > 0);
  });

  test('asistanlıktan çıkarma: ret, iki taraf da itiraz eder, yönetim karar verir; eski uygulama durumu öğrenir', async () => {
    const A = ok(await owner.get(`/api/agency/assistants?id=${T.id}`)).assistants.find((x) => x.user.id === a2.id);
    // An older app (no `ask`): told the request went to the assistant, nothing ended.
    const [st, j] = await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: A.id });
    assert.equal(st, 409);
    assert.match(j.error, /onaylarsa asistanlıktan çıkar/);
    const r1 = ok(await a2.get('/api/agency/me')).assistant.removal;
    refused(await owner.post('/api/agency/assistants/removal/dispute', { requestId: r1.id, note: 'Anlaşamadık' }), 409, 'cevap gelmeden itiraz yok');
    ok(await a2.post('/api/agency/assistants/removal/answer', { requestId: r1.id, answer: 'reject' }));
    assert.equal(ok(await a2.get('/api/agency/me')).assistant.active, true, 'ret: asistanlık sürer');
    refused(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: A.id, ask: true }), 409, 'retten sonra yeni istek değil itiraz');
    refused(await a2.post('/api/agency/assistants/removal/dispute', { requestId: r1.id, note: 'Ben de' }), 404, 'retten sonra itiraz sahibin');
    ok(await owner.post('/api/agency/assistants/removal/dispute', { requestId: r1.id, note: 'Asistan ajansla çalışmıyor' }));
    // Management: the open disputes, with names and 8-digit IDs; a non-admin can't see or decide.
    refused(await owner.get('/api/admin/agency/assistant-removals'), 403);
    const list = ok(await admin.get('/api/admin/agency/assistant-removals')).requests;
    const d = list.find((x) => x.id === r1.id);
    assert.deepEqual([d.status, d.disputedBy, d.disputeNote], ['disputed', 'owner', 'Asistan ajansla çalışmıyor']);
    assert.match(d.assistant.no, /^\d{8}$/);
    refused(await owner.post('/api/admin/agency/assistant-removals/resolve', { requestId: r1.id, outcome: 'remove', note: 'Görüşüldü' }), 403);
    ok(await admin.post('/api/admin/agency/assistant-removals/resolve', { requestId: r1.id, outcome: 'keep', note: 'İki tarafla görüşüldü, kalıyor' }));
    assert.equal(ok(await a2.get('/api/agency/me')).assistant.active, true, 'yönetim: kalır');
    // Asked again; this time the assistant disputes at once, and management removes.
    const r2 = ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: A.id, ask: true })).request;
    refused(await a2.post('/api/agency/assistants/removal/answer', { requestId: r2.id, answer: 'dispute' }), 400, 'itiraz açıklamasız olmaz');
    ok(await a2.post('/api/agency/assistants/removal/answer', { requestId: r2.id, answer: 'dispute', note: 'Haksız buluyorum' }));
    refused(await a2.post('/api/agency/assistants/removal/answer', { requestId: r2.id, answer: 'accept' }), 409, 'yönetimdeyken cevap değişmez');
    const done = ok(await admin.post('/api/admin/agency/assistant-removals/resolve', { requestId: r2.id, outcome: 'remove', note: 'Sahip haklı' })).request;
    assert.equal(done.status, 'removed');
    assert.notEqual(ok(await a2.get('/api/agency/me')).assistant?.active, true, 'yönetim: çıkarıldı (pay almadıysa kartı da yok)');
    assert.equal(ok(await admin.get('/api/admin/agency/assistant-removals')).requests.some((x) => x.id === r2.id), false, 'karara bağlanan listeden düşer');
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE action LIKE 'assistant.remove_%'"))[0].n >= 8, true, 'her adım denetime yazılır');
  });

  test('teklif reddedilir ya da sahip geri alır: kapanır, yer boşalır; retten sonra gelecek hafta, geri almada haftada en fazla 3 teklif', async () => {
    assert.equal(ok(await owner.get(`/api/agency/assistants?id=${T.id}`)).open, 0, 'başlarken boş yer');
    // The person refuses: the offer closes, the slot is free, nothing is left open on her.
    const offer = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: a1.id, pct: 30 }), 'teklif').assistant;
    const no = ok(await a1.post('/api/agency/assistants/offer/answer', { assistantId: offer.id, answer: 'reject' }), 'ret').assistant;
    assert.deepEqual([no.pending, no.active, no.endedAt !== null], [false, false, true]);
    assert.equal((await q('SELECT end_reason FROM agency_assistants WHERE id = $1', [offer.id]))[0].end_reason, 'declined');
    ok(await a1.post('/api/agency/assistants/offer/answer', { assistantId: offer.id, answer: 'reject' }), 'çift dokunuş aynı ret');
    refused(await a1.post('/api/agency/assistants/offer/answer', { assistantId: offer.id, answer: 'accept' }), 409, 'retten sonra onay yok');
    assert.equal(ok(await a1.get('/api/agency/me')).assistant, null, 'reddedilen teklifin kartı kalmaz');
    const list = ok(await owner.get(`/api/agency/assistants?id=${T.id}`));
    assert.deepEqual([list.open, list.canAdd], [0, true], 'ret yeri boşaltır');
    // The owner takes an unanswered offer back: closed as withdrawn, by the owner.
    const other = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: a3.id, pct: 30 }), 'ikinci teklif').assistant;
    const back = ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: other.id, ask: true }), 'geri al');
    assert.deepEqual([back.removed, back.request], [true, null]);
    const row = (await q('SELECT end_reason, ended_by FROM agency_assistants WHERE id = $1', [other.id]))[0];
    assert.deepEqual([row.end_reason, row.ended_by], ['withdrawn', owner.id]);
    refused(await a3.post('/api/agency/assistants/offer/answer', { assistantId: other.id, answer: 'accept' }), 409, 'geri alınan teklif onaylanamaz');
    assert.equal(ok(await owner.get(`/api/agency/assistants?id=${T.id}`)).open, 0, 'geri alma yeri boşaltır');
    // A refusal waits until next week, like an owner's removal: the same agency can't ask again at once.
    const wait = refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: a1.id, pct: 30 }), 409, 'reddeden kişiye aynı hafta yeniden teklif yok');
    assert.match(wait.error, /reddetti\. Pazartesiden itibaren/);
    // An offer taken back doesn't wait (a wrong share is fixed at once), but one agency sends one person at most 3 a
    // week: offer and take back can't flood her with notifications.
    for (const i of [2, 3]) {
      const o = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: a3.id, pct: 30 }), `geri alınan kişiye ${i}. teklif`).assistant;
      ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: o.id, ask: true }), `${i}. geri alma`);
    }
    const cap = refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: a3.id, pct: 30 }), 409, 'haftada en fazla 3 teklif');
    assert.match(cap.error, /bu hafta 3 teklif gönderdin\. Pazartesiden itibaren/);
    const rows = (await q('SELECT count(*)::int AS n FROM agency_assistants WHERE agency_id = $1 AND user_id = $2', [T.id, a3.id]))[0].n;
    assert.equal(rows, 3, 'geri çevrilen istek satır yazmaz');
    const free = ok(await owner.get(`/api/agency/assistants?id=${T.id}`), 'liste');
    assert.deepEqual([free.open, free.canAdd], [0, true], 'yer boş kalır');
    // Next week (the closed offers moved a week back): both can be offered again, and accept.
    await q("UPDATE agency_assistants SET assigned_at = assigned_at - interval '7 days', ended_at = ended_at - interval '7 days' WHERE agency_id = $1 AND user_id = ANY($2::uuid[])", [T.id, [a1.id, a3.id]]);
    const later = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: a3.id, pct: 30 }), 'gelecek hafta geri alınan kişiye teklif').assistant;
    ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: later.id, ask: true }), 'yine geri al');
    const again = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: a1.id, pct: 30 }), 'gelecek hafta reddedene yeniden teklif').assistant;
    assert.equal(ok(await a1.post('/api/agency/assistants/offer/answer', { assistantId: again.id, answer: 'accept' })).assistant.active, true);
    const actions = await q("SELECT action, count(*)::int AS n FROM agency_audit WHERE action IN ('assistant.offer_reject', 'assistant.offer_withdraw') GROUP BY action ORDER BY action");
    assert.deepEqual(actions.map((x) => [x.action, x.n]), [['assistant.offer_reject', 1], ['assistant.offer_withdraw', 4]], 'denetime yazılır');
  });
});
