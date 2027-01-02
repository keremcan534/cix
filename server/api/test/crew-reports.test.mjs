// The test accounts (crew-rule.mjs) in the owners' reports: whatever they do among themselves, no figure moves; the same
// rows of two real people move every one of them (so the reports do read what is written here). Rows are written straight
// into the tables: the money check would find no ledger behind them, so it is off in this file.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const KEY = 'r'.repeat(64);
const h = startApi({ PANEL_API_KEY: KEY, AGENCY_JOBS: '0', HOST_BONUS_JOBS: '0' }, { moneyCheck: false });
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const one = async (sql, vals) => (await q(sql, vals))[0];
const ref = () => `r${rnd(8)}`;
const HEAD = { 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify({ id: 81, email: 'super@panel.test', name: 'Süper Kişi', role: 'super_admin', perms: ['app.users'] })).toString('base64url') };
async function report(path) {
  const r = await fetch(h.base + path, { headers: HEAD });
  const j = await r.json();
  assert.equal(r.status, 200, `${path}: ${JSON.stringify(j).slice(0, 300)}`);
  return j;
}
const num = (v) => (typeof v === 'number' ? v : 0);

/** Each report's own figures (what it says of the time or the machine left out). */
const REPORTS = {
  'mağaza satışı': async () => (await report('/api/admin/shop/sales')).total.own,
  'çarşı kazancı': async () => (await report('/api/admin/shop/earnings')).totals,
  'hediye gönderim sayısı': async () => (await report('/api/admin/gifts?builtin=1')).gifts.find((g) => g.id === 'g5').sent,
  'oyun raporu': async () => (await report('/api/admin/games/report')).periods,
  'ücretli mesaj raporu': async () => {
    const r = await report('/api/admin/auto-chat/report?period=7d');
    return [r.stats, r.streamers.length, r.auto, r.quick, r.pairs?.length];
  },
  'aileler özeti': async () => (await report('/api/admin/families/overview')).overview,
  'aile listesi': async () => (await report('/api/admin/families')).total,
  'bağ sayıları': async () => await report('/api/admin/bonds/stats'),
  'ilişki sayıları': async () => await report('/api/admin/relationships/stats'),
  'şu an canlı': async () => {
    const { rooms, voice, speakers, calls } = await report('/api/admin/live-now');
    return { rooms, voice, speakers, calls };
  },
  'etkinlik raporu': async () => {
    const { since: _, ...r } = (await report('/api/admin/events/report')).report;
    return r;
  },
  'Şanslı son gönderiler': async () => {
    const r = await report('/api/admin/lucky');
    return [r.stats, r.recent.length, r.winners.length];
  },
  'roket fırlatmaları': async () => (await report('/api/admin/rocket')).recent.length,
  'elmas uyarısı': async () => (await report('/api/admin/alerts')).warnings.filter((w) => w.code === 'diamonds_spike').map((w) => w.value),
};
const all = async () => Object.fromEntries(await Promise.all(Object.entries(REPORTS).map(async ([k, f]) => [k, await f()])));

/** One row of everything the reports read, between `a` and `b`, in a room and a family of `a` (`c`: the Kanka of `a`). */
async function live(a, b, c) {
  await q("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, ref) VALUES ($1, $2, 'g5', 10, 500, 5000, $3)", [a, b, ref()]);
  await q("INSERT INTO entitlements (user_id, sku, kind, price, source, ref) VALUES ($1, 'sf1', 'frame', 900, 'buy', $2)", [a, ref()]);
  await q("INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail) VALUES ($1, 'coin', -900, 0, 'Mağaza: deneme (30 gün)', $2, 'google', $3)", [a, ref(), JSON.stringify({ sku: 'sf1', kind: 'frame', lots: [{ channel: 'google', amount: 900 }] })]);
  await q("INSERT INTO game_wallet_tx (provider, tx_id, kind, user_id, game, round_id, amount, coin_leg) VALUES ('yorunge', $2, 'debit', $1, 'deneme', $2, 100, 100)", [a, ref()]);
  const msg = (await one("INSERT INTO messages (sender, recipient, body, ref, source) VALUES ($1, $2, 'selam', $3, 'quick_reply') RETURNING id", [a, b, ref()])).id;
  await q("INSERT INTO message_holds (message_id, payer, earner, coins, status, delivered_at, deadline_at, settled_at, replied_at, ref) VALUES ($1, $2, $3, 50, 'won', now(), now() + interval '1 day', now(), now(), $4)", [msg, a, b, ref()]);
  await q("INSERT INTO auto_sends (kind, sender, recipient, message_id) VALUES ('opener', $1, $2, $3)", [a, b, msg]);
  await q("INSERT INTO calls (kind, mode, caller, callee, status, started_at, ref, caller_seen, callee_seen) VALUES ('call', 'voice', $1, $2, 'live', now(), $3, now() + interval '1 hour', now() + interval '1 hour')", [a, b, ref()]);
  const room = (await one("INSERT INTO rooms (owner, title) VALUES ($1, 'Deneme odası') RETURNING id", [a])).id;
  for (const p of [a, b]) await q('INSERT INTO room_presence (room, identity) VALUES ($1, $2)', [`oda-${room}`, p]);
  await q('INSERT INTO voice_tracks (track, room, identity) VALUES ($1, $2, $3)', [ref(), `oda-${room}`, a]);
  await q('INSERT INTO room_rockets (room_id, day) VALUES ($1, current_date)', [room]);
  await q("INSERT INTO room_rocket_launches (room_id, day, level, goal, prizes) VALUES ($1, current_date, 1, 1000, '[]')", [room]);
  const ev = (
    await one("INSERT INTO events (room_id, owner_id, created_by, category, title, starts_at, ends_at, status, started_at) VALUES ($1, $2, $2, 'muzik', 'Deneme gecesi', now() - interval '1 hour', now() + interval '1 hour', 'approved', now()) RETURNING id", [room, a])
  ).id;
  await q("INSERT INTO event_reservations (event_id, user_id, status) VALUES ($1, $2, 'attended')", [ev, b]);
  await q('INSERT INTO event_participants (event_id, user_id) VALUES ($1, $2)', [ev, b]);
  const fam = (await one('INSERT INTO families (name, leader) VALUES ($2, $1) RETURNING id', [a, `Aile ${rnd(3)}`])).id;
  await q("INSERT INTO family_members (user_id, family_id, role) VALUES ($1, $2, 'owner')", [a, fam]);
  for (const [kind, other] of [['cift', b], ['kanka', c]]) {
    const [lo, hi] = [a, other].sort();
    const bond = (await one("INSERT INTO bonds (a, b, pair_lo, pair_hi, kind, held_coins, ref, status, accepted_at) VALUES ($1, $2, $3, $4, $5, 500, $6, 'active', now()) RETURNING id", [a, other, lo, hi, kind, ref()])).id;
    if (kind !== 'cift') continue;
    for (const p of [a, b]) await q('INSERT INTO relationship_members (user_id, bond_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [p, bond]);
    await q("INSERT INTO relationship_days (bond_id, day, xp) VALUES ($1, (now() AT TIME ZONE 'Europe/Istanbul')::date, 40) ON CONFLICT (bond_id, day) DO UPDATE SET xp = 40", [bond]);
    await q("INSERT INTO relationship_task_done (bond_id, task, period) VALUES ($1, 'ziyaret', current_date)", [bond]);
  }
  await q("INSERT INTO lucky_sends (user_id, ref, gift_id, count, recipients, unit_price, cost, shared, payout, best_mult, draws, config_version, odds) VALUES ($1, $2, 'l1', 1, $3, 10, 10, 1, 5000, 5000, '{}', 1, '[]')", [a, ref(), [b]]);
  await q("INSERT INTO ledger (user_id, currency, amount, balance, reason, ref) VALUES ($1, 'diamond', 90000000, 90000000, 'deneme', $2)", [b, ref()]);
}

describe('Ekip test hesabı: yönetim raporları', () => {
  const people = [];
  test('test hesaplarının kendi aralarındaki hiçbir hareketi raporlarda sayılmaz; aynısını yapan gerçek kişiler sayılır', async () => {
    for (let i = 0; i < 6; i++) {
      const [st, j] = await call('POST', '/api/auth/dev', { deviceKey: rnd(24), name: `Deneme ${i}` });
      assert.equal(st, 200, JSON.stringify(j));
      people.push(j.user.id);
    }
    const [t1, t2, t3, r1, r2, r3] = people;
    for (const id of [t1, t2, t3]) await q("INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, 'member', 'deneme', $2)", [id, r1]);
    await q("INSERT INTO provider_games (id, provider, code, name) VALUES ('deneme', 'yorunge', 'deneme', 'Deneme')");
    const before = await all();
    await live(t1, t2, t3);
    const after = await all();
    for (const k of Object.keys(REPORTS)) assert.deepEqual(after[k], before[k], k);
    await live(r1, r2, r3);
    const moved = await all();
    for (const k of Object.keys(REPORTS)) assert.notDeepEqual(moved[k], before[k], `${k}: gerçek kişiler görünür`);
    assert.equal(moved['aile listesi'], num(before['aile listesi']) + 1);
  });

  test('test hesabının ailesi yönetimde yalnız aranınca çıkar', async () => {
    // Names without digits: the search below is for the ID.
    await q("UPDATE families SET name = CASE WHEN leader = $1 THEN 'Deneme Aile' ELSE 'Komşu Aile' END", [people[0]]);
    const mine = Number((await one('SELECT id FROM families WHERE leader = $1', [people[0]])).id);
    assert.ok(!(await report('/api/admin/families')).families.some((f) => Number(f.id) === mine));
    assert.deepEqual((await report(`/api/admin/families?q=${mine}`)).families.map((f) => Number(f.id)), [mine]);
  });
});
