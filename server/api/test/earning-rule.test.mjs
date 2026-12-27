// Doğrulamasız yayıncının kazancı (earning-rule.mjs; owners, 24 Dec 2026): from the day set in Canlı ayarlar
// (woman_earn_from) an unverified streamer's gifts, paid messages, calls and album are not written: the sender pays,
// her balance, her agency's income and commission stay as they were, and one record tells what was not written. Before
// that day, and while it is empty, everything is written as always. Against a real Postgres, a stand-in for Didit and
// one for the finance panel.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { GENDER_CONSENT } from '../verify-rules.mjs';
import { rnd, startApi } from './harness.mjs';

// --- Stand-ins ---
const didit = { decisions: new Map(), gender: 'female' };
const events = [];
const json = (res, code, j) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(j));
const srv = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  const raw = Buffer.concat(chunks);
  if (req.url === '/api/ingest/events') {
    const got = JSON.parse(raw.toString('utf8')).events;
    events.push(...got);
    return json(res, 200, { results: got.map((e) => ({ key: e.idempotency_key, status: 'created' })) });
  }
  if (req.url === '/v3/age-estimation/') return json(res, 200, { age_estimation: { status: 'Approved', user_image: { entities: [{ age: 27, gender: didit.gender, confidence: 0.99 }] } } });
  if (req.url === '/selfie.jpg') return res.writeHead(200, { 'content-type': 'image/jpeg' }).end(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(300)]));
  if (req.method === 'POST' && req.url === '/v3/session/') {
    const id = crypto.randomUUID();
    return json(res, 201, { session_id: id, url: `https://verify.didit.me/session/${id}`, status: 'Not Started' });
  }
  const m = /^\/v3\/session\/([^/]+)\/decision\/$/.exec(req.url);
  if (m) return json(res, 200, didit.decisions.get(m[1]) ?? { session_id: m[1], status: 'In Progress' });
  json(res, req.method === 'DELETE' ? 200 : 404, {});
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
after(() => srv.close());
const at = `http://127.0.0.1:${srv.address().port}`;
const SECRET = 'whsec-earn-secret';

const h = startApi({
  AGENCY_JOBS: '0',
  HOLD_SWEEP_MS: '200',
  CALL_SWEEP_MS: '200',
  LIVE_POLL_MS: '100',
  WOMAN_NOTICE_SWEEP_MS: '200',
  DIDIT_API_URL: at,
  DIDIT_API_KEY: 'didit-test-key',
  DIDIT_WEBHOOK_SECRET: SECRET,
  DIDIT_FACE_WORKFLOW: '22222222-2222-4222-8222-222222222222',
  DIDIT_LIVENESS_WORKFLOW: '33333333-3333-4333-8333-333333333333',
  FINANCE_API_KEY: 'fc_test_key',
  FINANCE_INGEST_URL: `${at}/api/ingest/events`,
  FINANCE_SYNC_MS: '1000',
});
const { call } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${st} ${j.error}`);
  return j;
};
const until = async (fn, what = 'zaman aşımı', ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(what);
};
const get = (who, path) => ok(call('GET', path, null, who.session), path);
const post = (who, path, body = {}) => call('POST', path, body, who.session);

/** The rule's day as the panel would have saved it (it refuses today and the past, so a begun one is written here). */
let settingsAdmin;
async function earnFrom(day) {
  settingsAdmin ??= await h.account('Kural Yöneticisi', 'admin');
  await q('INSERT INTO live_settings (batch, key, value, reason, set_by) VALUES ($1, $2, $3, $4, $5)', [crypto.randomUUID(), 'woman_earn_from', JSON.stringify(day), 'Kazanç kuralı testi', settingsAdmin.user.id]);
  await until(async () => (await get(settingsAdmin, '/api/admin/verify/unverified')).day === day, 'ayar okunmadı');
}
const BEGUN = '2026-12-01';
const FUTURE = '2090-01-18';

const people = async (name, gender) => {
  const a = await h.account(name);
  await q("UPDATE users SET gender = $2, birth_date = '1995-04-02' WHERE id = $1", [a.user.id, gender]);
  return a;
};
let agencyOf;
/** A streamer of the agency below, unverified unless `verified`. */
async function streamer(name, { verified = false, gender = 'Kadın' } = {}) {
  const a = await people(name, gender);
  if (verified) await q('UPDATE users SET woman_verified_at = now() WHERE id = $1', [a.user.id]);
  await q("INSERT INTO agency_streamers (streamer_id, agency_id, method, joined_at) VALUES ($1, $2, 'admin', now() - interval '1 minute')", [a.user.id, agencyOf.id]);
  return a;
}
const payer = async (coins = 100_000) => {
  const m = await people('Ödeyen', 'Erkek');
  await h.credit(m.user.id, coins, { channel: 'google' });
  return m;
};
const money = async (who) => {
  const r = (await q('SELECT coins, diamonds FROM users WHERE id = $1', [who.user.id]))[0];
  return { coins: Number(r.coins), diamonds: Number(r.diamonds) };
};
const unpaid = async (who) => (await q('SELECT amount, ref, income_ref FROM unpaid_earnings WHERE user_id = $1 ORDER BY id', [who.user.id])).map((x) => ({ ...x, amount: Number(x.amount) }));
const income = async (who) => Number((await q('SELECT coalesce(sum(diamonds), 0) AS n FROM income_events WHERE streamer_id = $1', [who.user.id]))[0].n);
const commissions = async (who) => Number((await q('SELECT count(*) AS n FROM agency_commissions WHERE streamer_id = $1', [who.user.id]))[0].n);
const gift = (from, to, more = {}) => post(from, '/api/gifts/send', { to: to.user.id, giftId: 'g5', count: 1, ref: rnd(8), ...more });
const G5 = 500;

/** Runs `pay(from, to)` and checks what it left: written in full, or not at all (one record). */
async function check(what, to, from, amount, written, pay) {
  const [a, b, n, inc, com] = [await money(from), await money(to), (await unpaid(to)).length, await income(to), await commissions(to)];
  await pay(from, to);
  const [a2, b2, list] = [await money(from), await money(to), await unpaid(to)];
  assert.equal(a.coins - a2.coins, what === 'çanta' ? 0 : amount, `${what}: gönderenin jetonu her durumda gider`);
  assert.equal(b2.diamonds - b.diamonds, written ? amount : 0, `${what}: elmas`);
  assert.equal(list.length - n, written ? 0 : 1, `${what}: yazılmayan kayıt`);
  if (!written) assert.equal(list.at(-1).amount, amount, `${what}: yazılmayan tutar`);
  assert.equal((await income(to)) - inc, written ? amount : 0, `${what}: ajans geliri`);
  if (!written) assert.equal(await commissions(to), com, `${what}: komisyon doğmaz`);
}

/** Every way a streamer earns from someone, with what it pays. */
const WAYS = {
  'oda hediyesi': [
    G5,
    async (from, to) => {
      const room = (await ok(post(from, '/api/rooms', { title: `Oda ${rnd(2)}` }), 'oda')).room.id;
      await ok(gift(from, to, { room }), 'oda hediyesi');
    },
  ],
  'sohbet hediyesi': [G5, (from, to) => ok(gift(from, to, { place: 'chat' }), 'sohbet hediyesi')],
  'profil hediyesi': [G5, (from, to) => ok(gift(from, to, { place: 'profile' }), 'profil hediyesi')],
  'bağ hediyesi': [
    500,
    async (from, to) => {
      const id = (await ok(post(from, '/api/bonds/request', { to: to.user.id, kind: 'kanka', ref: rnd(8), price: 500 }), 'bağ isteği')) && (await q('SELECT id FROM bonds WHERE a = $1 AND b = $2 ORDER BY id DESC LIMIT 1', [from.user.id, to.user.id]))[0].id;
      await ok(post(to, '/api/bonds/respond', { id: Number(id), accept: true }), 'bağ kabul');
    },
  ],
  'test hediyesi': [300, (from, to) => ok(post(from, '/api/wallet/gift', { to: to.user.id, amount: 300, ref: rnd(8) }), 'test hediyesi')],
  'özel albüm': [
    1000,
    async (from, to) => {
      await q('INSERT INTO private_album_photos (user_id, url) VALUES ($1, $2)', [to.user.id, `https://cdn.example.com/${rnd(6)}.jpg`]);
      await ok(post(from, '/api/user/private-album/unlock', { user: to.user.id, price: 1000, ref: rnd(8) }), 'albüm');
    },
  ],
  'ücretli mesaj': [
    240,
    async (from, to) => {
      await ok(post(from, '/api/messages', { to: to.user.id, text: 'Merhaba, nasılsın bugün?', ref: rnd(8) }), 'mesaj');
      await ok(post(to, '/api/messages', { to: from.user.id, text: 'İyiyim teşekkürler, sen nasılsın?', ref: rnd(8) }), 'cevap');
    },
  ],
};

describe('Doğrulamasız yayıncının kazancı', () => {
  before(async () => {
    const boss = await h.account('Ajans Sahibi');
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [boss.user.id]);
    agencyOf = (await q("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ('KAZANC1', 'Kazanç Ajansı', 1, 'approved', $1) RETURNING id, code", [boss.user.id]))[0];
    agencyOf.boss = boss;
    await h.setLive({ dm_price: 240, call_voice_price: 600, lucky_gifts_on: 1, lucky_min_wealth: 0 });
  });

  for (const [what, [, pay]] of Object.entries(WAYS)) {
    test(`${what}: gün boşken ve gelmeden yazılır, başlayınca yazılmaz, doğrulanınca yeniden yazılır`, async () => {
      const amount = WAYS[what][0];
      assert.ok(amount > 0, 'tutar');
      for (const [day, written] of [[null, true], [FUTURE, true], [BEGUN, false]]) {
        await earnFrom(day);
        await check(what, await streamer('Yıldız'), await payer(), amount, written, pay);
      }
      await check(what, await streamer('Doğrulanmış Yıldız', { verified: true }), await payer(), amount, true, pay);
    });
  }

  test('canlı arama: her dakika için jeton gider, elmas yazılmaz', async () => {
    await earnFrom(null);
    const [to, from] = [await streamer('Arayan Yıldız'), await payer()];
    // Enough heart points to open calls, written before the day.
    await ok(gift(from, to, { count: 50, place: 'chat' }), 'kalp puanı');
    const had = await income(to);
    await earnFrom(BEGUN);
    const before = [await money(from), await money(to)];
    const c = (await ok(post(from, '/api/calls', { to: to.user.id, mode: 'voice', ref: rnd(8) }), 'arama')).call;
    await ok(post(to, '/api/calls/answer', { id: c.id }), 'aç');
    await q("UPDATE calls SET started_at = started_at - interval '70 seconds', caller_seen = now(), callee_seen = now() WHERE id = $1", [c.id]);
    await ok(post(from, '/api/calls/beat', { id: c.id }), 'beat');
    await ok(post(to, '/api/calls/end', { id: c.id }), 'kapat');
    const minutes = (await unpaid(to)).length;
    assert.ok(minutes >= 2, `en az iki dakika: ${minutes}`);
    assert.equal(before[0].coins - (await money(from)).coins, 600 * minutes);
    assert.equal((await money(to)).diamonds, before[1].diamonds);
    assert.equal(await income(to), had);
    const stats = (await get(to, '/api/me/call-stats')).week;
    assert.deepEqual([stats.minutes, stats.diamonds], [minutes, 0], 'Yayıncı Merkezi: dakika sayılır, kazanç yok');
    await until(async () => (await q('SELECT notice_at FROM calls WHERE id = $1', [c.id]))[0].notice_at, 'arama bildirimi');
    assert.deepEqual(await q("SELECT 1 FROM team_notices WHERE target = $1 AND ref = $2", [to.user.id, `call:${c.id}:earn`]), [], '"kazandın" bildirimi gitmez');
  });

  test('toplu hediye ve şanslı hediye: aynı gönderimde doğrulanmışa yazılır, doğrulanmamışa yazılmaz', async () => {
    await earnFrom(BEGUN);
    const [yes, no, from] = [await streamer('Tamam', { verified: true }), await streamer('Eksik'), await payer()];
    const b = rnd(8);
    for (const to of [yes, no]) await ok(gift(from, to, { batch: b }), 'toplu');
    assert.deepEqual([(await money(yes)).diamonds, (await money(no)).diamonds], [G5, 0]);
    await ok(post(from, '/api/lucky/send', { giftId: 'lk1', count: 1, to: [yes.user.id, no.user.id], ref: rnd(8) }), 'şanslı');
    const share = (await money(yes)).diamonds - G5;
    assert.ok(share > 0);
    assert.equal((await money(no)).diamonds, 0);
    assert.deepEqual((await unpaid(no)).map((x) => x.amount), [G5, share]);
  });

  test('çanta hediyesi: gönderenden jeton gitmez, doğrulanmamışa elmas yazılmaz', async () => {
    await earnFrom(BEGUN);
    for (const verified of [false, true]) {
      const [to, from] = [await streamer('Çanta Yıldızı', { verified }), await payer()];
      await q("INSERT INTO backpack_items (user_id, gift_id, count) VALUES ($1, 'g2', 1)", [from.user.id]);
      await q("INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref) VALUES ($1, 'g2', 1, 'call_task', $2)", [from.user.id, rnd(8)]);
      const room = (await ok(post(from, '/api/rooms', { title: `Oda ${rnd(2)}` }), 'oda')).room.id;
      const d = await money(from);
      await ok(post(from, '/api/backpack/send', { to: to.user.id, giftId: 'g2', count: 1, room, ref: rnd(8) }), 'çanta');
      assert.equal((await money(from)).coins, d.coins);
      const list = await unpaid(to);
      assert.equal((await money(to)).diamonds > 0, verified);
      assert.equal(list.length, verified ? 0 : 1);
      if (!verified) {
        const id = (await q('SELECT id FROM unpaid_earnings WHERE user_id = $1', [to.user.id]))[0].id;
        assert.deepEqual(await q('SELECT 1 FROM finance_outbox WHERE key = $1', [`unpaid-${id}`]), [], 'jeton harcanmadı: panele harcama gitmez');
      }
    }
  });

  test('kural yalnız doğrulamasız "Kadın" yayıncıya: erkek, cinsiyetsiz, ajans sahibi, Coins Bank ve ekip hesabı yazılır', async () => {
    await earnFrom(BEGUN);
    const [man, none, bank, crew] = [await streamer('Erkek Yıldız', { gender: 'Erkek' }), await streamer('Seçmemiş', { gender: null }), await people('Banka', 'Kadın'), await people('Ekip', 'Kadın')];
    await q("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank.user.id]);
    const from = await payer();
    for (const [who, x] of [['erkek', man], ['cinsiyetsiz', none], ['ajans sahibi', agencyOf.boss]]) {
      const d = (await money(x)).diamonds;
      await ok(gift(from, x), who);
      assert.equal((await money(x)).diamonds - d, G5, who);
      assert.equal((await get(x, '/api/wallet/earnings')).verify, null, `${who}: kart yok`);
    }
    // Neither can get a person's gift through the app; the rule itself leaves them out.
    const { blockedSql } = await import('../earning-rule.mjs');
    const { setEarnDay } = await import('../woman-rule.mjs');
    setEarnDay(BEGUN);
    await q("INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, 'host', 'Ekip testi', $2)", [crew.user.id, settingsAdmin.user.id]);
    const yes = async (id) => (await q(`SELECT ${blockedSql('u')} AS yes FROM users u WHERE u.id = $1`, [id]))[0].yes;
    assert.deepEqual([await yes(bank.user.id), await yes(crew.user.id), await yes((await streamer('Doğrulamasız')).user.id)], [false, false, true]);
  });

  test('sayılar: bakiye, bu hafta, kazanç kaynakları ve kart aynı şeyi söyler; eski uygulamanın alanları durur', async () => {
    await earnFrom(null);
    const [to, from] = [await streamer('Sayılan'), await payer()];
    await ok(gift(from, to, { place: 'profile' }), 'yazılan');
    let e = await get(to, '/api/wallet/earnings');
    assert.equal(e.verify, null, 'gün boşken kart yok');
    await earnFrom(FUTURE);
    e = await get(to, '/api/wallet/earnings');
    assert.deepEqual(e.verify, { state: 'needed', blocked: false, day: FUTURE, today: 0, total: 0 });
    await earnFrom(BEGUN);
    await ok(gift(from, to, { place: 'profile' }), 'yazılmayan');
    e = await get(to, '/api/wallet/earnings');
    assert.deepEqual(e.verify, { state: 'needed', blocked: true, day: BEGUN, today: G5, total: G5 });
    assert.equal((await money(to)).diamonds, G5, 'önce kazanılan durur');
    const text = JSON.stringify([await get(to, '/api/wallet/week'), await get(to, '/api/wallet/income')]);
    assert.ok(!text.includes(String(2 * G5)), `yazılmayan hiçbir toplama girmez: ${text}`);
    const mine = await ok(call('GET', '/api/me/export', null, to.session), 'veri kopyası');
    assert.deepEqual(mine.wallet.unwrittenEarnings.map((x) => x.diamonds), [G5]);
  });

  test('Kazanç Detayları: yazılmayan kazanç satıra, gün, hafta ve ay toplamına, kaynağa ve hediye listesine girmez; cüzdanla aynı sayı', async () => {
    const to = await streamer('Detaylı');
    /** What the streamer sees of her earnings on every screen that adds them up. */
    const seen = async () => {
      const out = {};
      for (const p of ['day', 'week', 'month']) {
        const d = await get(to, `/api/ledger/diamonds?period=${p}&limit=60`);
        out[p] = { rows: d.rows.map((x) => [x.kind, x.amount]), in: d.kinds.reduce((n, k) => n + k.in, 0), days: d.days.reduce((n, x) => n + x.in, 0) };
        out[`${p} hediyeleri`] = (await get(to, `/api/ledger/gifts?period=${p}`)).gifts.map((g) => [g.title, g.total, g.n]);
      }
      out.sources = (await get(to, '/api/wallet/income?period=all')).sources.map((x) => [x.key, x.diamonds]);
      out.lines = [];
      for (const [key] of out.sources) out.lines.push([key, (await get(to, `/api/ledger/diamonds?period=all&source=${key}`)).kinds.reduce((n, k) => n + k.in, 0)]);
      return out;
    };
    // The test-only gift has no gift_events row, so Gelir kaynakları never counts it.
    const ways = Object.entries(WAYS).filter(([what]) => what !== 'test hediyesi').map(([, x]) => x);
    const all = async () => {
      for (const [, pay] of ways) await pay(await payer(), to);
    };
    await earnFrom(FUTURE);
    await all();
    const before = await seen();
    const { diamonds } = await money(to);
    assert.equal(diamonds, ways.reduce((n, [amount]) => n + amount, 0), 'günden önce hepsi yazıldı');
    for (const p of ['day', 'week', 'month']) assert.deepEqual([before[p].in, before[p].days, before[p].rows.reduce((n, x) => n + x[1], 0)], [diamonds, diamonds, diamonds], `${p}: cüzdanla aynı`);
    assert.deepEqual(before.lines, before.sources, 'Gelir kaynakları satırı kendi listesiyle aynı');
    assert.ok(before.sources.filter((x) => x[1] > 0).length >= 4, 'birden çok kaynak');

    await earnFrom(BEGUN);
    await all();
    assert.equal((await unpaid(to)).length, ways.length, 'hepsi yazılmadı');
    assert.equal((await money(to)).diamonds, diamonds);
    assert.deepEqual(await seen(), before, 'hiçbir ekranda bir şey değişmedi');
  });

  test('doğrulama bir kez geçer: webhook iki kez gelse de geçmiş geri verilmez, sonraki kazanç yazılır', async () => {
    await earnFrom(BEGUN);
    const [to, from] = [await streamer('Doğrulanan'), await payer()];
    await q("UPDATE users SET avatar_url = 'https://cdn.example.com/a.jpg' WHERE id = $1", [to.user.id]);
    await ok(gift(from, to), 'önce');
    didit.gender = 'female';
    const sid = (await ok(post(to, '/api/verify/start', { kind: 'face', consent: GENDER_CONSENT.version }), 'başlat')).url.split('/').pop();
    // Opened and not finished yet: still not written.
    await ok(gift(from, to), 'yarım');
    didit.decisions.set(sid, { session_id: sid, status: 'Approved', liveness_checks: [{ status: 'Approved', reference_image: `${at}/selfie.jpg` }] });
    const hook = () => {
      const t = Math.floor(Date.now() / 1000);
      const raw = JSON.stringify({ event_id: crypto.randomUUID(), webhook_type: 'status.updated', session_id: sid, status: 'Approved', timestamp: t, vendor_data: 'x' });
      return call('POST', '/api/verify/webhook', raw, null, { 'x-timestamp': String(t), 'x-signature': crypto.createHmac('sha256', SECRET).update(raw).digest('hex') });
    };
    await Promise.all([ok(hook(), 'webhook'), ok(hook(), 'webhook 2')]);
    await ok(hook(), 'webhook 3');
    assert.equal((await money(to)).diamonds, 0, 'yazılmayan geri verilmez');
    assert.equal((await unpaid(to)).length, 2, 'kayıtlar durur');
    await ok(gift(from, to), 'sonra');
    assert.equal((await money(to)).diamonds, G5);
    assert.equal((await get(to, '/api/wallet/earnings')).verify, null);
  });

  test('doğrulama ile hediye aynı anda: her hediye ya yazılır ya kaydedilir, ikisi birden olmaz', async () => {
    await earnFrom(BEGUN);
    const to = await streamer('Yarışan');
    const from = await Promise.all(Array.from({ length: 6 }, () => payer(5000)));
    await Promise.all([...from.map((f) => ok(gift(f, to), 'yarış')), q('UPDATE users SET woman_verified_at = now() WHERE id = $1', [to.user.id])]);
    assert.equal((await money(to)).diamonds + (await unpaid(to)).reduce((n, x) => n + x.amount, 0), 6 * G5);
  });

  test('ekip incelerken yazılır; reddedilen, süresi dolan ve yapay zekânın erkek gördüğü yazılmaz', async () => {
    await earnFrom(BEGUN);
    const from = await payer();
    const rows = {
      review: { status: 'review', reasons: ['no_gender'], open: true },
      waiting: { status: 'review', reasons: ['sex_mismatch'], open: false },
      refused: { status: 'declined', reasons: [], by: true, open: false },
      expired: { status: 'expired', reasons: [], open: false },
    };
    for (const [state, x] of Object.entries(rows)) {
      const to = await streamer(`Durum ${state}`);
      await q('INSERT INTO identity_checks (user_id, kind, status, reasons, session_id, decided_by, consent_version) VALUES ($1, $2, $3, $4, $5, $6, $7)', [to.user.id, 'face', x.status, x.reasons, crypto.randomUUID(), x.by ? settingsAdmin.user.id : null, GENDER_CONSENT.version]);
      await q('UPDATE users SET woman_check_open = $2 WHERE id = $1', [to.user.id, x.open]);
      await ok(gift(from, to), state);
      assert.equal((await money(to)).diamonds, state === 'review' ? G5 : 0, state);
      const v = (await get(to, '/api/wallet/earnings')).verify;
      assert.deepEqual([v.state, v.blocked], [state, state !== 'review']);
    }
  });

  test('ajansa doğrulamadan katılır: bağlantı hemen bağlar, kod onay bekler; SimilarClub kazancı anlatır', async () => {
    await earnFrom(null);
    await h.setLive({ woman_verify_from: null }).catch(() => {});
    await earnFrom(BEGUN);
    const [a, b] = [await people('Bağlantıyla Gelen', 'Kadın'), await people('Kodla Gelen', 'Kadın')];
    const j = await ok(post(a, '/api/agency/join', { code: agencyOf.code, method: 'link' }), 'bağlantı');
    assert.equal(j.membership.agency.id, agencyOf.id);
    assert.deepEqual(j.verify, { state: 'needed', blocked: true, day: BEGUN });
    const r = await ok(post(b, '/api/agency/join', { code: agencyOf.code, method: 'code' }), 'kod');
    assert.equal(r.request.status, 'pending');
    const told = (x) => until(async () => (await q("SELECT title, body, link FROM team_notices WHERE target = $1 AND ref LIKE 'join-earn-on:%'", [x.user.id]))[0], 'katılma bildirimi');
    const n = await told(a);
    assert.equal(n.link, '/kimlik-dogrulama');
    assert.match(n.body, /Kazanç Ajansı ajansına yayıncı olarak katıldın/);
    await ok(post(agencyOf.boss, '/api/agency/requests/decide', { id: agencyOf.id, requestId: r.request.id, approve: true }), 'onay');
    await told(b);
    const list = (await get(agencyOf.boss, `/api/agency/streamers?id=${agencyOf.id}`)).streamers;
    const one = list.find((x) => x.id === a.user.id || x.user?.id === a.user.id || x.streamerId === a.user.id);
    assert.deepEqual(one.verify, { state: 'needed', blocked: true, day: BEGUN }, 'ajans listesinde görünür');
  });

  test('bildirimler: günden önce ve gün gelince bir kez, kazanç yazılmayan gün bir kez', async () => {
    await earnFrom(null);
    const [to, from] = [await streamer('Bildirimli'), await payer()];
    const refs = async () => (await q("SELECT ref FROM team_notices WHERE target = $1 AND category = 'streamer_rights' ORDER BY id", [to.user.id])).map((x) => x.ref);
    await earnFrom(FUTURE);
    await until(async () => (await refs()).includes(`earn-soon:${FUTURE}`), 'önceden bildirim');
    await earnFrom(BEGUN);
    await until(async () => (await refs()).includes(`earn-on:${BEGUN}`), 'başladı bildirimi');
    for (let i = 0; i < 3; i++) await ok(gift(from, to), 'hediye');
    await until(async () => (await refs()).some((r) => r.startsWith('earn-blocked:')), 'yazılmayan kazanç bildirimi');
    await new Promise((r) => setTimeout(r, 900));
    assert.equal((await refs()).length, 3, 'her biri bir kez');
  });

  test('kural başlayınca doğrulanmamış yayıncı erkeği sıcaklık seviyesi olmadan arayamaz', async () => {
    const [no, yes, man] = [await streamer('Arayan Eksik'), await streamer('Arayan Tamam', { verified: true }), await payer()];
    const open = async (who) => (await get(who, `/api/one-on-one?with=${man.user.id}`)).pair.calls.voice.open;
    await earnFrom(null);
    assert.deepEqual([await open(no), await open(yes)], [true, true], 'kural yokken ikisi de');
    await earnFrom(BEGUN);
    assert.deepEqual([await open(no), await open(yes)], [false, true]);
  });

  test('panel listesi: kim, hangi ajans, hangi durumda, ne kadar yazılmadı', async () => {
    await earnFrom(BEGUN);
    const [to, from] = [await streamer('Panelde Görünen'), await payer()];
    await ok(gift(from, to), 'hediye');
    const v = await get(settingsAdmin, '/api/admin/verify/unverified');
    const x = v.streamers.find((s) => s.user.id === to.user.id);
    assert.deepEqual([x.agency.name, x.method, x.state, x.blocked, x.week, x.total], ['Kazanç Ajansı', 'admin', 'needed', true, G5, G5]);
    assert.equal(v.on, true);
    assert.equal(v.perUsd, 1000);
    const all = (await q('SELECT sum(amount) AS n, count(DISTINCT user_id)::int AS p FROM unpaid_earnings'))[0];
    assert.deepEqual([v.totals.total, v.totals.people], [Number(all.n), all.p]);
    assert.equal(v.totals.unverified, v.streamers.length);
    const [st] = await call('GET', '/api/admin/verify/unverified', null, to.session);
    assert.equal(st, 403, 'yalnız yetkili');
  });

  test('finans paneli: yazılmayan kazanç hediye değil, gönderenin harcaması olarak bir kez gider', async () => {
    await earnFrom(BEGUN);
    const [to, from] = [await streamer('Panel Yıldızı'), await payer()];
    await ok(gift(from, to), 'hediye');
    await WAYS['özel albüm'][1](from, to);
    await WAYS['ücretli mesaj'][1](from, to);
    const ids = (await q('SELECT id, amount FROM unpaid_earnings WHERE user_id = $1 ORDER BY id', [to.user.id])).map((x) => [`unpaid-${x.id}`, Number(x.amount)]);
    const mine = await until(() => {
      const l = events.filter((e) => ids.some(([k]) => k === e.idempotency_key));
      return l.length >= 3 && l;
    }, 'olay gitmedi', 15_000);
    assert.deepEqual(mine.map((e) => [e.idempotency_key, e.coins]).sort(), ids.sort());
    assert.ok(mine.every((e) => e.type === 'coin_spend' && e.item_ref === 'dogrulamasiz_kazanc' && e.user_ref === from.user.id));
    await new Promise((r) => setTimeout(r, 1500));
    assert.deepEqual(events.filter((e) => e.publisher_ref === to.user.id), [], 'yayıncıya hediye, mesaj ya da arama gitmez');
  });

  test('haftalık bonus: kuralın başladığı gece biten hafta ödenir, sonraki hafta doğrulamamışa ödenmez', async () => {
    const { eligibleAt } = await import('../host-bonus.mjs');
    const { setEarnDay } = await import('../woman-rule.mjs');
    const [no, yes] = [await streamer('Bonuslu Eksik'), await streamer('Bonuslu Tamam', { verified: true })];
    const ids = [no.user.id, yes.user.id];
    // Weeks close on Monday 00:00 in Istanbul (21:00 UTC the day before); 18 Jan 2027 is a Monday.
    setEarnDay('2027-01-18');
    const who = async (end) => [...(await eligibleAt(h.sql, ids, new Date(end))).keys()].sort();
    assert.deepEqual(await who('2027-01-17T21:00:00Z'), [...ids].sort(), '11–17 Ocak haftası');
    assert.deepEqual(await who('2027-01-24T21:00:00Z'), [yes.user.id], '18–24 Ocak haftası');
    setEarnDay(null);
    assert.deepEqual(await who('2027-01-24T21:00:00Z'), [...ids].sort(), 'gün boşken herkes');
  });

  test('para denetimi: yazılan kazancın yazılmadı kaydı da, hiçbiri olmayan hediye de yakalanır', async () => {
    const { checkMoney } = await import('../money-check.mjs');
    const bad = async (c = h.sql) => (await checkMoney(c)).map((x) => x.code).sort();
    const start = await bad();
    await earnFrom(BEGUN);
    const [to, ok2, from] = [await streamer('Denetlenen'), await streamer('Denetlenen Tamam', { verified: true }), await payer()];
    await ok(gift(from, to), 'yazılmayan');
    const ref = rnd(8);
    await ok(gift(from, ok2, { ref }), 'yazılan');
    assert.deepEqual(await bad(), start, 'temiz');
    const c = await h.sql.connect();
    try {
      // Both at once: the diamonds were written and a record says they weren't.
      await c.query('BEGIN');
      const g = (await c.query('SELECT id FROM gift_events WHERE recipient = $1', [ok2.user.id])).rows[0].id;
      await c.query('INSERT INTO unpaid_earnings (user_id, payer, amount, ref, income_ref) VALUES ($1, $2, $3, $4, $5)', [ok2.user.id, from.user.id, G5, ref, `gift:${g}`]);
      assert.ok((await bad(c)).length > start.length, 'ikisi birden yakalanır');
      await c.query('ROLLBACK');
      // Neither: the record is gone.
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role = replica');
      await c.query('DELETE FROM unpaid_earnings WHERE user_id = $1', [to.user.id]);
      assert.ok((await bad(c)).length > start.length, 'hiçbiri yakalanır');
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  });

  test('kayıt değiştirilemez ve silinemez', async () => {
    await assert.rejects(q('UPDATE unpaid_earnings SET amount = 1'));
    await assert.rejects(q('DELETE FROM unpaid_earnings'));
  });
});
