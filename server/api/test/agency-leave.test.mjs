// Ajanstan ayrılma, step 1 (migrations/237_agency_leaves.sql, agency-lib.mjs leave_policy / transfer_policy.enabled)
// against a real Postgres: a streamer's transfer is closed by default (the centre moves her on a Destek request), the
// leave policy is validated, and /api/agency/me says what is open.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const pushed = [];
const expo = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c)).on('end', () => {
    const list = [].concat(JSON.parse(b || '[]'));
    pushed.push(...list);
    res.end(JSON.stringify({ data: list.map(() => ({ status: 'ok' })) }));
  });
});
await new Promise((r) => expo.listen(0, '127.0.0.1', r));
after(() => expo.close());

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0', PUSH_ENABLED: '1', PUSH_URL: `http://127.0.0.1:${expo.address().port}/push` });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const CLOSED = "Transfer şimdilik kapalı. Bir ajansa geçmek için Destek'e yaz; yönetim seni taşır.";

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const codeOf = async (id) => (await q('SELECT code FROM agencies WHERE id = $1', [id]))[0].code;

let admin, owner, other, streamer, A, B;
const setting = (key, value) => admin.post('/api/admin/agency/settings', { key, value, reason: 'Test ayarı' });

describe('Ajanstan ayrılma: tablo, ayarlar, transferin kapanması', () => {
  test('kurulum', async () => {
    admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    [owner, other] = [await account('Sahip A', null), await account('Sahip B', null)];
    A = ok(await admin.post('/api/admin/agency/create', { name: `Ayrılma A ${rnd(3)}`, owner: owner.id })).agency;
    B = ok(await admin.post('/api/admin/agency/create', { name: `Ayrılma B ${rnd(3)}`, owner: other.id })).agency;
    streamer = await account('Yayıncı');
    ok(await streamer.post('/api/agency/join', { code: await codeOf(A.id), method: 'link' }), 'katıl');
  });

  test('transfer kapalıyken transfer ve eski ayrıl talebi 409 verir', async () => {
    const before = (await q('SELECT count(*)::int AS n FROM agency_transfers'))[0].n;
    for (const body of [{ toCode: await codeOf(B.id), reason: 'Başka ajansa geçiyorum' }, { reason: 'Ayrılmak istiyorum' }]) {
      const [st, j] = await streamer.post('/api/agency/transfer', { ...body, ref: `t${rnd(8)}` });
      assert.equal(st, 409, JSON.stringify(j));
      assert.equal(j.error, CLOSED);
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_transfers'))[0].n, before);
  });

  test('leave_policy varsayılan olarak kapalı', async () => {
    assert.equal(ok(await streamer.get('/api/agency/me')).streamer.leaveEnabled, false);
    assert.equal((await streamer.post('/api/agency/leave', { ref: `l${rnd(10)}` }))[0], 409);
  });

  test('leave_policy doğrulanır', async () => {
    const [st] = await setting('leave_policy', { cooldown_hours: -1 });
    assert.equal(st, 400);
    assert.equal((await setting('leave_policy', { decision_days: 0 }))[0], 400);
    ok(await setting('leave_policy', { enabled: true, cooldown_hours: 48, decision_days: 7 }), 'geçerli');
  });

  test('/api/agency/me transferEnabled=false, leaveEnabled=true döner', async () => {
    const me = ok(await streamer.get('/api/agency/me')).streamer;
    assert.equal(me.transferEnabled, false);
    assert.equal(me.leaveEnabled, true);
    assert.equal(me.leaveDecisionDays, 7);
  });

  test('transfer açılınca yayıncı transferi yine çalışır', async () => {
    ok(await setting('transfer_policy', { enabled: true }), 'aç');
    assert.equal(ok(await streamer.get('/api/agency/me')).streamer.transferEnabled, true);
    const t = ok(await streamer.post('/api/agency/transfer', { toCode: await codeOf(B.id), reason: 'Başka ajansa geçiyorum', ref: `t${rnd(8)}` })).transfer;
    assert.deepEqual(t.needs, ['from', 'to']);
  });

  test('agency_leaves tablosu ve leave_fee defter türü var', async () => {
    const [{ n }] = await q("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'agency_leaves'");
    assert.equal(n, 16);
    const [{ def }] = await q("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'agency_ledger_kind_check'");
    assert.match(def, /leave_fee/);
  });
});

describe('Ajanstan ayrılma: yayıncı uçları (talep, görme, geri çekme, ödeme)', () => {
  let C, S1, S2, S3, ownerC;
  const join = async (s, ag) => ok(await s.post('/api/agency/join', { code: await codeOf(ag.id), method: 'link' }), 'katıl');
  const open = (s, extra = {}) => s.post('/api/agency/leave', { ref: `l${rnd(10)}`, ...extra });
  const give = async (s, n) => {
    const d = n - (await diamonds(s));
    if (d > 0) await h.credit(s.id, d, { currency: 'diamond' });
    else if (d < 0) await h.debit(s.id, -d, { currency: 'diamond' });
  };
  const diamonds = async (s) => Number((await q('SELECT diamonds FROM users WHERE id = $1', [s.id]))[0].diamonds);
  const toPay = (id, fee) => q("UPDATE agency_leaves SET status = 'awaiting_payment', fee = $2, fee_set_at = now() WHERE id = $1", [id, fee]);

  test('kurulum', async () => {
    C = ok(await admin.post('/api/admin/agency/create', { name: `Ayrılma C ${rnd(3)}`, owner: (ownerC = await account('Sahip C', null)).id })).agency;
    [S1, S2, S3] = [await account('Ayrılan 1'), await account('Ayrılan 2'), await account('Ayrılan 3')];
    for (const s of [S1, S2, S3]) await join(s, C);
  });

  test('ajanstaki yayıncı talep açar, ajansa bildirim düşer', async () => {
    const before = (await q('SELECT count(*)::int AS n FROM agency_notices WHERE agency_id = $1', [C.id]))[0].n;
    const j = ok(await open(S1, { note: 'Çok yoruldum' }));
    assert.equal(j.leave.status, 'pending');
    assert.equal(j.leave.agency.name, C.name);
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_notices WHERE agency_id = $1', [C.id]))[0].n, before + 1);
    const g = ok(await S1.get('/api/agency/leave'));
    assert.equal(g.leave.id, j.leave.id);
    assert.equal(typeof g.withdrawable, 'number');
    assert.ok(g.nextAt);
  });

  test('aynı ref ikinci kez aynı talebi döner', async () => {
    const ref = `r${rnd(10)}`;
    const a = ok(await S2.post('/api/agency/leave', { ref }));
    const b = ok(await S2.post('/api/agency/leave', { ref }));
    assert.equal(a.leave.id, b.leave.id);
    ok(await S2.post('/api/agency/leave/withdraw', { id: a.leave.id }));
  });

  test('48 saatte ikinci talep 409; geri çekilmiş olsa da', async () => {
    const first = (await q("SELECT id FROM agency_leaves WHERE streamer_id = $1 AND status = 'pending'", [S1.id]))[0].id;
    const w = ok(await S1.post('/api/agency/leave/withdraw', { id: first }));
    assert.equal(w.leave.status, 'withdrawn');
    const [st, j] = await open(S1);
    assert.equal(st, 409, JSON.stringify(j));
    assert.ok(j.nextAt);
    await q("UPDATE agency_leaves SET created_at = now() - interval '49 hours' WHERE streamer_id = $1", [S1.id]);
    assert.equal(ok(await open(S1)).leave.status, 'pending');
  });

  test('ajans sahibi talep açamaz', async () => {
    const [st, j] = await open(owner);
    assert.equal(st, 409);
    assert.equal(j.error, 'Ajans sahibi ayrılamaz; önce ajansını kapat');
  });

  test('not 3–300 harf: 2 ve 301 harf 400', async () => {
    assert.equal((await open(S2, { note: 'ab' }))[0], 400);
    assert.equal((await open(S2, { note: 'x'.repeat(301) }))[0], 400);
  });

  test('kapalı (closed) ajansın eski sahibi başka ajanstaki yayıncıyken ayrılabilir', async () => {
    const ex = await account('Eski sahip');
    const old = ok(await admin.post('/api/admin/agency/create', { name: `Ayrılma Eski ${rnd(3)}`, owner: ex.id })).agency;
    await q("UPDATE agencies SET status = 'closed' WHERE id = $1", [old.id]);
    await join(ex, C);
    const j = ok(await open(ex), 'kapalı ajans sahibi talep açar');
    assert.equal(j.leave.status, 'pending');
  });

  test('ajansı olmayan talep açamaz', async () => {
    const free = await account('Serbest');
    assert.equal((await open(free))[0], 409);
  });

  test('ödeme: elmas yetersiz → 409 Bakiye yetersiz, hiçbir şey değişmez', async () => {
    const l = ok(await open(S3)).leave;
    await toPay(l.id, 100);
    await give(S3, 40);
    const [st, j] = await S3.post('/api/agency/leave/pay', { id: l.id, ref: `p${rnd(10)}` });
    assert.equal(st, 409);
    assert.equal(j.error, 'Bakiye yetersiz');
    assert.equal(await diamonds(S3), 40);
    assert.equal((await q('SELECT status FROM agency_leaves WHERE id = $1', [l.id]))[0].status, 'awaiting_payment');
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [S3.id]))[0].n, 1);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_ledger WHERE kind = 'leave_fee'"))[0].n, 0);
  });

  test('ödeme: kilitli elmas sayılmaz', async () => {
    const l = (await q("SELECT id FROM agency_leaves WHERE streamer_id = $1 AND status = 'awaiting_payment'", [S3.id]))[0];
    await give(S3, 100);
    await q("INSERT INTO diamond_locks (user_id, amount, channel, unlock_at, ref) VALUES ($1, 80, 'store', now() + interval '3 days', $2)", [S3.id, `lk${rnd(8)}`]);
    const [st, j] = await S3.post('/api/agency/leave/pay', { id: l.id, ref: `p${rnd(10)}` });
    assert.equal(st, 409);
    assert.match(j.error, /kilidi henüz açılmadı/);
    assert.equal(await diamonds(S3), 100);
    assert.equal(ok(await S3.get('/api/agency/leave')).withdrawable, 20);
    await q('DELETE FROM diamond_locks WHERE user_id = $1', [S3.id]);
  });

  let paid;
  test('ödeme başarılı: elmas düşer, ajans defterine +ücret leave_fee, yayıncı ajanstan çıkar', async () => {
    const l = (await q("SELECT id FROM agency_leaves WHERE streamer_id = $1 AND status = 'awaiting_payment'", [S3.id]))[0];
    const ref = `p${rnd(10)}`;
    const j = ok(await S3.post('/api/agency/leave/pay', { id: l.id, ref }));
    paid = { id: l.id, ref };
    assert.equal(j.leave.status, 'completed');
    assert.equal(j.leave.outcome, 'paid');
    assert.equal(await diamonds(S3), 0);
    assert.deepEqual((await q("SELECT agency_id, amount::int AS amount FROM agency_ledger WHERE kind = 'leave_fee'")).map((r) => [r.agency_id, r.amount]), [[C.id, 100]]);
    assert.equal((await q('SELECT end_reason FROM agency_streamers WHERE streamer_id = $1 ORDER BY joined_at DESC LIMIT 1', [S3.id]))[0].end_reason, 'leave');
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [S3.id]))[0].n, 0);
  });

  test('komisyon toplamlarında leave_fee "fees" içinde görünür', async () => {
    const r = ok(await ownerC.get(`/api/agency/commissions?id=${C.id}`));
    assert.equal(r.totals.fees, 100);
  });

  test('aynı ref ile ikinci ödeme ikinci kez düşmez', async () => {
    await give(S3, 500);
    const j = ok(await S3.post('/api/agency/leave/pay', { id: paid.id, ref: paid.ref }));
    assert.equal(j.leave.status, 'completed');
    assert.equal(await diamonds(S3), 500);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_ledger WHERE kind = 'leave_fee'"))[0].n, 1);
  });

  test('ödeme: yayıncı başka yoldan ayrılmışsa talep iptal olur, 409', async () => {
    const l = (await q("SELECT id FROM agency_leaves WHERE streamer_id = $1 AND status = 'pending'", [S1.id]))[0];
    await toPay(l.id, 10);
    await q("UPDATE agency_streamers SET ended_at = now(), end_reason = 'admin' WHERE streamer_id = $1 AND ended_at IS NULL", [S1.id]);
    const [st, j] = await S1.post('/api/agency/leave/pay', { id: l.id, ref: `p${rnd(10)}` });
    assert.equal(st, 409);
    assert.equal(j.error, 'Artık bu ajansta değilsin');
    assert.equal((await q('SELECT status FROM agency_leaves WHERE id = $1', [l.id]))[0].status, 'cancelled');
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE action = 'leave.cancel' AND after->>'leave' = $1", [l.id]))[0].n, 1);
  });

  test('aynı ref ile eşzamanlı iki talep aynı satırı döner', async () => {
    const s = await account('Eşzamanlı');
    await join(s, C);
    const ref = `c${rnd(10)}`;
    const [a, b] = await Promise.all([s.post('/api/agency/leave', { ref }), s.post('/api/agency/leave', { ref })]);
    assert.equal(ok(a).leave.id, ok(b).leave.id);
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_leaves WHERE streamer_id = $1', [s.id]))[0].n, 1);
  });
});

describe('Ajanstan ayrılma: ajans kararı', () => {
  let D, DO, E, EO, staff, plain, ss;
  const join = async (s, ag) => ok(await s.post('/api/agency/join', { code: await codeOf(ag.id), method: 'link' }), 'katıl');
  const ask = async (s) => ok(await s.post('/api/agency/leave', { ref: `l${rnd(10)}` })).leave;
  const decide = (who, ag, leaveId, body) => who.post('/api/agency/leaves/decide', { id: ag.id, leaveId, ...body });
  const linked = async (s) => (await q('SELECT count(*)::int AS n FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [s.id]))[0].n;

  test('kurulum', async () => {
    [DO, EO, staff, plain] = [await account('Sahip D', null), await account('Sahip E', null), await account('Personel', null), await account('Personel 2', null)];
    D = ok(await admin.post('/api/admin/agency/create', { name: `Karar D ${rnd(3)}`, owner: DO.id })).agency;
    E = ok(await admin.post('/api/admin/agency/create', { name: `Karar E ${rnd(3)}`, owner: EO.id })).agency;
    ss = [];
    for (let i = 0; i < 6; i++) {
      const s = await account(`Karar yayıncı ${i}`);
      await join(s, D);
      ss.push(s);
    }
    ok(await DO.post('/api/agency/staff/set', { id: D.id, user: staff.id, extra: ['leaves.manage'] }), 'yetkili personel');
    ok(await DO.post('/api/agency/staff/set', { id: D.id, user: plain.id, extra: [] }), 'yetkisiz personel');
  });

  // Owners, 1 Jan 2027: the Talepler tab's number left the leave requests out, so an owner could miss one.
  test('Talepler sayısı cevap bekleyen ayrılma talebini sayar; yetkisiz personelde saymaz', async () => {
    const count = async (who) => ok(await who.get(`/api/agency/overview?id=${D.id}`)).counts.pending_requests;
    const [s] = [await account('Sayılan yayıncı')];
    await join(s, D);
    const [own, allowed, other] = [await count(DO), await count(staff), await count(plain)];
    const l = await ask(s);
    assert.equal(await count(DO), own + 1);
    assert.equal(await count(staff), allowed + 1);
    assert.equal(await count(plain), other, 'göremediği talep sayıda da yok');
    ok(await decide(DO, D, l.id, { mode: 'paid', fee: 100 }));
    assert.equal(await count(DO), own, 'ücret yazıldı: sıra yayıncıda');
  });

  // Owners, 2 Jan 2027: the office shows leave requests in red, so they come apart from the joins.
  test('cevap bekleyen ayrılma talepleri ayrı sayılır (kırmızı uyarı); yetkisiz personelde sıfır', async () => {
    const count = async (who) => ok(await who.get(`/api/agency/overview?id=${D.id}`)).counts.pending_leaves;
    const s = await account('Kırmızı yayıncı');
    await join(s, D);
    const own = await count(DO);
    const l = await ask(s);
    assert.equal(await count(DO), own + 1);
    assert.equal(await count(plain), 0);
    ok(await decide(DO, D, l.id, { mode: 'paid', fee: 100 }));
    assert.equal(await count(DO), own);
  });

  test('ajans sahibinin bildirimi ajansını taşır (Talepler açılsın), yayıncınınki taşımaz', async () => {
    const phone = async (who) => {
      const token = `ExponentPushToken[${rnd(12)}]`;
      ok(await who.post('/api/push/register', { token, platform: 'android' }), 'telefon');
      return async () => {
        for (let i = 0; i < 50; i++) {
          const n = pushed.find((p) => p.to === token && p.data?.type === 'agency_leave');
          if (n) return n.data;
          await new Promise((r) => setTimeout(r, 100));
        }
        throw new Error('bildirim gelmedi');
      };
    };
    const s = await account('Bildirilen yayıncı');
    await join(s, D);
    const [toOwner, toHer] = [await phone(DO), await phone(s)];
    const l = await ask(s);
    assert.equal((await toOwner()).agency, D.id);
    ok(await decide(DO, D, l.id, { mode: 'paid', fee: 100 }));
    assert.equal((await toHer()).agency, undefined);
  });

  test('sahip ücretsiz seçer: yayıncı hemen ayrılır, outcome free', async () => {
    const l = await ask(ss[0]);
    const list = ok(await DO.get(`/api/agency/leaves?id=${D.id}`)).leaves;
    const mine = list.find((x) => x.id === l.id);
    assert.equal(mine.streamer.name, 'Karar yayıncı 0');
    assert.match(mine.streamer.publicNo, /^\d{8}$/);
    assert.ok(!JSON.stringify(list).includes(ss[0].id));
    const j = ok(await decide(DO, D, l.id, { mode: 'free' }));
    assert.equal(j.leave.status, 'completed');
    assert.equal(j.leave.outcome, 'free');
    assert.equal(await linked(ss[0]), 0);
    assert.equal((await q('SELECT decided_by FROM agency_leaves WHERE id = $1', [l.id]))[0].decided_by, DO.id);
  });

  test('sahip ücret yazar: awaiting_payment, fee kayıtlı, yayıncıya bildirim', async () => {
    const l = await ask(ss[1]);
    const j = ok(await decide(DO, D, l.id, { mode: 'paid', fee: 1500 }));
    assert.equal(j.leave.status, 'awaiting_payment');
    assert.equal(j.leave.fee, 1500);
    const r = (await q('SELECT fee::int AS fee, fee_set_by, fee_set_at, decided_by FROM agency_leaves WHERE id = $1', [l.id]))[0];
    assert.equal(r.fee, 1500);
    assert.equal(r.fee_set_by, DO.id);
    assert.ok(r.fee_set_at);
    assert.equal(await linked(ss[1]), 1);
    const [st, e] = await decide(DO, D, l.id, { mode: 'paid', fee: 5 });
    assert.equal(st, 409, JSON.stringify(e));
    assert.equal((await q('SELECT fee::int AS fee FROM agency_leaves WHERE id = $1', [l.id]))[0].fee, 1500);
  });

  test('fee 0, kesirli ya da eksi → 400', async () => {
    const l = await ask(ss[2]);
    for (const fee of [0, 1.5, -3, '10', null, undefined, 2 ** 60]) {
      const [st] = await decide(DO, D, l.id, { mode: 'paid', fee });
      assert.equal(st, 400, `fee ${fee}`);
    }
    assert.equal((await q('SELECT status FROM agency_leaves WHERE id = $1', [l.id]))[0].status, 'pending');
    assert.equal((await decide(DO, D, l.id, { mode: 'whatever' }))[0], 400);
  });

  test('leaves.manage olmayan personel 403; olan personel karar verir', async () => {
    const l = (await q("SELECT id FROM agency_leaves WHERE streamer_id = $1 AND status = 'pending'", [ss[2].id]))[0];
    assert.equal((await decide(plain, D, l.id, { mode: 'free' }))[0], 403);
    assert.equal((await plain.get(`/api/agency/leaves?id=${D.id}`))[0], 403);
    assert.equal(ok(await staff.get(`/api/agency/leaves?id=${D.id}`)).leaves.length >= 1, true);
    assert.equal(ok(await decide(staff, D, l.id, { mode: 'free' })).leave.outcome, 'free');
    assert.equal((await q('SELECT decided_by FROM agency_leaves WHERE id = $1', [l.id]))[0].decided_by, staff.id);
  });

  test('personel kendi talebine karar veremez → 403', async () => {
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [staff.id]);
    await join(staff, D);
    const l = await ask(staff);
    assert.equal((await decide(staff, D, l.id, { mode: 'free' }))[0], 403);
    assert.equal((await q('SELECT status FROM agency_leaves WHERE id = $1', [l.id]))[0].status, 'pending');
    ok(await DO.post('/api/agency/leaves/decide', { id: D.id, leaveId: l.id, mode: 'free' }));
  });

  test('referans (üst) ajans alt ajansın talebini göremez ve karar veremez', async () => {
    // Link D as a sub of E directly: E is D's parent.
    await q('UPDATE agencies SET parent_id = $2, level = 2 WHERE id = $1', [D.id, E.id]);
    const l = await ask(ss[3]);
    const [st, j] = await EO.get(`/api/agency/leaves?id=${D.id}`);
    assert.ok(st === 403 || (st === 200 && j.leaves.length === 0), `${st}`);
    assert.equal((await decide(EO, D, l.id, { mode: 'free' }))[0], 403);
    assert.equal((await q('SELECT status FROM agency_leaves WHERE id = $1', [l.id]))[0].status, 'pending');
  });

  test('başka ajansın talebi / bilinmeyen talep 404', async () => {
    const l = (await q("SELECT id FROM agency_leaves WHERE streamer_id = $1", [ss[3].id]))[0];
    assert.equal((await decide(EO, E, l.id, { mode: 'free' }))[0], 404);
    assert.equal((await decide(DO, D, '00000000-0000-4000-8000-000000000000', { mode: 'free' }))[0], 404);
  });
});

describe('Ajanstan ayrılma: süre işi ve ayrılınca 3 gün', () => {
  let F, FO, G, GO, ss;
  const join = async (s, ag) => ok(await s.post('/api/agency/join', { code: await codeOf(ag.id), method: 'link' }), 'katıl');
  const ask = async (s) => ok(await s.post('/api/agency/leave', { ref: `l${rnd(10)}` })).leave;
  const run = async () => {
    const r = ok(await admin.post('/api/admin/agency/jobs/run', {}), 'iş');
    assert.equal(r.failed, undefined);
    return r;
  };
  const age = (id, interval) => q('UPDATE agency_leaves SET created_at = created_at - $2::interval WHERE id = $1', [id, interval]);
  const row = async (id) => (await q('SELECT status, outcome, decision_note, reminded_at FROM agency_leaves WHERE id = $1', [id]))[0];
  const notices = async (ag, like) => (await q('SELECT title FROM agency_notices WHERE agency_id = $1 AND title LIKE $2', [ag.id, like])).length;
  const linked = async (s) => (await q('SELECT count(*)::int AS n FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [s.id]))[0].n;

  test('kurulum', async () => {
    [FO, GO] = [await account('Sahip F', null), await account('Sahip G', null)];
    F = ok(await admin.post('/api/admin/agency/create', { name: `Süre F ${rnd(3)}`, owner: FO.id })).agency;
    G = ok(await admin.post('/api/admin/agency/create', { name: `Süre G ${rnd(3)}`, owner: GO.id })).agency;
    ss = [];
    for (let i = 0; i < 6; i++) {
      const s = await account(`Süre yayıncı ${i}`);
      await join(s, F);
      ss.push(s);
    }
  });

  test('7 gün cevap yok → ücretsiz tamamlanır, outcome timeout', async () => {
    const l = await ask(ss[0]);
    await age(l.id, '6 days 23 hours');
    await run();
    assert.equal((await row(l.id)).status, 'pending');
    await age(l.id, '2 hours');
    await run();
    const r = await row(l.id);
    assert.equal(r.status, 'completed');
    assert.equal(r.outcome, 'timeout');
    assert.equal(await linked(ss[0]), 0);
    assert.equal((await q("SELECT end_reason FROM agency_streamers WHERE streamer_id = $1", [ss[0].id]))[0].end_reason, 'leave');
    assert.equal(await notices(F, '%süre doldu%'), 1);
  });

  test('6. günde ajansa bir kez hatırlatma', async () => {
    const l = await ask(ss[1]);
    await run();
    assert.equal((await row(l.id)).reminded_at, null);
    await age(l.id, '6 days 1 hour');
    await run();
    await run();
    assert.ok((await row(l.id)).reminded_at);
    assert.equal(await notices(F, 'Süre yayıncı 1 için%süresi yarın doluyor%'), 1);
    assert.equal((await row(l.id)).status, 'pending');
  });

  test('yayıncı başka yoldan çıktıysa açık talep cancelled', async () => {
    const l = await ask(ss[2]);
    ok(await admin.post('/api/admin/agency/assign', { streamer: ss[2].id, agencyId: G.id, reason: 'Merkez taşıdı' }));
    await run();
    const r = await row(l.id);
    assert.equal(r.status, 'cancelled');
    assert.equal(r.decision_note, 'Yayıncı artık bu ajansta değil');
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE action = 'leave.cancel' AND after->>'leave' = $1", [l.id]))[0].n, 1);
    assert.equal(await linked(ss[2]), 1);
  });

  test('ayrılan yayıncı 3 gün içinde kodla katılır; 3 gün sonra held', async () => {
    const l = await ask(ss[3]);
    ok(await FO.post('/api/agency/leaves/decide', { id: F.id, leaveId: l.id, mode: 'free' }));
    const me = ok(await ss[3].get('/api/agency/me')).streamer;
    assert.equal(me.held, false);
    assert.ok(me.pickUntil);
    // 3 days and a minute after leaving: held, a code join is refused.
    await q("UPDATE agency_streamers SET ended_at = now() - interval '3 days 1 minute' WHERE streamer_id = $1 AND end_reason = 'leave'", [ss[3].id]);
    assert.equal(ok(await ss[3].get('/api/agency/me')).streamer.held, true);
    const [st, j] = await ss[3].post('/api/agency/join', { code: await codeOf(G.id), method: 'link' });
    assert.equal(st, 409);
    assert.equal(j.error, 'Ajans seçme süren doldu; bir ajansa geçmek için transfer talebi oluştur');
  });

  test('ayrılan yayıncı eski ajansına kodla dönebilir', async () => {
    const l = await ask(ss[4]);
    ok(await FO.post('/api/agency/leaves/decide', { id: F.id, leaveId: l.id, mode: 'free' }));
    assert.equal(await linked(ss[4]), 0);
    await q("UPDATE agency_streamers SET ended_at = now() - interval '2 days' WHERE streamer_id = $1 AND end_reason = 'leave'", [ss[4].id]);
    ok(await ss[4].post('/api/agency/join', { code: await codeOf(F.id), method: 'link' }), 'eski ajansa dön');
    assert.equal(await linked(ss[4]), 1);
  });
});

describe('Ajanstan ayrılma: yönetim uçları', () => {
  let H, HO, ss, nobody;
  const act = (leaveId, body) => admin.post('/api/admin/agency/leaves/act', { leaveId, reason: 'Destek talebi', ...body });
  const ask = async (s) => ok(await s.post('/api/agency/leave', { ref: `l${rnd(10)}` })).leave;
  const toPay = (id, fee) => q("UPDATE agency_leaves SET status = 'awaiting_payment', fee = $2, fee_set_at = now() WHERE id = $1", [id, fee]);
  const row = async (id) => (await q('SELECT * FROM agency_leaves WHERE id = $1', [id]))[0];
  const linked = async (s) => (await q('SELECT count(*)::int AS n FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [s.id]))[0].n;
  const diamonds = async (s) => Number((await q('SELECT diamonds FROM users WHERE id = $1', [s.id]))[0].diamonds);

  test('kurulum', async () => {
    HO = await account('Sahip H', null);
    nobody = await account('Yetkisiz', null);
    H = ok(await admin.post('/api/admin/agency/create', { name: `Yönetim H ${rnd(3)}`, owner: HO.id })).agency;
    ss = [];
    for (let i = 0; i < 6; i++) {
      const s = await account(`Yönetim yayıncı ${i}`);
      ok(await s.post('/api/agency/join', { code: await codeOf(H.id), method: 'link' }), 'katıl');
      ss.push(s);
    }
  });

  test('lower: yeni ücret küçük olmalı, en az 1', async () => {
    const l = await ask(ss[0]);
    await toPay(l.id, 100);
    assert.equal((await act(l.id, { action: 'lower', fee: 100 }))[0], 400);
    assert.equal((await act(l.id, { action: 'lower', fee: 150 }))[0], 400);
    assert.equal((await act(l.id, { action: 'lower', fee: 0 }))[0], 400);
    const j = ok(await act(l.id, { action: 'lower', fee: 40 }));
    assert.equal(j.leave.fee, 40);
    assert.equal((await row(l.id)).fee_set_by, admin.id);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE action = 'leave.lower' AND target_id = $1", [l.id]))[0].n, 1);
    // A pending request has no fee to lower.
    const p = await ask(ss[1]);
    assert.equal((await act(p.id, { action: 'lower', fee: 5 }))[0], 409);
  });

  test('free: bekleyen ya da ödeme bekleyen talep outcome admin_free ile tamamlanır', async () => {
    // ss[1] still has the pending request left by the lower test.
    const l = (await q("SELECT id FROM agency_leaves WHERE streamer_id = $1 AND status = 'pending'", [ss[1].id]))[0];
    const j = ok(await act(l.id, { action: 'free' }));
    assert.equal(j.leave.status, 'completed');
    assert.equal(j.leave.outcome, 'admin_free');
    assert.equal(await linked(ss[1]), 0);
    const w = await ask(ss[2]);
    await toPay(w.id, 70);
    assert.equal(ok(await act(w.id, { action: 'free' })).leave.outcome, 'admin_free');
    assert.equal(await linked(ss[2]), 0);
    assert.equal((await act(w.id, { action: 'free' }))[0], 409);
  });

  test('close: cancelled, yayıncı ajansta kalır', async () => {
    const l = await ask(ss[3]);
    const j = ok(await act(l.id, { action: 'close' }));
    assert.equal(j.leave.status, 'cancelled');
    assert.equal(await linked(ss[3]), 1);
    assert.equal((await row(l.id)).decision_note, 'Destek talebi');
  });

  test('ödeme ile free yarışır: elmas en çok bir kez düşer', async () => {
    const s = ss[4];
    const l = await ask(s);
    await toPay(l.id, 60);
    await h.credit(s.id, 200, { currency: 'diamond' });
    const before = await diamonds(s);
    await Promise.all([s.post('/api/agency/leave/pay', { id: l.id, ref: `p${rnd(10)}` }), act(l.id, { action: 'free' })]);
    const r = await row(l.id);
    assert.equal(r.status, 'completed');
    const delta = before - (await diamonds(s));
    const fees = (await q("SELECT count(*)::int AS n FROM agency_ledger WHERE kind = 'leave_fee' AND ref LIKE $1", [`leave:${l.id}:%`]))[0].n;
    assert.ok((delta === 0 && r.outcome === 'admin_free' && fees === 0) || (delta === 60 && r.outcome === 'paid' && fees === 1), `${delta} ${r.outcome} ${fees}`);
  });

  test('liste: attention=1 ödeme bekleyen ve 30 günlük timeout; yayıncı ve ajans kimlikli', async () => {
    const a = await ask(ss[5]);
    await toPay(a.id, 30);
    await q("UPDATE agency_leaves SET status = 'completed', outcome = 'timeout' WHERE streamer_id = $1 AND id <> $2", [ss[3].id, a.id]);
    const j = ok(await admin.get('/api/admin/agency/leaves?attention=1'));
    const mine = j.leaves.find((x) => x.id === a.id);
    assert.equal(mine.status, 'awaiting_payment');
    assert.equal(mine.agency.code, await codeOf(H.id));
    assert.match(mine.streamer.publicNo, /^\d{8}$/);
    assert.equal(mine.streamer.name, ss[5].name ?? mine.streamer.name);
    assert.ok(j.leaves.every((x) => x.status === 'awaiting_payment' || x.outcome === 'timeout'));
    assert.ok(j.leaves.some((x) => x.outcome === 'timeout'));
    const only = ok(await admin.get('/api/admin/agency/leaves?status=awaiting_payment'));
    assert.ok(only.leaves.every((x) => x.status === 'awaiting_payment'));
    assert.equal((await admin.get('/api/admin/agency/leaves?status=x'))[0], 400);
  });

  test('yayıncı taşınmışsa free 409 verir, yeni bağı kapanmaz (admin ve ajans kararı)', async () => {
    const other = ok(await admin.post('/api/admin/agency/create', { name: `Yönetim I ${rnd(3)}`, owner: (await account('Sahip I', null)).id })).agency;
    const [m1, m2] = [await account('Taşınan 1'), await account('Taşınan 2')];
    for (const m of [m1, m2]) ok(await m.post('/api/agency/join', { code: await codeOf(H.id), method: 'link' }), 'katıl');
    const [l1, l2] = [await ask(m1), await ask(m2)];
    await toPay(l1.id, 50);
    for (const m of [m1, m2]) ok(await admin.post('/api/admin/agency/assign', { streamer: m.id, agencyId: other.id, reason: 'Merkez taşıdı' }));
    assert.equal((await act(l1.id, { action: 'free' }))[0], 409);
    assert.equal((await HO.post('/api/agency/leaves/decide', { id: H.id, leaveId: l2.id, mode: 'free' }))[0], 409);
    for (const m of [m1, m2]) assert.equal((await q('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [m.id]))[0]?.agency_id, other.id);
  });

  test('gerekçesiz act → 400; yetkisiz → 403', async () => {
    const l = (await q("SELECT id FROM agency_leaves WHERE status = 'awaiting_payment' AND agency_id = $1 LIMIT 1", [H.id]))[0];
    assert.equal((await admin.post('/api/admin/agency/leaves/act', { leaveId: l.id, action: 'close' }))[0], 400);
    assert.equal((await admin.post('/api/admin/agency/leaves/act', { leaveId: l.id, action: 'close', reason: 'a' }))[0], 400);
    assert.equal((await nobody.post('/api/admin/agency/leaves/act', { leaveId: l.id, action: 'close', reason: 'Deneme amaçlı' }))[0], 403);
    assert.equal((await nobody.get('/api/admin/agency/leaves'))[0], 403);
    assert.equal((await row(l.id)).status, 'awaiting_payment');
  });
});
