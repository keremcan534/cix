// A photo in a chat (messages.mjs, one-on-one.mjs pairOf photo, media.mjs dm) against a real Postgres: between
// two women or two men who follow each other, between a man and a woman from heart level 3; only one's own chat photo address.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const CDN = 'https://cdn.example.com';
const h = startApi({ AUTO_MUTE_REFUSALS: '0', S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.com', S3_BUCKET: 'media', S3_KEY: 'testkey', S3_SECRET: 'testsecret', S3_PUBLIC_URL: CDN }, { moneyCheck: { skip: ['gifts'], why: 'hediye geçmişini puan için doğrudan yazar' } });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const photo = (u) => `${CDN}/dm/${u.user.id}/${rnd(6)}.jpg`;
const send = (s, to, image, text) => call('POST', '/api/messages', { to, image, ...(text !== undefined && { text }), ref: rnd(6) }, s);
const pair = async (s, other) => (await ok(call('GET', `/api/one-on-one?with=${other}`, null, s), 'birebir')).pair;

describe('Mesajda fotoğraf', () => {
  test('karşılıklı takipte gider, yazısız da olur; başkasının adresi olmaz', async () => {
    const a = await signUp('Foto A');
    const b = await signUp('Foto B');
    const up = await ok(call('POST', '/api/media/upload-url', { kind: 'dm', contentType: 'image/jpeg', size: 1000 }, a.session), 'yükleme adresi');
    assert.ok(up.publicUrl.startsWith(`${CDN}/dm/${a.user.id}/`));
    const [st, j] = await send(a.session, b.user.id, photo(a));
    assert.equal(st, 403);
    assert.match(j.error, /karşılıklı takip/);
    assert.equal((await pair(a.session, b.user.id)).photo.open, false);

    await ok(call('POST', '/api/follow', { to: b.user.id }, a.session), 'takip');
    await ok(call('POST', '/api/follow', { to: a.user.id }, b.session), 'takip');
    assert.equal((await pair(a.session, b.user.id)).photo.open, true);
    const url = photo(a);
    const { message } = await ok(send(a.session, b.user.id, url), 'fotoğraf');
    assert.deepEqual([message.image, message.text], [url, 'Fotoğraf']);
    const withText = await ok(send(a.session, b.user.id, photo(a), 'Bak manzaraya'), 'yazılı fotoğraf');
    assert.equal(withText.message.text, 'Bak manzaraya');
    assert.equal((await send(a.session, b.user.id, photo(b)))[0], 400, 'başkasının fotoğrafı');
    assert.equal((await send(a.session, b.user.id, 'https://evil.example.com/x.jpg'))[0], 400, 'depo dışı adres');
    assert.equal((await send(a.session, b.user.id, photo(a), 'ara 0532 123 45 67'))[0], 400, 'yazısı yine süzülür');
    const thread = await ok(call('GET', `/api/messages?with=${a.user.id}`, null, b.session), 'konuşma');
    assert.ok(thread.messages.some((m) => m.image === url));
  });

  test('Coins Bank hesabı herkese fotoğraf ve telefon numarası gönderir; IBAN yine olmaz', async () => {
    const bank = await signUp('Coins Bank');
    const buyer = await signUp('Alıcı');
    await q("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank.user.id]);
    assert.equal((await pair(bank.session, buyer.user.id)).photo.open, true);
    await ok(send(bank.session, buyer.user.id, photo(bank), 'Fiyat listesi'), 'takipsiz fotoğraf');
    const phone = await ok(call('POST', '/api/messages', { to: buyer.user.id, text: 'Ara: 0532 123 45 67', ref: rnd(6) }, bank.session), 'telefon');
    assert.equal(phone.message.text, 'Ara: 0532 123 45 67');
    for (const part of ['0532', '123', '45']) await ok(call('POST', '/api/messages', { to: buyer.user.id, text: part, ref: rnd(6) }, bank.session), 'parça parça numara');
    assert.equal((await call('POST', '/api/messages', { to: buyer.user.id, text: 'IBAN TR33 0006 1005 1978 6457 8413 26', ref: rnd(6) }, bank.session))[0], 400, 'IBAN');
    assert.equal((await call('POST', '/api/messages', { to: buyer.user.id, text: 'www.ornek.com', ref: rnd(6) }, bank.session))[0], 400, 'bağlantı');
    // Writing is free for the Coins Bank account, even to a streamer who earns from messages.
    const star = await signUp('Bank Yayıncı');
    const [ag] = (await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`B${rnd(3).toUpperCase()}`, `Bank ${rnd(3)}`])).rows;
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [star.user.id, ag.id]);
    assert.equal((await pair(bank.session, star.user.id)).dmPrice, 0);
    const before = Number((await q('SELECT coins FROM users WHERE id = $1', [bank.user.id])).rows[0].coins);
    await ok(call('POST', '/api/messages', { to: star.user.id, text: 'Merhaba', ref: rnd(6) }, bank.session), 'ücretsiz mesaj');
    assert.equal(Number((await q('SELECT coins FROM users WHERE id = $1', [bank.user.id])).rows[0].coins), before, 'jeton düşmedi');
    // The buyer is an ordinary account: no photo before a mutual follow, no phone number.
    assert.equal((await pair(buyer.session, bank.user.id)).photo.open, false);
    assert.equal((await call('POST', '/api/messages', { to: bank.user.id, text: 'Benim numaram 0533 765 43 21', ref: rnd(6) }, buyer.session))[0], 400, 'alıcı numara yazamaz');
  });

  test('yayıncıyla kalp seviyesi 3 olunca açılır', async () => {
    const fan = await signUp('Hayran');
    const star = await signUp('Yayıncı');
    const [ag] = (await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`F${rnd(3).toUpperCase()}`, `Foto ${rnd(3)}`])).rows;
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [star.user.id, ag.id]);
    const p = await pair(fan.session, star.user.id);
    assert.deepEqual([p.photo.open, p.heart.photoAt], [false, 3]);
    const [st, j] = await send(fan.session, star.user.id, photo(fan), 'Merhaba');
    assert.equal(st, 403);
    assert.match(j.error, /sıcaklık seviyesi 3/);
    // Heart level 3: 5,000 coins spent on each other.
    await q("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, place, ref) VALUES ($1, $2, 'g1', 1, 5000, 5000, 'chat', $3)", [fan.user.id, star.user.id, rnd(6)]);
    assert.equal((await pair(fan.session, star.user.id)).photo.open, true);
    await ok(call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, fan.session), 'yükleme');
    const r = await ok(send(fan.session, star.user.id, photo(fan), 'Merhaba'), 'yayıncıya fotoğraf');
    assert.ok(r.message.image);
  });

  /** Someone with a gender; `streamer`: under an approved agency too. */
  const person = async (name, gender, streamer = false) => {
    const u = await signUp(name);
    await q('UPDATE users SET gender = $2 WHERE id = $1', [u.user.id, gender]);
    if (streamer) {
      const [ag] = (await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`T${rnd(3).toUpperCase()}`, `Takip ${rnd(3)}`])).rows;
      await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [u.user.id, ag.id]);
    }
    return u;
  };
  const follow = (a, b, on = true) => ok(call('POST', '/api/follow', { to: b.user.id, follow: on }, a.session), 'takip');

  test('iki kadın: karşılıklı takip yeter, biri yayıncı olsa da', async () => {
    const star = await person('Takipli Yayıncı', 'Kadın', true);
    const other = await person('Takipli Kadın', 'Kadın');
    await follow(other, star);
    const oneWay = await pair(other.session, star.user.id);
    assert.deepEqual([oneWay.photo.open, oneWay.heart.photoAt], [false, 3], 'tek yönlü takip yetmez');
    assert.match(oneWay.photo.why, /karşılıklı takip.*sıcaklık seviyesi 3/);
    assert.equal((await send(star.session, other.user.id, photo(star)))[0], 403, 'yayıncı da gönderemez');
    await follow(star, other);
    for (const [from, to] of [[other, star], [star, other]]) {
      const p = await pair(from.session, to.user.id);
      assert.deepEqual([p.photo, p.heart.level], [{ open: true, why: null }, 0]);
      assert.equal(p.heart.photoAt, 0, 'sıcaklık çubuğu fotoğrafı kilitli göstermez');
      assert.ok((await ok(send(from.session, to.user.id, photo(from)), 'fotoğraf')).message.image);
    }
    // Calls keep their heart level; the streamer's paid photo stays her choice.
    assert.equal((await pair(other.session, star.user.id)).calls.voice.open, false);
    assert.ok((await pair(star.session, other.user.id)).paidPhoto > 0);
    await follow(other, star, false);
    assert.equal((await send(other.session, star.user.id, photo(other)))[0], 403, 'takip bitince kapanır');
  });

  test('erkek ile kadın: karşılıklı takip yetmez, sıcaklık seviyesi 3 gerekir; yalnız onaylı kadın yayıncı erkeğe beklemeden gönderir', async () => {
    for (const streamer of [true, false]) {
      const man = await person('Takipli Erkek', 'Erkek');
      const woman = await person('Takipli Kadın', 'Kadın', streamer);
      await follow(man, woman);
      await follow(woman, man);
      if (streamer) {
        const hers = await pair(woman.session, man.user.id);
        assert.deepEqual([hers.photo, hers.heart.photoAt], [{ open: true, why: null }, 0], 'yayıncıya seviye sorulmaz');
        assert.ok(hers.paidPhoto > 0, 'özel fotoğraf ayrıca durur');
        assert.ok((await ok(send(woman.session, man.user.id, photo(woman)), 'yayıncının ücretsiz fotoğrafı')).message.image);
      }
      for (const [from, to] of streamer ? [[man, woman]] : [[man, woman], [woman, man]]) {
        const p = await pair(from.session, to.user.id);
        assert.deepEqual([p.mutual, p.photo.open, p.heart.photoAt], [true, false, 3], `yayıncı: ${streamer}`);
        const [st, j] = await send(from.session, to.user.id, photo(from));
        assert.equal(st, 403);
        assert.match(j.error, /sıcaklık seviyesi 3/);
        assert.doesNotMatch(j.error, /takip/, 'takip açmaz, yazısı da öyle demez');
      }
      await q("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, place, ref) VALUES ($1, $2, 'g1', 1, 5000, 5000, 'chat', $3)", [man.user.id, woman.user.id, rnd(6)]);
      for (const [from, to] of [[man, woman], [woman, man]]) assert.ok((await ok(send(from.session, to.user.id, photo(from)), 'sıcaklıkla fotoğraf')).message.image);
    }
    // An admin account sends one to anyone; the other side and a moderator keep the rule.
    const admin = await person('Yönetici', 'Erkek');
    const lady = await person('Yazışan', 'Kadın', true);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const own = await pair(admin.session, lady.user.id);
    assert.deepEqual([own.photo, own.heart.photoAt], [{ open: true, why: null }, 0], 'yönetici takipsiz de gönderir');
    assert.ok((await ok(send(admin.session, lady.user.id, photo(admin)), 'yönetici fotoğrafı')).message.image);
    // A streamer writes to a man with no follow at all.
    const stranger = await person('Takipsiz Erkek', 'Erkek');
    assert.ok((await ok(send(lady.session, stranger.user.id, photo(lady)), 'takipsiz erkeğe')).message.image);
    await q("UPDATE users SET role = 'moderator' WHERE id = $1", [admin.user.id]);
    assert.equal((await send(admin.session, lady.user.id, photo(admin)))[0], 403, 'moderatöre açılmaz');
    // Someone who hasn't said their gender doesn't get round it.
    const blank = await person('Cinsiyetsiz', null);
    const woman = await person('Kadın', 'Kadın');
    await follow(blank, woman);
    await follow(woman, blank);
    assert.equal((await send(blank.session, woman.user.id, photo(blank)))[0], 403);
  });
});
