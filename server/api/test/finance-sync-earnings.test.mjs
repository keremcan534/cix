// Finance Control feed (finance-sync.mjs), the publisher earnings that are no gift and the game bets given back, end to
// end against a real Postgres and a stand-in for the panel: the weekly host bonus (host-bonus.mjs) and an agency
// assistant's share (agency-lib.mjs) go as publisher_bonus with the agency they came through, their take-backs as
// reversals; an API game's rollback names the stake it gives back (original_key), so the panel nets the game's revenue.
//   PGHOST=127.0.0.1 PGPORT=5432 POSTGRES_USER=postgres POSTGRES_PASSWORD=… node --test test/finance-sync-earnings.test.mjs
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';
import { signatureOf } from '../game-provider-rules.mjs';

// The panel stand-in: keeps what it got, answers created / duplicate per event.
const panel = { events: [], keys: new Set() };
const srv = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const { events } = JSON.parse(raw);
    const results = events.map((e) => {
      if (panel.keys.has(e.idempotency_key)) return { key: e.idempotency_key, status: 'duplicate' };
      panel.keys.add(e.idempotency_key);
      panel.events.push(e);
      return { key: e.idempotency_key, status: 'created' };
    });
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ results }));
  });
});
const PANEL_PORT = 20000 + (process.pid % 1000);
srv.listen(PANEL_PORT, '127.0.0.1');
after(() => srv.close());

const h = startApi({
  AGENCY_JOBS: '0',
  HOST_BONUS_JOBS: '0',
  HOST_BONUS_TEST_CLOCK: '1',
  AGENCY_INVITES: '1',
  FINANCE_API_KEY: 'fc_test_key',
  FINANCE_INGEST_URL: `http://127.0.0.1:${PANEL_PORT}/api/ingest/events`,
  FINANCE_SYNC_MS: '150',
});
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
async function until(fn, ms = 8000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('zaman aşımı');
    await new Promise((r) => setTimeout(r, 50));
  }
}
/** Resolves once the feed has read and posted every ledger row committed so far. */
const caughtUp = async () => {
  const top = Number((await q('SELECT coalesce(max(id), 0) AS n FROM ledger'))[0].n);
  await until(async () => Number((await q('SELECT last_id FROM finance_sync WHERE id = 1'))[0].last_id) >= top);
  await new Promise((r) => setTimeout(r, 400));
};
async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const codeOf = async (agencyId) => (await q('SELECT code FROM agencies WHERE id = $1', [agencyId]))[0].code;
const rowOf = async (userId, ref) => (await q("SELECT id, created_at FROM ledger WHERE user_id = $1 AND currency = 'diamond' AND ref = $2", [userId, ref]))[0];
const keyed = (row) => panel.events.find((e) => e.idempotency_key === `ledger-${row.id}`);

let admin;
describe('Hediye dışı yayıncı kazancı ve oyun bahsi iadesi panele', () => {
  test('haftalık yayıncı bonusu ajansıyla yayıncının kazancı olarak gider; geri alınması ters kayıt', async () => {
    admin = await account('Merkez', 'Erkek');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const owner = await account('Bonus Sahibi');
    const agencyId = ok(await admin.post('/api/admin/agency/create', { name: `Bonus Ajans ${rnd(3)}`, owner: owner.id })).agency.id;
    await q("UPDATE agencies SET status = 'approved' WHERE id = $1", [agencyId]);
    const star = await account('Bonus Yıldızı');
    ok(await star.post('/api/agency/join', { code: await codeOf(agencyId), method: 'link' }), 'katıl');
    const gifter = await account('Bonus Hediyecisi', 'Erkek');
    await h.credit(gifter.id, 30_000, { channel: 'google' });
    // 50 Taç (500 💎 each): 25.000 in the week, the 20.000 tier (10.000 bonus).
    ok(await gifter.post('/api/gifts/send', { to: star.id, giftId: 'g5', count: 50, ref: `t${rnd(8)}` }), 'hediye');
    ok(await admin.post('/api/admin/host-bonus/run', { at: new Date(Date.now() + 7 * 86_400_000).toISOString() }), 'hafta kapanır');
    const [paid] = await q('SELECT id, ref, bonus FROM host_bonuses WHERE user_id = $1', [star.id]);
    assert.equal(Number(paid.bonus), 10_000);
    await caughtUp();
    const pay = await rowOf(star.id, paid.ref);
    assert.deepEqual(keyed(pay), {
      idempotency_key: `ledger-${pay.id}`,
      occurred_at: new Date(pay.created_at).toISOString(),
      type: 'publisher_bonus',
      publisher_ref: star.id,
      agency_ref: agencyId,
      diamonds: 10_000,
      kind: 'host_bonus',
    });
    // Staff take it back: what of it is still under its lock returns, sent as the reversal of that much.
    const back = ok(await admin.post('/api/admin/host-bonus/reverse', { id: Number(paid.id), reason: 'Hileli hediye' }), 'geri al');
    assert.ok(back.taken > 0);
    await caughtUp();
    const row = await rowOf(star.id, `hbonus:${paid.id}:back`);
    assert.deepEqual(keyed(row), {
      idempotency_key: `ledger-${row.id}`,
      occurred_at: new Date(row.created_at).toISOString(),
      type: 'publisher_bonus',
      publisher_ref: star.id,
      agency_ref: agencyId,
      diamonds: back.taken,
      kind: 'host_bonus',
      reversal: true,
    });
    // Not an earning from someone: no gift went for the bonus.
    assert.equal(panel.events.filter((e) => e.type === 'gift' && e.publisher_ref === star.id).length, 1);
  });

  test('ajans asistanının payı asistanın kazancı olarak gider; komisyonun ters kaydı payı geri alır', async () => {
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: { min_active: 20, active_usd: 10, new_weeks: 0, new_level: 'ust', levels: [{ key: 'ornek', name: 'Örnek', rate: 0.2, from: 0, shown: false }, { key: 'ust', name: 'Üst', rate: 0.5, from: 1e9, shown: true }] },
        reason: 'Örnek oran',
      }),
      'oran',
    );
    const owner = await account('Asistan Sahibi');
    const agencyId = ok(await admin.post('/api/admin/agency/create', { name: `Asistan Ajans ${rnd(3)}`, owner: owner.id })).agency.id;
    await q("UPDATE agencies SET status = 'approved' WHERE id = $1", [agencyId]);
    const helper = await account('Asistan Ayşe');
    ok(await helper.post('/api/agency/join', { code: await codeOf(agencyId), method: 'link' }), 'asistan adayı yayıncı');
    const offer = ok(await owner.post('/api/agency/assistants/add', { id: agencyId, user: helper.id, pct: 50 }), 'asistan').assistant;
    const assistant = ok(await helper.post('/api/agency/assistants/offer/answer', { assistantId: offer.id, answer: 'accept' }), 'kabul').assistant;
    const star = await account('Asistanın Yayıncısı');
    ok(await star.post('/api/agency/join', { code: assistant.code, method: 'link' }), 'asistanın koduyla katıl');
    // 10.000 diamonds of income: the agency's 20 % is 2.000, the assistant's half of it 1.000 whole diamonds.
    const com = ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 10_000, ref: `t${rnd(8)}` }), 'gelir').commission;
    await caughtUp();
    const share = await rowOf(helper.id, `asistan:k${com.id}`);
    assert.deepEqual(keyed(share), {
      idempotency_key: `ledger-${share.id}`,
      occurred_at: new Date(share.created_at).toISOString(),
      type: 'publisher_bonus',
      publisher_ref: helper.id,
      agency_ref: agencyId,
      diamonds: 1_000,
      kind: 'assistant_share',
    });
    // The centre reverses the commission: the share comes back from the assistant (its row names only the commission).
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: com.id, reason: 'Hatalı gelir kaydı' }), 'ters kayıt');
    await caughtUp();
    const [x] = await q("SELECT id, ref, created_at FROM ledger WHERE user_id = $1 AND currency = 'diamond' AND channel = 'asistan' AND amount < 0", [helper.id]);
    assert.deepEqual(keyed(x), {
      idempotency_key: `ledger-${x.id}`,
      occurred_at: new Date(x.created_at).toISOString(),
      type: 'publisher_bonus',
      publisher_ref: helper.id,
      agency_ref: agencyId,
      diamonds: 1_000,
      kind: 'assistant_share',
      reversal: true,
    });
  });

  test('API oyununun geri verdiği bahis, bahsin olayını söyler; kazanç oyunun ödediği jeton', async () => {
    const s = admin.session;
    const made = ok(await call('POST', '/api/admin/games/provider', { id: 'acme', name: 'Acme Games', launchUrl: 'https://games.example.com/play?t={token}', money: true, status: 'on' }, s), 'sağlayıcı');
    ok(await call('POST', '/api/admin/games/game', { id: 'bulmaca', provider: 'acme', code: 'puzzle-1', name: 'Bulmaca', chance: false, status: 'on', category: 'bulmaca' }, s), 'oyun');
    const view = ok(await call('GET', '/api/admin/live-settings', null, s), 'canlı ayarlar');
    ok(await call('POST', '/api/admin/live-settings', { changes: { games_on: 1, games_min_wealth: 0 }, reason: 'Oyun testi', baseV: view.v, confirm: true }, s), 'oyunlar açık');
    const p = await account('Oyuncu', 'Erkek');
    await h.credit(p.id, 2_000, { channel: 'google' });
    const token = new URL(ok(await p.post('/api/games/launch', { game: 'bulmaca' }), 'aç').url).searchParams.get('t');
    const wallet = async (body) => {
      const text = JSON.stringify(body);
      const ts = String(Math.floor(Date.now() / 1000));
      const r = await fetch(`${h.base}/api/games/wallet/acme`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-timestamp': ts, 'x-signature': signatureOf(made.secret, ts, text) }, body: text });
      const j = await r.json();
      assert.equal(j.ok, true, JSON.stringify(j));
      return j;
    };
    await wallet({ action: 'debit', token, txId: 'd1', roundId: 'r1', amount: 500 });
    await wallet({ action: 'rollback', token, txId: 'b1', refTxId: 'd1', roundId: 'r1' });
    // A win is a normal coin since 12 Dec 2026: a grant the game paid out.
    await wallet({ action: 'debit', token, txId: 'd2', roundId: 'r2', amount: 100 });
    await wallet({ action: 'credit', token, txId: 'c2', roundId: 'r2', amount: 700 });
    await caughtUp();
    const [win] = await q("SELECT id FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = 'gp:acme:c2'", [p.id]);
    const paid = panel.events.find((e) => e.idempotency_key === `ledger-${win.id}`);
    assert.deepEqual([paid.type, paid.coins, paid.campaign_ref, paid.original_key], ['bonus_grant', 700, 'oyun_kazanci', undefined]);
    const [stake] = await q("SELECT id FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = 'gp:acme:d1'", [p.id]);
    const [back] = await q("SELECT id, created_at, detail FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = 'gp:acme:b1'", [p.id]);
    assert.equal(back.detail.stake, 'gp:acme:d1');
    const spend = panel.events.find((e) => e.idempotency_key === `ledger-${stake.id}`);
    assert.deepEqual([spend.type, spend.coins, spend.item_ref], ['coin_spend', 500, 'api:bulmaca']);
    assert.deepEqual(panel.events.find((e) => e.idempotency_key === `ledger-${back.id}`), {
      idempotency_key: `ledger-${back.id}`,
      occurred_at: new Date(back.created_at).toISOString(),
      type: 'bonus_grant',
      user_ref: p.id,
      coins: 500,
      campaign_ref: 'oyun_bahis_iadesi',
      original_key: `ledger-${stake.id}`,
    });
    assert.equal((await q('SELECT last_error FROM finance_sync WHERE id = 1'))[0].last_error, null);
  });
});
