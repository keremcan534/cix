// 1v1 (one-on-one.mjs) against a real Postgres: paid messages to a streamer, free ones on a mutual follow, the
// heart level that opens calls, a call's minutes paid as they start and cut off when the coins run out, the free
// calls between people who follow each other (3 a day, 58 s each, then paid), and Eşleşme with its free matches.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi, tokenOf } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', CALL_SWEEP_MS: '300' }, { moneyCheck: { skip: ['gifts'], why: 'hediye geçmişini puan için doğrudan yazar' } });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const me = async (s) => (await call('GET', '/api/me', null, s))[1].user;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const topUp = (s, amount = 1000) => ok(call('POST', '/api/wallet/test-topup', { amount, ref: rnd(6) }, s), 'yükleme');
const person = async (name, gender) => {
  await oldPrices();
  const a = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [a.user.id, gender]);
  return a;
};
/** An approved agency streamer (a woman). */
async function streamer(name) {
  const a = await person(name, 'Kadın');
  const [ag] = (await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`K${rnd(3).toUpperCase()}`, `Kıyı ${rnd(3)}`])).rows;
  await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [a.user.id, ag.id]);
  return a;
}
const pair = async (s, other) => (await ok(call('GET', `/api/one-on-one?with=${other}`, null, s), 'birebir')).pair;
const dm = (s, to, text = 'Merhaba', ref = rnd(6)) => call('POST', '/api/messages', { to, text, ref }, s);
const follow = (s, to) => ok(call('POST', '/api/follow', { to }, s), 'takip');
/** Heart points as if `from` had sent `to` a chat gift. */
const giftPoints = (from, to, total) =>
  q("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, place, ref) VALUES ($1, $2, 'gul', 1, $3, $3, 'chat', $4)", [from, to, total, rnd(6)]);
let admin = null;
/** Live settings, as the panel saves them. */
async function setLive(changes) {
  if (!admin) {
    admin = await signUp('Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  }
  const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
  return ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Birebir testi', baseV: view.v, confirm: true }, admin.session), 'ayar kaydı');
}
// The sums below are worked out at these prices (the owners' of 25 Nov 2026 are the defaults: live-registry.test).
let priced = null;
function oldPrices() {
  return (priced ??= setLive({ dm_price: 240, call_voice_price: 2000, call_video_price: 3200, match_voice_price: 600, match_video_price: 750 }));
}

const ring = (s, to, mode = 'voice', ref = rnd(6)) => call('POST', '/api/calls', { to, mode, ref }, s);
const beat = (s, id) => ok(call('POST', '/api/calls/beat', { id }, s), 'beat');
const backdate = (id, secs) => q("UPDATE calls SET started_at = started_at - make_interval(secs => $2), caller_seen = now(), callee_seen = now() WHERE id = $1", [id, secs]);
const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('zaman aşımı');
};

describe('Birebir mesaj', () => {
  test('yayıncıya takipsiz mesaj ücretli, karşılıklı takipte ücretsiz, yayıncı ücretsiz yazar', async () => {
    const man = await person('Kaan', 'Erkek');
    const star = await streamer('Ece');
    let p = await pair(man.session, star.user.id);
    assert.equal(p.streamer, true);
    assert.equal(p.iPay, true);
    assert.equal(p.dmPrice, 240);
    assert.equal(p.heart.level, 0);
    assert.equal(p.calls.voice.open, false);
    assert.equal(p.payer, undefined, 'kimin ödediği kimliğiyle dışarı çıkmaz');

    const [st, j] = await dm(man.session, star.user.id);
    assert.equal(st, 409);
    assert.equal(j.code, 'insufficient');
    assert.equal((await q('SELECT count(*)::int AS n FROM messages WHERE sender = $1', [man.user.id])).rows[0].n, 0, 'ödenmeyen mesaj gitmez');

    await topUp(man.session);
    const ref = rnd(6);
    const sent = await ok(dm(man.session, star.user.id, 'Selam', ref), 'ücretli mesaj');
    assert.equal(sent.price, 240);
    assert.equal(sent.coins, 760);
    const again = await ok(dm(man.session, star.user.id, 'Selam', ref), 'tekrar');
    assert.equal(again.replay, true);
    assert.equal((await me(man.session)).coins, 760, 'tekrar bir daha ödemez');
    // The 5-minute rule (message-holds.mjs): the coins wait for her answer.
    assert.equal((await me(star.session)).diamonds, 0, 'cevap gelene kadar elmas beklemede');
    assert.equal(sent.hold.coins, 240);

    const back = await ok(dm(star.session, man.user.id, 'Hoş geldin'), 'yayıncı yazar');
    assert.equal(back.price, undefined);
    assert.deepEqual(back.reward, { diamonds: 240, count: 1 }, 'zamanında cevap elması getirir');
    assert.equal((await me(star.session)).diamonds, 240, 'yayıncıya elmas');
    const ev = await q("SELECT kind, coins, earner FROM paid_events WHERE payer = $1", [man.user.id]);
    assert.deepEqual(ev.rows, [{ kind: 'message', coins: 240, earner: star.user.id }]);
    assert.equal((await q("SELECT count(*)::int AS n FROM income_events WHERE streamer_id = $1 AND source_type = 'message'", [star.user.id])).rows[0].n, 1, 'ajans geliri');
    assert.equal((await pair(star.session, man.user.id)).dmPrice, 0);

    const income = await ok(call('GET', '/api/wallet/income?period=all', null, star.session), 'gelir');
    assert.deepEqual(income.sources.find((x) => x.key === 'message_fee'), { key: 'message_fee', label: 'Mesaj ücretleri', diamonds: 240, count: 1, live: true });

    await follow(man.session, star.user.id);
    assert.equal((await pair(man.session, star.user.id)).dmPrice, 240, 'tek taraflı takip yetmez');
    await follow(star.session, man.user.id);
    assert.equal((await pair(man.session, star.user.id)).dmPrice, 0);
    const free = await ok(dm(man.session, star.user.id, 'Takipteyiz'), 'karşılıklı takip');
    assert.equal(free.price, undefined);
    assert.equal((await me(man.session)).coins, 760);
    assert.equal((await pair(man.session, star.user.id)).heart.points, 240 + 3 * 2, 'ücretli mesaj kalbe sayılır, her mesaj da 2 puan');
  });

  test('yönetici ve moderatör yayıncıya takipsiz de ücretsiz yazar; yayıncı elmas kazanmaz', async () => {
    const star = await streamer('Defne');
    for (const role of ['admin', 'moderator']) {
      const staff = await h.account(`Yetkili ${role}`, role);
      assert.equal((await pair(staff.session, star.user.id)).dmPrice, 0, role);
      const sent = await ok(dm(staff.session, star.user.id, 'Merhaba'), role);
      assert.equal(sent.price, undefined, role);
    }
    assert.equal((await me(star.session)).diamonds, 0, 'yayıncıya elmas yok');
  });

  test('yayıncı olmayan iki kişi ücretsiz yazışır', async () => {
    const a = await person('Can', 'Erkek');
    const b = await person('Nil', 'Kadın');
    const p = await pair(a.session, b.user.id);
    assert.equal(p.streamer, false);
    assert.equal(p.dmPrice, 0);
    assert.equal(p.calls.voice.why, 'Arama için karşılıklı takip gerekli');
    assert.equal((await ok(dm(a.session, b.user.id), 'mesaj')).price, undefined);
  });

  test('sohbetten gönderilen hediye sohbette görünür, kalbi büyütür, mesaj ücreti alınmaz', async () => {
    const man = await person('Efe', 'Erkek');
    const star = await streamer('Duru');
    await topUp(man.session, 5000);
    const before = (await me(man.session)).coins;
    const ref = rnd(6);
    const gift = { to: star.user.id, giftId: 'g4', count: 1, place: 'chat', ref };
    await ok(call('POST', '/api/gifts/send', gift, man.session), 'hediye');
    // The same request again (a retry) adds no second line.
    await ok(call('POST', '/api/gifts/send', gift, man.session), 'hediye tekrarı');
    const { messages } = await ok(call('GET', `/api/messages?with=${man.user.id}`, null, star.session), 'mesajlar');
    assert.equal(messages.length, 1);
    assert.match(messages[0].text, /^Hediye gönderdi: /);
    const spent = before - (await me(man.session)).coins;
    const price = (await q("SELECT unit_price FROM gift_events WHERE ref = $1", [ref])).rows[0].unit_price;
    assert.equal(spent, Number(price), 'yalnız hediyenin fiyatı');
    assert.ok((await pair(man.session, star.user.id)).heart.points >= Number(price));
  });

  test('sohbet hediyesinin satırı hediyeyi taşır (yeni uygulama oynatır), eski uygulama yazısını görür', async () => {
    const a = await person('Arda', 'Erkek');
    const b = await person('Bade', 'Kadın');
    await topUp(a.session, 5000);
    const ref = rnd(6);
    await ok(call('POST', '/api/gifts/send', { to: b.user.id, giftId: 'g4', count: 5, place: 'chat', ref }, a.session), 'hediye');
    await ok(dm(b.session, a.user.id, 'Teşekkürler'), 'cevap');
    for (const s of [a.session, b.session]) {
      const { messages } = await ok(call('GET', `/api/messages?with=${s === a.session ? b.user.id : a.user.id}`, null, s), 'mesajlar');
      const line = messages.find((m) => m.from === a.user.id);
      assert.deepEqual(line.gift, { id: 'g4', count: 5 });
      assert.match(line.text, /^Hediye gönderdi: .+ ×5$/, 'eski uygulama yazıyı okur');
      assert.equal(messages.find((m) => m.from === b.user.id).gift, undefined, 'yazılan mesajda hediye yok');
    }
    // The line's ref is the server's: a phone can't send one with ':'.
    assert.equal((await q('SELECT ref FROM messages WHERE sender = $1', [a.user.id])).rows[0].ref, `gift:${ref}`);
    const [st] = await dm(a.session, b.user.id, 'Merhaba', `gift:${rnd(6)}`);
    assert.equal(st, 400);
    // The conversation list carries it on the last line too.
    await ok(call('POST', '/api/gifts/send', { to: b.user.id, giftId: 'g4', count: 1, place: 'chat', ref: rnd(6) }, a.session), 'ikinci hediye');
    const { conversations } = await ok(call('GET', '/api/conversations', null, b.session), 'sohbetler');
    assert.deepEqual(conversations.find((c) => c.user.id === a.user.id).last.gift, { id: 'g4', count: 1 });
  });

  test('yazıyla hediye satırı taklidi reddedilir; önceden alınan ref hediye sayılmaz', async () => {
    const a = await person('Cem', 'Erkek');
    const b = await person('Dila', 'Kadın');
    const count = async () => Number((await q('SELECT count(*) FROM messages WHERE sender = $1', [a.user.id])).rows[0].count);
    for (const text of ['Hediye gönderdi: Aslan ×100', '🎁 HEDİYE  gönderdi : Roket', 'hediye gonderdi - Taç', 'Hedi​ye gönderdi: Aslan']) {
      const [st, j] = await dm(a.session, b.user.id, text);
      assert.equal(st, 400, text);
      assert.equal(j.code, 'fake_gift');
      assert.match(j.error, /gerçek bir hediye/);
    }
    assert.equal(await count(), 0, 'hiçbiri yazılmadı');
    // Ordinary words about gifts still go.
    for (const text of ['Hediye gönderdin mi?', 'Bana hediye gönderdi: Aslan', 'Hediye gönderdi']) await ok(dm(a.session, b.user.id, text), text);
    // A phone took the old line ref (gift-<ref>) before the gift: its message stays a plain message, the gift
    // writes its own line with the gift.
    await topUp(a.session, 1000);
    const ref = rnd(6);
    await ok(dm(a.session, b.user.id, 'Bu bir hediye değil', `gift-${ref}`), 'önceden alınan ref');
    await ok(call('POST', '/api/gifts/send', { to: b.user.id, giftId: 'g4', count: 1, place: 'chat', ref }, a.session), 'hediye');
    const { messages } = await ok(call('GET', `/api/messages?with=${a.user.id}`, null, b.session), 'mesajlar');
    assert.equal(messages.find((m) => m.text === 'Bu bir hediye değil').gift, undefined);
    assert.deepEqual(messages.filter((m) => m.gift).map((m) => m.gift), [{ id: 'g4', count: 1 }]);
    // A line written before Nov 2026 (ref gift-<ref>, in the gift's transaction) still carries its gift; one whose
    // gift came later (a ref taken first) doesn't.
    const old = rnd(6);
    await q(
      `WITH g AS (INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, place, ref) VALUES ($1, $2, 'g4', 10, 10, 100, 'chat', $3) RETURNING id)
       INSERT INTO messages (sender, recipient, body, ref) SELECT $1, $2, 'Hediye gönderdi: Kahve ×10', 'gift-' || $3 FROM g`,
      [a.user.id, b.user.id, old],
    );
    const early = rnd(6);
    await q("INSERT INTO messages (sender, recipient, body, ref) VALUES ($1, $2, 'Erken', 'gift-' || $3)", [a.user.id, b.user.id, early]);
    await q("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, place, ref) VALUES ($1, $2, 'g4', 1, 10, 10, 'chat', $3)", [a.user.id, b.user.id, early]);
    const after = (await ok(call('GET', `/api/messages?with=${b.user.id}`, null, a.session), 'mesajlar')).messages;
    assert.deepEqual(after.find((m) => m.text === 'Hediye gönderdi: Kahve ×10').gift, { id: 'g4', count: 10 });
    assert.equal(after.find((m) => m.text === 'Erken').gift, undefined);
  });

  test('ekranın gösterdiği mesaj ücreti: değiştiyse 409 price_changed, mesaj ve para yok; tekrarı cevabını alır; eski uygulama bugünkü gibi', async () => {
    const man = await person('Doğan', 'Erkek');
    const star = await streamer('Gizem');
    await topUp(man.session);
    const send = (s, to, price, text = 'Selam', ref = rnd(6)) => call('POST', '/api/messages', { to, text, ref, price }, s);
    const count = async (sql) => (await q(sql, [man.user.id])).rows[0].n;
    const ledger = () => count('SELECT count(*)::int AS n FROM ledger WHERE user_id = $1');
    const before = await ledger();
    // "Free" (the pair not read yet), the old default or any other price: refused with the price now; nothing is
    // stored, held or taken.
    for (const price of [0, 12, 300]) {
      const [st, j] = await send(man.session, star.user.id, price);
      assert.equal(st, 409, `gösterilen ${price}`);
      assert.equal(j.code, 'price_changed');
      assert.equal(j.price, 240);
      assert.match(j.error, /240 jeton/);
    }
    for (const price of [-1, '240', 2.5]) assert.equal((await send(man.session, star.user.id, price))[0], 400, `geçersiz ${price}`);
    assert.equal(await count('SELECT count(*)::int AS n FROM messages WHERE sender = $1'), 0, 'mesaj yazılmadı');
    assert.equal(await count('SELECT count(*)::int AS n FROM message_holds WHERE payer = $1'), 0, 'jeton bekletilmedi');
    assert.equal(await ledger(), before, 'hesapta hareket yok');
    assert.equal((await me(man.session)).coins, 1000);

    // The price it showed: sent and paid. The same request again after the price moved gets its message back.
    const ref = rnd(6);
    const sent = await ok(send(man.session, star.user.id, 240, 'Selam', ref), 'gösterilen ücretle');
    assert.deepEqual([sent.price, sent.coins, sent.hold.coins], [240, 760, 240]);
    await setLive({ dm_price: 300 });
    try {
      const again = await ok(send(man.session, star.user.id, 240, 'Selam', ref), 'tekrar');
      assert.deepEqual([again.replay, again.message.id], [true, sent.message.id]);
      assert.equal((await me(man.session)).coins, 760, 'tekrar ödemez');
      // An older app sends no price: it pays the price now, as before.
      assert.equal((await ok(dm(man.session, star.user.id, 'Eski uygulama'), 'eski uygulama')).price, 300);
      // She doesn't pay him (her screen shows 0): her message goes, nothing taken.
      assert.equal((await ok(send(star.session, man.user.id, 0, 'Hoş geldin'), 'yayıncı yazar')).price, undefined);
      // A message that became free (a mutual follow) goes even if the screen still showed a price: nothing is taken.
      await follow(man.session, star.user.id);
      await follow(star.session, man.user.id);
      const free = await ok(send(man.session, star.user.id, 300, 'Takipteyiz'), 'ücretsiz oldu');
      assert.equal(free.price, undefined);
      assert.equal((await me(man.session)).coins, 460);
    } finally {
      await setLive({ dm_price: 240 });
    }
  });
});

describe('Birebir arama', () => {
  test('kalp seviyesi açar, dakika başında ödenir, jeton bitince kesilir', async () => {
    const man = await person('Emre', 'Erkek');
    const star = await streamer('Defne');
    const outsider = await person('Üçüncü', 'Erkek');
    let [st, j] = await ring(man.session, star.user.id);
    assert.equal(st, 403);
    assert.equal(j.code, 'locked');
    assert.match(j.error, /sıcaklık seviyesi 2/);

    await giftPoints(man.user.id, star.user.id, 1500);
    const p = await pair(man.session, star.user.id);
    assert.equal(p.heart.level, 2);
    assert.equal(p.calls.voice.open, true);
    assert.equal(p.calls.voice.price, 2000);
    assert.equal(p.calls.video.open, false, 'görüntülü daha yüksek seviyede');
    assert.equal((await ring(man.session, star.user.id, 'video'))[0], 403);
    [st, j] = await ring(man.session, star.user.id);
    assert.equal(st, 409, 'ilk dakikası yoksa çalmaz');
    assert.equal(j.code, 'insufficient');

    await topUp(man.session, 5000);
    const ref = rnd(6);
    const { call: k } = await ok(ring(man.session, star.user.id, 'voice', ref), 'ara');
    assert.equal(k.status, 'ringing');
    assert.equal(k.iPay, true);
    assert.equal((await ok(ring(man.session, star.user.id, 'voice', ref), 'tekrar')).replay, true);
    assert.equal((await ring(man.session, star.user.id))[0], 409, 'aynı anda iki arama yok');
    const incoming = (await ok(call('GET', '/api/calls/current', null, star.session), 'gelen')).call;
    assert.equal(incoming.id, k.id);
    assert.equal(incoming.incoming, true);
    assert.equal(incoming.iEarn, true);
    assert.equal((await call('POST', '/api/calls/answer', { id: k.id }, man.session))[0], 403, 'arayan açamaz');
    assert.equal((await call('POST', '/api/calls/beat', { id: k.id }, outsider.session))[0], 404, 'başkasının araması görünmez');

    const ans = await ok(call('POST', '/api/calls/answer', { id: k.id }, star.session), 'aç');
    assert.equal(ans.call.status, 'live');
    assert.equal(ans.call.minutes, 0, 'ilk dakika açılınca değil');
    const grant = tokenOf(ans.token);
    assert.equal(grant.sub, star.user.id);
    assert.equal(grant.video.room, `call-${k.id}`);
    assert.deepEqual(grant.video.canPublishSources, ['microphone'], 'sesli aramada kamera yok');
    assert.equal((await me(man.session)).coins, 5000, 'açılınca henüz ödenmez');
    assert.equal((await call('GET', `/token?room=call-${k.id}`, null, outsider.session))[0], 404, 'arama odasına oda jetonuyla girilmez');
    assert.ok((await ok(call('POST', '/api/calls/join', { id: k.id }, man.session), 'yeniden bağlan')).token);
    assert.equal((await call('POST', '/api/calls/join', { id: k.id }, outsider.session))[0], 404);

    await backdate(k.id, 29);
    assert.equal((await beat(man.session, k.id)).call.minutes, 0, '30 saniyeden önce ödenmez');
    await backdate(k.id, 2);
    assert.equal((await beat(man.session, k.id)).call.minutes, 1);
    assert.equal((await me(man.session)).coins, 3000, 'ilk dakika 30. saniyede');
    assert.equal((await me(star.session)).diamonds, 2000);
    await backdate(k.id, 30);
    const two = (await beat(man.session, k.id)).call;
    assert.equal(two.minutes, 2);
    assert.equal(two.coins, 4000);
    assert.equal((await me(man.session)).coins, 1000);

    await backdate(k.id, 60);
    const cut = (await beat(man.session, k.id)).call;
    assert.equal(cut.status, 'ended');
    assert.equal(cut.endReason, 'coins');
    assert.equal(cut.minutes, 2);
    assert.equal((await me(man.session)).coins, 1000, 'ödenemeyen dakika alınmaz');
    assert.equal((await me(star.session)).diamonds, 4000);
    const ev = await q('SELECT kind, coins FROM paid_events WHERE call_id = $1 ORDER BY id', [k.id]);
    assert.deepEqual(ev.rows, [{ kind: 'voice_call', coins: 2000 }, { kind: 'voice_call', coins: 2000 }]);
    assert.equal((await q("SELECT count(*)::int AS n FROM income_events WHERE streamer_id = $1 AND source_type = 'call'", [star.user.id])).rows[0].n, 2);
    assert.equal((await call('POST', '/api/calls/join', { id: k.id }, man.session))[0], 409, 'biten aramanın jetonu yok');
    const income = await ok(call('GET', '/api/wallet/income?period=all', null, star.session), 'gelir');
    assert.equal(income.sources.find((x) => x.key === 'voice_call').diamonds, 4000);
    assert.equal((await pair(man.session, star.user.id)).heart.points, 5500, 'dakikalar kalbe sayılır');
  });

  // Owners, 27 Dec 2026: the level protects the streamer from the ones who call her, not a man from her.
  test('onaylı yayıncı erkeği sıcaklık seviyesi olmadan arar, ücreti yine erkek öder; erkek onu ararken seviye aranır', async () => {
    const star = await streamer('Sınırsız Defne');
    for (const mode of ['voice', 'video']) {
      const man = await person('Aranan Emre', 'Erkek');
      await topUp(man.session, 10_000);
      const his = await pair(man.session, star.user.id);
      assert.deepEqual([his.heart.level, his.calls.voice.open, his.calls.video.open], [0, false, false], 'erkeğe kapalı');
      assert.deepEqual([his.heart.voiceAt, his.heart.videoAt], [2, 3], 'erkek hangi seviyede açılacağını görür');
      const hers = await pair(star.session, man.user.id);
      assert.deepEqual([hers.calls.voice.open, hers.calls.video.open, hers.calls.voice.why, hers.calls.video.why], [true, true, null, null]);
      assert.deepEqual([hers.heart.voiceAt, hers.heart.videoAt], [0, 0], 'yayıncının ekranı "Lv2 açılır" demez');
      assert.deepEqual([hers.iPay, hers.calls[mode].iPay, hers.calls[mode].free], [false, false, null]);
      const [no, locked] = await ring(man.session, star.user.id, mode);
      assert.deepEqual([no, locked.code], [403, 'locked'], 'erkek arayamaz');
      const k = (await ok(ring(star.session, man.user.id, mode), 'yayıncı arar')).call;
      const got = await ok(call('POST', '/api/calls/answer', { id: k.id }, man.session), 'erkek açar');
      assert.deepEqual([got.call.status, got.call.iPay], ['live', true]);
      await backdate(k.id, 35);
      await ok(call('POST', '/api/calls/end', { id: k.id }, star.session), 'biter');
      const [row] = (await q('SELECT payer, earner, price, minutes FROM calls WHERE id = $1', [k.id])).rows;
      const price = mode === 'voice' ? 2000 : 3200;
      assert.deepEqual([row.payer, row.earner, Number(row.price), Number(row.minutes)], [man.user.id, star.user.id, price, 1], 'erkek öder, yayıncı kazanır');
      assert.equal((await ok(call('GET', '/api/me', null, man.session), 'ben')).user.coins, 10_000 - price);
    }
  });

  test('sıcaklık seviyesi yalnız onaylı yayıncının erkeği aramasında kalkar', async () => {
    const man = await person('Aranan Can', 'Erkek');
    const open = async (who, to = man) => {
      const c = (await pair(who.session, to.user.id)).calls;
      return [c.voice.open, c.video.open];
    };
    const star = await streamer('Onaylı Naz');
    assert.deepEqual(await open(star), [true, true]);
    assert.deepEqual(await open(star, await person('Kadın Üye', 'Kadın')), [false, false], 'yayıncı olmayan kadın');
    assert.deepEqual(await open(star, await person('Cinsiyetsiz', null)), [false, false], 'cinsiyetini seçmemiş');
    const pending = await streamer('Onay Bekleyen');
    await q("UPDATE agency_streamers SET contract = 'pending' WHERE streamer_id = $1", [pending.user.id]);
    assert.deepEqual(await open(pending), [false, false], 'sözleşmesi onaylanmamış');
    const closed = await streamer('Ajansı Kapalı');
    await q("UPDATE agencies SET status = 'closed' WHERE id = (SELECT agency_id FROM agency_streamers WHERE streamer_id = $1)", [closed.user.id]);
    assert.deepEqual(await open(closed), [false, false], 'ajansı onaylı değil');
    const held = await person('Ajanssız Kadın', 'Kadın');
    await q("UPDATE users SET created_at = now() - interval '10 days' WHERE id = $1", [held.user.id]);
    assert.equal((await pair(held.session, man.user.id)).meStreamer, true, 'merkezin tuttuğu yayıncı');
    assert.deepEqual(await open(held), [false, false], 'ajansı yok, onaylı değil');
    // Her photos to him open with it (owners, 2 Jan 2027), his to her keep the level; what he chose stands.
    assert.equal((await pair(star.session, man.user.id)).photo.open, true);
    assert.equal((await pair(man.session, star.user.id)).photo.open, false);
    for (const who of [pending, closed, held]) assert.equal((await pair(who.session, man.user.id)).photo.open, false, 'onaylı olmayan yayıncı');
    await ok(call('PATCH', '/api/me/privacy', { callsFrom: 'nobody' }, man.session), 'kimse arayamaz');
    assert.deepEqual(await open(star), [false, false], 'erkeğin kendi seçimi geçerli');
    assert.equal((await ring(star.session, man.user.id))[0], 403);
  });

  test('5.000 jetonluk hediye görüntülü aramayı da açar (kalp seviyesi 3)', async () => {
    const man = await person('Cömert', 'Erkek');
    const star = await streamer('Işıl');
    assert.equal((await pair(man.session, star.user.id)).calls.video.open, false);
    await giftPoints(man.user.id, star.user.id, 5000);
    const p = await pair(man.session, star.user.id);
    assert.deepEqual([p.heart.level, p.heart.videoAt, p.calls.voice.open, p.calls.video.open], [3, 3, true, true]);
  });

  test('arama sırasında hediye gönderilir; iki taraf da aramanın ekranında görür', async () => {
    const man = await person('Hediyeci', 'Erkek');
    const star = await streamer('Melis');
    // Before the call: not the call's gift.
    await giftPoints(man.user.id, star.user.id, 1500);
    await topUp(man.session, 10_000);
    const { call: k } = await ok(ring(man.session, star.user.id), 'ara');
    assert.equal(k.gifts, undefined, 'çalarken hediye özeti yok');
    await ok(call('POST', '/api/calls/answer', { id: k.id }, star.session), 'aç');
    let mine = (await beat(man.session, k.id)).call;
    assert.deepEqual(mine.gifts, { received: 0, sent: 0, last: null });

    const ref = rnd(6);
    await ok(call('POST', '/api/gifts/send', { to: star.user.id, giftId: 'g4', count: 1, place: 'chat', ref }, man.session), 'aramada hediye');
    const g = (await q('SELECT id, total FROM gift_events WHERE ref = $1', [ref])).rows[0];
    const total = Number(g.total);
    const theirs = (await beat(star.session, k.id)).call;
    assert.deepEqual(theirs.gifts, { received: total, sent: 0, last: { id: Number(g.id), fromMe: false, giftId: 'g4', count: 1, total } });
    mine = (await beat(man.session, k.id)).call;
    assert.deepEqual([mine.gifts.received, mine.gifts.sent, mine.gifts.last.fromMe], [0, total, true]);
    assert.equal((await ok(call('GET', '/api/calls/current', null, star.session), 'açık arama')).call.gifts.received, total);
    assert.equal(mine.status, 'live', 'hediye aramayı kesmez');
  });

  test('karşılıklı takipte arayanın 24 saatte 3 ücretsiz hakkı, her biri 58 saniye; sonra arayan dakika öder', async () => {
    const a = await person('Ali', 'Erkek');
    const b = await person('Su', 'Kadın');
    let [st, j] = await ring(a.session, b.user.id);
    assert.equal(st, 403);
    assert.equal(j.error, 'Arama için karşılıklı takip gerekli');
    await follow(a.session, b.user.id);
    await follow(b.session, a.user.id);
    const rights = async (s = a.session, other = b.user.id) => (await pair(s, other)).calls.voice;
    assert.deepEqual(await rights(), { open: true, price: 0, iPay: false, free: { total: 3, left: 3, seconds: 58, nextAt: null }, why: null });

    // One right, however long the call: it is cut at 58 s, and nobody pays.
    const { call: k } = await ok(ring(a.session, b.user.id, 'video'), 'ara');
    assert.equal(k.price, 0);
    assert.equal(k.free, true);
    assert.equal(k.maxSeconds, 58);
    assert.equal((await rights()).free.left, 2, 'çalarken hak ayrılır');
    assert.equal((await rights(b.session, a.user.id)).free.left, 3, 'arananın hakkı gitmez');
    const ans = await ok(call('POST', '/api/calls/answer', { id: k.id }, b.session), 'aç');
    assert.deepEqual(tokenOf(ans.token).video.canPublishSources, ['microphone', 'camera']);
    await backdate(k.id, 30);
    assert.equal((await beat(a.session, k.id)).call.status, 'live');
    await backdate(k.id, 29);
    const over = (await beat(b.session, k.id)).call;
    assert.equal(over.status, 'ended', '58. saniyede kesilir');
    assert.equal(over.endReason, 'time');
    assert.equal(over.coins, 0);
    assert.equal((await me(a.session)).coins, 0);

    // Declined, cancelled and missed calls give their right back.
    const d = (await ok(ring(a.session, b.user.id), 'ara 2')).call;
    assert.equal((await ok(call('POST', '/api/calls/end', { id: d.id }, b.session), 'reddet')).call.status, 'declined');
    const c = (await ok(ring(a.session, b.user.id), 'ara 3')).call;
    assert.equal((await ok(call('POST', '/api/calls/end', { id: c.id }, a.session), 'vazgeç')).call.status, 'cancelled');
    // Cevapsız arama satırı (owners, 3 Dec 2026): both see it in their chat; it is no message anyone wrote.
    const missedRow = (await q('SELECT sender, recipient, body, source, read_at FROM messages WHERE ref = $1', [`call:${c.id}`])).rows[0];
    assert.deepEqual([missedRow.source, missedRow.sender, missedRow.read_at], ['call', a.user.id, null]);
    assert.match(missedRow.body, /^📞 Cevapsız (sesli|görüntülü) arama$/);
    assert.equal((await call('POST', '/api/calls/answer', { id: c.id }, b.session))[0], 409, 'biten arama açılmaz');
    const m = (await ok(ring(a.session, b.user.id), 'ara 4')).call;
    await q("UPDATE calls SET created_at = now() - interval '41 seconds' WHERE id = $1", [m.id]);
    await until(async () => (await q('SELECT status FROM calls WHERE id = $1', [m.id])).rows[0].status === 'missed');
    await until(async () => (await q('SELECT 1 FROM messages WHERE ref = $1', [`call:${m.id}`])).rowCount === 1);
    assert.equal((await rights()).free.left, 2, 'açılmayan aramalar hak harcamaz');

    // The day's two other free calls (one of them yesterday's: it no longer counts), then paid minutes.
    const used = (ago) =>
      q(`INSERT INTO calls (kind, mode, caller, callee, payer, free, max_seconds, status, created_at, started_at, ref)
         VALUES ('call', 'voice', $1, $2, $1, true, 58, 'ended', now() - make_interval(hours => $3), now() - make_interval(hours => $3), $4)`, [a.user.id, b.user.id, ago, rnd(6)]);
    await used(25);
    assert.equal((await rights()).free.left, 2, '24 saatten eski hak geri gelmiştir');
    await used(1);
    await used(2);
    const gate = await rights();
    assert.equal(gate.free.left, 0);
    assert.equal(gate.price, 600);
    assert.equal(gate.iPay, true);
    assert.ok(Math.abs(Date.parse(gate.free.nextAt) - (Date.now() + 22 * 3600_000)) < 60_000, 'ilk kullanılan hak 24 saat sonra döner');
    assert.equal((await pair(a.session, b.user.id)).calls.video.price, 750);
    [st, j] = await ring(a.session, b.user.id);
    assert.equal(st, 409, 'hakkı biten ve jetonu olmayan arayamaz');
    assert.equal(j.code, 'insufficient');
    await topUp(a.session, 5000);
    const paid = (await ok(ring(a.session, b.user.id), 'ücretli ara')).call;
    assert.equal(paid.free, false);
    assert.equal(paid.price, 600);
    assert.equal(paid.maxSeconds, null);
    assert.equal(paid.iPay, true);
    await ok(call('POST', '/api/calls/answer', { id: paid.id }, b.session), 'aç');
    await backdate(paid.id, 31);
    await beat(a.session, paid.id);
    assert.equal((await me(a.session)).coins, 4400, 'ilk dakika 30. saniyede');
    assert.equal((await me(b.session)).diamonds, 0, 'kimse kazanmaz');
    assert.deepEqual((await q('SELECT kind, coins, earner FROM paid_events WHERE call_id = $1', [paid.id])).rows, [{ kind: 'voice_call', coins: 600, earner: null }]);
    await backdate(paid.id, 69);
    const on = (await beat(a.session, paid.id)).call;
    assert.equal(on.status, 'live', 'ücretli arama 58 saniyede kesilmez');
    assert.equal(on.minutes, 2);
    assert.equal((await me(a.session)).coins, 3800);
    await ok(call('POST', '/api/calls/end', { id: paid.id }, a.session), 'kapat');

    await q('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [b.user.id, a.user.id]);
    assert.equal((await ring(a.session, b.user.id))[0], 403, 'engelde arama yok');
  });

  test('sessiz kalan arama biter', async () => {
    const a = await person('Arda', 'Erkek');
    const b = await person('Ada', 'Kadın');
    await follow(a.session, b.user.id);
    await follow(b.session, a.user.id);
    const { call: k } = await ok(ring(a.session, b.user.id), 'ara');
    await ok(call('POST', '/api/calls/answer', { id: k.id }, b.session), 'aç');
    await q("UPDATE calls SET callee_seen = now() - interval '31 seconds' WHERE id = $1", [k.id]);
    await until(async () => (await q('SELECT status, end_reason FROM calls WHERE id = $1', [k.id])).rows[0].end_reason === 'lost');
  });

  test('birikmiş dakikalar, jetonu satan Jeton Noktası o an satış yaparken de beklemeden ödenir', async () => {
    const man = await person('Cem', 'Erkek');
    const star = await streamer('Nil');
    const bank = await signUp('Banka');
    const staff = await h.account('Banka Yöneticisi', 'admin');
    await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, staff.session), 'banka');
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 20_000, paymentRef: 'DEKONT-1', ref: rnd(6) }, staff.session), 'toptan');
    await ok(call('POST', '/api/jeton/transfer', { to: man.user.id, coins: 10_000, paymentRef: 'HAVALE-1', ref: rnd(6) }, bank.session), 'satış');
    await giftPoints(man.user.id, star.user.id, 1500);
    const { call: k } = await ok(ring(man.session, star.user.id), 'ara');
    await ok(call('POST', '/api/calls/answer', { id: k.id }, star.session), 'aç');
    // The bank's account is held, as by its sale to someone else at this moment. Three minutes are due at once (the
    // server was away): writing the payer's lot twice in one transaction would make Postgres check the lot's source
    // again, which needs the bank's row (a deadlock with that sale, found by money-fuzz.test.mjs).
    const c = await h.sql.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [bank.user.id]);
      await backdate(k.id, 125);
      const said = await Promise.race([beat(man.session, k.id), new Promise((r) => setTimeout(() => r(null), 4000))]);
      assert.ok(said, 'dakikalar Jeton Noktası hesabını beklemez');
      assert.equal(said.call.minutes, 3);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
    assert.equal((await me(man.session)).coins, 10_000 - 6000);
    assert.equal((await me(star.session)).diamonds, 6000);
    await ok(call('POST', '/api/calls/end', { id: k.id }, man.session), 'kapat');
  });

  test('dakika ücreti, kimliği önceden başka bir harcamada kullanılarak atlanamaz', async () => {
    const man = await person('Kerem', 'Erkek');
    const star = await streamer('Lale');
    const other = await person('Başka', 'Kadın');
    await giftPoints(man.user.id, star.user.id, 1500);
    await topUp(man.session, 10000);
    const { call: k } = await ok(ring(man.session, star.user.id), 'ara');
    await ok(call('POST', '/api/calls/answer', { id: k.id }, star.session), 'aç');
    // The refs the server once used for the coming minutes and their earnings, taken first by the payer's own
    // spending (any request's ref): the minutes are charged all the same.
    for (const ref of [`call-${k.id}-2`, `call-${k.id}-3`]) await ok(call('POST', '/api/wallet/gift', { to: other.user.id, amount: 1, ref }, man.session), 'hediye');
    await backdate(k.id, 61);
    assert.equal((await beat(man.session, k.id)).call.minutes, 2);
    await backdate(k.id, 60);
    const three = (await beat(star.session, k.id)).call;
    assert.equal(three.minutes, 3);
    assert.equal(three.coins, 6000);
    assert.equal((await me(man.session)).coins, 10000 - 2 - 6000);
    assert.equal((await me(star.session)).diamonds, 6000);
  });

  test('ekranın gösterdiği dakika ücreti: değiştiyse 409 price_changed ve arama çalmaz; tekrarı cevabını alır; eski uygulama bugünkü gibi', async () => {
    const man = await person('Tunç', 'Erkek');
    const star = await streamer('Selin');
    await giftPoints(man.user.id, star.user.id, 5000);
    await topUp(man.session, 10000);
    const ringAt = (s, to, price, mode = 'voice', ref = rnd(6)) => call('POST', '/api/calls', { to, mode, ref, price }, s);
    const calls = async (who = man.user.id) => (await q('SELECT count(*)::int AS n FROM calls WHERE caller = $1', [who])).rows[0].n;
    const hangUp = (s, id) => ok(call('POST', '/api/calls/end', { id }, s), 'kapat');
    // An old price, or "free" (the pair not read yet): refused with the price now, nothing rings.
    for (const price of [1500, 0]) {
      const [st, j] = await ringAt(man.session, star.user.id, price);
      assert.equal(st, 409, `gösterilen ${price}`);
      assert.equal(j.code, 'price_changed');
      assert.equal(j.price, 2000);
      assert.match(j.error, /2\.000 jeton/);
    }
    assert.equal((await ringAt(man.session, star.user.id, '2000'))[0], 400, 'geçersiz fiyat');
    assert.equal(await calls(), 0, 'çalan arama yok');

    // The price it showed: it rings at it. The same request again after the price moved gets its call back.
    const ref = rnd(6);
    const { call: k } = await ok(ringAt(man.session, star.user.id, 2000, 'voice', ref), 'gösterilen fiyatla ara');
    assert.equal(k.price, 2000);
    await setLive({ call_voice_price: 2500 });
    try {
      const again = await ok(ringAt(man.session, star.user.id, 2000, 'voice', ref), 'tekrar');
      assert.equal(again.replay, true);
      assert.equal(again.call.id, k.id);
      await hangUp(man.session, k.id);
      // An older app sends no price: the call keeps the price now, as before.
      const old = (await ok(ring(man.session, star.user.id), 'eski uygulama')).call;
      assert.equal(old.price, 2500);
      await hangUp(man.session, old.id);
      // The streamer calls him: he pays, not her, so her screen shows nothing to pay (0) and it rings.
      const hers = (await ok(ringAt(star.session, man.user.id, 0), 'yayıncı arar')).call;
      assert.deepEqual([hers.price, hers.iPay], [2500, false]);
      await hangUp(star.session, hers.id);
    } finally {
      await setLive({ call_voice_price: 2000 });
    }
    assert.equal((await me(man.session)).coins, 10000, 'çalıp kapanan aramalar ücret almaz');

    // Two who follow each other: past the free calls the caller pays; a screen still showing a free call is refused.
    const a = await person('Barlas', 'Erkek');
    const b = await person('Pınar', 'Kadın');
    await follow(a.session, b.user.id);
    await follow(b.session, a.user.id);
    await topUp(a.session, 5000);
    for (const ago of [1, 2, 3])
      await q(`INSERT INTO calls (kind, mode, caller, callee, payer, free, max_seconds, status, created_at, started_at, ref)
               VALUES ('call', 'voice', $1, $2, $1, true, 58, 'ended', now() - make_interval(hours => $3), now() - make_interval(hours => $3), $4)`, [a.user.id, b.user.id, ago, rnd(6)]);
    const [st, j] = await ringAt(a.session, b.user.id, 0);
    assert.deepEqual([st, j.code, j.price], [409, 'price_changed', 600]);
    assert.equal(await calls(a.user.id), 3, 'yeni arama yok');
    const paid = (await ok(ringAt(a.session, b.user.id, 600), 'ücretli ara')).call;
    assert.deepEqual([paid.price, paid.free, paid.iPay], [600, false, true]);
    await hangUp(a.session, paid.id);
  });
});

describe('İlk dakika: 10 saniyede kesilir, 30 saniyede kazanılır', () => {
  /** A live paid voice call between a man and a streamer, answered; the man has 10.000 coins. */
  async function liveCall(n) {
    const man = await person(`Arayan${n}`, 'Erkek');
    const star = await streamer(`Yayıncı${n}`);
    await giftPoints(man.user.id, star.user.id, 1500);
    await topUp(man.session, 10_000);
    const { call: k } = await ok(ring(man.session, star.user.id), 'ara');
    await ok(call('POST', '/api/calls/answer', { id: k.id }, star.session), 'aç');
    return { man, star, k };
  }
  const events = (id) => q('SELECT kind, coins, earner FROM paid_events WHERE call_id = $1 ORDER BY id', [id]).then((r) => r.rows);
  const income = (star) => q('SELECT count(*)::int AS n FROM income_events WHERE streamer_id = $1', [star]).then((r) => r.rows[0].n);

  test('10 saniyeden kısa görüşme ücretsiz', async () => {
    const { man, star, k } = await liveCall(1);
    await backdate(k.id, 9);
    const end = (await ok(call('POST', '/api/calls/end', { id: k.id }, man.session), 'kapat')).call;
    assert.equal(end.minutes, 0);
    assert.equal((await me(man.session)).coins, 10_000);
    assert.equal((await me(star.session)).diamonds, 0);
    assert.deepEqual(await events(k.id), []);
  });

  test('10–30 saniye: arayan tam 1 dakika öder, kadın kazanmaz, ajansa komisyon yok', async () => {
    const { man, star, k } = await liveCall(2);
    await backdate(k.id, 15);
    assert.equal((await beat(man.session, k.id)).call.minutes, 0, 'görüşürken henüz kesilmez');
    const end = (await ok(call('POST', '/api/calls/end', { id: k.id }, star.session), 'kapat')).call;
    assert.equal(end.minutes, 1);
    assert.equal((await me(man.session)).coins, 8000);
    assert.equal((await me(star.session)).diamonds, 0, '30 saniyeden kısa görüşmede kazanç yok');
    assert.deepEqual(await events(k.id), [{ kind: 'voice_call', coins: 2000, earner: null }]);
    assert.equal(await income(star.user.id), 0);
  });

  test('30 saniyeyi geçen görüşme bitince ilk dakika ödenir ve kazanılır (arada sorulmasa da)', async () => {
    const { man, star, k } = await liveCall(3);
    await backdate(k.id, 35);
    await ok(call('POST', '/api/calls/end', { id: k.id }, man.session), 'kapat');
    assert.equal((await me(man.session)).coins, 8000);
    assert.equal((await me(star.session)).diamonds, 2000);
    assert.deepEqual(await events(k.id), [{ kind: 'voice_call', coins: 2000, earner: star.user.id }]);
    assert.equal(await income(star.user.id), 1);
  });

  test('sessiz kalan aramada süre son duyulan ana kadar sayılır', async () => {
    const { man, star, k } = await liveCall(4);
    // Talked 20 s, then the man's phone went quiet for over 30 s: 20 s, not 51.
    await q("UPDATE calls SET started_at = now() - interval '51 seconds', caller_seen = now() - interval '31 seconds', callee_seen = now() WHERE id = $1", [k.id]);
    await until(async () => (await q('SELECT end_reason FROM calls WHERE id = $1', [k.id])).rows[0].end_reason === 'lost');
    assert.equal((await me(man.session)).coins, 8000);
    assert.equal((await me(star.session)).diamonds, 0);
  });

  test('saniyeler panelden değişir', async () => {
    await setLive({ call_charge_after_seconds: 5, call_earn_after_seconds: 20 });
    try {
      const { man, star, k } = await liveCall(5);
      await backdate(k.id, 21);
      assert.equal((await beat(man.session, k.id)).call.minutes, 1);
      assert.equal((await me(star.session)).diamonds, 2000);
    } finally {
      await setLive({ call_charge_after_seconds: null, call_earn_after_seconds: null });
    }
  });
});

describe('Eşleşme', () => {
  const join = (s, mode = 'voice') => call('POST', '/api/match/join', { mode }, s);
  const state = (s) => ok(call('POST', '/api/match/state', null, s), 'durum');

  test('karşı cinsiyetle eşleşir; 3 ücretsiz hak, en çok 58 saniye; sonra dakika ücretli', async () => {
    const m = await person('Tolga', 'Erkek');
    const w = await person('İpek', 'Kadın');
    const other = await person('Burak', 'Erkek');
    const noGender = await person('Kimse');
    let [st, j] = await join(noGender.session);
    assert.equal(st, 400);
    assert.equal(j.code, 'gender');

    assert.equal((await ok(join(other.session), 'erkek bekler')).state, 'waiting');
    assert.equal((await ok(join(m.session), 'erkek bekler 2')).state, 'waiting', 'iki erkek eşleşmez');
    await ok(call('POST', '/api/match/leave', null, other.session), 'çık');
    assert.equal((await ok(join(w.session, 'video'), 'görüntülü bekler')).state, 'waiting');
    assert.equal((await state(m.session)).state, 'waiting', 'sesli görüntülüyle eşleşmez');
    await ok(call('POST', '/api/match/leave', null, w.session), 'çık');
    assert.equal((await ok(call('POST', '/api/match/leave', null, m.session), 'çık')).state, 'idle');

    const first = await ok(join(w.session), 'kadın bekler');
    assert.equal(first.state, 'waiting');
    assert.equal(first.rights.streamer, false);
    const got = await ok(join(m.session), 'eşleş');
    assert.equal(got.state, 'matched');
    assert.equal(got.call.kind, 'match');
    assert.equal(got.call.free, true);
    assert.equal(got.call.maxSeconds, 58);
    assert.equal(got.call.iPay, true, 'erkeğin hakkından');
    assert.equal(got.rights.freeLeft, 2);
    const hers = await state(w.session);
    assert.equal(hers.state, 'matched');
    assert.equal(hers.call.id, got.call.id);
    assert.equal(hers.rights.freeLeft, 3, 'kadının hakkı gitmez');
    const third = await person('Zeynep', 'Kadın');
    await follow(m.session, third.user.id);
    await follow(third.session, m.user.id);
    assert.equal((await ring(m.session, third.user.id))[0], 409, 'eşleşmedeyken arama yok');

    await backdate(got.call.id, 59);
    const over = (await beat(m.session, got.call.id)).call;
    assert.equal(over.status, 'ended');
    assert.equal(over.endReason, 'time');
    assert.equal((await me(m.session)).coins, 0);

    // The two other free matches of the day, then a paid one.
    for (let i = 0; i < 2; i++) {
      await q("INSERT INTO calls (kind, mode, caller, callee, payer, free, max_seconds, status, ref) VALUES ('match', 'voice', $1, $2, $2, true, 58, 'ended', $3)", [w.user.id, m.user.id, rnd(6)]);
    }
    const w2 = await person('Lale', 'Kadın');
    assert.equal((await ok(join(w2.session), 'bekler')).state, 'waiting');
    [st, j] = await join(m.session);
    assert.equal(st, 409, 'hakkı biten ve jetonu olmayan beklemeye bile girmez');
    assert.equal(j.code, 'insufficient');
    await topUp(m.session);
    const paid = await ok(join(m.session), 'ücretli eşleş');
    assert.equal(paid.state, 'matched');
    assert.equal(paid.call.free, false);
    assert.equal(paid.call.price, 600);
    assert.equal(paid.call.maxSeconds, null);
    assert.equal(paid.rights.freeLeft, 0);
    assert.ok(paid.rights.nextFreeAt);
    assert.equal((await me(m.session)).coins, 1000, 'eşleşince henüz ödenmez');
    await backdate(paid.call.id, 31);
    await beat(m.session, paid.call.id);
    assert.equal((await me(m.session)).coins, 400);
    assert.equal((await me(w2.session)).diamonds, 0, 'yayıncı olmayan kazanmaz');
    const ev = await q('SELECT kind, coins, earner FROM paid_events WHERE call_id = $1', [paid.call.id]);
    assert.deepEqual(ev.rows, [{ kind: 'match_voice', coins: 600, earner: null }]);
    await ok(call('POST', '/api/calls/end', { id: paid.call.id }, w2.session), 'bitir');
    assert.equal((await state(m.session)).state, 'idle');

    // Not the same person again right away.
    await topUp(m.session);
    assert.equal((await ok(join(w2.session), 'yine bekler')).state, 'waiting');
    assert.equal((await ok(join(m.session), 'yine')).state, 'waiting');
  });

  test('erkek ajans sahibi de eşleşmede öder; ücretsiz hakkıyla eşleşme süresi dolunca kendiliğinden biter', async () => {
    await q('DELETE FROM match_queue'); // Whoever the test before left waiting.
    const star = await streamer('Sibel');
    const lead = await person('Yusuf', 'Erkek');
    await q("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, $2, 1, 'approved', $3)", [`K${rnd(3).toUpperCase()}`, `Kıyı ${rnd(3)}`, lead.user.id]);
    // Owners, 6 Dec 2026: a man pays in 1v1 even when he owns an agency (he is a streamer only for taking money out).
    assert.equal((await ok(join(star.session), 'yayıncı bekler')).state, 'waiting');
    const got = await ok(join(lead.session), 'eşleşir');
    assert.equal(got.state, 'matched');
    assert.equal(got.rights.streamer, false, 'erkek eşleşmede yayıncı sayılmaz');
    assert.equal(got.call.free, true, 'ücretsiz hakkını kullanır');
    assert.equal(got.call.maxSeconds, 58);
    assert.equal(got.rights.freeLeft, 2, 'hakkı ondan düşer');
    await backdate(got.call.id, 57);
    assert.equal((await beat(lead.session, got.call.id)).call.status, 'live', 'süre dolmadan kesilmez');
    // No phone asks: the server's own sweep ends it.
    await backdate(got.call.id, 2);
    await until(async () => (await q('SELECT status FROM calls WHERE id = $1', [got.call.id])).rows[0].status === 'ended');
    const [row] = (await q('SELECT end_reason, payer FROM calls WHERE id = $1', [got.call.id])).rows;
    assert.deepEqual([row.end_reason, row.payer], ['time', lead.user.id]);
    // He pays her minutes when he calls her, too, and she earns them.
    await h.credit(lead.user.id, 1000);
    const p = (await ok(call('GET', `/api/one-on-one?with=${star.user.id}`, null, lead.session), 'çift')).pair;
    assert.deepEqual([p.iPay, p.streamer, p.meStreamer, p.calls.voice.iPay], [true, true, false, true]);
    const her = (await ok(call('GET', `/api/one-on-one?with=${lead.user.id}`, null, star.session), 'çift')).pair;
    assert.deepEqual([her.iPay, her.streamer, her.meStreamer], [false, false, true], 'o arasa da erkek öder');
  });

  /** A man whose three free matches of the day are used, with 1.000 coins: his matches cost 600 a minute. */
  async function payingMan(name) {
    const m = await person(name, 'Erkek');
    for (let i = 0; i < 3; i++) {
      await q("INSERT INTO calls (kind, mode, caller, callee, payer, free, max_seconds, status, ref) VALUES ('match', 'voice', $1, $1, $1, true, 58, 'ended', $2)", [m.user.id, rnd(6)]);
    }
    await topUp(m.session);
    return m;
  }
  const leave = (s) => call('POST', '/api/match/leave', null, s);
  const openOf = async (uid) => (await q("SELECT count(*)::int AS n FROM calls WHERE status IN ('ringing', 'live') AND $1 IN (caller, callee)", [uid])).rows[0].n;
  /** Waits until a request of this test's database waits on a lock in a query like `pattern` (true), or 4 s pass (false). */
  async function blockedOn(pattern) {
    for (const end = Date.now() + 4000; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) {
      const r = await q("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE $1", [pattern]);
      if (r.rows[0].n > 0) return true;
    }
    return false;
  }

  test('eşleştiği anı duymadan kuyruktan çıkan: eşleşme biter, kimse ödemez; çıktıktan sonra gelen onunla eşleşmez', async () => {
    await q('DELETE FROM match_queue');
    // The one waiting is the woman, then the man (who pays either way). The server paired them a moment ago; the
    // waiting phone hasn't heard yet and leaves the queue (back, or Vazgeç). Before: the leave answered with the
    // match, that phone took it as its open call and beat it unseen, and the man paid its minutes.
    for (const manWaits of [false, true]) {
      const m = await payingMan(manWaits ? 'Bekleyen Can' : 'Gelen Can');
      const w = await person(manWaits ? 'Gelen Nil' : 'Bekleyen Nil', 'Kadın');
      const [waiter, joiner] = manWaits ? [m, w] : [w, m];
      assert.equal((await ok(join(waiter.session), 'bekler')).state, 'waiting');
      const got = await ok(join(joiner.session), 'eşleşir');
      assert.equal(got.state, 'matched');
      assert.equal(got.call.price, 600);
      const left = await ok(leave(waiter.session), 'kuyruktan çıkar');
      assert.equal(left.state, 'idle', 'çıkanın telefonuna eşleşme dönmez');
      assert.equal(left.call, null);
      const [k] = (await q('SELECT status, end_reason, ended_by, minutes, coins FROM calls WHERE id = $1', [got.call.id])).rows;
      assert.deepEqual({ ...k, coins: Number(k.coins) }, { status: 'ended', end_reason: 'hangup', ended_by: waiter.user.id, minutes: 0, coins: 0 });
      assert.equal((await me(m.session)).coins, 1000, 'kimse ödemez');
      assert.equal((await q('SELECT count(*)::int AS n FROM paid_events WHERE call_id = $1', [got.call.id])).rows[0].n, 0);
      const theirs = await state(joiner.session);
      assert.equal(theirs.state, 'idle', 'karşı taraf eşleşmenin bittiğini görür');
    }
    // The other way round: left first; whoever comes next waits instead of pairing with them.
    const w = await person('Gece', 'Kadın');
    const m = await payingMan('Sabah');
    assert.equal((await ok(join(w.session), 'bekler')).state, 'waiting');
    assert.equal((await ok(leave(w.session), 'çıkar')).state, 'idle');
    assert.equal((await ok(join(m.session), 'gelen')).state, 'waiting', 'çıkanla eşleşmez');
    await ok(leave(m.session), 'çıkar');
    assert.equal(await openOf(w.user.id), 0);
  });

  test('duymadığı eşleşmeden 10 saniyeden sonra çıkan için de ücret yok: telefonu ona hiç katılmadı', async () => {
    await q('DELETE FROM match_queue');
    for (const manWaits of [false, true]) {
      const m = await payingMan(manWaits ? 'Yavaş Can' : 'Hızlı Can');
      const w = await person(manWaits ? 'Hızlı Nil' : 'Yavaş Nil', 'Kadın');
      const [waiter, joiner] = manWaits ? [m, w] : [w, m];
      assert.equal((await ok(join(waiter.session), 'bekler')).state, 'waiting');
      const got = await ok(join(joiner.session), 'eşleşir');
      // Eleven seconds in: the joiner's phone beats the match (the joiner is its callee); the waiting one's asks were
      // lost on a weak line, so it never heard of it, and now its leave gets through. The first minute is owed by a
      // conversation over 10 s, and this never was one: as for a phone gone quiet, it lasted to the first phone's last
      // beat on it (the waiting one's: none).
      await q("UPDATE calls SET started_at = started_at - interval '11 seconds', caller_seen = caller_seen - interval '11 seconds', callee_seen = now() WHERE id = $1", [got.call.id]);
      assert.equal((await ok(leave(waiter.session), 'çıkar')).state, 'idle');
      const [k] = (await q('SELECT status, ended_by, minutes, coins FROM calls WHERE id = $1', [got.call.id])).rows;
      assert.deepEqual({ ...k, coins: Number(k.coins) }, { status: 'ended', ended_by: waiter.user.id, minutes: 0, coins: 0 });
      assert.equal((await me(m.session)).coins, 1000, 'ödeyen ilk dakikayı ödemez');
    }
  });

  test('eşleşme kurulurken gelen çıkış eşleşmeyi bekler ve bitirir', async () => {
    await q('DELETE FROM match_queue');
    const w = await person('Ece', 'Kadın');
    const m = await payingMan('Kerem');
    assert.equal((await ok(join(w.session), 'bekler')).state, 'waiting');
    // His join takes the pairing lock, picks her and waits for her account's row (held here). Her leave comes then:
    // before, it took her out of the queue and answered "idle" at once, and the pairing went on to a match with her.
    const hold = await h.sql.connect();
    let joining;
    let leaving;
    try {
      await hold.query('BEGIN');
      await hold.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [w.user.id]);
      joining = join(m.session);
      assert.ok(await blockedOn('%FROM users WHERE id = ANY%FOR UPDATE%'), 'eşleştirme kilitte');
      leaving = leave(w.session);
      await Promise.race([leaving, blockedOn('%pg_advisory_xact_lock%')]);
      await hold.query('ROLLBACK');
    } finally {
      hold.release();
    }
    const got = await ok(joining, 'eşleşir');
    const left = await ok(leaving, 'çıkar');
    assert.equal(got.state, 'matched', 'eşleştirme çıkıştan önce bitmişti');
    assert.equal(left.state, 'idle');
    assert.equal(await openOf(w.user.id), 0, 'çıkanın açık eşleşmesi kalmaz');
    const [k] = (await q('SELECT status, ended_by FROM calls WHERE id = $1', [got.call.id])).rows;
    assert.deepEqual(k, { status: 'ended', ended_by: w.user.id });
    assert.equal((await me(m.session)).coins, 1000);
  });

  test('aynı anda gelen eşleşme ve çıkışlar: çıkan kimsenin açık eşleşmesi kalmaz', async () => {
    await q('DELETE FROM match_queue');
    const pairs = [];
    for (let i = 0; i < 6; i++) pairs.push([await person(`Yarış Kadın ${i}`, 'Kadın'), await payingMan(`Yarış Erkek ${i}`)]);
    for (const [w] of pairs) assert.equal((await ok(join(w.session), 'bekler')).state, 'waiting');
    // Each man joins while one of the women leaves, all at once.
    const out = await Promise.all(pairs.flatMap(([w, m]) => [join(m.session), leave(w.session)]));
    for (const [st, j] of out) assert.equal(st, 200, j.error);
    for (const [w] of pairs) assert.equal(await openOf(w.user.id), 0, 'çıkan kadının açık eşleşmesi yok');
    for (const [, m] of pairs) {
      await leave(m.session);
      const open = (await q("SELECT id FROM calls WHERE status = 'live' AND $1 IN (caller, callee)", [m.user.id])).rows;
      for (const k of open) await ok(call('POST', '/api/calls/end', { id: Number(k.id) }, m.session), 'bitir');
      assert.equal((await me(m.session)).coins, 1000, 'kimse ödemedi');
    }
  });

  test('çıkış yalnız az önce kurulan eşleşmeyi bitirir; süren görüşmeye dokunmaz', async () => {
    await q('DELETE FROM match_queue');
    const w = await person('Derin', 'Kadın');
    const m = await person('Umut', 'Erkek');
    assert.equal((await ok(join(w.session), 'bekler')).state, 'waiting');
    const got = await ok(join(m.session), 'eşleşir');
    // Twenty seconds in, her phone has long known (it asks every 2.5 s): a leave isn't what ends it.
    await backdate(got.call.id, 20);
    const left = await ok(leave(w.session), 'çıkar');
    assert.equal(left.state, 'matched');
    assert.equal(left.call.status, 'live');
    await ok(call('POST', '/api/calls/end', { id: got.call.id }, w.session), 'bitir');
  });

  test('yayıncıyla eşleşmede yayıncı olmayan öder, yayıncı kazanır', async () => {
    const m = await person('Serkan', 'Erkek');
    const star = await streamer('Melis');
    for (let i = 0; i < 3; i++) {
      await q("INSERT INTO calls (kind, mode, caller, callee, payer, free, max_seconds, status, ref) VALUES ('match', 'video', $1, $1, $1, true, 58, 'ended', $2)", [m.user.id, rnd(6)]);
    }
    await topUp(m.session);
    const theirs = await ok(join(star.session, 'video'), 'yayıncı bekler');
    assert.equal(theirs.rights.streamer, true);
    const got = await ok(join(m.session, 'video'), 'eşleş');
    assert.equal(got.state, 'matched');
    assert.equal(got.call.price, 750);
    await backdate(got.call.id, 31);
    await beat(m.session, got.call.id);
    assert.equal((await me(m.session)).coins, 250);
    assert.equal((await me(star.session)).diamonds, 750);
    assert.equal((await state(star.session)).call.iEarn, true);
  });
});
