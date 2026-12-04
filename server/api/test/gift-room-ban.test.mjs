// Gifts and room bans (gifts.mjs, backpack.mjs): someone banned from a server room can't send a gift there (paid or
// from Çantam), so nothing of theirs reaches its stage, rocket, PK or the country-wide banner; a retry of a gift that
// went through before the ban still gets its replay. Being absent from the room is no reason to refuse (presence lags
// joins). Also: a Çantam send's ref never reads as a paid gift's replay, and a store purchase's ledger ref is a
// server ref a client can't take first (purchases.mjs). Against a real Postgres.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { GIFTS, ROOM_ANIMS } from '../catalog.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, code, what = '') => {
  const [st, j] = await p;
  assert.equal(st, code, `${what}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const KALP = GIFTS.get('g2');
const me = async (who) => (await ok(call('GET', '/api/me', null, who.session), 'ben')).user;
const roomOf = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session), 'oda')).room.id;
const ban = (owner, room, who, minutes = null) => ok(call('POST', '/api/rooms/ban', { room, user: who.user.id, minutes }, owner.session), 'oda yasağı');
const unban = (owner, room, who) => ok(call('POST', '/api/rooms/unban', { room, user: who.user.id }, owner.session), 'yasak kalktı');
const paid = (who, to, room, ref = rnd(8), body = {}) => call('POST', '/api/gifts/send', { to: to.user.id, giftId: 'g2', count: 1, price: KALP.price, room, ref, ...body }, who.session);
const bag = (who, to, room, ref = rnd(8)) => call('POST', '/api/backpack/send', { to: to.user.id, giftId: 'g2', count: 1, room, ref }, who.session);
const events = async (who) => (await q('SELECT count(*)::int AS n FROM gift_events WHERE sender = $1', [who.user.id]))[0].n;
const coinRows = async (who, ref) => (await q("SELECT count(*)::int AS n FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [who.user.id, ref]))[0].n;
const fuel = async (room, who) => (await q('SELECT count(*)::int AS n FROM room_rocket_fuel WHERE room_id = $1 AND user_id = $2', [room, who.user.id]))[0].n;
const pkRows = async (who) => (await q('SELECT count(*)::int AS n FROM room_pk_gifts WHERE sender = $1', [who.user.id]))[0].n;
/** A Kalp in the backpack, put in as the call task would (backpack_moves 'call_task'). */
async function giveKalp(who, n = 1) {
  await q("INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref) VALUES ($1, 'g2', $2, 'call_task', $3)", [who.user.id, n, `test:${rnd(6)}`]);
  await q("INSERT INTO backpack_items (user_id, gift_id, count) VALUES ($1, 'g2', $2) ON CONFLICT (user_id, gift_id) DO UPDATE SET count = backpack_items.count + EXCLUDED.count", [who.user.id, n]);
}
const kalpCount = async (who) => Number((await q("SELECT count FROM backpack_items WHERE user_id = $1 AND gift_id = 'g2'", [who.user.id]))[0]?.count ?? 0);

describe('Odadan çıkarılan hediye gönderemez', () => {
  test('ücretli hediye: yasaklıya 403, jeton düşmez, roket ve PK yok; yasaktan önceki gönderimin tekrarı tekrar olarak döner', async () => {
    const owner = await signUp('Oda Sahibi Selin');
    const x = await signUp('Yasaklı Kerem');
    const host = await signUp('Yayıncı Defne');
    const room = await roomOf(owner);
    await h.credit(x.user.id, KALP.price * 5);

    const before = rnd(8);
    const first = await ok(paid(x, host, room, before), 'yasaktan önce');
    assert.equal(first.replay, false);
    await ban(owner, room, x);
    const coins = (await me(x)).coins;
    const diamonds = (await me(host)).diamonds;
    const fuelBefore = await fuel(room, x);
    const pkBefore = await pkRows(x);

    // A retry of the send that went through before the ban: its replay, nothing moves.
    const again = await ok(paid(x, host, room, before), 'tekrar');
    assert.deepEqual([again.replay, again.total], [true, KALP.price]);

    // A new send into the room (by its id, and by its LiveKit name): refused with a Turkish sentence, nothing moves.
    for (const where of [room, `oda-${room}`]) {
      const ref = rnd(8);
      const j = await refused(paid(x, host, where, ref), 403, 'yasaklı gönderim');
      assert.match(j.error, /odadan çıkarıldığın için/);
      assert.equal(await coinRows(x, ref), 0, 'harcama satırı yok');
    }
    assert.equal((await me(x)).coins, coins, 'jeton düşmedi');
    assert.equal((await me(host)).diamonds, diamonds, 'elmas gelmedi');
    assert.equal(await events(x), 1, 'yeni hediye olayı yok');
    assert.equal(await fuel(room, x), fuelBefore, 'roket yakıtı eklenmedi');
    assert.equal(await pkRows(x), pkBefore, 'PK puanı eklenmedi');

    // The same person may still send outside that room (a profile) and in another room.
    const other = await roomOf(await signUp('Başka Oda Sahibi'));
    await ok(paid(x, host, other), 'başka odada');
    await ok(paid(x, host, null), 'profilden');

    // A ban that ended (lifted) lets them send again.
    await unban(owner, room, x);
    await ok(paid(x, host, room), 'yasak kalkınca');
  });

  test('süreli çıkarma bitince gönderim açılır; odada olmamak gönderimi engellemez', async () => {
    const owner = await signUp('Süreli Oda Sahibi');
    const x = await signUp('Süreli Çıkan');
    const host = await signUp('Süreli Yayıncı');
    const room = await roomOf(owner);
    await h.credit(x.user.id, KALP.price * 3);
    // Never joined this room: still allowed (presence lags a join; the gift sheet sends during reconnects).
    await ok(paid(x, host, room), 'odada değil, yasaklı da değil');
    await ban(owner, room, x, 5);
    await refused(paid(x, host, room), 403, 'süreli çıkarma');
    await q("UPDATE room_bans SET until = now() - interval '1 second' WHERE room_id = $1 AND user_id = $2", [room, x.user.id]);
    await ok(paid(x, host, room), 'süre bitti');
  });

  test('aynı anda yasaklı aynı istek: hepsi 403, hiçbir şey taşınmaz', async () => {
    const owner = await signUp('Yarış Oda Sahibi');
    const x = await signUp('Yarış Yasaklı');
    const host = await signUp('Yarış Yayıncı');
    const room = await roomOf(owner);
    await h.credit(x.user.id, KALP.price * 4);
    await ban(owner, room, x);
    const ref = rnd(8);
    const all = await Promise.all([1, 2, 3, 4].map(() => paid(x, host, room, ref)));
    assert.deepEqual(all.map(([st]) => st), [403, 403, 403, 403]);
    assert.equal((await me(x)).coins, KALP.price * 4);
    assert.equal(await events(x), 0);
  });

  test('Çantam: yasaklıya 403, çanta adedi düşmez; yasaktan önceki gönderimin tekrarı döner', async () => {
    const owner = await signUp('Çanta Oda Sahibi');
    const x = await signUp('Çanta Yasaklı');
    const host = await signUp('Çanta Yayıncı');
    const room = await roomOf(owner);
    await giveKalp(x, 2);
    const before = rnd(8);
    const first = await ok(bag(x, host, room, before), 'yasaktan önce');
    assert.equal(first.replay, false);
    await ban(owner, room, x);
    const again = await ok(bag(x, host, room, before), 'tekrar');
    assert.equal(again.replay, true);
    const j = await refused(bag(x, host, room), 403, 'yasaklı çanta gönderimi');
    assert.match(j.error, /odadan çıkarıldığın için/);
    assert.equal(await kalpCount(x), 1, 'adet düşmedi');
    assert.equal(await events(x), 1);
    assert.equal((await me(host)).diamonds, KALP.price, 'yalnızca ilk gönderimin elması');
    await unban(owner, room, x);
    await ok(bag(x, host, room), 'yasak kalkınca');
    assert.equal(await kalpCount(x), 0);
  });
});

describe('Odadan çıkarılan animasyon da gönderemez', () => {
  const anim = (who, room, ref = rnd(8)) => call('POST', '/api/rooms/animation', { room, animationId: 'an-coin-rain', ref }, who.session);
  const animRows = async (who) => (await q('SELECT count(*)::int AS n FROM room_animations WHERE sender = $1', [who.user.id]))[0].n;
  test('yasaklıya 403, jeton düşmez; yasaktan önceki animasyonun tekrarı döner; yasak kalkınca açılır', async () => {
    const owner = await signUp('Animasyon Oda Sahibi');
    const x = await signUp('Animasyon Yasaklı');
    const room = await roomOf(owner);
    const price = ROOM_ANIMS.get('an-coin-rain').price;
    await h.credit(x.user.id, price * 3);
    const before = rnd(8);
    const first = await ok(anim(x, room, before), 'yasaktan önce');
    assert.equal(first.replay, false);
    await ban(owner, room, x);
    const coins = (await me(x)).coins;
    const again = await ok(anim(x, room, before), 'tekrar');
    assert.deepEqual([again.replay, again.eventId], [true, first.eventId]);
    for (const where of [room, `oda-${room}`]) {
      const ref = rnd(8);
      const j = await refused(anim(x, where, ref), 403, 'yasaklı animasyon');
      assert.match(j.error, /odadan çıkarıldığın için/);
      assert.equal(await coinRows(x, ref), 0, 'harcama satırı yok');
    }
    assert.equal((await me(x)).coins, coins, 'jeton düşmedi');
    assert.equal(await animRows(x), 1, 'yeni animasyon yok');
    await unban(owner, room, x);
    await ok(anim(x, room), 'yasak kalkınca');
    assert.equal(await animRows(x), 2);
  });
});

describe('Çantam: kilitleri beklerken biten kopyanın tekrarı', () => {
  // Copy A of a send started before the ban and commits after it; retry B of the same ref arrived after the ban while A
  // was in flight (past sentOf, waiting on the account locks). B gets A's replay, not a 403.
  const waiting = async () => Number((await h.sql.query("SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rows[0].n);
  const until = async (n) => {
    for (let i = 0; i < 400; i++) {
      if ((await waiting()) >= n) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail(`${n} bekleyen kilit görülmedi`);
  };
  test('yasak, iki kopya arasında gelirse ikinci kopya tekrarını alır', async () => {
    const owner = await signUp('Yarış Çanta Oda Sahibi');
    const x = await signUp('Yarış Çanta Gönderen');
    const host = await signUp('Yarış Çanta Yayıncı');
    const room = await roomOf(owner);
    await giveKalp(x, 2);
    const ref = rnd(8);
    // Hold the bag row: A passes its checks under the account locks, then waits here.
    const hold = await h.sql.connect();
    let a;
    let b;
    try {
      await hold.query('BEGIN');
      await hold.query("SELECT 1 FROM backpack_items WHERE user_id = $1 AND gift_id = 'g2' FOR UPDATE", [x.user.id]);
      a = bag(x, host, room, ref);
      await until(1);
      // B waits on the account rows A holds.
      b = bag(x, host, room, ref);
      await until(2);
      // The ban as the room's ban route writes it. The route, and the row's foreign key check, would wait on the account
      // A holds, so it is written here without the key check (the user and room exist).
      const w = await h.sql.connect();
      try {
        await w.query('SET session_replication_role = replica');
        await w.query('INSERT INTO room_bans (room_id, user_id, until, by_user) VALUES ($1, $2, NULL, $3)', [room, x.user.id, owner.user.id]);
        await w.query('RESET session_replication_role');
      } finally {
        w.release();
      }
      await hold.query('COMMIT');
    } finally {
      hold.release();
    }
    const [ja, jb] = [await ok(a, 'ilk kopya'), await ok(b, 'ikinci kopya')];
    assert.deepEqual([ja.replay, jb.replay, jb.total], [false, true, KALP.price]);
    assert.equal(await kalpCount(x), 1, 'bir kez düştü');
    assert.equal(await events(x), 1);
  });
});

describe('Çantam isteğinin kimliği ücretli hediyenin tekrarı sayılmaz', () => {
  test('aynı ref ile ücretli gönderim 409; jeton düşmez, yeni olay yok', async () => {
    const owner = await signUp('Ref Oda Sahibi');
    const x = await signUp('Ref Gönderen');
    const host = await signUp('Ref Yayıncı');
    const room = await roomOf(owner);
    await giveKalp(x);
    await h.credit(x.user.id, KALP.price * 2);
    const ref = rnd(8);
    await ok(bag(x, host, room, ref), 'çantadan');
    const coins = (await me(x)).coins;
    const diamonds = (await me(host)).diamonds;
    const j = await refused(paid(x, host, room, ref), 409, 'aynı ref ücretli');
    assert.equal(j.error, 'Geçersiz istek kimliği');
    assert.equal((await me(x)).coins, coins, 'jeton düşmedi');
    assert.equal((await me(host)).diamonds, diamonds);
    assert.equal(await events(x), 1);
    assert.equal(await coinRows(x, ref), 0);
    // A paid gift's own retry is still its replay.
    const ref2 = rnd(8);
    await ok(paid(x, host, room, ref2), 'ücretli');
    assert.equal((await ok(paid(x, host, room, ref2), 'ücretli tekrar')).replay, true);
  });
});

describe('Mağaza alımının defter kimliği sunucunun', () => {
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  test('eski biçimdeki kimliği önceden kullanan istemci alımı engelleyemez; ":" içeren kimlik istemciden 400', async () => {
    const u = await signUp('Alıcı Mert');
    const tx = rnd(10);
    // The ref an older server would have given this purchase, taken first by a Çevir of the user's own.
    const oldRef = `buy_${sha(`test:${tx}`).slice(0, 40)}`;
    await h.credit(u.user.id, 1000, { currency: 'diamond' });
    await ok(call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 1000, ref: oldRef }, u.session), 'eski biçim ref ile Çevir');
    const p = await ok(call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_1000', transactionId: tx }, u.session), 'satın alma');
    assert.equal(p.replay, false);
    const row = await q("SELECT ref FROM ledger WHERE user_id = $1 AND currency = 'coin' AND detail->>'transaction' = $2", [u.user.id, tx]);
    assert.deepEqual(row.map((r) => r.ref), [`buy:${sha(`test:${tx}`).slice(0, 40)}`]);
    // Its retry is found by the purchases row (as a purchase written with an old 'buy_' ref is: the ref isn't read).
    const again = await ok(call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_1000', transactionId: tx }, u.session), 'tekrar');
    assert.equal(again.replay, true);
    // The new form can't come from a client.
    const [st] = await call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 1000, ref: `buy:${sha(`test:${rnd(10)}`).slice(0, 40)}` }, u.session);
    assert.equal(st, 400);
  });

});
