// Sınırsız bağ (owners, 23 Dec 2026): two people may have every family kind (Kardeş … Kanka) with each other at the
// same time, each its own bond (coins, points, level, drop, end), against a real Postgres. İlişki (Çift) stays as it
// was: one per person, and it stands alone between the two.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ BOND_SWEEP_MS: '300' });
const { call } = h;
const q = async (text, params) => (await h.sql.query(text, params)).rows;
const KIN = ['kardes', 'baci', 'agabey', 'abla', 'yenge', 'enishte', 'kanka'];
const PRICE = { kardes: 1000, baci: 1000, agabey: 1000, abla: 1000, yenge: 1000, enishte: 1000, kanka: 500 };
const ALL = KIN.reduce((n, k) => n + PRICE[k], 0);

const signUp = async (name) => {
  const u = await h.signUp(name);
  await q("UPDATE users SET birth_date = '1995-05-05', created_at = now() - interval '10 days' WHERE id = $1", [u.user.id]);
  return u;
};
const wallet = async (s) => (await call('GET', '/api/me', null, s))[1].user;
const topUp = async (s, amount) => {
  for (const pack of [10000, 5000, 1000]) {
    for (; amount >= pack; amount -= pack) assert.equal((await call('POST', '/api/wallet/test-topup', { amount: pack, ref: rnd(6) }, s))[0], 200);
  }
};
const ask = (s, to, kind, ref = rnd(6)) => call('POST', '/api/bonds/request', { to, kind, ref, price: PRICE[kind] }, s);
const answer = (s, id, accept = true) => call('POST', '/api/bonds/respond', { id, accept }, s);
const send = (s, to, giftId, count, price, more = {}) => call('POST', '/api/gifts/send', { to, giftId, count, price, place: 'profile', ref: rnd(6), ...more }, s);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what ?? ''} ${j.error ?? ''}`);
  return j;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const v = await fn();
    if (v) return v;
  }
  assert.fail(`beklenen olmadı: ${what}`);
}
async function pairOf(coins = 20000) {
  const [a, b] = await Promise.all([signUp('Ayşe'), signUp('Burak')]);
  await topUp(a.session, coins);
  return { a, b };
}
/** Bonds of the given kinds between two new people. → { a, b, ids: { kind: id } } */
async function bonded(kinds, coins = 20000) {
  const { a, b } = await pairOf(coins);
  const ids = {};
  for (const k of kinds) {
    ids[k] = (await ok(ask(a.session, b.user.id, k), k)).bond.id;
    await ok(answer(b.session, ids[k]), k);
  }
  return { a, b, ids };
}
const rowsOf = async (ids) => Object.fromEntries((await q('SELECT * FROM bonds WHERE id = ANY($1::bigint[])', [Object.values(ids)])).map((r) => [r.kind, r]));

describe('Sınırsız bağ: aynı iki kişi arasında her tür', () => {
  test('yedi tür de istenir ve kabul edilir; her biri jetonunu bir kez tutar, bir kez öder', async () => {
    const { a, b } = await pairOf();
    const sent = {};
    for (const k of KIN) sent[k] = (await ok(ask(a.session, b.user.id, k), k)).bond.id;
    assert.equal((await wallet(a.session)).coins, 20000 - ALL, 'yedi isteğin jetonu bekler');
    const waiting = (await call('GET', '/api/bonds/requests', null, b.session))[1].incoming;
    assert.deepEqual(waiting.map((x) => x.kind).sort(), [...KIN].sort());
    for (const k of KIN) await ok(answer(b.session, sent[k]), k);
    assert.equal((await wallet(a.session)).coins, 20000 - ALL);
    assert.equal((await wallet(b.session)).diamonds, ALL, 'her bağın hediyesi elmas olur');
    const mine = (await call('GET', '/api/bonds', null, a.session))[1];
    assert.equal(mine.total, 7);
    assert.deepEqual(mine.bonds.map((x) => x.kind).sort(), [...KIN].sort());
    assert.ok(mine.bonds.every((x) => x.partner.id === b.user.id));
    // The gift carries the panel's name of the gift (custom-gifts), as the ledger of every other gift does.
    const labels = (await q("SELECT reason FROM ledger WHERE user_id = $1 AND ref LIKE 'bond:%'", [b.user.id])).map((r) => r.reason);
    assert.equal(labels.length, 7);
    assert.ok(labels.some((l) => /\(Kanka bağı\)/.test(l)), labels.join(' | '));
  });

  test('aynı türden ikincisi olmaz: bekleyen ya da süren aynı tür reddedilir, jeton oynamaz', async () => {
    const { a, b } = await pairOf();
    await topUp(b.session, 5000);
    const first = await ok(ask(a.session, b.user.id, 'kanka'));
    const before = (await wallet(a.session)).coins;
    const [st, j] = await ask(a.session, b.user.id, 'kanka');
    assert.equal(st, 409);
    assert.match(j.error, /bekleyen/);
    assert.equal((await ask(b.session, a.user.id, 'kanka'))[0], 409, 'karşı taraf da aynı türü isteyemez: gelen isteği cevaplar');
    await ok(answer(b.session, first.bond.id));
    const [st2, j2] = await ask(a.session, b.user.id, 'kanka');
    assert.deepEqual([st2, j2.code, j2.kind, j2.error], [409, 'bond_active', 'kanka', 'Aranızda Kanka bağı var']);
    assert.equal((await wallet(a.session)).coins, before);
    assert.equal((await wallet(b.session)).coins, 5000);
  });

  test('birinin reddi, geri alınması ya da süresinin dolması yalnız kendi jetonunu iade eder; öbürleri sürer', async () => {
    const { a, b } = await pairOf();
    const id = {};
    for (const k of ['kardes', 'abla', 'yenge', 'kanka']) id[k] = (await ok(ask(a.session, b.user.id, k), k)).bond.id;
    const held = (await wallet(a.session)).coins;
    assert.equal(held, 20000 - 3500);
    await ok(answer(b.session, id.kardes, false));
    assert.equal((await wallet(a.session)).coins, held + 1000);
    await ok(call('POST', '/api/bonds/withdraw', { id: id.abla }, a.session));
    assert.equal((await wallet(a.session)).coins, held + 2000);
    await q("UPDATE bonds SET expires_at = now() - interval '1 minute' WHERE id = $1", [id.yenge]);
    await until(async () => (await wallet(a.session)).coins === held + 3000, 'süresi dolanın jetonu döndü');
    await ok(answer(b.session, id.kanka));
    assert.equal((await wallet(a.session)).coins, held + 3000);
    assert.equal((await wallet(b.session)).diamonds, 500);
    // A refused kind may be asked for again at once.
    await ok(ask(a.session, b.user.id, 'kardes'));
  });

  // The owners' rule (23 Dec 2026): an ordinary gift goes to the pair's highest bond, a full one passes it on.
  const FULL = 45000;
  const plainGift = async () => {
    const [g] = (await call('GET', '/api/catalog?gifts=2&family=1'))[1].gifts.filter((x) => !x.bond && !x.id.startsWith('bag-') && x.price >= 100 && x.price <= 1000 && !x.minSvip && !x.minRank && !x.soon);
    assert.ok(g, 'sıradan bir hediye');
    return g;
  };
  // Quiet for some days, tonight's drop already worked out: the sweep (every 300 ms here) takes nothing between this and
  // the test's next step. A test that wants the drop sets decayed_on to NULL itself, once everything is in place.
  const quiet = (ids, days = 3) =>
    q("UPDATE bonds SET gift_day = gift_day - $2::int, decayed_on = (now() AT TIME ZONE 'Europe/Istanbul')::date WHERE id = ANY($1::bigint[])", [Object.values(ids), days]);
  const today = async (ids) => Object.fromEntries((await q("SELECT kind, gift_day = (now() AT TIME ZONE 'Europe/Istanbul')::date AS t FROM bonds WHERE id = ANY($1::bigint[])", [Object.values(ids)])).map((r) => [r.kind, r.t]));

  test('sıradan hediye yalnız en yüksek bağa yazılır; o gün yalnız puan alan bağ korunur', async () => {
    const { a, b, ids } = await bonded(['kardes', 'kanka', 'abla']);
    const g = await plainGift();
    await q('UPDATE bonds SET gift_coins = 30000 WHERE id = $1', [ids.kanka]);
    await quiet(ids);
    await ok(send(a.session, b.user.id, g.id, 1, g.price));
    const r = await rowsOf(ids);
    assert.deepEqual([r.kanka, r.kardes, r.abla].map((x) => Number(x.gift_coins)), [30000 + g.price, 1000, 1000]);
    assert.deepEqual(await today(ids), { kanka: true, kardes: false, abla: false });
  });

  test('puan da eşitse eski bağ önde', async () => {
    const { a, b, ids } = await bonded(['yenge', 'baci']);
    const g = await plainGift();
    await ok(send(b.session, a.user.id, g.id, 1, g.price).then(async (x) => (x[0] === 200 ? x : (await topUp(b.session, 1000), send(b.session, a.user.id, g.id, 1, g.price)))));
    const r = await rowsOf(ids);
    assert.deepEqual([r.yenge, r.baci].map((x) => Number(x.gift_coins)), [1000 + g.price, 1000]);
  });

  test('bağın kendi hediyesi, başka bağ daha yüksekken de yalnız kendi bağına yazılır', async () => {
    const { a, b, ids } = await bonded(['kardes', 'kanka']);
    await q('UPDATE bonds SET gift_coins = 90000 WHERE id = $1', [ids.kardes]);
    await quiet(ids);
    await ok(send(a.session, b.user.id, 'bag-kanka', 5, 500));
    const r = await rowsOf(ids);
    assert.deepEqual([r.kanka, r.kardes].map((x) => Number(x.gift_coins)), [500 + 2500, 90000]);
    assert.equal(r.kanka.level, 3, '30 puan Lv.3');
    assert.deepEqual(await today(ids), { kanka: true, kardes: false });
    // A kind they don't have goes as a request first.
    const [st, j] = await send(a.session, b.user.id, 'bag-abla', 1, 1000);
    assert.deepEqual([st, j.code, j.kind], [409, 'bond_needed', 'abla']);
  });

  test('en yüksek bağ son seviyeye dolunca hediyenin kalanı sıradakine geçer, jeton kaybolmaz; dolu bağ o gün düşmez', async () => {
    const { a, b, ids } = await bonded(['kardes', 'kanka', 'abla']);
    const g = await plainGift();
    // Kardeş lacks 1 point (40 coins after what it lost and talked), Kanka comes next, Abla last.
    await q('UPDATE bonds SET gift_coins = ($2::bigint + 5 - 3) * 100 - 40, points_lost = 5, talk_points = 3 WHERE id = $1', [ids.kardes, FULL]);
    await q('UPDATE bonds SET gift_coins = 20000 WHERE id = $1', [ids.kanka]);
    await quiet(ids);
    await ok(send(a.session, b.user.id, g.id, 1, g.price));
    let r = await rowsOf(ids);
    assert.deepEqual([r.kardes, r.kanka, r.abla].map((x) => Number(x.gift_coins)), [(FULL + 2) * 100, 20000 + g.price - 40, 1000]);
    assert.equal(r.kardes.level, 20);
    assert.deepEqual(await today(ids), { kardes: true, kanka: true, abla: false });
    // Full already: the whole gift goes on to the next, and the full one keeps its day.
    await quiet(ids);
    await ok(send(a.session, b.user.id, g.id, 1, g.price));
    r = await rowsOf(ids);
    assert.deepEqual([r.kardes, r.kanka, r.abla].map((x) => Number(x.gift_coins)), [(FULL + 2) * 100, 20000 + 2 * g.price - 40, 1000]);
    assert.deepEqual(await today(ids), { kardes: true, kanka: true, abla: false });
    // All full: the highest one takes it, as a single bond does.
    await q('UPDATE bonds SET gift_coins = 4500000 WHERE id = ANY($1::bigint[])', [[ids.kanka, ids.abla]]);
    await q('UPDATE bonds SET gift_coins = 4600000 WHERE id = $1', [ids.abla]);
    await ok(send(a.session, b.user.id, g.id, 1, g.price));
    r = await rowsOf(ids);
    assert.deepEqual([r.kanka, r.abla].map((x) => Number(x.gift_coins)), [4500000, 4600000 + g.price]);
  });

  test('gece her bağ kendi puanından düşer, o gün puan alan düşmez; sessiz kalan bağ biter, öteki sürer', async () => {
    const { a, b, ids } = await bonded(['agabey', 'yenge', 'kanka']);
    const g = await plainGift();
    await q('UPDATE bonds SET gift_coins = 100000 WHERE id = $1', [ids.agabey]);
    await q('UPDATE bonds SET gift_coins = 50000 WHERE id = $1', [ids.yenge]);
    await quiet(ids);
    await ok(send(a.session, b.user.id, g.id, 1, g.price));
    await quiet({ kanka: ids.kanka }, 40);
    await q('UPDATE bonds SET decayed_on = NULL WHERE id = ANY($1::bigint[])', [Object.values(ids)]);
    const r = await until(async () => {
      const x = await rowsOf(ids);
      return Number(x.yenge.points_lost) > 0 && x.kanka.status === 'ended' && x.agabey.decayed_on ? x : null;
    }, 'gece düşüşü');
    assert.equal(Number(r.agabey.points_lost), 0, 'hediyenin puanını alan bağ düşmez');
    assert.equal(Number(r.yenge.points_lost), 50, '500 puanın %10’u');
    assert.deepEqual([r.kanka.end_reason, r.agabey.status, r.yenge.status], ['idle', 'active', 'active']);
  });

  test('cevap yazmak günde 10 puanı en yüksek dolmamış bağa verir; sınır iki kişi içindir', async () => {
    const { a, b, ids } = await bonded(['agabey', 'yenge', 'kanka']);
    await q('UPDATE bonds SET gift_coins = 4500000 WHERE id = $1', [ids.agabey]);
    const say = async (from, to) => ok(call('POST', '/api/messages', { to: to.user.id, text: 'selam', ref: rnd(6) }, from.session));
    await say(a, b);
    await say(b, a);
    let r = await until(async () => {
      const x = await rowsOf(ids);
      return x.yenge.talk_points ? x : null;
    }, 'sohbet puanı');
    assert.deepEqual([r.agabey, r.yenge, r.kanka].map((x) => x.talk_points), [0, 1, 0]);
    // The pair's 10 of today are used up, on whichever bonds they went to.
    await q("UPDATE bonds SET talk_today = 5, talk_day = (now() AT TIME ZONE 'Europe/Istanbul')::date WHERE id = ANY($1::bigint[])", [[ids.yenge, ids.kanka]]);
    await say(a, b);
    await say(b, a);
    await wait(700);
    r = await rowsOf(ids);
    assert.deepEqual([r.agabey, r.yenge, r.kanka].map((x) => x.talk_points), [0, 1, 0]);
  });

  // The owners' own example: "kadın enişte atıyor erkeğe, erkekte bacım atmalı", with a Kanka between them already.
  test('kadın erkeğe Enişte, erkek kadına Bacı atar; Kanka da varken üçü yan yana sürer, her biri kendi yönünü bilir', async () => {
    const { a, b, ids } = await bonded(['kanka']);
    await topUp(b.session, 10000);
    ids.enishte = (await ok(ask(a.session, b.user.id, 'enishte'))).bond.id;
    ids.baci = (await ok(ask(b.session, a.user.id, 'baci'))).bond.id;
    await ok(answer(b.session, ids.enishte));
    await ok(answer(a.session, ids.baci));
    const seen = async (s) => Object.fromEntries((await ok(call('GET', '/api/bonds', null, s))).bonds.map((x) => [x.kind, x.requester]));
    assert.deepEqual(await seen(a.session), { kanka: true, enishte: true, baci: false });
    assert.deepEqual(await seen(b.session), { kanka: false, enishte: false, baci: true });
    // Each sends its own again, and either may send the other's: the points go to that bond.
    await ok(send(a.session, b.user.id, 'bag-enishte', 1, 1000));
    await ok(send(b.session, a.user.id, 'bag-baci', 5, 1000));
    const r = await rowsOf(ids);
    assert.deepEqual([r.kanka, r.enishte, r.baci].map((x) => Number(x.gift_coins)), [500, 2000, 6000]);
    await ok(call('POST', '/api/bonds/end', { id: ids.enishte }, b.session));
    assert.deepEqual(await seen(a.session), { kanka: true, baci: false });
  });

  test('biri bitince öbürleri sürer; bekleme yalnız biten tür için', async () => {
    const { a, b, ids } = await bonded(['kardes', 'kanka']);
    await ok(call('POST', '/api/bonds/end', { id: ids.kanka }, a.session));
    const left = (await call('GET', '/api/bonds', null, b.session))[1].bonds;
    assert.deepEqual(left.map((x) => x.kind), ['kardes']);
    const [st, j] = await ask(a.session, b.user.id, 'kanka');
    assert.equal(st, 409);
    assert.match(j.error, /Kanka.*7 gün sonra/);
    await ok(ask(a.session, b.user.id, 'abla'), 'başka tür hemen istenir');
  });

  test('engel aralarındaki bağların hepsini bitirir', async () => {
    const { a, b, ids } = await bonded(['kardes', 'abla', 'kanka']);
    await ok(call('POST', '/api/block', { to: b.user.id }, a.session));
    const r = await rowsOf(ids);
    for (const k of Object.keys(ids)) assert.deepEqual([r[k].status, r[k].end_reason], ['ended', 'block'], k);
  });

  test('ilişki tek başınadır: teklif beklerken ve sürerken aile bağı kurulmaz; kabul aradaki bağların hepsini kapatır', async () => {
    const { a, b, ids } = await bonded(['kardes', 'kanka'], 30000);
    const p = await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'cift', ref: rnd(6) }, a.session), 'teklif');
    const [st, j] = await ask(a.session, b.user.id, 'abla');
    assert.equal(st, 409);
    assert.match(j.error, /bekleyen/);
    await ok(answer(b.session, p.bond.id));
    const r = await rowsOf(ids);
    for (const k of Object.keys(ids)) assert.deepEqual([r[k].status, r[k].end_reason], ['ended', 'upgrade'], k);
    const [st2, j2] = await ask(a.session, b.user.id, 'abla');
    assert.deepEqual([st2, j2.code, j2.kind], [409, 'bond_active', 'cift']);
    const [st3, j3] = await send(a.session, b.user.id, 'bag-kanka', 1, 500);
    assert.deepEqual([st3, j3.code, j3.kind], [409, 'bond_kind', 'cift']);
  });

  test('oda işareti: aynı iki kişinin en yüksek bağı önce gelir (eski uygulama ilkini çizer)', async () => {
    const { a, b, ids } = await bonded(['kardes', 'kanka', 'abla']);
    await q('UPDATE bonds SET talk_points = 200, level = 6, level_said = 6 WHERE id = $1', [ids.kanka]);
    const { bonds } = await ok(call('POST', '/api/bonds/among', { ids: [a.user.id, b.user.id] }, a.session));
    assert.deepEqual(bonds.map((x) => x.kind).sort(), ['abla', 'kanka', 'kardes']);
    assert.equal(bonds[0].kind, 'kanka');
    assert.equal(bonds[0].level, 6);
  });

  test('profilde benim onunla bağlarım ayrı gelir (`mine`), kaç bağı olursa olsun', async () => {
    const { a, b } = await bonded(['kardes', 'kanka']);
    const c = await signUp('Can');
    const seen = await ok(call('GET', `/api/bonds?user=${b.user.id}`, null, a.session));
    assert.deepEqual(seen.mine.map((x) => x.kind).sort(), ['kanka', 'kardes']);
    assert.ok(seen.mine.every((x) => x.partner.id === a.user.id), 'profilin sahibinin gözünden, listedeki gibi');
    assert.deepEqual((await ok(call('GET', `/api/bonds?user=${b.user.id}`, null, c.session))).mine, []);
    await ok(call('POST', '/api/bonds/privacy', { hidden: true }, b.session));
    const hidden = await ok(call('GET', `/api/bonds?user=${b.user.id}`, null, a.session));
    assert.equal(hidden.mine.length, 2, 'gizlese de kendi bağımı görürüm');
    assert.equal((await ok(call('GET', `/api/bonds?user=${b.user.id}`, null, c.session))).bonds.length, 0);
  });

  test('aile sayfasında ikili bir kez geçer: en güçlü bağıyla ve profildeki puanıyla (gecelerin aldığı düşülür)', async () => {
    const { a, b, ids } = await bonded(['kardes', 'kanka']);
    await q('UPDATE bonds SET gift_coins = 100000, points_lost = 300, level = 7, level_said = 7 WHERE id = $1', [ids.kanka]);
    await h.setLive({ family_found_min_level: 0, family_found_min_days: 0, family_rejoin_hours: 0 });
    const { family } = await ok(call('POST', '/api/families', { name: `Bağ ${rnd(2)}`, ref: rnd(6), price: 5000 }, a.session), 'aile');
    await ok(call('POST', '/api/family/settings', { joinMode: 'open' }, a.session));
    await ok(call('POST', '/api/family/join', { id: family.id }, b.session));
    const { pairs } = await ok(call('GET', '/api/family/overview', null, a.session));
    assert.equal(pairs.length, 1);
    assert.deepEqual([pairs[0].kind, pairs[0].score], ['kanka', 700]);
    const [strongest] = (await ok(call('GET', '/api/bonds?lv=20', null, a.session))).bonds;
    assert.equal(strongest.score, 700, 'profilin puanı aynı');
  });

  test('bekleyen istek sayısı varsayılan olarak sınırsız gibi: 11. istek de gider', async () => {
    const { a, b } = await pairOf();
    const c = await signUp('Can');
    const others = await Promise.all(Array.from({ length: 10 }, (_, i) => signUp(`Kişi ${i + 1}`)));
    for (const o of others.slice(0, 5)) for (const k of ['kanka', 'kardes']) await ok(ask(a.session, o.user.id, k), k);
    await ok(ask(a.session, b.user.id, 'kanka'), '11. istek');
    await ok(ask(a.session, c.user.id, 'kanka'), '12. istek');
    const out = (await ok(call('GET', '/api/bonds/requests', null, a.session))).outgoing;
    assert.equal(out.length, 12);
  });

  test('aynı anda: aynı tür bir kez, ayrı türler hepsi; iki yönden hediye ve mesaj yarışında puan ve jeton tam', async () => {
    const { a, b } = await pairOf(30000);
    await topUp(b.session, 30000);
    const tries = await Promise.all([...KIN, 'kanka', 'kanka'].map((k) => ask(a.session, b.user.id, k)));
    assert.equal(tries.filter(([st]) => st === 200).length, 7);
    assert.ok(tries.every(([st]) => st === 200 || st === 409), JSON.stringify(tries.map((t) => t[0])));
    const inc = (await call('GET', '/api/bonds/requests', null, b.session))[1].incoming;
    const answers = await Promise.all(inc.map((x) => answer(b.session, x.id)));
    assert.deepEqual(answers.map((x) => x[0]), inc.map(() => 200));
    assert.equal((await wallet(a.session)).coins, 30000 - ALL);
    const plain = await plainGift();
    const jobs = [];
    for (let i = 0; i < 10; i++) {
      if (i < 5) jobs.push(send(b.session, a.user.id, plain.id, 1, plain.price));
      jobs.push(send(a.session, b.user.id, 'bag-kanka', 1, 500), send(b.session, a.user.id, 'bag-kardes', 1, 1000));
      jobs.push(call('POST', '/api/messages', { to: i % 2 ? a.user.id : b.user.id, text: `m${i}`, ref: rnd(6) }, (i % 2 ? b : a).session));
    }
    for (const [st, j] of await Promise.all(jobs)) assert.equal(st, 200, j.error);
    const r = Object.fromEntries((await q("SELECT * FROM bonds WHERE a = $1 AND status = 'active'", [a.user.id])).map((x) => [x.kind, x]));
    // Which bond was the highest at each ordinary gift depends on the race; none of its coins is lost or doubled.
    assert.equal(KIN.reduce((n, k) => n + Number(r[k].gift_coins), 0), ALL + 5000 + 10000 + 5 * plain.price);
    assert.ok(Number(r.kanka.gift_coins) >= 5500 && Number(r.kardes.gift_coins) >= 11000);
    assert.equal((await wallet(a.session)).coins, 30000 - ALL - 5000);
    assert.equal((await wallet(b.session)).coins, 30000 - 10000 - 5 * plain.price);
    assert.ok(!h.logs.some((l) => /deadlock/i.test(l)), 'kilitlenme yok');
  });
});
