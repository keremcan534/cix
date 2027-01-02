// API tests against a real Postgres (harness.mjs): sign-in, wallet, profiles, follows, messages, rooms,
// moderation and account deletion. Launch features (phone sign-in, gifts, purchases, push…): launch.test.mjs.
//   PGHOST=127.0.0.1 PGPORT=5432 POSTGRES_USER=postgres POSTGRES_PASSWORD=… npm test
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi, tokenOf } from './harness.mjs';

const h = startApi({}, { moneyCheck: { skip: ['gifts'], why: 'hediye geçmişini puan için doğrudan yazar' } });
const { call, signUp } = h;

describe('Giriş ve cüzdan', () => {
  test('kayıt, tekrar giriş, test yüklemesi tek kez, hediye ve yetersiz bakiye', async () => {
    const a = await signUp('A');
    const b = await signUp('B');
    const [, again] = await call('POST', '/api/auth/dev', { deviceKey: b.deviceKey });
    assert.equal(again.user.id, b.user.id);
    // Tek cihaz: signing in again ended b's first session (single-device.test.mjs).
    b.session = again.session;
    assert.equal((await call('GET', '/api/me'))[0], 401);
    const ref = rnd(6);
    assert.equal((await call('POST', '/api/wallet/test-topup', { amount: 5000, ref }, a.session))[1].user.coins, 5000);
    const [, replay] = await call('POST', '/api/wallet/test-topup', { amount: 5000, ref }, a.session);
    assert.ok(replay.replay && replay.user.coins === 5000);
    const g = rnd(6);
    await Promise.all([1, 2].map(() => call('POST', '/api/wallet/gift', { to: b.user.id, amount: 1200, ref: g }, a.session)));
    assert.equal((await call('GET', '/api/me', null, a.session))[1].user.coins, 3800);
    assert.equal((await call('GET', '/api/me', null, b.session))[1].user.diamonds, 1200);
    assert.equal((await call('POST', '/api/wallet/gift', { to: b.user.id, amount: 999999, ref: rnd(6) }, a.session))[0], 409);
    assert.equal((await call('POST', '/api/wallet/gift', { to: a.user.id, amount: 1, ref: rnd(6) }, a.session))[0], 400);
  });

  test('uygulama içi harcama: jeton düşer, tek kez, yetersiz bakiye ve geçersiz istek', async () => {
    const a = await signUp('A');
    await call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, a.session);
    const ref = rnd(6);
    const twice = await Promise.all([1, 2].map(() => call('POST', '/api/wallet/spend', { amount: 150, reason: 'Mağaza: Ses Dalgası', ref }, a.session)));
    assert.deepEqual(twice.map(([st]) => st), [200, 200]);
    assert.equal((await call('GET', '/api/me', null, a.session))[1].user.coins, 850);
    const [short, why] = await call('POST', '/api/wallet/spend', { amount: 15_000, reason: 'Rütbe: Gemici (30 gün)', ref: rnd(6) }, a.session);
    assert.equal(short, 409);
    assert.match(why.error, /Yetersiz/);
    assert.equal((await call('POST', '/api/wallet/spend', { amount: -5, reason: 'x', ref: rnd(6) }, a.session))[0], 400);
    assert.equal((await call('POST', '/api/wallet/spend', { amount: 5, reason: ' ', ref: rnd(6) }, a.session))[0], 400);
    const [, rows] = await call('GET', '/api/ledger', null, a.session);
    assert.equal(rows.rows[0].reason, 'Mağaza: Ses Halkası (7 gün)', 'eski ad bugünkü ürüne bağlanır');
  });

  test('elmas → jeton çevirisi: sunucunun kuru, tek kez, yetersiz bakiye ve alt sınır', async () => {
    const a = await signUp('A');
    const b = await signUp('B');
    await call('POST', '/api/wallet/test-topup', { amount: 5000, ref: rnd(6) }, a.session);
    await call('POST', '/api/wallet/gift', { to: b.user.id, amount: 1200, ref: rnd(6) }, a.session);
    const [locked, why] = await call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 1000, ref: rnd(6) }, b.session);
    assert.equal(locked, 409, 'mağaza jetonuyla gelen elmas 7 gün kilitli');
    assert.match(why.error, /kilidi henüz açılmadı/);
    await h.sql.query('UPDATE diamond_locks SET unlock_at = now()');
    const ref = rnd(6);
    const both = await Promise.all([1, 2].map(() => call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 1000, ref, coins: 999999 }, b.session)));
    for (const [st, j] of both) assert.equal(st, 200, j.error);
    assert.equal(both[0][1].coins, 230, 'jetonu sunucu hesaplar; istemcinin yazdığı sayılmaz (1.000 elmas = 1 USD = 50,62 TL, 1.000 jeton = 220 TL)');
    const [, mine] = await call('GET', '/api/me', null, b.session);
    assert.deepEqual([mine.user.diamonds, mine.user.coins], [200, 230]);
    assert.equal((await call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 201, ref: rnd(6) }, b.session))[0], 409);
    assert.equal((await call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 99, ref: rnd(6) }, b.session))[0], 400);
    assert.equal((await call('POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 150.5, ref: rnd(6) }, b.session))[0], 400);
    const [, after] = await call('GET', '/api/me', null, b.session);
    assert.deepEqual([after.user.diamonds, after.user.coins], [200, 230], 'reddedilen istek bakiyeye dokunmaz');
    // An app from before the coin value (no coinValueTl) is told to update; nothing moves.
    const [old, oldWhy] = await call('POST', '/api/wallet/exchange', { diamonds: 100, ref: rnd(6), usdTry: 50.62 }, b.session);
    assert.deepEqual([old, oldWhy.code], [409, 'update_required']);
    const [, still] = await call('GET', '/api/me', null, b.session);
    assert.deepEqual([still.user.diamonds, still.user.coins], [200, 230]);
  });
});

describe('Profil', () => {
  test('güncelleme, kullanıcı adı yakında, 18 yaş, doğum tarihi bir kez', async () => {
    const a = await signUp('Ada');
    const b = await signUp('Bora');
    const name = `ada_${rnd(3)}`;
    // Choosing or changing a username will be a paid feature (owners, 22 Nov 2026): refused for everyone, older apps
    // included, and the rest of the save with it.
    const [no, refused] = await call('PATCH', '/api/me', { username: name, bio: 'Yeni' }, a.session);
    assert.deepEqual([no, refused.error], [403, 'Kullanıcı adı değiştirme yakında açılacak. Kullanıcı adını eski haline getirip yeniden kaydet.']);
    assert.equal((await call('GET', '/api/me', null, a.session))[1].user.bio, '', 'hiçbir alan değişmez');
    // One already held (from before) comes back on every save of every app's form: that is no change.
    await h.sql.query('UPDATE users SET username = $2 WHERE id = $1', [a.user.id, name]);
    const [st, j] = await call('PATCH', '/api/me', { username: name.toUpperCase(), gender: 'Kadın', birthDate: '2000-05-20', city: 'İzmir', bio: 'Merhaba', interests: ['🎧 Müzik', '☕ Kahve'] }, a.session);
    assert.equal(st, 200, j.error);
    assert.equal(j.user.username, name, 'küçük harfe çevrilir');
    assert.ok(j.user.age >= 26);
    assert.equal((await call('PATCH', '/api/me', { username: `${name}x` }, a.session))[0], 403, 'değiştirilemez');
    assert.equal((await call('PATCH', '/api/me', { username: name }, b.session))[0], 403, 'başkasınınki de seçilemez');
    const young = new Date(Date.now() - 17 * 365.25 * 864e5).toISOString().slice(0, 10);
    assert.equal((await call('PATCH', '/api/me', { birthDate: young }, b.session))[0], 403, '18 yaş altı');
    // A day that doesn't exist passes the route's format check (JavaScript reads 2000-02-31 as 2 March); Postgres
    // refuses it (22008) and index.mjs answers 400, not 500.
    for (const d of ['2000-02-31', '2001-04-31', '2001-02-29']) assert.equal((await call('PATCH', '/api/me', { birthDate: d }, b.session))[0], 400, d);
    assert.equal((await call('PATCH', '/api/me', { birthDate: '1999-01-01' }, a.session))[0], 409, 'doğum tarihi değişmez');
    assert.equal((await call('PATCH', '/api/me', { interests: ['🦄 Yok'] }, a.session))[0], 400);
    assert.equal((await call('PATCH', '/api/me', { avatarUrl: 'http://x.com/a.png' }, a.session))[0], 400, 'yalnız https');
  });

  test('herkese açık profil bakiye ve doğum tarihi göstermez', async () => {
    const a = await signUp('Can');
    const b = await signUp('Deniz');
    await call('PATCH', '/api/me', { birthDate: '1995-03-03' }, a.session);
    const [, j] = await call('GET', `/api/user?id=${a.user.id}`, null, b.session);
    assert.equal(j.user.name, 'Can');
    assert.equal(j.user.coins, undefined);
    assert.equal(j.user.birthDate, undefined);
    assert.equal(j.user.role, undefined);
    assert.equal(typeof j.user.age, 'number');
  });
});

describe('Takip ve engelleme', () => {
  test('takip sayıları; engelleme takipleri bitirir ve iki yönde de kapatır', async () => {
    const a = await signUp('Ece');
    const b = await signUp('Fatih');
    await call('POST', '/api/follow', { to: b.user.id }, a.session);
    await call('POST', '/api/follow', { to: a.user.id }, b.session);
    let [, j] = await call('GET', `/api/user?id=${b.user.id}`, null, a.session);
    assert.deepEqual([j.user.followers, j.user.following, j.user.isFollowing], [1, 1, true]);
    assert.equal((await call('GET', '/api/following', null, a.session))[1].users[0].id, b.user.id);

    assert.equal((await call('POST', '/api/block', { to: b.user.id }, a.session))[1].blocked, true);
    [, j] = await call('GET', `/api/user?id=${b.user.id}`, null, a.session);
    assert.deepEqual([j.user.followers, j.user.following, j.user.blockedByMe], [0, 0, true], 'takipler bitti; engelleyen açabilir');
    assert.equal((await call('GET', `/api/user?id=${a.user.id}`, null, b.session))[0], 404, 'engellenen için yok');
    assert.equal((await call('POST', '/api/follow', { to: a.user.id }, b.session))[0], 403);
    assert.equal((await call('GET', '/api/blocks', null, a.session))[1].users.length, 1);
    await call('POST', '/api/block', { to: b.user.id, block: false }, a.session);
    assert.equal((await call('POST', '/api/follow', { to: a.user.id }, b.session))[0], 200, 'engel kalkınca takip edilebilir');
  });

  test('Takipçiler ve Takip listeleri: yalnızca hesabın sahibi görür', async () => {
    const a = await signUp('Gül');
    const b = await signUp('Hakan');
    const c = await signUp('Irmak');
    await call('POST', '/api/follow', { to: a.user.id }, b.session);
    await call('POST', '/api/follow', { to: a.user.id }, c.session);
    let [s, j] = await call('GET', '/api/followers', null, a.session);
    assert.equal(s, 200);
    assert.deepEqual(j.users.map((u) => u.id), [c.user.id, b.user.id], 'en yeni önce');
    assert.ok(!Number.isNaN(Date.parse(j.users[0].followedAt)));
    [, j] = await call('GET', `/api/followers?user=${a.user.id}`, null, a.session);
    assert.equal(j.users.length, 2, 'kendi kimliğiyle de olur');
    // Someone else's lists: refused for a follower, for a friend (follow both ways) and for a stranger, either side.
    await call('POST', '/api/follow', { to: b.user.id }, a.session);
    for (const [side, owner, viewer] of [
      ['followers', a, b],
      ['following', a, b],
      ['followers', b, a],
      ['following', c, a],
      ['followers', a, c],
    ]) {
      [s, j] = await call('GET', `/api/${side}?user=${owner.user.id}`, null, viewer.session);
      assert.equal(s, 403, `${side} ${owner.user.name} → ${viewer.user.name}`);
      assert.equal(j.error, 'Takip listelerini yalnızca hesabın sahibi görebilir');
      assert.equal(j.code, 'lists_private');
      assert.equal(j.users, undefined, 'liste yok');
    }
    assert.equal((await call('GET', '/api/followers?user=nope', null, a.session))[0], 400);
    // A block ends the follows both ways: gone from my own list too.
    await call('POST', '/api/block', { to: b.user.id }, a.session);
    [, j] = await call('GET', '/api/followers', null, a.session);
    assert.deepEqual(j.users.map((u) => u.id), [c.user.id]);
  });

  test('profildeki sayılar: Takipçi ve Takip tek yönlü, karşılıklı olanlar yalnız Arkadaş; listelerle aynı', async () => {
    const a = await signUp('Jale');
    const friend = await signUp('Kaan');
    const fan = await signUp('Lale');
    const star = await signUp('Mert');
    const gone = await signUp('Nur');
    const viewer = await signUp('Oya');
    await call('POST', '/api/follow', { to: friend.user.id }, a.session);
    await call('POST', '/api/follow', { to: a.user.id }, friend.session);
    await call('POST', '/api/follow', { to: a.user.id }, fan.session);
    await call('POST', '/api/follow', { to: star.user.id }, a.session);
    await call('POST', '/api/follow', { to: a.user.id }, gone.session);
    await call('DELETE', '/api/me', null, gone.session);
    const counts = async (s) => {
      const u = (await call('GET', `/api/user?id=${a.user.id}`, null, s))[1].user;
      return { followers: u.followers, following: u.following, oneWay: u.oneWay, friends: u.friends };
    };
    const mine = await counts(a.session);
    assert.deepEqual(mine, { followers: 2, following: 2, oneWay: { followers: 1, following: 1 }, friends: 1 }, 'toplamlar eski uygulamalar için kalır');
    assert.deepEqual(await counts(viewer.session), mine, 'başkası da aynı sayıları görür');
    // The owner's lists, split as the app splits GET /api/me/friends, are exactly these numbers.
    const ties = (await call('GET', '/api/me/friends', null, a.session))[1].friends;
    const only = (f) => ties.filter(f).map((t) => t.id);
    assert.deepEqual(only((t) => t.iFollow && !t.followsMe), [star.user.id]);
    assert.deepEqual(only((t) => t.followsMe && !t.iFollow), [fan.user.id]);
    assert.deepEqual(only((t) => t.iFollow && t.followsMe), [friend.user.id]);
    // Following the fan back makes them a friend: out of Takipçi, into Arkadaş.
    await call('POST', '/api/follow', { to: fan.user.id }, a.session);
    assert.deepEqual(await counts(a.session), { followers: 2, following: 3, oneWay: { followers: 0, following: 1 }, friends: 2 });
  });
});

describe('Keşfet', () => {
  test('gerçek kişiler, en son aktif önce; ben ve engelli kişiler yok', async () => {
    const a = await h.member('Irmak');
    const b = await h.member('Jale');
    const c = await h.member('Kaan');
    let [st, j] = await call('GET', '/api/discover', null, a.session);
    assert.equal(st, 200);
    const ids = j.users.map((u) => u.id);
    assert.ok(!ids.includes(a.user.id), 'kendimi görmem');
    assert.ok(ids.includes(b.user.id) && ids.includes(c.user.id));
    assert.equal(ids.indexOf(c.user.id) < ids.indexOf(b.user.id), true, 'son giren önce');
    assert.equal(j.users.find((u) => u.id === c.user.id).online, true);
    await call('POST', '/api/block', { to: a.user.id }, b.session);
    [, j] = await call('GET', '/api/discover', null, a.session);
    assert.ok(!j.users.some((u) => u.id === b.user.id), 'beni engelleyen görünmez');
    assert.equal((await call('GET', '/api/discover'))[0], 401);
  });

  test('karşı cinsiyet; yeni üyeler; öne çıkanlar: bu haftanın birebir puanı, erkeğe yayıncılar, kadına erkekler', async () => {
    const q = (s, p) => h.sql.query(s, p);
    const [man, rich, newbie, star, quiet, woman] = await Promise.all(['Levent', 'Mert', 'Nuri', 'Oya', 'Pelin', 'Rana'].map((n) => signUp(n)));
    await q("UPDATE users SET gender = 'Erkek' WHERE id = ANY($1::uuid[])", [[man, rich, newbie].map((x) => x.user.id)]);
    await q("UPDATE users SET gender = 'Kadın' WHERE id = ANY($1::uuid[])", [[star, quiet, woman].map((x) => x.user.id)]);
    await q("UPDATE users SET created_at = now() + interval '1 minute' WHERE id = $1", [newbie.user.id]);
    const ids = async (s, list = '') => (await call('GET', `/api/discover${list && `?list=${list}`}`, null, s))[1].users.map((u) => u.id);
    const home = await ids(man.session);
    assert.ok(home.includes(star.user.id) && !home.includes(rich.user.id), 'erkek kadınları görür');
    assert.ok((await ids(star.session)).includes(rich.user.id) && !(await ids(star.session)).includes(quiet.user.id), 'kadın erkekleri görür');
    assert.equal((await ids(star.session, 'new'))[0], newbie.user.id, 'en yeni üye önce');
    // Oya and Pelin are agency streamers; Mert sent Oya a gift in a private chat.
    const [ag] = (await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, 'Kıyı', 1, 'approved') RETURNING id", [`K${rnd(3).toUpperCase()}`])).rows;
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $3, 'admin'), ($2, $3, 'admin')", [star.user.id, quiet.user.id, ag.id]);
    await q("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, place, ref) VALUES ($1, $2, 'gul', 1, 500, 500, 'chat', $3)", [rich.user.id, star.user.id, rnd(6)]);
    // Score (featured_* defaults): Mert–Oya gift 500 → 5 each. Nuri–Pelin: 3 messages (3) and a 1-minute video call
    // (10) → 13 each. An automatic message and last week's call don't count.
    let featured = await ids(man.session, 'featured');
    assert.deepEqual(featured.slice(0, 2), [star.user.id, quiet.user.id], 'puanı olan yayıncı önce, sonra öteki yayıncı');
    for (let i = 0; i < 3; i++) await q("INSERT INTO messages (sender, recipient, body, ref) VALUES ($1, $2, 'Merhaba', $3)", [newbie.user.id, quiet.user.id, rnd(6)]);
    await q("INSERT INTO messages (sender, recipient, body, ref, source) VALUES ($1, $2, 'Selam', $3, 'auto_opener')", [quiet.user.id, rich.user.id, rnd(6)]);
    const talk = (a, b, ago) =>
      q("INSERT INTO calls (kind, mode, caller, callee, status, started_at, ended_at, ref) VALUES ('call', 'video', $1, $2, 'ended', now() - make_interval(days => $3, secs => 60), now() - make_interval(days => $3), $4)", [a, b, ago, rnd(6)]);
    await talk(newbie.user.id, quiet.user.id, 0);
    await talk(rich.user.id, star.user.id, 8);
    featured = await ids(man.session, 'featured');
    assert.deepEqual(featured.slice(0, 2), [quiet.user.id, star.user.id], 'mesaj ve görüşme dakikası puanı yükseltir');
    assert.ok(!featured.includes(woman.user.id), 'yayıncı olmayan öne çıkmaz');
    assert.deepEqual(await ids(star.session, 'featured'), [newbie.user.id, rich.user.id], 'kadın birebiri en çok kullanan erkekleri görür');
    assert.deepEqual(await ids(woman.session, 'featured'), [newbie.user.id, rich.user.id], 'yayıncı olmayan kadın da');
    assert.equal((await call('GET', '/api/discover?list=hepsi', null, man.session))[0], 400);
  });
});

describe('Mesajlar', () => {
  test('gönderme bir kez, sohbet listesi, okunmamış ve okundu; engelde kapalı', async () => {
    const a = await signUp('Gül');
    const b = await signUp('Hakan');
    const ref = rnd(6);
    const [st, m] = await call('POST', '/api/messages', { to: b.user.id, text: '  Selam!  ', ref }, a.session);
    assert.equal(st, 200, m.error);
    assert.equal(m.message.text, 'Selam!');
    assert.equal((await call('POST', '/api/messages', { to: b.user.id, text: 'Selam!', ref }, a.session))[1].replay, true);
    await call('POST', '/api/messages', { to: a.user.id, text: 'Selam, nasılsın?', ref: rnd(6) }, b.session);
    await call('POST', '/api/messages', { to: b.user.id, text: 'İyiyim', ref: rnd(6) }, a.session);

    const [, list] = await call('GET', `/api/messages?with=${a.user.id}`, null, b.session);
    assert.deepEqual(list.messages.map((x) => x.text), ['İyiyim', 'Selam, nasılsın?', 'Selam!']);
    const [, older] = await call('GET', `/api/messages?with=${a.user.id}&before=${list.messages[1].id}`, null, b.session);
    assert.deepEqual(older.messages.map((x) => x.text), ['Selam!']);

    let [, conv] = await call('GET', '/api/conversations', null, b.session);
    assert.equal(conv.conversations.length, 1);
    assert.deepEqual([conv.conversations[0].user.id, conv.conversations[0].last.text, conv.conversations[0].unread], [a.user.id, 'İyiyim', 2]);
    assert.equal((await call('POST', '/api/messages/read', { with: a.user.id }, b.session))[1].read, 2);
    [, conv] = await call('GET', '/api/conversations', null, b.session);
    assert.equal(conv.conversations[0].unread, 0);

    await call('POST', '/api/block', { to: a.user.id }, b.session);
    assert.equal((await call('POST', '/api/messages', { to: b.user.id, text: 'Hey', ref: rnd(6) }, a.session))[0], 403);
    assert.equal((await call('POST', '/api/messages', { to: a.user.id, text: 'x'.repeat(1001), ref: rnd(6) }, b.session))[0], 400);
  });
});

describe('Odalar ve ses token’ı', () => {
  test('oda açma, tek açık oda, şifre, yönetici, atma, kara liste, kapanma', async () => {
    const owner = await signUp('Sahip');
    const admin = await signUp('Yönetici');
    const guest = await signUp('Misafir');
    // A password lock needs a Lv.4 room or VIP: a new account gets a 403 and no room.
    assert.equal((await call('POST', '/api/rooms', { title: 'Gece Sohbeti', password: '1234' }, owner.session))[0], 403);
    await h.sql.query('UPDATE users SET room_xp = 25000 WHERE id = $1', [owner.user.id]);
    const [st, j] = await call('POST', '/api/rooms', { title: 'Gece Sohbeti', password: '1234' }, owner.session);
    assert.equal(st, 200, j.error);
    const room = j.room;
    assert.ok(room.hasPassword);
    assert.equal((await call('POST', '/api/rooms', { title: 'İkinci' }, owner.session))[0], 409);
    assert.ok((await call('GET', '/api/rooms', null, guest.session))[1].rooms.some((r) => r.id === room.id));

    const lk = `oda-${room.id}`;
    assert.equal((await call('GET', `/token?room=${lk}`, null, guest.session))[0], 403, 'şifresiz');
    assert.equal((await call('GET', `/token?room=${lk}&password=0000`, null, guest.session))[0], 403, 'yanlış şifre');
    const [, t] = await call('GET', `/token?room=${lk}&password=1234`, null, guest.session);
    assert.equal(tokenOf(t.token).video.room, lk);
    assert.equal((await call('GET', `/token?room=${lk}`, null, owner.session))[0], 200, 'sahip şifresiz girer');
    assert.equal(t.ttl, 600, 'kısa ömürlü token');
    assert.equal(tokenOf(t.token).sub, guest.user.id, 'kimlik oturumdan');
    // Only open server rooms: the sample rooms and made-up names get no token (ALLOW_PROTOTYPE_ROOMS is off).
    assert.equal((await call('GET', '/token?room=oda-r1', null, guest.session))[0], 404, 'prototip odası yok');
    assert.equal((await call('GET', `/token?room=oda-${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`, null, guest.session))[0], 404, 'olmayan oda');

    assert.equal((await call('POST', '/api/rooms/ban', { room: room.id, user: guest.user.id, minutes: 10 }, guest.session))[0], 403, 'yetkisiz');
    await call('POST', '/api/rooms/admin', { room: room.id, user: admin.user.id }, owner.session);
    assert.equal((await call('POST', '/api/rooms/ban', { room: room.id, user: guest.user.id, minutes: 10 }, admin.session))[0], 200);
    assert.equal((await call('GET', `/token?room=${lk}&password=1234`, null, guest.session))[0], 403, 'atılan giremez');
    assert.equal((await call('POST', '/api/rooms/ban', { room: room.id, user: owner.user.id, minutes: 10 }, admin.session))[0], 400, 'sahip atılamaz');
    await call('POST', '/api/rooms/unban', { room: room.id, user: guest.user.id }, admin.session);
    assert.equal((await call('GET', `/token?room=${lk}&password=1234`, null, guest.session))[0], 200, 'yasak kalkınca girer');
    await call('POST', '/api/rooms/ban', { room: room.id, user: guest.user.id, minutes: null }, owner.session);
    assert.equal((await call('GET', `/token?room=${lk}&password=1234`, null, guest.session))[1].error, 'Bu odaya giremezsin', 'kara liste');

    // Renaming: the owner only, 3–40 characters; the list shows the new name.
    assert.equal((await call('POST', '/api/rooms/update', { id: room.id, title: 'Başka ad' }, admin.session))[0], 403, 'adı sahip değiştirir');
    assert.equal((await call('POST', '/api/rooms/update', { id: room.id, title: 'ab' }, owner.session))[0], 400, 'çok kısa ad');
    const [renameStatus, renamed] = await call('POST', '/api/rooms/update', { id: room.id, title: '  Yeni Adım  ', announcement: 'Hoş geldin' }, owner.session);
    assert.equal(renameStatus, 200);
    assert.equal(renamed.room.title, 'Yeni Adım');
    assert.equal(renamed.room.announcement, 'Hoş geldin');
    const [, bulletinOnly] = await call('POST', '/api/rooms/update', { id: room.id, announcement: '' }, owner.session);
    assert.equal(bulletinOnly.room.title, 'Yeni Adım', 'yalnız bülten değişince ad kalır');
    assert.equal((await call('GET', `/api/room?id=${room.id}`, null, guest.session))[1].room.title, 'Yeni Adım');

    assert.equal((await call('POST', '/api/rooms/close', { id: room.id }, admin.session))[0], 403, 'kapatmak sahibin işi');
    await call('POST', '/api/rooms/close', { id: room.id }, owner.session);
    assert.equal((await call('GET', `/token?room=${lk}`, null, owner.session))[0], 410);
    assert.equal((await call('POST', '/api/rooms/update', { id: room.id, title: 'Kapalı oda' }, owner.session))[0], 410, 'kapanan oda düzenlenmez');
    assert.equal((await call('POST', '/api/rooms', { title: 'Yeni oda' }, owner.session))[0], 200, 'kapanınca yeni oda açılır');
  });

  test('ses sunucusu (LIVEKIT_API_URL) bağlı değilken odada hediye yine gider; koltuk taşıma açıkça reddedilir', async () => {
    const owner = await signUp('Bağlantısız Sahip');
    const fan = await signUp('Hayran');
    const [, j] = await call('POST', '/api/rooms', { title: 'Sessiz Oda' }, owner.session);
    await call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, fan.session);
    const [st, g] = await call('POST', '/api/gifts/send', { to: owner.user.id, giftId: 'g4', count: 1, room: j.room.id, ref: rnd(6) }, fan.session);
    assert.equal(st, 200, g.error);
    assert.equal(g.user.coins, 800);
    assert.equal((await call('POST', '/api/rooms/seat', { room: j.room.id, action: 'remove', user: fan.user.id }, owner.session))[0], 503);
    // A lock is kept on the room itself: it needs no voice server.
    assert.deepEqual((await call('POST', '/api/rooms/seat', { room: j.room.id, action: 'lock', seat: 2 }, owner.session))[1].lockedSeats, [2]);
  });

  test('sahibini engellediğin oda listede yok ve girilmez', async () => {
    const owner = await signUp('Oda Sahibi');
    const other = await signUp('Diğer');
    const [, j] = await call('POST', '/api/rooms', { title: 'Müzik' }, owner.session);
    await call('POST', '/api/block', { to: owner.user.id }, other.session);
    assert.ok(!(await call('GET', '/api/rooms', null, other.session))[1].rooms.some((r) => r.id === j.room.id));
    assert.equal((await call('GET', `/token?room=oda-${j.room.id}`, null, other.session))[0], 403);
  });
});

describe('Şikâyet ve moderasyon', () => {
  test('şikâyet bir kez; yetkili kuyruğu görür, askıya alır; askıdaki hesap kullanılamaz', async () => {
    const reporter = await signUp('Şikâyetçi');
    const bad = await signUp('Kötü');
    const mod = await signUp('Moderatör');
    for (let i = 0; i < 2; i++) assert.equal((await call('POST', '/api/report', { type: 'user', id: bad.user.id, reason: 'Taciz', note: 'Odada herkese küfretti.' }, reporter.session))[0], 200);
    assert.equal((await call('POST', '/api/report', { type: 'kedi', id: 'x', reason: 'a' }, reporter.session))[0], 400);

    assert.equal((await call('GET', '/api/admin/reports', null, reporter.session))[0], 403, 'kullanıcı kuyruğu göremez');
    await h.sql.query("UPDATE users SET role = 'moderator' WHERE id = $1", [mod.user.id]);
    const [, q] = await call('GET', '/api/admin/reports', null, mod.session);
    const mine = q.reports.filter((r) => r.target.id === bad.user.id);
    assert.equal(mine.length, 1, 'aynı kişi aynı hedefi bir kez şikâyet eder');
    assert.deepEqual([mine[0].target.name, mine[0].target.staff, mine[0].target.bannedUntil], [bad.user.name, false, null], 'şikâyet edilenin adı görünür');
    assert.equal((await call('POST', '/api/admin/reports/handle', { id: mine[0].id, status: 'actioned', banDays: 0 }, mod.session))[0], 400);
    assert.equal((await call('GET', '/api/admin/reports', null, mod.session))[1].reports.some((r) => r.id === mine[0].id), true, 'geçersiz istek şikâyeti açık bırakır');
    const [st, handled] = await call('POST', '/api/admin/reports/handle', { id: mine[0].id, status: 'actioned', banDays: 7 }, mod.session);
    assert.equal(st, 200, handled.error);
    assert.ok(handled.bannedUntil);
    const [, done] = await call('GET', '/api/admin/reports?status=actioned', null, mod.session);
    assert.ok(done.reports.find((r) => r.id === mine[0].id).target.bannedUntil, 'askı süresi listede görünür');
    assert.equal((await call('GET', '/api/me', null, bad.session))[0], 401, 'ban oturumları kapatır');
    const [code, err] = await call('POST', '/api/auth/dev', { deviceKey: bad.deviceKey }, null);
    assert.equal(code, 403);
    assert.equal(err.code, 'account_banned');
    await call('POST', '/api/admin/ban', { user: bad.user.id, days: null }, mod.session);
    const [back, again0] = await call('POST', '/api/auth/dev', { deviceKey: bad.deviceKey }, null);
    assert.equal(back, 200, 'yasak kaldırılınca açılır');
    bad.session = again0.session;
    assert.equal((await call('POST', '/api/admin/ban', { user: mod.user.id, days: 1 }, mod.session))[0], 404, 'yetkili askıya alınamaz');

    // Handled: a new report of the same person is a new item in the queue, not dropped.
    assert.equal((await call('POST', '/api/report', { type: 'user', id: bad.user.id, reason: 'Yine taciz', note: 'Odada herkese küfretti.' }, reporter.session))[0], 200);
    const again = (await call('GET', '/api/admin/reports', null, mod.session))[1].reports.filter((r) => r.target.id === bad.user.id);
    assert.equal(again.length, 1, 'yeni şikâyet kuyrukta');
    assert.notEqual(again[0].id, mine[0].id);

    // A timed ban rests the person's own room at once; it isn't closed for good (ban-room.test.mjs).
    const [, room] = await call('POST', '/api/rooms', { title: 'Kötünün Odası' }, bad.session);
    assert.equal((await call('POST', '/api/admin/ban', { user: bad.user.id, days: 3 }, mod.session))[0], 200);
    const own = (await h.sql.query('SELECT closed_at, paused_at FROM rooms WHERE id = $1', [room.room.id])).rows[0];
    assert.ok(own.paused_at && !own.closed_at, 'odası dinlenir');
    assert.equal((await call('GET', '/api/room?id=not-a-uuid', null, mod.session))[0], 400);
  });

  test('oda şikâyetinde odanın adı görünür; rolü kişi kendi /api/me yanıtında görür', async () => {
    const owner = await signUp('Oda Sahibi');
    const reporter = await signUp('Şikâyetçi');
    const mod = await signUp('Moderatör');
    await h.sql.query("UPDATE users SET role = 'moderator' WHERE id = $1", [mod.user.id]);
    const [, j] = await call('POST', '/api/rooms', { title: 'Gece Sohbeti' }, owner.session);
    assert.equal((await call('POST', '/api/report', { type: 'room', id: j.room.id, reason: 'Spam', note: 'Odada herkese küfretti.' }, reporter.session))[0], 200);
    assert.equal((await call('POST', '/api/report', { type: 'user', id: mod.user.id, reason: 'Spam', note: 'Odada herkese küfretti.' }, reporter.session))[0], 200);
    const [, q] = await call('GET', '/api/admin/reports', null, mod.session);
    const room = q.reports.find((r) => r.target.id === j.room.id);
    assert.deepEqual([room.target.type, room.target.name, room.target.staff], ['room', 'Gece Sohbeti', false]);
    assert.equal(q.reports.find((r) => r.target.id === mod.user.id).target.staff, true, 'yetkili hesabı işaretli');
    assert.equal((await call('GET', '/api/me', null, mod.session))[1].user.role, 'moderator');
    assert.equal((await call('GET', '/api/me', null, reporter.session))[1].user.role, 'user');
  });
});

describe('Hesap silme', () => {
  test('kişisel veriler gider, işlem kaydı kalır, aynı cihaz yeni hesap açar', async () => {
    const a = await signUp('Silinecek');
    const b = await signUp('Arkadaş');
    await h.sql.query('UPDATE users SET username = $2 WHERE id = $1', [a.user.id, `sil_${rnd(3)}`]);
    await call('PATCH', '/api/me', { bio: 'gizli', birthDate: '1990-01-01' }, a.session);
    await call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, a.session);
    await call('POST', '/api/follow', { to: b.user.id }, a.session);
    await call('POST', '/api/messages', { to: b.user.id, text: 'merhaba', ref: rnd(6) }, a.session);
    const [, r] = await call('POST', '/api/rooms', { title: 'Odam' }, a.session);

    assert.equal((await call('DELETE', '/api/me', null, a.session))[1].deleted, true);
    assert.equal((await call('GET', '/api/me', null, a.session))[0], 401, 'oturum kapandı');
    assert.equal((await call('GET', `/api/user?id=${a.user.id}`, null, b.session))[0], 404);
    assert.equal((await call('GET', '/api/conversations', null, b.session))[1].conversations.length, 0, 'mesajlar silindi');
    assert.equal((await call('GET', `/api/room?id=${r.room.id}`, null, b.session))[1].room.closed, true);
    const row = (await h.sql.query('SELECT name, username, bio, birth_date, device_key_hash FROM users WHERE id = $1', [a.user.id])).rows[0];
    assert.deepEqual(row, { name: 'Silinmiş hesap', username: null, bio: '', birth_date: null, device_key_hash: null });
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM ledger WHERE user_id = $1', [a.user.id])).rows[0].n, 1, 'mali kayıt saklanır');
    const again = await signUp('Yeni', a.deviceKey);
    assert.notEqual(again.user.id, a.user.id, 'aynı cihaz yeni ve boş hesap');
    assert.equal(again.user.coins, 0);
  });
});
