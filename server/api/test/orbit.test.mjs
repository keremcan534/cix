// Yörünge (orbit.mjs, orbit-rules.mjs, migration 313, docs/YORUNGE.md) against a real Postgres: our own live rocket,
// played through API oyunları like any provider's game. Everyone flies in one round; the server alone says where it
// blows up and when someone left; every coin moves through the wallet's signed calls and nothing else; a restart in the
// middle gives the fuel still on board back. The harness's money checks (`games` among them) run after.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';
import { DRAW, autoOf, cansOf, crashOf, landOf, maxFuelOf, msTo, multAt, payoutOf, reachChance } from '../orbit-rules.mjs';
import { REGISTRY, isBig, isCritical, validate } from '../live-registry.mjs';

/** The storage: answers any photo's key with these bytes. */
const CDN = 'https://pub-yorunge.r2.dev';
const S3_PORT = 23000 + (process.pid % 900);
const PHOTO = Buffer.from('bir fotograf');
const bucket = http.createServer((req, res) => void res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': String(PHOTO.length) }).end(req.method === 'HEAD' ? undefined : PHOTO));
bucket.listen(S3_PORT, '127.0.0.1');
after(() => bucket.close());

const h = startApi({ S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`, S3_BUCKET: 'media', S3_KEY: 'testkey', S3_SECRET: 'testsecret', S3_PUBLIC_URL: CDN, ORBIT_BET_MS: '900', ORBIT_IGNITE_MS: '400', ORBIT_PAUSE_MS: '500', ORBIT_RATE: '1', ORBIT_SWEEP_MS: '400' });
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
let admin;
async function setLive(changes) {
  admin ??= await h.account('Yörünge yöneticisi', 'admin');
  const [, view] = await call('GET', '/api/admin/live-settings', null, admin.session);
  const [st, j] = await call('POST', '/api/admin/live-settings', { changes, reason: 'Yörünge testi', baseV: view.v, confirm: true }, admin.session);
  assert.ok(st === 200 || j.error === 'Değişiklik yok', `canlı ayar ${j.error ?? ''}`);
}
let opened = false;
/** The game open to everyone, whatever their level. */
async function openGame() {
  if (opened) return;
  opened = true;
  await setLive({ games_on: 1, games_min_wealth: 0 });
  await ok(call('POST', '/api/admin/games/provider', { id: 'yorunge', status: 'on' }, admin.session));
  await ok(call('POST', '/api/admin/games/game', { id: 'yorunge', status: 'on' }, admin.session));
}
const coinsOf = async (uid) => Number((await q('SELECT coins FROM users WHERE id = $1', [uid]))[0].coins);
const post = (path, body) => call('POST', `/api/orbit/${path}`, body);

/** Someone with the page open: their stream's last word in `seen`, every word in `all`. */
async function pilot(name, coins = 10_000) {
  await openGame();
  const u = await signUp(name);
  if (coins) await h.credit(u.user.id, coins);
  const { url } = await ok(call('POST', '/api/games/launch', { game: 'yorunge' }, u.session), 'açılış');
  const token = new URLSearchParams(new URL(url).hash.slice(1)).get('token');
  const p = { id: u.user.id, session: u.session, token, url, seen: null, all: [], start: coins };
  await connect(p);
  return p;
}
async function connect(p) {
  p.open = await ok(post('open', { token: p.token }), 'oyun');
  p.stop = new AbortController();
  const r = await fetch(`${h.base}/api/orbit/line?k=${p.open.line}`, { signal: p.stop.signal });
  assert.equal(r.status, 200);
  (async () => {
    let buf = '';
    const dec = new TextDecoder();
    for await (const ch of r.body) {
      buf += dec.decode(ch, { stream: true });
      const parts = buf.split('\n\n');
      buf = parts.pop();
      for (const x of parts) if (x.startsWith('data: ')) p.all.push((p.seen = JSON.parse(x.slice(6))));
    }
  })().catch(() => {});
}
const leave = (...ps) => ps.forEach((p) => p.stop.abort());
async function until(fn, what, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(`beklenen olmadı: ${what}`);
    await wait(15);
  }
}
/** The next round whose countdown has just begun, its crash point set (the launch reads it from its row). */
async function nextRound(p, crash) {
  const last = p.seen?.round?.id ?? 0;
  const r = await until(() => p.seen?.round?.phase === 'bet' && p.seen.round.id > last && p.seen.round, 'yeni tur');
  await q('UPDATE orbit_rounds SET crash = $2 WHERE id = $1', [r.id, crash]);
  return r.id;
}
const fuel = (p, round, amount, auto = null, ref = rnd(6), seat = undefined) => post('fuel', { token: p.token, round, amount, auto, ref, seat });
const second = (p, round, amount, auto = null) => fuel(p, round, amount, auto, rnd(6), 1);
const escape = (p, round, seat = undefined) => post('escape', { token: p.token, round, seat });
const flying = (p, round) => until(() => p.seen.round?.id === round && p.seen.round.phase !== 'bet' && Date.now() >= p.seen.round.launchAt + 20, 'kalkış');
const done = (p, round) => until(() => p.seen.round?.id !== round || p.seen.round.phase === 'done', 'patlama');
const allSettled = () => until(async () => (await q('SELECT count(*)::int AS n FROM orbit_fuel WHERE NOT settled'))[0].n === 0, 'cüzdana bildirme');
const txs = (uid) => q("SELECT kind, amount::int AS amount, state FROM game_wallet_tx WHERE user_id = $1 AND provider = 'yorunge' ORDER BY created_at, tx_id", [uid]);

describe('Yörünge: kurallar', () => {
  test('kasa payı %20: turların yaklaşık beşte biri rampada patlar, hiçbir çarpanda dönen %80’i geçmez, tavan 500 kat', () => {
    const max = 50_000;
    const back = 100 - REGISTRY.orbit_house_pct.default;
    assert.equal(back, 80);
    let pad = 0;
    for (let d = 0; d < DRAW; d += 1) if (crashOf(d, back, max) <= 100) pad += 1;
    assert.ok(pad / DRAW > 0.199 && pad / DRAW < 0.21, String(pad / DRAW));
    for (const x of [101, 110, 150, 200, 333, 1_000, 10_000, max]) {
      assert.ok((x * reachChance(x, back, max)) / 100 <= 0.8 + 1e-9, `${x}`);
      assert.ok((x * reachChance(x, back, max)) / 100 > 0.79, `${x}`);
    }
    assert.equal(crashOf(0, back, max), max);
    assert.equal(reachChance(max + 1, back, max), 0);
  });
  test('tırmanış ile süre birbirinin tersi; ödeme aşağı yuvarlanır', () => {
    for (const x of [101, 150, 200, 1_234, 50_000]) {
      const t = msTo(x);
      assert.ok(multAt(t) >= x && multAt(t - 1) < x, String(x));
    }
    assert.equal(multAt(-5), 100);
    assert.equal(payoutOf(33, 101), 33);
  });
  test('bir kişinin bir turda en çok kazancı: 5.000 yakıt 50 katta, 500 yakıt 500 katta iner', () => {
    assert.equal(landOf(5_000, null, 250_000, 50_000), 5_000);
    assert.equal(landOf(500, null, 250_000, 50_000), 50_000);
    assert.equal(landOf(5_000, 200, 250_000, 50_000), 200);
    assert.equal(maxFuelOf(5_000, 250_000), 5_000);
    assert.equal(maxFuelOf(1_000_000, 250_000), 125_000);
    for (const f of [10, 777, 4_999, 125_000]) assert.ok(payoutOf(f, landOf(f, null, 250_000, 50_000)) <= 250_000);
  });
  test('bidonlar oyunların harcama aralığında; otomatik kaçış 1,01 ile tavan arası tam sayı', () => {
    assert.deepEqual(cansOf(10, 5_000), [10, 50, 100, 500, 1_000, 5_000]);
    assert.deepEqual(cansOf(100, 900), [100, 500]);
    assert.deepEqual(cansOf(700, 900), [700]);
    assert.deepEqual(cansOf(700, 600), []);
    assert.equal(autoOf(null, 500), null);
    assert.equal(autoOf(200, 500), 200);
    for (const bad of [100, 501, 2.5, '200', NaN]) assert.equal(autoOf(bad, 500), undefined, String(bad));
  });
  test('ayarlar: kasa payının her değişikliği ve kazanç sınırının yükselmesi iki kez sorulur, ikinci onay listesinde', () => {
    assert.deepEqual([isBig('orbit_house_pct', 10, 5), isBig('orbit_house_pct', 10, 15), isBig('orbit_max_win', 250_000, 100_000), isBig('orbit_max_win', 250_000, 500_000)], [true, true, false, true]);
    assert.deepEqual([isCritical('orbit_house_pct', 10, 5), isCritical('orbit_max_win', 250_000, 500_000), isCritical('orbit_max_win', 250_000, 1_000)], [true, true, false]);
    assert.throws(() => validate('orbit_house_pct', 0));
    assert.equal(REGISTRY.orbit_max_win.group, 'API oyunları');
  });
});

describe('Yörünge: açılış', () => {
  test('göçten sonra kapalı: sağlayıcı kapalı, oyun yöneticilere; uygulama bir şey görmez; anahtar cevapta yok', async () => {
    const u = await signUp('Bakan');
    const [p] = await q("SELECT status, money, kind, length(secret) AS n, secret, player_salt FROM game_providers WHERE id = 'yorunge'");
    assert.deepEqual([p.status, p.money, p.kind, p.n], ['off', true, 'standard', 64]);
    assert.notEqual(p.secret, p.player_salt);
    await setLive({ games_on: 1, games_min_wealth: 0 });
    assert.deepEqual((await ok(call('GET', '/api/games', null, u.session))).games, []);
    // One step in the panel: the provider to admins and test accounts.
    await ok(call('POST', '/api/admin/games/provider', { id: 'yorunge', status: 'staff' }, admin.session));
    assert.deepEqual((await ok(call('GET', '/api/games', null, u.session))).games, [], 'herkese görünmez');
    await refused(call('POST', '/api/games/launch', { game: 'yorunge' }, u.session), 409, /kapalı/);
    const [g] = (await ok(call('GET', '/api/games', null, admin.session))).games;
    assert.deepEqual([g.id, g.name, g.orientation, g.money], ['yorunge', 'Yörünge', 'portrait', true]);
    const l = await ok(call('POST', '/api/games/launch', { game: 'yorunge' }, admin.session));
    assert.match(l.url, /^https:\/\/similarclub\.online\/yorunge\/#token=[\w-]{43}$/);
    assert.ok(!JSON.stringify(await ok(call('GET', '/api/admin/games', null, admin.session))).includes(p.secret));
    await openGame();
  });

  test('sahte belirteç, başka oyunun adresi ve kapalı hat reddedilir; site yalnız bu uçları çağırabilir', async () => {
    await refused(post('open', { token: 'x'.repeat(43) }), 403, /yeniden aç/);
    await refused(post('open', {}), 400);
    assert.equal((await fetch(`${h.base}/api/orbit/line?k=yok`)).status, 403);
    const cors = async (path, origin) => (await fetch(`${h.base}${path}`, { method: 'OPTIONS', headers: { origin } })).headers.get('access-control-allow-origin');
    assert.equal(await cors('/api/orbit/fuel', 'https://similarclub.online'), 'https://similarclub.online');
    assert.equal(await cors('/api/orbit/fuel', 'https://similarclub.online.evil.com'), null);
    assert.equal(await cors('/api/me', 'https://similarclub.online'), null);
  });
});

describe('Yörünge: turlar', () => {
  test('tek başına yakıt alan, kimse kaçmasa da kalkışı görür: sunucu roketin uçtuğunu patlamadan önce söyler', async () => {
    const a = await pilot('Yalnız');
    const id = await nextRound(a, 600);
    await ok(fuel(a, id, 100));
    await until(() => a.seen.round.id === id && Date.now() >= a.seen.round.launchAt + 200, 'kalkış');
    assert.equal(a.seen.round.phase, 'fly', 'sayfa bunu duymazsa Kaç düğmesi hiç çıkmaz');
    assert.equal(a.seen.round.crash, null);
    assert.ok((await ok(escape(a, id))).me.cashed > 100);
    await done(a, id);
  });
  test('elle kaçan o anki çarpanla kazanır, kaçmayan kaybeder, otomatik kaçış hedefinde iner; ilk 3 ve son patlamalar', async () => {
    const [a, b, c] = await Promise.all([pilot('Ayşe'), pilot('Burak'), pilot('Cemre')]);
    const id = await nextRound(a, 400);
    const ref = rnd(6);
    const first = await ok(fuel(a, id, 1_000, null, ref));
    assert.deepEqual([first.me.fuel, first.me.balance], [1_000, 9_000]);
    await ok(fuel(a, id, 1_000, null, ref), 'aynı istek bir kez işler');
    await ok(fuel(a, id, 500));
    await ok(fuel(b, id, 100));
    await ok(fuel(c, id, 100, 200));
    await refused(escape(a, id), 409, /kalkmadı/);
    await flying(a, id);
    await refused(fuel(a, id, 100), 409, /kapandı/);
    await wait(300);
    const e = await ok(escape(a, id));
    assert.ok(e.me.cashed > 110 && e.me.cashed < 400, String(e.me.cashed));
    assert.equal(e.me.payout, Math.floor((1_500 * e.me.cashed) / 100));
    assert.deepEqual((await ok(escape(a, id))).me.payout, e.me.payout, 'ikinci dokunuş aynı cevap');
    await done(a, id);
    const end = a.seen;
    assert.equal(end.round.crash, 400);
    assert.equal(end.last[0], 400);
    assert.deepEqual(end.top.map((x) => x.c), [e.me.cashed, 200].sort((x, y) => y - x));
    assert.deepEqual([b.seen.me.cashed, b.seen.me.payout, c.seen.me.cashed, c.seen.me.payout], [0, 0, 200, 200]);
    await allSettled();
    assert.deepEqual([await coinsOf(a.id), await coinsOf(b.id), await coinsOf(c.id)], [10_000 - 1_500 + e.me.payout, 9_900, 10_100]);
    assert.deepEqual((await txs(b.id)).map((t) => [t.kind, t.amount]), [['debit', 100], ['credit', 0]]);
    // Nobody hears the crash point before the rocket blows up, and nobody sees a whole name or an id.
    for (const s of a.all) if (s.round && s.round.phase !== 'done') assert.equal(s.round.crash, null);
    const text = JSON.stringify(a.all);
    assert.ok(!text.includes(a.id) && !text.includes('Burak') && text.includes('Bur**'));
    assert.equal((await q('SELECT count(*)::int AS n FROM orbit_fuel WHERE token IS NOT NULL'))[0].n, 0, 'belirteç işi bitince silinir');
    leave(a, b, c);
  });

  test('rampada patlayan tur: otomatik kaçışlı da kaybeder; patladıktan sonra kaçılmaz', async () => {
    const a = await pilot('Deniz');
    const id = await nextRound(a, 0);
    await ok(fuel(a, id, 500, 101));
    await done(a, id);
    assert.equal(a.seen.round.crash, 100);
    await refused(escape(a, id), 409, /patladı/);
    await allSettled();
    assert.equal(await coinsOf(a.id), 9_500);
    leave(a);
  });

  test('kazanç sınırına ulaşan kendiliğinden iner; tavana çıkan roket oradakilere tavanı öder', async () => {
    await setLive({ orbit_max_win: 3_000, provider_max_win_x: 5 });
    const [a, b] = await Promise.all([pilot('Ece'), pilot('Fırat')]);
    const id = await nextRound(a, 500);
    await ok(fuel(a, id, 1_000));
    await ok(fuel(b, id, 100));
    await refused(fuel(a, id, 1_000), 409, /daha fazla yakıt/);
    await done(a, id);
    assert.deepEqual([a.seen.me.cashed, a.seen.me.payout, b.seen.me.cashed, b.seen.me.payout], [300, 3_000, 500, 500]);
    await allSettled();
    assert.deepEqual([await coinsOf(a.id), await coinsOf(b.id)], [12_000, 10_400]);
    await setLive({ orbit_max_win: null, provider_max_win_x: null });
    leave(a, b);
  });

  test('tur havadayken kat sınırı düşürülürse kazanç yeni sınırdan ödenir, askıda kalmaz', async () => {
    const a = await pilot('Gül');
    const id = await nextRound(a, 800);
    await ok(fuel(a, id, 100, 700));
    await flying(a, id);
    await setLive({ provider_max_win_x: 2 });
    await done(a, id);
    await allSettled();
    assert.equal(await coinsOf(a.id), 10_100);
    await setLive({ provider_max_win_x: null });
    leave(a);
  });

  test('yakıt: bakiyesi yetmeyen, listede olmayan tutar, bozuk otomatik kaçış, eski tur; hiçbiri jeton düşürmez', async () => {
    const a = await pilot('Hale', 60);
    const id = await nextRound(a, 150);
    await refused(fuel(a, id, 100), 409 - 7, /yetmiyor/);
    await refused(fuel(a, id, 55), 400);
    await refused(fuel(a, id, 10, 100), 400, /çarpan/);
    await refused(fuel(a, id - 1, 10), 409, /kapandı/);
    await refused(post('fuel', { token: a.token, round: id, amount: 10, ref: 'x' }), 400);
    assert.equal(await coinsOf(a.id), 60);
    assert.equal((await ok(fuel(a, id, 50))).me.balance, 10);
    await done(a, id);
    await allSettled();
    leave(a);
  });

  test('aynı anda çok dokunuş: yakıt sınırı aşılmaz, kaçış bir kez öder', async () => {
    const a = await pilot('İpek', 50_000);
    const id = await nextRound(a, 300);
    const r = await Promise.all(Array.from({ length: 12 }, () => fuel(a, id, 1_000)));
    assert.equal(r.filter(([st]) => st === 200).length, 5, 'en çok 5.000');
    await flying(a, id);
    const e = await Promise.all(Array.from({ length: 6 }, () => escape(a, id)));
    assert.equal(new Set(e.map(([, j]) => j.me?.payout)).size, 1);
    await done(a, id);
    await allSettled();
    assert.equal(await coinsOf(a.id), 45_000 + e[0][1].me.payout);
    assert.equal((await txs(a.id)).filter((t) => t.kind === 'credit').length, 1);
    leave(a);
  });

  test('tabloda profil fotoğrafı: adresinde kişinin kimliği yok; gizleyenin ve beni engelleyenin fotoğrafı gelmez', async () => {
    const [a, b, c] = [await pilot('Foto Ayla'), await pilot('Foto Gizli'), await pilot('Foto Yok')];
    for (const p of [a, b]) await q('UPDATE users SET avatar_url = $2 WHERE id = $1', [p.id, `${CDN}/avatar/${p.id}/yuz.jpg`]);
    await ok(call('PATCH', '/api/me/privacy', { globalHideName: true }, b.session), 'gizle');
    const id = await nextRound(a, 200);
    for (const p of [a, b, c]) await ok(fuel(p, id, 100), 'yakıt');
    const row = (p, who) => p.seen.players.find((x) => x.k === who.seen.me.k);
    await until(() => a.seen.round.players === 3 && row(a, c) && row(a, a), 'üçü tabloda');
    const f = row(a, a).f;
    assert.match(f, /^[0-9a-f]{24}$/);
    assert.equal(row(a, b).f, null, 'adını gizleyen');
    assert.equal(row(a, c).f, null, 'fotoğrafı olmayan');
    for (const p of [a, b, c]) assert.ok(!JSON.stringify(a.all).includes(p.id), 'kimse sunucu kimliğiyle görünmez');
    assert.ok(!JSON.stringify(a.all).includes('yuz.jpg'));

    const pic = await fetch(`${h.base}/api/orbit/face/${f}`);
    assert.equal(pic.status, 200);
    assert.match(pic.headers.get('content-type'), /^image\//);
    assert.deepEqual(Buffer.from(await pic.arrayBuffer()), PHOTO);
    for (const x of ['0'.repeat(24), '', '../media/f/x', `avatar/${a.id}/yuz.jpg`]) assert.equal((await fetch(`${h.base}/api/orbit/face/${x}`)).status, 404, x);

    // Whoever a blocked opens the game again (or a new round's page) without a's photo; everyone else keeps seeing it.
    await ok(call('POST', '/api/block', { to: c.id }, a.session), 'engelle');
    c.stop.abort();
    await connect(c);
    const next = await nextRound(a, 200);
    await ok(fuel(a, next, 100), 'yakıt');
    await until(() => a.seen.round.id === next && row(a, a) && c.seen.round?.id === next && row(c, a), 'yeni tur');
    assert.equal(row(a, a).f, f, 'aynı fotoğraf aynı adresle: telefon yeniden indirmez');
    assert.equal(row(c, a).f, null, 'engelleyenin fotoğrafı');
    await done(a, next);
    leave(a, b, c);
    await allSettled();
  });

  test('Çift: iki yakıt birbirinden ayrı uçar; biri kazanır biri kaybeder, cüzdanda ayrı kapanır', async () => {
    const [a, b] = await Promise.all([pilot('Cansu'), pilot('Doruk')]);
    assert.equal(a.open.seats, 2);
    const id = await nextRound(a, 400);
    await ok(fuel(a, id, 100, 200));
    const two = await ok(second(a, id, 500));
    assert.deepEqual([two.me.fuel, two.me.auto, two.me.two.fuel, two.me.two.auto, two.me.balance], [100, 200, 500, null, 9_400]);
    await ok(second(b, id, 50));
    await refused(fuel(a, id, 100, null, rnd(6), 2), 400, /yakıt yeri/);
    await flying(a, id);
    // Two people, three fuels.
    assert.deepEqual([a.seen.round.players, a.seen.round.fuel, a.seen.players.length], [2, 650, 3]);
    await refused(escape(b, id), 409, /yakıtın yok/);
    const e = await ok(escape(b, id, 1));
    assert.ok(e.me.fuel === 0 && e.me.two.cashed >= 100 && e.me.two.payout === Math.floor((50 * e.me.two.cashed) / 100));
    await done(a, id);
    assert.deepEqual([a.seen.me.cashed, a.seen.me.payout, a.seen.me.two.cashed, a.seen.me.two.payout], [200, 200, 0, 0]);
    await allSettled();
    assert.deepEqual([await coinsOf(a.id), await coinsOf(b.id)], [10_000 - 600 + 200, 9_950 + e.me.two.payout]);
    const w = await q("SELECT round_id, kind, amount::int AS amount FROM game_wallet_tx WHERE user_id = $1 AND provider = 'yorunge' ORDER BY round_id, kind DESC", [a.id]);
    assert.deepEqual(w.map((t) => [t.round_id, t.kind, t.amount]), [[`r${id}`, 'debit', 100], [`r${id}`, 'credit', 200], [`r${id}.2`, 'debit', 500], [`r${id}.2`, 'credit', 0]]);
    leave(a, b);
  });

  test('Çift: kazanç sınırı ikisinin toplamınadır, yakıt da birlikte sınırın yarısını geçmez', async () => {
    await setLive({ orbit_max_win: 3_000 });
    const [a, b] = await Promise.all([pilot('Esra'), pilot('Ferit')]);
    const id = await nextRound(a, 900);
    await ok(fuel(a, id, 500));
    await ok(second(a, id, 500));
    await ok(fuel(b, id, 1_000));
    await refused(second(b, id, 1_000), 409, /daha fazla yakıt/);
    await ok(second(b, id, 100, 150));
    await done(a, id);
    assert.deepEqual([a.seen.me.cashed, a.seen.me.payout, a.seen.me.two.cashed, a.seen.me.two.payout], [300, 1_500, 300, 1_500]);
    assert.ok(b.seen.me.payout + b.seen.me.two.payout <= 3_000 && b.seen.me.two.cashed === 150);
    await allSettled();
    assert.equal(await coinsOf(a.id), 12_000);
    assert.equal(await coinsOf(b.id), 10_000 - 1_100 + b.seen.me.payout + 150);
    await setLive({ orbit_max_win: null });
    leave(a, b);
  });

  test('Çift: yeniden başlayan sunucu ikisini ayrı sonuçlandırır: kaçan ödenir, kaçmayan geri verilir', async () => {
    const a = await pilot('Gonca');
    const id = await nextRound(a, 900);
    await ok(fuel(a, id, 100));
    await ok(second(a, id, 500));
    await flying(a, id);
    const e = await ok(escape(a, id, 1));
    leave(a);
    await h.restart();
    await allSettled();
    assert.equal(await coinsOf(a.id), 10_000 - 500 + e.me.two.payout);
    const rows = await q('SELECT seat, state FROM orbit_fuel WHERE round = $1 AND user_id = $2 ORDER BY seat', [id, a.id]);
    assert.deepEqual(rows.map((x) => [x.seat, x.state]), [[0, 'back'], [1, 'win']]);
  });

  test('oyun kapatılınca yakıt alınmaz, havadaki tur öder, yeni tur açılmaz; açılınca sürer', async () => {
    const a = await pilot('Kaan');
    const id = await nextRound(a, 300);
    await ok(fuel(a, id, 100, 250));
    await ok(call('POST', '/api/admin/games/game', { id: 'yorunge', status: 'off' }, admin.session));
    await refused(fuel(a, id, 100), 409, /kapalı/);
    await done(a, id);
    await until(() => a.seen.closed && !a.seen.round, 'kapalı ekranı');
    await allSettled();
    assert.equal(await coinsOf(a.id), 10_150);
    await ok(call('POST', '/api/admin/games/game', { id: 'yorunge', status: 'on' }, admin.session));
    await until(() => a.seen.round?.phase === 'bet', 'yeniden tur');
    leave(a);
  });
});

describe('Yörünge: yeniden başlama', () => {
  test('tur ortasında yeniden başlayan sunucu kaçmamış yakıtı geri verir, kaçanın kazancı kalır', async () => {
    const [a, b] = await Promise.all([pilot('Lale'), pilot('Mert')]);
    const id = await nextRound(a, 50_000);
    await ok(fuel(a, id, 1_000));
    await ok(fuel(b, id, 1_000));
    await flying(a, id);
    const e = await ok(escape(a, id));
    await until(async () => (await q("SELECT 1 FROM orbit_fuel WHERE user_id = $1 AND state = 'win' AND settled", [a.id])).length, 'ödeme');
    leave(a, b);
    await h.restart();
    const before = await q("SELECT greatest(crash, 100) AS crash FROM orbit_rounds WHERE state = 'done' ORDER BY id DESC LIMIT 100");
    assert.ok(before.length > 1);
    assert.deepEqual((await ok(post('open', { token: a.token }), 'oyun')).history, before.map((x) => x.crash), 'ilk açan da geçmiş turları görür');
    assert.deepEqual([await coinsOf(a.id), await coinsOf(b.id)], [9_000 + e.me.payout, 10_000]);
    assert.deepEqual((await txs(b.id)).map((t) => [t.kind, t.state]), [['debit', 'rolled_back'], ['rollback', 'ok']]);
    assert.equal((await q('SELECT state FROM orbit_rounds WHERE id = $1', [id]))[0].state, 'void');
    await h.restart();
    assert.equal(await coinsOf(b.id), 10_000, 'ikinci başlama bir daha vermez');
    // The same page goes on with the same launch.
    await connect(b);
    const next = await nextRound(b, 150);
    await ok(fuel(b, next, 100));
    await done(b, next);
    await allSettled();
    leave(b);
  });

  test('cevabı kaybolan harcama ve yazılmış ama ödenmemiş kazanç da başlarken tamamlanır', async () => {
    const [a, b] = await Promise.all([pilot('Nil'), pilot('Ozan')]);
    const id = await nextRound(a, 150);
    await ok(fuel(b, id, 1_000));
    leave(a, b);
    await h.stop();
    // A fuel written down whose debit never left; a win written down that the wallet never heard of.
    await q("INSERT INTO orbit_fuel (round, user_id, ref, token, amount) VALUES ($1, $2, 'yarim-kalan', $3, 500)", [id, a.id, a.token]);
    await q("UPDATE orbit_fuel SET state = 'win', cashed = 150, payout = 1500 WHERE user_id = $1", [b.id]);
    await h.restart();
    assert.deepEqual([await coinsOf(a.id), await coinsOf(b.id)], [10_000, 10_500]);
    await allSettled();
  });
});

describe('Yörünge: çevresi', () => {
  test('sağlayıcı payı kendi oyunumuzdan düşülmez', async () => {
    const s = await ok(call('GET', '/api/admin/games/summary?period=today', null, admin.session));
    assert.ok(s.totals.stakes > 0);
    assert.equal(s.totals.fee, 0);
    assert.equal(s.totals.kept, s.totals.net);
    assert.equal(s.games.find((g) => g.id === 'yorunge').fee, 0);
  });

  test('hesap silinince tur notları da silinir; havadaki turu bozmaz', async () => {
    const a = await pilot('Pelin');
    const id = await nextRound(a, 200);
    await ok(fuel(a, id, 100));
    assert.equal((await q('SELECT count(*)::int AS n FROM orbit_fuel WHERE user_id = $1', [a.id]))[0].n, 1);
    await ok(call('DELETE', '/api/me', { confirm: 'SIL', confirmText: 'HESABIMI SİL' }, a.session), 'silme');
    assert.equal((await q('SELECT count(*)::int AS n FROM orbit_fuel WHERE user_id = $1', [a.id]))[0].n, 0);
    await done(a, id);
    leave(a);
  });
});
