// Koruma (guards.mjs, 090, 234, docs/KORUMA.md): the Koruma Kartı gift makes its sender the receiver's guardian; the
// gifts from the guardian to them make points as İDP does (the Türkiye day's coins / 250, rounded; wherever sent); a
// day under 6 points costs 8 at the next midnight (not the night after the card), and 0 points ends it; otherwise only
// the guardian ends it. The top guardian over the ward's threshold shows on the ward's profile, and the person someone
// guards shows on theirs. Koruma can be turned off for oneself; the threshold (one limit, no Yankı) changes weekly.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { GIFTS } from '../catalog.mjs';
import { GUARD_CARD, GUARD_RULES } from '../guard-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ GUARD_SWEEP_MS: '200' });
const { call } = h;
const ok = ([st, j], what = 'istek') => {
  assert.equal(st, 200, `${what}: ${j?.error}`);
  return j;
};
const refused = ([st, j], code, re) => {
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j?.error}`);
  if (re) assert.match(j.error, re);
  return j;
};
const PTS = (c) => Math.round(c / GUARD_RULES.coinsPerPoint);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CARD = GIFTS.get(GUARD_CARD);
const person = async (name, coins = 0) => {
  const u = await h.signUp(name);
  if (coins) await h.credit(u.user.id, coins);
  return u;
};
const send = (from, to, giftId, { count = 1, ref = `k${rnd(10)}`, place = 'profile' } = {}) =>
  call('POST', '/api/gifts/send', { to: to.user.id, giftId, count, ref, price: GIFTS.get(giftId).price, place }, from.session);
const card = (from, to, ref) => send(from, to, GUARD_CARD, { ref });
const area = async (who, of) => ok(await call('GET', `/api/guard?user=${of.user.id}`, null, who.session), 'koruma alanı');
const mine = async (who) => ok(await call('GET', '/api/guard/me', null, who.session), 'Benim Koruma');
const coins = async (who) => (await h.sql.query('SELECT coins FROM users WHERE id = $1', [who.user.id])).rows[0].coins;
const pair = async (g, w) => (await h.sql.query('SELECT * FROM guards WHERE guardian = $1 AND ward = $2 AND ended_at IS NULL', [g.user.id, w.user.id])).rows[0];

describe('Koruma', () => {
  test('kart koruyucu yapar; günün hediye jetonu / 250 yuvarlanıp puan olur; başkasının hediyesi saymaz', async () => {
    assert.ok(CARD && CARD.price > 0, 'Koruma Kartı katalogda');
    const g = await person('Koruyan', 100_000);
    const w = await person('Korunan');
    const other = await person('Başkası', 100_000);
    ok(await card(g, w), 'kart');
    let p = await pair(g, w);
    assert.equal(Number(p.points), PTS(CARD.price));
    assert.equal(PTS(2999), 12, '2 999 jetonluk kart 12 puan');
    // The day's coins together make the day's points, wherever sent; another person's gift doesn't count.
    ok(await send(g, w, 'g6', { count: 10, place: 'chat' }), 'hediye');
    ok(await send(other, w, 'g6', { count: 10 }), 'başkası');
    p = await pair(g, w);
    const day = CARD.price + GIFTS.get('g6').price * 10;
    assert.deepEqual([Number(p.points), Number(p.day_coins), Number(p.day_points)], [PTS(day), day, PTS(day)]);
    // A second card from the same guardian is just a gift: still one Koruma, more points.
    ok(await card(g, w), 'ikinci kart');
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM guards WHERE guardian = $1 AND ward = $2', [g.user.id, w.user.id])).rows[0].n, 1);
    // The same ref again is the same gift: no new points.
    const ref = `k${rnd(10)}`;
    ok(await send(g, w, 'g6', { ref }), 'hediye');
    const before = Number((await pair(g, w)).points);
    ok(await send(g, w, 'g6', { ref }), 'aynı istek yeniden');
    assert.equal(Number((await pair(g, w)).points), before);
    // The receiver sees their guardian in their profile's area; the guardian sees whom they guard in theirs.
    const a = (await area(other, w));
    assert.deepEqual([a.guardian.id, a.guardian.points, a.guardian.days, a.mine], [g.user.id, before, 1, null]);
    assert.equal((await area(other, g)).ward.id, w.user.id);
    assert.equal((await area(g, w)).mine.points, before);
  });

  test('korumayı kapatan kişiye yeni koruyucu olunmaz, jeton düşmez; olan koruyucu kalır', async () => {
    const g1 = await person('İlk Koruyan', 50_000);
    const g2 = await person('Geç Kalan', 50_000);
    const w = await person('Kapatan');
    ok(await card(g1, w), 'kart');
    const s = ok(await call('POST', '/api/guard/settings', { off: true }, w.session), 'kapat').settings;
    assert.equal(s.off, true);
    const left = await coins(g2);
    refused(await card(g2, w), 403, /korumayı kapatmış/);
    assert.equal(await coins(g2), left, 'jeton düşmez');
    assert.equal(await pair(g2, w), undefined);
    // The guardian they had stays, and their gifts still count.
    ok(await send(g1, w, 'g6'), 'hediye');
    assert.equal(Number((await pair(g1, w)).points), PTS(CARD.price + GIFTS.get('g6').price));
    assert.equal((await area(g2, w)).off, true);
  });

  test('koruma alanı en çok puanlı koruyucu, eşiği geçtiyse; eşik haftada bir, tek sınır (Yankı yok)', async () => {
    const small = await person('Az Puanlı', 100_000);
    const big = await person('Çok Puanlı', 100_000);
    const w = await person('Eşikli');
    ok(await card(small, w), 'kart');
    ok(await card(big, w), 'kart');
    ok(await send(big, w, 'g6', { count: 10 }), 'hediye');
    assert.equal((await area(small, w)).guardian.id, big.user.id);
    const set = (body) => call('POST', '/api/guard/settings', body, w.session);
    // One limit for all: someone who received a lot (a higher Yankı) gets no more room than someone who received nothing.
    assert.equal((await mine(small)).settings.thresholdMax, GUARD_RULES.thresholdMax);
    const max = (await mine(w)).settings.thresholdMax;
    assert.equal(max, GUARD_RULES.thresholdMax);
    refused(await set({ threshold: max + 1 }), 400, /Koruma eşiği 0–/);
    const high = Number((await pair(big, w)).points) + 1;
    ok(await set({ threshold: high }), 'eşik');
    assert.equal((await area(small, w)).guardian, null, 'eşiğin altındaki gösterilmez');
    refused(await set({ threshold: 0 }), 429, /haftada bir/);
    assert.ok((await mine(w)).settings.thresholdNextAt, 'bir sonraki değişiklik zamanı');
    // A week later it changes again.
    await h.sql.query("UPDATE guard_settings SET threshold_at = now() - interval '8 days' WHERE user_id = $1", [w.user.id]);
    ok(await set({ threshold: 0 }), 'eşik sıfır');
    assert.equal((await area(small, w)).guardian.id, big.user.id);
  });

  test('birbirini koruyanlar ikisinin profilinde birbirini görür; Benim Koruma iki yönü listeler', async () => {
    const a = await person('Ayşe Koruma', 50_000);
    const b = await person('Bora Koruma', 50_000);
    ok(await card(a, b), 'kart');
    ok(await card(b, a), 'kart');
    const onA = (await area(b, a));
    const onB = (await area(a, b));
    assert.deepEqual([onA.guardian.id, onA.ward.id], [b.user.id, b.user.id]);
    assert.deepEqual([onB.guardian.id, onB.ward.id], [a.user.id, a.user.id]);
    const m = (await mine(a));
    assert.deepEqual([m.guardians.map((x) => x.id), m.wards.map((x) => x.id)], [[b.user.id], [b.user.id]]);
    assert.deepEqual([m.guardians[0].points, m.guardians[0].days, m.settings.off], [PTS(CARD.price), 1, false]);
  });

  test('gece düşüşü: dün 6 puandan az hediye 8 puan düşürür; 0 olan biter; dün yeterli hediye ya da kart varsa düşmez; günde bir', async () => {
    const g = await person('Gece Koruyan', 50_000);
    const ws = await Promise.all(['Hediyesiz', 'Az', 'Biten', 'Yeterli', 'Kartlı'].map((n) => person(`${n} Korunan`)));
    for (const w of ws) ok(await card(g, w), 'kart');
    const [none, little, ends, enough, fresh] = ws;
    const setPair = (w, points, giftDaysAgo, dayPoints, firstDaysAgo) =>
      h.sql.query(
        `UPDATE guards SET points = $3, decayed_on = NULL, day_points = $5::bigint, day_coins = $5::bigint * 250,
            gift_day = (now() AT TIME ZONE 'Europe/Istanbul')::date - $4::int, first_day = (now() AT TIME ZONE 'Europe/Istanbul')::date - $6::int
          WHERE guardian = $1 AND ward = $2 AND ended_at IS NULL`,
        [g.user.id, w.user.id, points, giftDaysAgo, dayPoints, firstDaysAgo],
      );
    await setPair(none, 100, 3, 50, 10);
    await setPair(little, 100, 1, 5, 10);
    await setPair(ends, 7, 2, 12, 10);
    await setPair(enough, 100, 1, 6, 10);
    await setPair(fresh, 100, 1, 0, 1);
    await sleep(800);
    const pts = async (w) => Number((await pair(g, w))?.points ?? -1);
    assert.deepEqual([await pts(none), await pts(little), await pts(enough), await pts(fresh)], [92, 92, 100, 100]);
    // Down to 0, the Koruma ends: no longer listed nor shown.
    assert.equal(await pair(g, ends), undefined);
    const gone = (await h.sql.query('SELECT points, ended_at FROM guards WHERE guardian = $1 AND ward = $2', [g.user.id, ends.user.id])).rows;
    assert.deepEqual(gone.map((r) => [Number(r.points), r.ended_at !== null]), [[0, true]]);
    assert.equal((await area(g, ends)).guardian, null);
    // Once a day: the next sweeps leave them.
    await sleep(600);
    assert.deepEqual([await pts(none), await pts(little)], [92, 92]);
    // A new card starts it again from the card's points.
    ok(await card(g, ends), 'yeniden kart');
    assert.equal(await pts(ends), PTS(CARD.price));
  });

  test('korumayı yalnız koruyucu bitirir, puan gider; korunan bitiremez; yeniden kartla sıfırdan başlar', async () => {
    const g = await person('Biten Koruyan', 50_000);
    const w = await person('Biten Korunan');
    ok(await card(g, w), 'kart');
    refused(await call('POST', '/api/guard/end', { ward: g.user.id }, w.session), 404, /korumuyorsun/);
    ok(await call('POST', '/api/guard/end', { ward: w.user.id }, g.session), 'bitir');
    assert.equal(await pair(g, w), undefined);
    assert.equal((await area(w, w)).guardian, null);
    const ended = (await h.sql.query('SELECT points FROM guards WHERE guardian = $1 AND ward = $2', [g.user.id, w.user.id])).rows;
    assert.deepEqual(ended.map((r) => Number(r.points)), [0]);
    ok(await card(g, w), 'yeniden kart');
    assert.equal(Number((await pair(g, w)).points), PTS(CARD.price));
    // My data copy has it, both ways.
    const copy = ok(await call('GET', '/api/me/export', null, w.session), 'kopya');
    assert.equal(copy.guard.guardMe.length, 2);
  });

  test('engelli kişiye kart gitmez; kendine kart olmaz', async () => {
    const g = await person('Engellenen Koruyan', 50_000);
    const w = await person('Engelleyen');
    ok(await call('POST', '/api/block', { to: g.user.id }, w.session), 'engelle');
    refused(await card(g, w), 403);
    refused(await call('POST', '/api/gifts/send', { to: g.user.id, giftId: GUARD_CARD, count: 1, ref: `k${rnd(10)}`, price: CARD.price }, g.session), 400, /Kendine/);
    assert.equal(await pair(g, w), undefined);
  });
});
