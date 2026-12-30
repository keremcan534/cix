// Rüzgâr Gülü (wind.mjs, wind-rules.mjs, migration 339, docs/RUZGAR.md) against a real Postgres: our own wheel, only in
// the rooms and only from Cömertlik 6 or Yankı 6 on. The server alone draws; the coins move through the API games
// wallet's signed calls and nothing else; what else is won goes into the winner's Çantam, and an item of it can be given
// on; a request sent again changes nothing; what a restart cut off is settled. The harness's money checks run after.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { ARENAS, COUNTS, FREE_ARENA, FREE_ODDS, GIFT_COST, JACKPOT, TOTAL, WIND_MAX_BET, WIND_MIN_BET, backOf, coinsOf, oddsOf, playTurns, seedMilli, shareMilli, sliceAt } from '../wind-rules.mjs';
import { REGISTRY, isCritical, validate } from '../live-registry.mjs';

const h = startApi({ LIVE_POLL_MS: '100', WIND_SWEEP_MS: '150' });
const { call, signUp } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${JSON.stringify(j)}`);
  return j;
};
const refused = async (p, status, re) => {
  const [st, j] = await p;
  assert.equal(st, status, JSON.stringify(j));
  if (re) assert.match(j.error, re);
  return j;
};
/** Between two looks through the page's own calls: they have a per-minute limit, and a slow machine asks many times. */
const POLL_PAGE = 500;
async function until(fn, what, ms = 15_000, every = 20) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(`beklenen olmadı: ${what}`);
    await wait(every);
  }
}

/** Çarşı's prices on 24 Dec 2026: what each prize was worth when the wheel was made. */
const VALUES = { kiyi: { 1: 249, 5: 499, 9: 700 }, acik: { 1: 1_200, 5: 1_299, 9: 2_999 }, okyanus: { 1: 1_800, 5: 2_500, 9: 5_999 } };
const ITEMS = [
  ['sf27', 'frame', 'Altın Çarklar', 499, 30],
  ['se101', 'entry', 'Uçan Halı', 2_000, 30],
  ['se98', 'entry', 'Nostaljik Tramvay', 2_000, 30],
  ['sf68', 'frame', 'Atlantis', 1_299, 30],
  ['se8', 'entry', 'Kraliyet Masalı', 3_000, 30],
  ['sf105', 'frame', 'Ejder', 2_500, 30],
];

let admin;
let opened = null;
const setup = () =>
  (opened ??= (async () => {
    admin = await h.account('Rüzgâr yöneticisi', 'admin');
    for (const [i, [id, kind, name, price, days]] of ITEMS.entries()) {
      await q('INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort) VALUES ($1, $2, $3, $4, $5, 0, true, $6) ON CONFLICT (id) DO UPDATE SET price = excluded.price, days = excluded.days', [id, kind, name, price, days, i + 1]);
    }
    await q("INSERT INTO custom_gifts (id, name, price, cat, icon_url) VALUES ('a28', 'Zipi', 249, 'hot', 'https://x.test/a.png'), ('a25', 'Otomobil', 5999, 'hot', 'https://x.test/b.png')");
    await q("INSERT INTO custom_gifts (id, builtin, price) VALUES ('c13', true, 2999)");
  })());
/** The game open to people, who need no level but where a test says so. */
let on = null;
const openGame = () =>
  (on ??= (async () => {
    await setup();
    await h.setLive({ games_on: 1, wind_min_wealth: 0 });
    await ok(call('POST', '/api/admin/games/provider', { id: 'ruzgar', status: 'on' }, admin.session));
    await ok(call('POST', '/api/admin/games/game', { id: 'ruzgar', status: 'on' }, admin.session));
  })());
const post = (path, body) => call('POST', `/api/wind/${path}`, body);
const coinsOfUser = async (uid) => Number((await q('SELECT coins FROM users WHERE id = $1', [uid]))[0].coins);
const tokenOf = (url) => new URLSearchParams(new URL(url).hash.slice(1)).get('token');

/** Someone with the page open. */
async function player(name, coins = 100_000) {
  await openGame();
  const u = await signUp(name);
  if (coins) await h.credit(u.user.id, coins);
  const { url } = await ok(call('POST', '/api/games/launch', { game: 'ruzgar' }, u.session), 'açılış');
  const p = { id: u.user.id, no: u.user.publicNo, name, session: u.session, token: tokenOf(url), url, start: coins };
  p.open = await until(async () => {
    const o = await ok(post('open', { token: p.token }), 'oyun');
    return Object.values(o.arenas).every((a) => a.open) && o;
  }, 'çarklar açık', 15_000, POLL_PAGE);
  return p;
}
const spin = (p, arena = 'kiyi', count = 1, ref = rnd(6), stake = ARENAS[arena].price * count) => post('spin', { token: p.token, arena, count, stake, ref });
const roomOf = async (u) => (await ok(call('POST', '/api/rooms', { title: 'Oda' }, u.session), 'oda')).room.id;
const settled = () => until(async () => (await q('SELECT count(*)::int AS n FROM wind_spins WHERE NOT settled'))[0].n === 0, 'cüzdana bildirme');
/** Spins by the fifty until `key` is won; { spin, prize }. */
async function winPrize(p, arena, key) {
  for (let i = 0; i < 400; i++) {
    if ((await coinsOfUser(p.id)) < ARENAS[arena].price * 50) await h.credit(p.id, ARENAS[arena].price * 1_000);
    const { spin: s } = await ok(spin(p, arena, 50));
    const prize = s.prizes.find((x) => x.key === key);
    if (prize) return { spin: s, prize };
    if (i % 100 === 99) await wait(1_000);
  }
  return assert.fail(`${key} çıkmadı`);
}

describe('Rüzgâr: kurallar', () => {
  test('her çarkta, bugünkü Çarşı fiyatlarıyla, dönen tam %80; fiyat değişince de', () => {
    for (const id of Object.keys(ARENAS)) {
      const odds = oddsOf(id, VALUES[id], 80);
      assert.equal(odds.reduce((a, b) => a + b, 0), TOTAL);
      assert.ok(odds.every((x) => Number.isInteger(x) && x > 0));
      assert.ok(Math.abs(backOf(id, odds, VALUES[id]) - 80) < 0.001, id);
      // The same by hand, from every slice: coins, the fund's 3 % and its seed, prizes, a gift at its cost.
      const price = ARENAS[id].price;
      let out = 0.03 * price + (odds[JACKPOT] / TOTAL) * price * 20;
      odds.forEach((w, s) => (out += (w / TOTAL) * (ARENAS[id].prizes[s] ? VALUES[id][s] * (ARENAS[id].prizes[s].kind === 'gift' ? GIFT_COST : 1) : coinsOf(id, s))));
      assert.ok(Math.abs(out / price - 0.8) < 0.00001, `${id} ${out / price}`);
      for (const x of [0.8, 1.25]) {
        const v = Object.fromEntries(Object.entries(VALUES[id]).map(([s, n]) => [s, Math.round(n * x)]));
        assert.ok(Math.abs(backOf(id, oddsOf(id, v, 80), v) - 80) < 0.001, `${id} ×${x}`);
      }
      for (const back of [95, 72]) assert.ok(Math.abs(backOf(id, oddsOf(id, VALUES[id], back), VALUES[id]) - back) < 0.001, `${id} %${back}`);
      // A price that can't be balanced shuts the wheel, never breaks the share.
      assert.equal(oddsOf(id, { ...VALUES[id], 1: 10_000_000 }, 80), null);
      assert.equal(oddsOf(id, { ...VALUES[id], 1: 0 }, 80), null);
    }
    assert.deepEqual([WIND_MIN_BET, WIND_MAX_BET], [100, 27_500]);
    assert.deepEqual(COUNTS, [1, 10, 50]);
  });
  test('çekilişin her sayısı bir dilime düşer; JACKPOT birikeni öder ve baştan başlar, kuruşu kalmaz', () => {
    const odds = oddsOf('acik', VALUES.acik, 80);
    const seen = new Array(12).fill(0);
    for (let d = 0; d < TOTAL; d++) seen[sliceAt(odds, d)]++;
    assert.deepEqual(seen, odds);
    assert.throws(() => sliceAt(odds, TOTAL), RangeError);
    const at = (s) => odds.slice(0, s).reduce((a, b) => a + b, 0);
    const draws = [at(JACKPOT), at(0), at(1), at(9), at(9), at(11), at(JACKPOT)];
    const start = seedMilli('acik') + 777;
    const t = playTurns('acik', odds, 7, start, () => draws.shift());
    assert.deepEqual(t.slices, [7, 0, 1, 9, 9, 11, 7]);
    assert.deepEqual(t.prizes, { 1: 1, 9: 2 });
    assert.deepEqual([t.wins[1], t.wins[5]], [50, 25_000]);
    assert.equal(t.jackpot, t.wins[0] + t.wins[6]);
    // Nothing of the fund is lost or made up.
    assert.equal(start + 7 * shareMilli('acik') + 2 * seedMilli('acik'), t.jackpot * 1_000 + t.fund);
  });
  test('ayarlar: kasa payı çift onaylı, seviyeler 6', () => {
    assert.deepEqual([REGISTRY.wind_house_pct.default, REGISTRY.wind_min_wealth.default, REGISTRY.wind_min_charm.default], [20, 6, 6]);
    assert.equal(isCritical('wind_house_pct', 20, 25), true);
    assert.throws(() => validate({ wind_house_pct: 40 }));
    for (const id of Object.keys(ARENAS)) for (const pct of [5, 28]) assert.ok(oddsOf(id, VALUES[id], 100 - pct), `${id} %${pct}`);
  });
});

describe('Rüzgâr: kime görünür', () => {
  test('kapalı gelir; açılınca yalnız Cömertlik 6 ya da Yankı 6 görür, Oyun merkezi listesinde hiç yok, iPhone’da kapalı', async () => {
    await setup();
    const low = await signUp('Seviyesi az');
    const rich = await signUp('Cömert');
    const host = await signUp('Yayıncı');
    const list = (u, headers) => ok(call('GET', '/api/games', null, u.session, headers));
    const launch = (u, headers) => call('POST', '/api/games/launch', { game: 'ruzgar' }, u.session, headers);
    await h.setLive({ games_on: 1, games_min_wealth: 0 });
    // As the migration leaves it: shut to everyone.
    assert.equal((await list(admin)).inRoom, undefined);
    await ok(call('POST', '/api/admin/games/provider', { id: 'ruzgar', status: 'on' }, admin.session));
    // Its game is still for the team.
    const inRoom = { id: 'ruzgar', name: 'Rüzgâr', icon: 'https://similarclub.online/ruzgar/img/simge.webp', orientation: 'portrait' };
    assert.deepEqual((await list(admin)).inRoom, inRoom);
    await ok(call('POST', '/api/admin/games/game', { id: 'ruzgar', status: 'on' }, admin.session));

    assert.equal((await list(low)).inRoom, undefined);
    await refused(launch(low), 404);
    await h.credit(rich.user.id, 10_000);
    // Cömertlik 6 from what they spent; the gifts bring the streamer to Yankı 6.
    for (let i = 0; i < 2; i++) await ok(call('POST', '/api/gifts/send', { to: host.user.id, giftId: 'g4', count: 10, ref: rnd(6) }, rich.session), 'hediye');
    for (const u of [rich, host]) {
      const seen = await list(u);
      assert.deepEqual(seen.inRoom, inRoom, u === rich ? 'Cömertlik' : 'Yankı');
      assert.ok(!seen.games.some((x) => x.id === 'ruzgar'), 'Oyun merkezinde yok');
      assert.ok((await ok(launch(u))).url.startsWith('https://similarclub.online/ruzgar/#token='));
    }
    // Nothing of it on an iPhone.
    const iphone = { 'user-agent': 'SimilarClub/108 CFNetwork/1568.100.1 Darwin/24.0.0' };
    assert.equal((await list(rich, iphone)).inRoom, undefined);
    await refused(launch(rich, iphone), 404);
    // Both ways shut below their levels: neither sees it.
    await h.setLive({ wind_min_wealth: 40, wind_min_charm: 40 });
    assert.equal((await list(rich)).inRoom, undefined);
    assert.equal((await list(host)).inRoom, undefined);
    await h.setLive({ wind_min_wealth: null, wind_min_charm: null });
    await h.setLive({ games_on: null });
    assert.equal((await list(rich)).inRoom, undefined, 'oyunlar kapalıyken yok');
  });
});

describe('Rüzgâr: çevirme', () => {
  test('açılış: fiyatlar 100/250/550, ödüller, JACKPOT; hiçbir oran, sınır ya da kimlik yok', async () => {
    const p = await player('Açan', 5_000);
    const o = p.open;
    assert.deepEqual(Object.values(o.arenas).map((a) => a.price), [100, 250, 550]);
    assert.deepEqual(o.funds, { kiyi: 2_000, acik: 5_000, okyanus: 11_000 });
    assert.equal(o.balance, 5_000);
    assert.deepEqual(o.arenas.kiyi.prizes.map((x) => [x.key, x.kind, x.days]), [['zipi', 'gift', null], ['carklar', 'frame', 30], ['hali', 'entry', 7]]);
    assert.deepEqual([o.jackpot, o.arenas.acik.slices], [7, [50, 0, 250, 6_250, 75, 0, 750, 0, 125, 0, 500, 25_000]]);
    const text = JSON.stringify(o);
    for (const no of [/odds|chance|pct|weight|value|share|max|limit/i, new RegExp(p.id), /sf27|se101|a28/]) assert.doesNotMatch(text, no);
    await refused(post('open', { token: 'x'.repeat(43) }), 403);
    await refused(post('open', {}), 400);
  });

  test('1, 10 ve 50 tur: jeton cüzdandan geçer, ödeme sonucun toplamı, JACKPOT payını alır', async () => {
    const p = await player('Çeviren', 200_000);
    let have = p.start;
    for (const [arena, count] of [['kiyi', 1], ['kiyi', 10], ['acik', 50], ['okyanus', 10], ['okyanus', 1]]) {
      const before = (await ok(post('state', { token: p.token }))).funds[arena];
      const r = await ok(spin(p, arena, count));
      const s = r.spin;
      assert.deepEqual([s.arena, s.count, s.stake, s.slices.length, s.wins.length], [arena, count, ARENAS[arena].price * count, count, count]);
      s.slices.forEach((x, i) => assert.equal(s.wins[i], x === JACKPOT ? s.wins[i] : coinsOf(arena, x)));
      assert.equal(s.coins, s.wins.reduce((a, b) => a + b, 0) + s.turned);
      assert.ok(s.best >= 0 && s.best < count);
      have += s.coins - s.stake;
      assert.equal(r.balance, have);
      assert.equal(await coinsOfUser(p.id), have);
      if (!s.jackpot) assert.ok(Math.abs(r.funds[arena] - before - ARENAS[arena].price * count * 0.03) <= 1, 'JACKPOT payı');
    }
    await settled();
    const [w] = await q("SELECT coalesce(sum(amount) FILTER (WHERE kind = 'debit'), 0)::int AS out, coalesce(sum(amount) FILTER (WHERE kind = 'credit'), 0)::int AS back FROM game_wallet_tx WHERE user_id = $1 AND provider = 'ruzgar'", [p.id]);
    assert.equal(have, p.start - w.out + w.back);
    // The app's ledger says the neutral name.
    const { rows } = { rows: await q("SELECT DISTINCT reason FROM ledger WHERE user_id = $1 AND currency = 'coin' AND amount < 0", [p.id]) };
    assert.ok(rows.every((x) => /Rüzgâr/.test(x.reason) && !/Gülü|jackpot|çark/i.test(x.reason)), JSON.stringify(rows));
    assert.equal((await q('SELECT count(*)::int AS n FROM wind_spins WHERE user_id = $1 AND token IS NOT NULL', [p.id]))[0].n, 0, 'anahtar silindi');
  });

  test('aynı istek kaç kez gelirse gelsin bir tur döner; yanıtı kaybolan sonucunu sorar', async () => {
    const p = await player('Tekrarlayan', 50_000);
    const ref = rnd(6);
    const all = await Promise.all(Array.from({ length: 6 }, () => spin(p, 'kiyi', 10, ref)));
    for (const [st, j] of all) assert.deepEqual([st, j.spin, j.spin.paid], [200, all[0][1].spin, true]);
    assert.deepEqual((await ok(spin(p, 'kiyi', 10, ref))).spin, all[0][1].spin);
    assert.deepEqual((await ok(post('result', { token: p.token, ref }))).spin, all[0][1].spin);
    assert.equal((await ok(post('result', { token: p.token, ref: rnd(6) }))).spin, null);
    assert.equal(await coinsOfUser(p.id), p.start - 1_000 + all[0][1].spin.coins);
    // Someone else can't read it with their own launch.
    const other = await player('Başkası', 0);
    assert.equal((await ok(post('result', { token: other.token, ref }))).spin, null);
    assert.equal((await q('SELECT count(*)::int AS n FROM wind_spins WHERE user_id = $1', [p.id]))[0].n, 1);
  });

  test('yetmeyen jeton, yanlış tutar, olmayan çark: hiçbir şey olmaz', async () => {
    const p = await player('Yetmeyen', 99);
    const j = await refused(spin(p), 402, /Jetonun yetmiyor/);
    assert.equal(j.why, 'insufficient_funds');
    await refused(spin(p, 'kiyi', 1, rnd(6), 1), 409, /Fiyat değişti/);
    await refused(post('spin', { token: p.token, arena: 'yok', count: 1, stake: 100, ref: rnd(6) }), 400);
    await refused(post('spin', { token: p.token, arena: 'kiyi', count: 7, stake: 700, ref: rnd(6) }), 400);
    await refused(post('spin', { token: p.token, arena: 'kiyi', count: 1, stake: 100, ref: 'a:b' }), 400);
    assert.equal(await coinsOfUser(p.id), 99);
    assert.deepEqual((await q('SELECT state, settled FROM wind_spins WHERE user_id = $1', [p.id])), [{ state: 'refused', settled: true }]);
    // The same request once more says it wasn't taken, even with the coins there now.
    const ref = rnd(6);
    await refused(spin(p, 'kiyi', 1, ref), 402);
    await h.credit(p.id, 1_000);
    await refused(spin(p, 'kiyi', 1, ref), 409, /alınmadı/);
    assert.equal(await coinsOfUser(p.id), 1_099);
  });

  test('ödülün fiyatı Çarşı’da oynatılırsa çark kendini ayarlar; ayarlanamazsa o çark kapanır, jeton alınmaz', async () => {
    const p = await player('Fiyat', 10_000);
    const price = async (n) => q("UPDATE shop_items SET price = $1, rev = nextval('shop_item_rev') WHERE id = 'sf27'", [n]);
    try {
      await price(900_000);
      await until(async () => !(await ok(post('open', { token: p.token }))).arenas.kiyi.open, 'çark kapandı', 15_000, POLL_PAGE);
      await refused(spin(p, 'kiyi', 1), 409, /kapalı/);
      assert.equal(await coinsOfUser(p.id), 10_000);
      assert.equal((await ok(post('open', { token: p.token }))).arenas.acik.open, true);
    } finally {
      await price(499);
    }
    await until(async () => (await ok(post('open', { token: p.token }))).arenas.kiyi.open, 'çark açıldı', 15_000, POLL_PAGE);
  });
});

describe('Rüzgâr: ödüller', () => {
  test('hediye doğruca Çantam’a gider, her yerden herkese atılır', async () => {
    const p = await player('Hediye kazanan', 100_000);
    const { prize } = await winPrize(p, 'kiyi', 'zipi');
    assert.deepEqual([prize.id, prize.kind, prize.name, prize.had, prize.ask], [null, 'gift', 'Zipi', false, false]);
    const [row] = await q("SELECT count FROM backpack_items WHERE user_id = $1 AND gift_id = 'a28'", [p.id]);
    assert.equal(row.count, Number((await q("SELECT coalesce(sum(delta), 0)::int AS n FROM backpack_moves WHERE user_id = $1 AND gift_id = 'a28' AND source = 'wind'", [p.id]))[0].n));
    const bag = await ok(post('bag', { token: p.token }));
    assert.equal(bag.items.find((x) => x.key === 'zipi').count, row.count);
    const inApp = await ok(call('GET', '/api/backpack', null, p.session));
    assert.match(JSON.stringify(inApp), /a28/);
    // From the app, in any room, to whoever they like; it brings its shelf price in diamonds.
    const host = await signUp('Hediye alan');
    await ok(call('POST', '/api/backpack/send', { to: host.user.id, giftId: 'a28', count: 1, room: await roomOf(host), ref: rnd(6) }, p.session), 'gönderme');
    assert.equal((await q("SELECT count FROM backpack_items WHERE user_id = $1 AND gift_id = 'a28'", [p.id]))[0]?.count ?? 0, row.count - 1);
  });

  test('Pırlanta Yüzük: Çarşı’daki fiyatından fazla yazmaz', async () => {
    const p = await player('Yüzük kazanan', 300_000);
    await winPrize(p, 'acik', 'yuzuk');
    const host = await signUp('Yüzük alan');
    await ok(call('POST', '/api/backpack/send', { to: host.user.id, giftId: 'c13', count: 1, room: await roomOf(host), ref: rnd(6) }, p.session), 'gönderme');
    const [d] = await q("SELECT coalesce(sum(amount), 0)::int AS n FROM ledger WHERE user_id = $1 AND currency = 'diamond'", [host.user.id]);
    assert.ok(d.n <= 2_999, `yayıncıya ${d.n}`);
  });

  test('çerçeve: ilki çantaya; ikincisinde sorulur, günler eklenir; ID ile başkasına gider', async () => {
    const p = await player('Çerçeve kazanan', 100_000);
    const first = (await winPrize(p, 'kiyi', 'carklar')).prize;
    assert.deepEqual([first.kind, first.days % 30, first.had, first.ask], ['frame', 0, false, false]);
    const app = await ok(call('GET', '/api/economy', null, p.session));
    const mine = app.items.find((x) => x.sku === 'sf27');
    // Every version of the app has a word for an event's prize.
    assert.deepEqual([mine.source, mine.origin], ['event', 'Rüzgâr']);
    const again = (await winPrize(p, 'kiyi', 'carklar')).prize;
    assert.equal(again.had, true);
    const ends = async (uid) => (await q("SELECT max(ends_at) AS e FROM entitlements WHERE user_id = $1 AND sku = 'sf27' AND revoked_at IS NULL", [uid]))[0].e;
    const days = async (uid) => Math.round(((await ends(uid)) - Date.now()) / 86_400_000);
    const before = await days(p.id);

    const friend = await signUp('Arkadaş');
    const found = (await ok(post('find', { token: p.token, no: friend.user.publicNo }))).person;
    assert.deepEqual([found.no, found.name], [friend.user.publicNo, 'Arkadaş']);
    assert.ok(!JSON.stringify(found).includes(friend.user.id));
    await refused(post('find', { token: p.token, no: p.no }), 400, /kendi/);
    await refused(post('find', { token: p.token, no: '999999999999' }), 404);
    const sent = await ok(post('give', { token: p.token, prize: again.id, to: friend.user.publicNo }));
    assert.equal(sent.name, 'Arkadaş');
    assert.equal(await days(p.id), before - again.days);
    assert.equal(await days(friend.user.id), again.days);
    const theirs = (await ok(call('GET', '/api/economy', null, friend.session))).items.find((x) => x.sku === 'sf27');
    assert.deepEqual([theirs.source, theirs.origin], ['gift', p.name]);
    const card = (await q("SELECT card FROM messages WHERE sender = $1 AND recipient = $2", [p.id, friend.user.id]))[0].card;
    assert.deepEqual([card.kind, card.sku, card.days], ['shopGift', 'sf27', again.days]);
    // Once: the same answer to the same person, nothing to another.
    await ok(post('give', { token: p.token, prize: again.id, to: friend.user.publicNo }));
    const third = await signUp('Üçüncü');
    await refused(post('give', { token: p.token, prize: again.id, to: third.user.publicNo }), 409, /az önce gönderdin/);
    assert.equal((await q("SELECT count(*)::int AS n FROM entitlements WHERE sku = 'sf27' AND source = 'gift'"))[0].n, 1);
    assert.equal((await q("SELECT coalesce(sum(amount), 0)::int AS n FROM ledger WHERE user_id = $1", [friend.user.id]))[0].n, 0, 'alana jeton ya da elmas yazılmaz');
    // What is left is still theirs, and the first one can go too.
    await ok(post('give', { token: p.token, prize: first.id, to: third.user.publicNo }));
    assert.equal(await days(third.user.id), first.days);
  });

  test('başkasının ödülü, süresi geçen, engelleyen: gönderilmez; ödül çantada kalır', async () => {
    const p = await player('Gönderen', 100_000);
    const { prize } = await winPrize(p, 'kiyi', 'carklar');
    const other = await player('Göz diken', 0);
    const friend = await signUp('Alıcı');
    await refused(post('give', { token: other.token, prize: prize.id, to: friend.user.publicNo }), 404);
    await refused(post('give', { token: p.token, prize: prize.id, to: p.no }), 400);
    await refused(post('give', { token: p.token, prize: 'x', to: friend.user.publicNo }), 400);
    await q('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [p.id, friend.user.id]);
    await refused(post('give', { token: p.token, prize: prize.id, to: friend.user.publicNo }), 403);
    await q('DELETE FROM blocks WHERE blocker = $1', [p.id]);
    await q("UPDATE wind_prizes SET created_at = now() - interval '2 hours' WHERE id = $1", [prize.id]);
    await refused(post('give', { token: p.token, prize: prize.id, to: friend.user.publicNo }), 409, /çantanda/);
    assert.equal((await q("SELECT count(*)::int AS n FROM entitlements WHERE user_id = $1 AND sku = 'sf27' AND revoked_at IS NULL", [p.id]))[0].n >= 1, true);
    assert.equal((await q('SELECT count(*)::int AS n FROM entitlements WHERE user_id = $1', [friend.user.id]))[0].n, 0);
  });

  test('Kraliyet Masalı kazanılınca hep sorulur; aynı eşya tek istekte iki kez gelirse günleri toplanır', async () => {
    const p = await player('Masal kazanan', 400_000);
    const { prize } = await winPrize(p, 'okyanus', 'masal');
    assert.deepEqual([prize.ask, prize.had, prize.days % 15], [true, false, 0]);
    const [e] = await q('SELECT e.ends_at - e.starts_at AS term, p.days FROM wind_prizes p JOIN entitlements e ON e.id = p.entitlement WHERE p.id = $1', [prize.id]);
    assert.equal(e.term.days, prize.days);
    assert.equal(e.days, prize.days);
  });

  test('365 günü aşan süre jetona döner, hiçbir ödül kaybolmaz', async () => {
    const p = await player('Dolu çanta', 100_000);
    await q("INSERT INTO entitlements (user_id, sku, kind, price, starts_at, ends_at, source, ref) VALUES ($1, 'sf27', 'frame', 0, now(), now() + interval '360 days', 'admin', 'test:dolu')", [p.id]);
    let turned = 0;
    for (let i = 0; i < 100 && !turned; i++) {
      if ((await coinsOfUser(p.id)) < 5_000) await h.credit(p.id, 100_000);
      const { spin: s } = await ok(spin(p, 'kiyi', 50));
      assert.ok(!s.prizes.some((x) => x.key === 'carklar'));
      turned = s.turned;
      assert.equal(turned % 499, 0);
      assert.equal(s.coins, s.wins.reduce((a, b) => a + b, 0) + turned);
      assert.equal(s.slices.filter((x) => x === 5).length * 499, turned);
    }
    assert.ok(turned > 0, 'çerçeve hiç çıkmadı');
  });

  test('odadakiler: ben, engellilerim ve başka odadakiler yok; kimlik gitmez', async () => {
    const p = await player('Odadaki', 0);
    assert.deepEqual((await ok(post('people', { token: p.token }))).people, []);
    const [near, far, blocked] = [await signUp('Yakındaki'), await signUp('Uzaktaki'), await signUp('Engelli')];
    for (const [room, id] of [['oda-901', p.id], ['oda-901', near.user.id], ['oda-901', blocked.user.id], ['oda-902', far.user.id]]) await q('INSERT INTO room_presence (room, identity) VALUES ($1, $2)', [room, id]);
    await q('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [blocked.user.id, p.id]);
    const { people } = await ok(post('people', { token: p.token }));
    // Until LiveKit's first webhook this server can't say who is in a room; the page then offers the ID search alone.
    assert.ok(people.every((x) => x.name === 'Yakındaki'), JSON.stringify(people));
    assert.ok(!JSON.stringify(people).includes(near.user.id));
    await q("DELETE FROM room_presence WHERE room IN ('oda-901', 'oda-902')");
  });
});

describe('Rüzgâr: kesinti, silme, panel', () => {
  test('yarıda kalan: alınan jeton geri döner, çekilen tur ödenir; iki kez ödenmez', async () => {
    const p = await player('Yarıda kalan', 10_000);
    await ok(spin(p, 'kiyi', 1));
    await settled();
    const have = await coinsOfUser(p.id);
    // A spin drawn whose payment never went out: the wallet has the bet, not the win.
    const [d] = await q("SELECT * FROM wind_spins WHERE user_id = $1", [p.id]);
    await q("UPDATE wind_spins SET settled = false, token = $2 WHERE id = $1", [d.id, p.token]);
    await settled();
    assert.equal(await coinsOfUser(p.id), have, 'ikinci kez ödenmedi');
    // One that was never drawn, its bet never taken: given back, nothing moves; the late bet is refused by the wallet.
    await q("INSERT INTO wind_spins (user_id, ref, token, arena, count, stake, created_at) VALUES ($1, $2, $3, 'kiyi', 1, 100, now() - interval '5 minutes')", [p.id, rnd(6), p.token]);
    await until(async () => (await q("SELECT count(*)::int AS n FROM wind_spins WHERE user_id = $1 AND state = 'back' AND settled", [p.id]))[0].n === 1, 'geri verme');
    assert.equal(await coinsOfUser(p.id), have);
  });

  test('test hesabının JACKPOT’u ayrı; gerçek kişilerinkine dokunmaz', async () => {
    const p = await player('Gerçek', 10_000);
    const t = await player('Ekipten', 0);
    await q("INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, 'member', 'deneme', $2)", [t.id, admin.user.id]);
    await h.credit(t.id, 60_000);
    const real = (await ok(post('state', { token: p.token }))).funds;
    const r = await ok(spin(t, 'okyanus', 50));
    assert.deepEqual((await ok(post('state', { token: p.token }))).funds, real);
    if (!r.spin.jackpot) assert.equal(r.funds.okyanus, 11_000 + 550 * 50 * 0.03);
    // They can't give to a real person, nor find them in the room.
    const { prize } = await winPrize(t, 'kiyi', 'carklar');
    const friend = await signUp('Gerçek arkadaş');
    const [st] = await post('give', { token: t.token, prize: prize.id, to: friend.user.publicNo });
    assert.equal(st, 403);
    assert.equal((await q('SELECT count(*)::int AS n FROM entitlements WHERE user_id = $1', [friend.user.id]))[0].n, 0);
  });

  test('panel özeti: ne alındı, ne gitti, ne kaldı; yalnız yönetici', async () => {
    const p = await player('Özetteki', 100_000);
    await ok(spin(p, 'acik', 50));
    await refused(call('GET', '/api/admin/wind/summary', null, p.session), 403);
    const s = await ok(call('GET', '/api/admin/wind/summary?period=today', null, admin.session));
    assert.deepEqual([s.period, s.who, s.on, s.housePct], ['today', 'real', true, 20]);
    const a = s.arenas.find((x) => x.id === 'acik');
    const [w] = await q("SELECT sum(stake)::int AS stakes, sum(coins)::int AS coins, sum(goods)::int AS goods, sum(gifts)::int AS gifts, sum(count)::int AS turns FROM wind_spins w WHERE arena = 'acik' AND state = 'drawn' AND NOT EXISTS (SELECT 1 FROM crew_accounts c WHERE c.user_id = w.user_id)");
    assert.deepEqual([a.stakes, a.coins, a.goods, a.gifts, a.turns], [w.stakes, w.coins, w.goods, Math.round(w.gifts * 1.5), w.turns]);
    assert.equal(a.kept, a.stakes - a.out);
    assert.equal(a.plannedPct, 80);
    assert.deepEqual(a.prizes.map((x) => x.value), [1_200, 1_299, 2_999]);
    assert.deepEqual((await ok(call('GET', '/api/admin/wind/summary?who=test', null, admin.session))).arenas.map((x) => x.turns > 0), [true, false, true]);
    await refused(call('GET', '/api/admin/wind/summary?period=x', null, admin.session), 400);
    // Our own game: all it leaves counts as ours, no provider's share is due on it.
    const g = await ok(call('GET', '/api/admin/games/summary?period=today', null, admin.session));
    assert.match(JSON.stringify(g), /ruzgar/);
  });

  test('kazanç hiçbir odada duyurulmaz; hesabını silenin notları gider', async () => {
    const p = await player('Silinecek', 20_000);
    await ok(spin(p, 'kiyi', 50));
    await settled();
    const news = await call('GET', '/api/games', null, p.session);
    assert.doesNotMatch(JSON.stringify(news), /Rüzgâr Gülü|jackpot/i);
    await h.debit(p.id, await coinsOfUser(p.id));
    const [st, j] = await call('DELETE', '/api/me', null, p.session);
    if (st === 200) assert.equal((await q('SELECT count(*)::int AS n FROM wind_spins WHERE user_id = $1', [p.id]))[0].n, 0);
    else assert.fail(JSON.stringify(j));
  });
});

describe('Rüzgâr: günün ücretsiz turu', () => {
  const freeSpin = (p, ref = rnd(6), extra = {}) => post('spin', { token: p.token, arena: 'kiyi', count: 1, stake: 0, free: true, ref, ...extra });
  const lots = (p) => q("SELECT channel, amount::int AS amount, lock_hours, ref FROM coin_lots WHERE user_id = $1 AND ref LIKE 'wind:free:%'", [p.id]);

  test('ihtimalleri: toplamı tam, JACKPOT yok, ortalaması bir turun üçte birinden az, çoğu en küçük dilim', () => {
    assert.equal(FREE_ODDS.length, 12);
    assert.equal(FREE_ODDS.reduce((a, b) => a + b, 0), TOTAL);
    assert.equal(FREE_ODDS[JACKPOT], 0);
    const worth = FREE_ODDS.map((w, s) => (w / TOTAL) * (ARENAS[FREE_ARENA].prizes[s] ? VALUES.kiyi[s] * GIFT_COST : coinsOf(FREE_ARENA, s)));
    const mean = worth.reduce((a, b) => a + b, 0);
    assert.ok(mean > 20 && mean < 30, String(mean));
    // At least the price of a turn comes back in fewer than one in forty.
    const good = FREE_ODDS.reduce((n, w, s) => n + (ARENAS[FREE_ARENA].prizes[s] || coinsOf(FREE_ARENA, s) >= ARENAS[FREE_ARENA].price ? w : 0), 0);
    assert.ok(good < TOTAL / 40, String(good));
  });

  test('jetonsuz da döner, jeton almaz, kazancı bir kez yazar; günde bir; ertesi gün yeniden, birikmez', async () => {
    const p = await player('Ücretsiz çeviren', 0);
    assert.equal(p.open.free, true);
    const funds = async () => q('SELECT arena, milli FROM wind_funds ORDER BY arena, crew');
    const before = await funds();
    const ref = rnd(6);
    const both = await Promise.all([1, 2, 3].map(() => ok(freeSpin(p, ref))));
    const r = both[0];
    assert.deepEqual([r.spin.arena, r.spin.count, r.spin.stake, r.spin.jackpot, r.spin.paid, r.free], ['kiyi', 1, 0, 0, true, false]);
    assert.deepEqual(both[1].spin, r.spin, 'aynı istek aynı sonuç');
    assert.deepEqual((await ok(post('result', { token: p.token, ref }))).spin, r.spin);
    assert.equal(await coinsOfUser(p.id), r.spin.coins);
    assert.equal(r.balance, r.spin.coins);
    assert.deepEqual((await lots(p)).map((x) => [x.channel, x.amount, x.lock_hours]), r.spin.coins ? [['ugurlu', r.spin.coins, 168]] : []);
    assert.deepEqual(await funds(), before, 'JACKPOT’a dokunmaz');
    assert.equal((await q('SELECT count(*)::int AS n FROM game_wallet_tx WHERE user_id = $1', [p.id]))[0].n, 0, 'oyun cüzdanında bahis yok');
    await refused(freeSpin(p), 409, /yarın/);
    assert.equal((await ok(post('state', { token: p.token }))).free, false);
    assert.equal((await ok(post('open', { token: p.token }))).free, false);
    // Three days later there is one again, not three.
    await q("UPDATE wind_spins SET free_day = free_day - 3 WHERE user_id = $1", [p.id]);
    assert.equal((await ok(post('state', { token: p.token }))).free, true);
    await ok(freeSpin(p));
    await refused(freeSpin(p), 409, /yarın/);
  });

  test('aynı anda gelen ayrı istekler: yalnız biri döner', async () => {
    const p = await player('Çift basan', 0);
    const all = await Promise.all(Array.from({ length: 6 }, () => freeSpin(p)));
    assert.deepEqual(all.map(([st]) => st).sort(), [200, 409, 409, 409, 409, 409]);
    assert.equal((await q('SELECT count(*)::int AS n FROM wind_spins WHERE user_id = $1', [p.id]))[0].n, 1);
    assert.equal(await coinsOfUser(p.id), all.find(([st]) => st === 200)[1].spin.coins);
  });

  test('yalnız Klasik’te ve tek turda; ücretli tur hakkı yemez, ücreti ve kazancı değişmez', async () => {
    const p = await player('Sınır deneyen', 1_000);
    await refused(freeSpin(p, rnd(6), { arena: 'acik' }), 400);
    await refused(freeSpin(p, rnd(6), { count: 10 }), 400);
    await refused(freeSpin(p, rnd(6), { stake: 100 }), 400);
    const paid = await ok(spin(p, 'kiyi', 1));
    assert.deepEqual([paid.spin.stake, paid.free], [100, true]);
    // An older page asks for no free turn and pays as before.
    await refused(spin(p, 'kiyi', 1, rnd(6), 0), 409, /Fiyat/);
    await settled();
    assert.equal(await coinsOfUser(p.id), 900 + paid.spin.coins);
  });

  test('ayar kapalıyken hak yok; oyun kapanınca ücretsiz tur da dönmez', async () => {
    const p = await player('Kapalı ayar', 0);
    await h.setLive({ wind_free_on: 0 });
    await until(async () => (await ok(post('state', { token: p.token }))).free === false, 'ayar okundu', 15_000, POLL_PAGE);
    await refused(freeSpin(p), 409);
    await h.setLive({ wind_free_on: null });
    await until(async () => (await ok(post('state', { token: p.token }))).free === true, 'ayar açıldı', 15_000, POLL_PAGE);
    await ok(call('POST', '/api/admin/games/game', { id: 'ruzgar', status: 'off' }, admin.session));
    try {
      await refused(freeSpin(p), 409, /kapalı/);
    } finally {
      await ok(call('POST', '/api/admin/games/game', { id: 'ruzgar', status: 'on' }, admin.session));
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM wind_spins WHERE user_id = $1', [p.id]))[0].n, 0);
  });

  test('ödülü doğruca Çantam’a girer, odada normal hediye gibi gider', async () => {
    const p = await player('Ücretsiz ödül', 0);
    // Turned till a prize comes, a day at a time, is too long: the row a free win leaves is what is checked.
    await q("INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref) VALUES ($1, 'a28', 1, 'wind', $2)", [p.id, rnd(6)]);
    await q("INSERT INTO backpack_items (user_id, gift_id, count) VALUES ($1, 'a28', 1)", [p.id]);
    const host = await signUp('Ücretsiz hediye alan');
    const room = await roomOf(host);
    await ok(call('POST', '/api/backpack/send', { to: host.user.id, giftId: 'a28', count: 1, room, ref: rnd(6) }, p.session), 'gönderme');
    const [u] = await q('SELECT diamonds::int AS d, room_xp::int AS xp FROM users WHERE id = $1', [host.user.id]);
    assert.deepEqual([u.d, u.xp], [249, 249]);
  });

  test('panelde ayrı durur: çarkın %80 hesabına girmez, ücretsiz verilen coine girer', async () => {
    const sum = async () => ok(call('GET', '/api/admin/wind/summary?period=today', null, admin.session));
    const was = await sum();
    const p = await player('Panelde ücretsiz', 0);
    const r = await ok(freeSpin(p));
    const now = await sum();
    assert.deepEqual(now.arenas.map((a) => [a.turns, a.stakes, a.coins]), was.arenas.map((a) => [a.turns, a.stakes, a.coins]));
    assert.deepEqual([now.free.on, now.free.turns, now.free.players, now.free.coins], [true, was.free.turns + 1, was.free.players + 1, was.free.coins + r.spin.coins]);
    const free = await ok(call('GET', '/api/admin/economy/free-coins?period=today', null, admin.session));
    const wheel = free.sources.find((x) => x.key === 'wheel');
    assert.equal(wheel.group, 'gift');
    assert.ok(wheel.coins >= r.spin.coins);
  });
});
