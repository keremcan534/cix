// What a popular profile costs to read (audit, Dec 2026). A host with 40,000 followers and 300,000 received gifts:
//   - GET /api/user counted Takipçi and Takip one way by visiting every follower; now they are the totals less the
//     friends (profiles.mjs), which holds while no follow row is left with an erased account: a follow racing the
//     erasure waits for it and is refused, the erasure waits for a follow under way and takes it too, and migration
//     224 removes any such row from before;
//   - a full profile open summed every gift ever received twice (the count in GET /api/user, the wall in the Vitrin the
//     app reads with it); others now see a count kept up to ten minutes (LEVELS_CACHE_MS × 10), counted again for a
//     viewer who gave a gift since and for the owner;
//   - Yakınlık (GET /api/me/hearts) summed a year of gifts, paid items and chat days on every read; an answer is kept
//     two minutes (HEARTS_CACHE_MS), and a block or a deleted account still leaves it at once.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await fn()) return true;
  return false;
};
/** How many statements of this database wait for a lock. */
const waiting = async () => Number((await q("SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rows[0].n);
const follows = async (a, b) => (await q('SELECT 1 FROM follows WHERE follower = $1 AND followee = $2', [a.user.id, b.user.id])).rowCount;
const profile = async (who, of, extra = '') => (await ok(call('GET', `/api/user?id=${of.user.id}${extra}`, null, who.session), 'profil')).user;
const topUp = (who, amount = 5000) => ok(call('POST', '/api/wallet/test-topup', { amount, ref: rnd(6) }, who.session), 'yükleme');
/** A gift of `giftId` (g4 Pasta: 200 coins, g5 Taç: 500); `count` one of the counts the app offers (1, 5, 10 …). */
const gift = (from, to, giftId = 'g4', count = 1) => ok(call('POST', '/api/gifts/send', { to: to.user.id, giftId, count, ref: rnd(8) }, from.session), 'hediye');
const hearts = async (who) => (await ok(call('GET', '/api/me/hearts', null, who.session), 'kalpler')).hearts;

describe('Takip ve hesap silme yarışı', () => {
  test('silinmekte olan hesaba takip onu bekler ve reddedilir; satır kalmaz', async () => {
    const fan = await signUp('Geç Takipçi');
    const leaving = await signUp('Giden Hesap');
    const c = await h.sql.connect();
    let follow;
    try {
      await c.query('BEGIN');
      // DELETE /api/me half way: the account locked and marked, its follows gone, not yet committed.
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [leaving.user.id]);
      await c.query('UPDATE users SET deleted_at = now() WHERE id = $1', [leaving.user.id]);
      await c.query('DELETE FROM follows WHERE follower = $1 OR followee = $1', [leaving.user.id]);
      follow = call('POST', '/api/follow', { to: leaving.user.id }, fan.session);
      assert.ok(await until(async () => (await waiting()) > 0), 'takip silmeyi bekler');
    } finally {
      await c.query('COMMIT');
      c.release();
    }
    const [st, j] = await follow;
    assert.equal(st, 404, j.error);
    assert.equal(await follows(fan, leaving), 0, 'silinen hesaba takip satırı kalmaz');
  });

  test('silme, sürmekte olan takibi bekler ve onu da siler', async () => {
    const fan = await signUp('Son Takipçi');
    const leaving = await signUp('Son Giden');
    // No phone, user name or device key (a Google account): its erasure changes no key column of its row, so only the
    // erasure's own lock makes it wait for the follow.
    await q('UPDATE users SET device_key_hash = NULL, phone = NULL, username = NULL WHERE id = $1', [leaving.user.id]);
    const c = await h.sql.connect();
    let erase;
    let done = false;
    try {
      await c.query('BEGIN');
      // POST /api/follow half way: both rows locked for the row's keys, the row written, not yet committed.
      await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR KEY SHARE', [[fan.user.id, leaving.user.id]]);
      await c.query('INSERT INTO follows (follower, followee) VALUES ($1, $2)', [fan.user.id, leaving.user.id]);
      erase = call('DELETE', '/api/me', null, leaving.session).finally(() => (done = true));
      // Either it waits for the follow, or (the race) it finishes without seeing it.
      await until(async () => done || (await waiting()) > 0);
    } finally {
      await c.query('COMMIT');
      c.release();
    }
    const [st, j] = await erase;
    assert.equal(st, 200, j.error);
    assert.equal(await follows(fan, leaving), 0, 'takip satırı silinen hesapla gider');
  });

  test('224: silinmiş hesapla kalmış takip satırları gider; profil sayıları doğru', async () => {
    const a = await signUp('Kalan A');
    const b = await signUp('Kalan B');
    const fan = await signUp('Kalan Takipçi');
    const gone = await signUp('Eski Giden');
    for (const [x, y] of [[a, b], [b, a], [fan, a], [a, gone], [gone, a]]) await ok(call('POST', '/api/follow', { to: y.user.id }, x.session), 'takip');
    await ok(call('DELETE', '/api/me', null, gone.session), 'hesap silinir');
    // Rows such a race left before this change.
    await q('INSERT INTO follows (follower, followee) VALUES ($1, $2), ($2, $1)', [gone.user.id, a.user.id]);
    const migration = readFileSync(new URL('../migrations/224_takip_sayilari.sql', import.meta.url), 'utf8');
    await q(migration);
    await q(migration);
    assert.equal((await q('SELECT 1 FROM follows WHERE follower = $1 OR followee = $1', [gone.user.id])).rowCount, 0, 'silinen hesabın satırı yok');
    assert.equal(await follows(a, b) + (await follows(b, a)) + (await follows(fan, a)), 3, 'diğer takipler kalır');
    const u = await profile(fan, a);
    assert.deepEqual(
      { followers: u.followers, following: u.following, oneWay: u.oneWay, friends: u.friends },
      { followers: 2, following: 1, oneWay: { followers: 1, following: 0 }, friends: 1 },
    );
  });
});

describe('Popüler profilin hediye sayısı', () => {
  const wall = async (who, of) => (await ok(call('GET', `/api/user/showcase?id=${of.user.id}`, null, who.session), 'vitrin')).gifts;

  test('başkası saklanan sayıyı görür, Vitrin de; kendi hediyesi hemen görünür; sahibi taze okur; kart sayıyı istemez', async () => {
    const giver = await signUp('Hediye Veren');
    const star = await signUp('Hediye Alan');
    const viewer = await signUp('Profile Bakan');
    const other = await signUp('Başka Bakan');
    await topUp(giver);
    await topUp(viewer);
    await gift(giver, star);
    assert.equal((await profile(viewer, star)).giftsReceived, 1);
    await gift(giver, star);
    // A full open: GET /api/user and the Vitrin, neither counts the host's gifts again.
    assert.equal((await profile(viewer, star)).giftsReceived, 1, 'başkasına saklanan sayı');
    assert.deepEqual(await wall(viewer, star), [{ id: 'g4', count: 1 }], 'başkasına saklanan Vitrin');
    assert.equal((await profile(star, star)).giftsReceived, 2, 'kendi profilim taze');
    assert.deepEqual(await wall(star, star), [{ id: 'g4', count: 2 }], 'kendi Vitrinim taze');
    assert.equal((await profile(viewer, star)).giftsReceived, 2, 'sahibinin okuması saklananı yeniler');
    await gift(giver, star, 'g4', 5);
    assert.equal((await profile(viewer, star)).giftsReceived, 2, 'başkasının hediyesi saklanan sayıda yok');
    // My own gift: the app reads the profile and the Vitrin again together, and both have it (and the others' since).
    await gift(viewer, star, 'g5');
    const [mine, myWall] = await Promise.all([profile(viewer, star), wall(viewer, star)]);
    assert.equal(mine.giftsReceived, 8, 'kendi hediyem hemen sayılır');
    assert.deepEqual(myWall, [{ id: 'g4', count: 7 }, { id: 'g5', count: 1 }], 'Vitrin de');
    // Counted once for my gift: the next opens are kept again.
    await gift(giver, star);
    assert.equal((await profile(viewer, star)).giftsReceived, 8, 'hediyemden sonra yine saklanan');
    assert.deepEqual(await wall(viewer, star), [{ id: 'g4', count: 7 }, { id: 'g5', count: 1 }]);
    assert.equal((await profile(other, star)).giftsReceived, 8, 'herkese aynı saklanan sayı');
    assert.equal('giftsReceived' in (await profile(viewer, star, '&card=1')), false);
  });

  test('aynı anda açan çok kişi aynı sayıyı görür', async () => {
    const giver = await signUp('Kalabalık Veren');
    const star = await signUp('Kalabalık Yayıncı');
    const fans = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => signUp(`Kalabalık ${n}`)));
    await topUp(giver);
    await gift(giver, star, 'g4', 5);
    await topUp(fans[0]);
    await gift(fans[0], star, 'g5');
    const seen = await Promise.all(fans.flatMap((f) => [profile(f, star).then((u) => u.giftsReceived), wall(f, star)]));
    for (let i = 0; i < seen.length; i += 2) {
      assert.equal(seen[i], 6);
      assert.deepEqual(seen[i + 1], [{ id: 'g4', count: 5 }, { id: 'g5', count: 1 }]);
    }
  });
});

describe('Yakınlık', () => {
  test('cevap saklanır; engel ve silinen hesap saklanan cevaptan da hemen çıkar', async () => {
    const me = await signUp('Kalp Saklayan');
    const [a, b, c] = [await signUp('Kalp A'), await signUp('Kalp B'), await signUp('Kalp C')];
    await topUp(me);
    await gift(me, a);
    await gift(me, b, 'g5');
    await gift(me, c, 'g4', 5);
    const first = [
      { id: c.user.id, points: 1000, level: 1 },
      { id: b.user.id, points: 500, level: 1 },
      { id: a.user.id, points: 200, level: 0 },
    ];
    assert.deepEqual(await hearts(me), first);
    await gift(me, a);
    assert.deepEqual(await hearts(me), first, 'birkaç dakikalık cevap saklanır');
    await ok(call('POST', '/api/block', { to: me.user.id, block: true }, a.session), 'engel');
    assert.deepEqual(await hearts(me), first.slice(0, 2), 'engel hemen çıkarır');
    await ok(call('DELETE', '/api/me', null, c.session), 'hesap silinir');
    assert.deepEqual(await hearts(me), first.slice(1, 2), 'silinen hesap hemen çıkar');
  });
});
