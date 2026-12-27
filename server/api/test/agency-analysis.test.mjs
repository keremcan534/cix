// Ajans ve Yayıncı performans analizi (agency-analysis.mjs) against a real Postgres: the periods, and that each figure is
// the one the other pages show: Ajans seviyeleri's base, Ajans merkezi › Rapor's commission (level top-ups in), the
// streamer's own income; a streamer who changed agency counts for each in its days; stays in rooms merged and split at
// midnight; test accounts out; nothing but public IDs in the answers.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { MAX_DAYS, analysisPeriod, daysIn, weeksOf } from '../agency-analysis-rules.mjs';
import { PANEL_ROUTES } from '../panel.mjs';
import { rnd, startApi } from './harness.mjs';

const ISO = (d) => d.toISOString();

describe('Dönemler', () => {
  const now = new Date('2026-12-23T12:00:00+03:00'); // a Wednesday
  test('hafta Pazartesi 00:00 (Türkiye) ile başlar; süren hafta öncekinin aynı süresiyle karşılaştırılır', () => {
    const p = analysisPeriod({ period: 'week' }, now);
    assert.deepEqual([p.start, p.end, p.prev.start, p.prev.end, p.running], ['2026-12-21', '2026-12-27', '2026-12-14', '2026-12-20', true]);
    assert.equal(ISO(p.from), '2026-12-20T21:00:00.000Z');
    assert.equal(ISO(p.until), ISO(now));
    assert.equal(ISO(p.prev.until), ISO(new Date('2026-12-16T12:00:00+03:00')));
    const q = analysisPeriod({ period: 'week', day: '2026-12-20' }, now);
    assert.deepEqual([q.start, q.end, q.running], ['2026-12-14', '2026-12-20', false], 'pazar günü biten haftadadır');
    assert.equal(ISO(q.prev.until), ISO(q.from), 'biten hafta öncekinin tamamıyla');
  });
  test('ay önceki takvim ayıyla; kısa ayda süre ayı aşmaz', () => {
    const p = analysisPeriod({ period: 'month', day: '2026-12-05' }, new Date('2027-01-10T00:00:00Z'));
    assert.deepEqual([p.start, p.end, p.prev.start, p.prev.end], ['2026-12-01', '2026-12-31', '2026-11-01', '2026-11-30']);
    const m = analysisPeriod({ period: 'month' }, new Date('2027-03-31T12:00:00+03:00'));
    assert.equal(ISO(m.prev.until), ISO(m.prev.to), 'şubat bitince durur');
  });
  test('serbest aralık: iki uç da içinde, önceki aynı uzunlukta; sınırlar', () => {
    const p = analysisPeriod({ period: 'range', from: '2026-12-12', to: '2026-12-14' }, now);
    assert.deepEqual([p.start, p.end, p.prev.start, p.prev.end], ['2026-12-12', '2026-12-14', '2026-12-09', '2026-12-11']);
    assert.equal(ISO(p.to), '2026-12-14T21:00:00.000Z');
    const no = (x, re) => assert.throws(() => analysisPeriod(x, now), (e) => e.code === 400 && re.test(e.message));
    no({ period: 'range', from: '2026-12-14', to: '2026-12-12' }, /önce olamaz/);
    no({ period: 'range', from: '2025-01-01', to: '2026-12-12' }, new RegExp(`En çok ${MAX_DAYS}`));
    no({ period: 'range', from: '2026-12-12' }, /gününü seç/);
    no({ period: 'range', from: '2026-02-30', to: '2026-03-02' }, /gününü seç/);
    no({ period: 'week', day: '2027-02-01' }, /başlamadı/);
    no({ period: 'yil' }, /Dönem/);
    assert.equal(daysIn('2026-12-12', '2026-12-14'), 3);
    assert.deepEqual(weeksOf('2026-12-16', '2026-12-28'), ['2026-12-14', '2026-12-21', '2026-12-28']);
  });
});

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '1', AGENCY_LEVELS_TEST_CLOCK: '1' }, { moneyCheck: { skip: ['gifts'], why: 'the gifts here are only rows to count senders by' } });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ref = () => `t${rnd(8)}`;
async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  const [{ no }] = await q('SELECT public_no::text AS no FROM users WHERE id = $1', [s.user.id]);
  return { id: s.user.id, no, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Performans uçları', () => {
  // The week that closed last, by its Monday; `at(day, 'HH:MM')` an instant in it.
  const DAY = 86_400_000;
  const trToday = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
  const shift = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * DAY).toISOString().slice(0, 10);
  const monday = shift(trToday, -((new Date(`${trToday}T00:00:00Z`).getUTCDay() + 6) % 7) - 7);
  const at = (day, clock = '12:00') => new Date(`${shift(monday, day)}T${clock}:00+03:00`);
  let admin, ownerA, ownerB, s1, s2, mover, A, B;
  const codes = {};
  const income = async (who, diamonds, when, type = 'gift') => {
    const r = ok(await admin.post('/api/admin/agency/income', { streamer: who.id, type, diamonds, ref: ref(), occurredAt: ISO(when) }), 'gelir');
    return r;
  };
  const stay = (who, from, to, room = 'oda-1') => q('INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds) VALUES ($1, $2, $3, $4, extract(epoch FROM $4::timestamptz - $3::timestamptz)::int)', [who.id, room, from, to]);
  const report = async (more = '') => ok(await admin.get(`/api/admin/agency/analysis?period=week&day=${monday}${more}`), 'rapor');

  test('hazırlık', async () => {
    admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    [ownerA, ownerB] = [await account('Sahip A', null), await account('Sahip B', null)];
    [s1, s2, mover] = [await account('=Formül Yayıncı'), await account('Yayıncı İki'), await account('Taşınan')];
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul', levels: [{ key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false }, { key: 'ust', name: 'Üst', rate: 0.5, from: 10_000, shown: true }] },
        reason: 'Test',
      }),
    );
    A = ok(await admin.post('/api/admin/agency/create', { name: `Birinci ${rnd(3)}`, owner: ownerA.id })).agency;
    B = ok(await admin.post('/api/admin/agency/create', { name: `İkinci ${rnd(3)}`, owner: ownerB.id })).agency;
    await q("UPDATE agencies SET approved_at = now() - interval '60 days', created_at = now() - interval '60 days'");
    for (const x of [A, B]) codes[x.id] = (await q('SELECT code FROM agencies WHERE id = $1', [x.id]))[0].code;
    const link = (who, ag, from, to = null) => q("INSERT INTO agency_streamers (streamer_id, agency_id, method, joined_at, ended_at) VALUES ($1, $2, 'admin', $3, $4)", [who.id, ag.id, from, to]);
    await link(s1, A, at(-20));
    await link(s2, A, at(2, '00:00'));
    // In A until Wednesday noon, in B from then on.
    await link(mover, A, at(-20), at(2));
    await link(mover, B, at(2));
    await q("INSERT INTO agency_settings (key, value, reason, created_at) SELECT key, value, reason, now() - interval '90 days' FROM agency_settings WHERE key = 'weekly_levels'");
  });

  test('gelirler ajansın o günkü üyesine yazılır; toplam Ajans seviyeleri ve Rapor ile aynı', async () => {
    await income(s1, 8000, at(0));
    await income(s1, 500, at(0, '23:59'), 'message');
    await income(s1, -1000, at(1), 'refund');
    await income(s2, 4000, at(3), 'call');
    await income(mover, 700, at(1));
    await income(mover, 900, at(4));
    // Right outside the week: the second before it and the first instant after it.
    await income(s1, 11, new Date(+at(0, '00:00') - 1000));
    await income(s1, 13, at(7, '00:00'));
    const r = await report(`&agencies=${codes[A.id]},${codes[B.id]}&streamers=1`);
    const [a, b] = [codes[A.id], codes[B.id]].map((c) => r.agencies.find((x) => x.code === c));
    assert.equal(a.now.diamonds, 12_200, '8.000 + 500 − 1.000 + 4.000 + 700');
    assert.deepEqual([a.now.kinds.gift, a.now.kinds.message, a.now.kinds.call, a.now.kinds.refund], [8700, 500, 4000, -1000]);
    assert.equal(b.now.diamonds, 900, 'taşındıktan sonrası yeni ajansın');
    assert.deepEqual([a.now.streamers, a.now.earning, a.now.joined, a.now.left], [2, 3, 1, 1]);
    assert.deepEqual([b.now.streamers, b.now.joined, b.now.left], [1, 1, 0]);
    assert.equal(a.now.average, Math.round(12_200 / 3));
    assert.equal(a.prev.diamonds, 11);
    assert.equal(a.days.reduce((t, d) => t + d.diamonds, 0), a.now.diamonds, 'günler toplamı verir');
    assert.equal(a.days.find((d) => d.day === monday).diamonds, 8500, '23:59 aynı gün');
    assert.equal(a.people.reduce((t, x) => t + x.diamonds, 0), a.now.diamonds, 'yayıncılar toplamı verir');

    // The same week from Ajans merkezi › Rapor, before the week's level is settled and after it.
    const same = async (msg) => {
      const w = ok(await admin.get(`/api/admin/agency/report?from=${ISO(at(0, '00:00'))}&to=${ISO(at(7, '00:00'))}`));
      const now = await report();
      for (const row of w.byAgency) {
        const mine = now.agencies.find((x) => x.name === row.name).now;
        assert.deepEqual([mine.diamonds, mine.commission], [row.base, row.commission], `${msg}: ${row.name}`);
      }
      return now;
    };
    const open = await same('hafta kapanmadan');
    assert.equal(open.agencies.find((x) => x.code === codes[A.id]).now.pending, 12_200, 'seviye farkı henüz belli değil');
    ok(await admin.post('/api/admin/agency/levels/run', { at: ISO(new Date()) }));
    const closed = await same('hafta kapanınca');
    const row = closed.agencies.find((x) => x.code === codes[A.id]);
    const [w] = await q('SELECT base, active, level_name FROM agency_level_weeks WHERE agency_id = $1 AND week_start = $2', [A.id, monday]);
    assert.deepEqual([row.now.diamonds, row.levels[0].name, row.levels[0].settled], [Number(w.base), 'Üst', true], 'Ajans seviyeleri ile aynı');
    assert.equal(row.now.commission, 6100, '%50: seviye farkı gelirin gününe');
    assert.equal(row.now.pending, 0);
  });

  test('ters kaydı yapılan komisyon iki sayfada da sayılmaz', async () => {
    const [k] = await q('SELECT id FROM agency_commissions WHERE streamer_id = $1 AND base_diamonds = 900', [mover.id]);
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: Number(k.id), reason: 'Test', ref: ref() }), 'ters kayıt');
    const b = (await report()).agencies.find((x) => x.code === codes[B.id]);
    assert.deepEqual([b.now.diamonds, b.now.commission], [0, 0]);
  });

  test('odada kalma: iki telefon bir sayılır, gece yarısında bölünür, ajanstan sonrası sayılmaz, arama oda değildir', async () => {
    await stay(s1, at(0, '22:00'), at(1, '01:00'));
    await stay(s1, at(0, '23:00'), at(1, '00:30'), 'oda-2');
    await stay(s1, at(3, '10:00'), at(3, '11:00'), 'call-1');
    // From before the move to after it: an hour in each agency.
    await stay(mover, at(2, '11:00'), at(2, '13:00'));
    const r = await report('&streamers=1');
    const a = r.agencies.find((x) => x.code === codes[A.id]);
    const b = r.agencies.find((x) => x.code === codes[B.id]);
    const p = a.people.find((x) => x.no === s1.no);
    assert.deepEqual([p.seconds, p.days], [3 * 3600, 2]);
    assert.deepEqual(a.days.filter((d) => d.seconds).map((d) => [d.day, d.seconds]), [[monday, 7200], [shift(monday, 1), 3600], [shift(monday, 2), 3600]]);
    assert.equal(b.now.seconds, 3600);
    const me = ok(await admin.get(`/api/admin/agency/streamer-analysis?no=${mover.no}&period=week&day=${monday}`));
    assert.equal(me.now.seconds, 7200, 'yayıncının kendisinde hepsi');
    // Still in a room now: counted until now.
    await q("INSERT INTO room_presence (room, identity, joined_at) VALUES ('oda-9', $1, now() - interval '10 minutes')", [s2.id]);
    const live = ok(await admin.get(`/api/admin/agency/streamer-analysis?no=${s2.no}&period=range&from=${shift(trToday, -1)}&to=${trToday}`));
    assert.ok(Math.abs(live.now.seconds - 600) <= 5, String(live.now.seconds));
  });

  test('yayıncı raporu: kendi gelirleri, ajansları, hediye gönderenler, takipçiler, ceza, bonus', async () => {
    await q("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, place, ref, created_at) SELECT x, $1, 'gul', 1, 1, 1, 'chat', md5(random()::text), y FROM unnest(ARRAY[$2, $3, $2]::uuid[], ARRAY[$4, $5, $5]::timestamptz[]) AS t(x, y)", [s1.id, s2.id, mover.id, at(0), at(3)]);
    await q('INSERT INTO follows (follower, followee, created_at) VALUES ($2, $1, $4), ($3, $1, $5)', [s1.id, s2.id, mover.id, at(1), at(-3)]);
    const r = ok(await admin.get(`/api/admin/agency/streamer-analysis?no=${s1.no}&period=week&day=${monday}`));
    assert.deepEqual([r.now.diamonds, r.prev.diamonds, r.now.senders, r.now.followers, r.prev.followers], [7500, 11, 2, 1, 1]);
    assert.ok(r.before.start < r.before.end && r.before.end < r.start, 'önceki dönemin günleri, toplamlarının (prev) yanında');
    assert.equal(r.days.reduce((t, d) => t + d.diamonds, 0), 7500);
    assert.deepEqual(r.agencies.map((x) => [x.code, x.diamonds]), [[codes[A.id], 7500]]);
    assert.equal(r.person.no, s1.no);
    const m = ok(await admin.get(`/api/admin/agency/streamer-analysis?no=${mover.no}&period=week&day=${monday}`));
    assert.deepEqual(m.memberships.map((x) => x.code), [codes[B.id], codes[A.id]], 'dönemdeki iki ajansı');
    assert.equal(m.now.diamonds, 1600);
    const none = ok(await admin.get(`/api/admin/agency/streamer-analysis?no=${ownerB.no}&period=month`));
    assert.deepEqual([none.everMember, none.now.diamonds, none.days.length], [false, 0, 0], 'ajansı ve kaydı olmayan kişi');
  });

  test('test hesabı raporda yok; bilinmeyen ID ve ajans; yetkisiz; cevapta sunucu kimliği yok', async () => {
    const crew = await account('Deneme');
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method, joined_at) VALUES ($1, $2, 'admin', $3)", [crew.id, A.id, at(-1)]);
    await q("INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, 'member', 'deneme', $2)", [crew.id, admin.id]);
    const r = await report('&streamers=1');
    assert.equal(r.agencies.find((x) => x.code === codes[A.id]).people.some((x) => x.no === crew.no), false);
    const get = (p, who = admin) => who.get(`/api/admin/agency/${p}`);
    assert.equal((await get(`streamer-analysis?no=${crew.no}`))[0], 409);
    const [st, j] = await get('streamer-analysis?no=99999999');
    assert.deepEqual([st, j.error], [404, "Bu ID'de kullanıcı yok"]);
    assert.equal((await get('streamer-analysis'))[0], 400);
    const [s4, j4] = await get('analysis?agencies=YOKK');
    assert.equal(s4, 404);
    assert.match(j4.error, /YOKK/);
    assert.equal((await get('analysis?period=range&from=2020-01-01&to=2026-01-01'))[0], 400);
    for (const p of ['analysis', 'analysis/agencies', `streamer-analysis?no=${s1.no}`]) assert.equal((await get(p, s1))[0], 403, p);
    const all = JSON.stringify([r, ok(await get('analysis/agencies')), ok(await get(`streamer-analysis?no=${s1.no}`))]);
    assert.doesNotMatch(all, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i, 'sunucu kimliği');
    assert.deepEqual(ok(await get('analysis/agencies')).agencies.map((x) => x.ownerNo).sort(), [ownerA.no, ownerB.no].sort());
    for (const x of ['analysis', 'analysis/agencies', 'streamer-analysis']) assert.ok(PANEL_ROUTES.has(`GET /api/admin/agency/${x}`), x);
  });
});
