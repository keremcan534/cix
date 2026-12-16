// Dinamik oda kapağı (Rütbe, RANK_DYNAMIC_ROOM_COVER; room-decor.mjs, rank-media.mjs, anim-media.mjs) against a real
// Postgres, a stand-in bucket and ffmpeg: a Kont owner's video becomes the room's animated card picture, its first frame
// the still cover older apps see; only the owner, only with the right, within its quota of rooms; the animated one
// shows while the right holds and the still one after; staff, a plain cover, closing the room and deleting the account
// take it with them.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { webpInfo } from '../anim-media.mjs';
import { TYPE, clip, hasFfmpeg } from './anim-sources.mjs';
import { rnd, startApi } from './harness.mjs';
import { CDN, bucketEnv, png, standInBucket } from './stand-in-bucket.mjs';

const S3_PORT = 27000 + (process.pid % 900);
const { stored } = standInBucket(S3_PORT);
const h = startApi({ ...bucketEnv(S3_PORT), RANK_MEDIA_SWEEP_MS: '300', ROOM_DECOR_SWEEP_MS: '300' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];
async function member(name, tier) {
  const u = await signUp(name);
  if (tier) {
    await h.credit(u.user.id, PRICE[tier - 1]);
    await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
  }
  return u;
}
function source(u, body = clip(), ext = 'mp4') {
  const key = `animsrc/${u.user.id}/${rnd(8)}.${ext}`;
  stored.set(key, { body, type: TYPE[ext] ?? 'video/mp4' });
  return { key, url: `${CDN}/${key}` };
}
/** The bucket key of an address the API gave (its own /api/media/f/ address or the stored one). */
const keyOf = (url) => url.replace(/^.*\/api\/media\/f\//, '').replace(`${CDN}/`, '');
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const openRoom = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Kapak ${rnd(2)}` }, owner.session), 'oda')).room.id;
const roomOf = async (id, who) => (await ok(call('GET', `/api/room?id=${id}`, null, who.session), 'oda')).room;
const animate = (u, room, url) => call('POST', '/api/rooms/cover/animated', { room, url }, u.session);

describe('Dinamik oda kapağı', { skip: !hasFfmpeg && 'ffmpeg yok' }, () => {
  test('Kont sahibi: hareketli kapak, ilk karesi durağan kapak; herkes görür; tekrar istek "replay"; eski kapak silinir', async () => {
    const owner = await member('Kapak Kontu', 3);
    const id = await openRoom(owner);
    // A plain cover first: it is replaced by the animated one's still frame.
    const plain = `${CDN}/roomcover/${owner.user.id}/${rnd(6)}.png`;
    stored.set(keyOf(plain), { body: png(300, 300), type: 'image/png' });
    await ok(call('POST', '/api/rooms/cover', { room: id, url: plain }, owner.session), 'düz kapak');
    const up = await ok(call('POST', '/api/media/upload-url', { kind: 'animsrc', contentType: 'video/mp4', size: 100_000 }, owner.session), 'adres');
    assert.match(up.publicUrl, /\/animsrc\//);

    const src = source(owner);
    const v = await ok(animate(owner, id, src.url), 'hareketli kapak');
    assert.equal(v.replay, false);
    assert.match(v.room.coverAnimUrl, /\/animcover\//);
    assert.match(v.room.coverUrl, /\/roomcover\/.*\.jpg$/, 'eski APK durağan ilk kareyi görür');
    // Kont's one room is in use now: the quota is full, this room's cover can still be replaced (below).
    assert.deepEqual([v.decor.cover.animShown, v.decor.cover.right.status, v.decor.cover.right.available], [true, 'quota_exhausted', true]);
    const anim = stored.get(keyOf(v.room.coverAnimUrl));
    const info = webpInfo(anim.body);
    assert.equal(info.animated, true);
    assert.equal(info.width, info.height, 'kare');
    assert.ok(stored.get(keyOf(v.room.coverUrl)).body.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])), 'ilk kare JPEG');
    assert.ok(await until(() => !stored.has(src.key)), 'kaynak silinir');
    assert.ok(await until(() => !stored.has(keyOf(plain))), 'eski düz kapak silinir');

    const other = await signUp('Kapağa Bakan');
    const seen = await roomOf(id, other);
    assert.match(seen.coverAnimUrl, /\/animcover\//);
    const list = await ok(call('GET', '/api/rooms', null, other.session), 'liste');
    assert.match(list.rooms.find((r) => r.id === id)?.coverAnimUrl ?? '', /\/animcover\//, 'listede de');

    const again = await ok(animate(owner, id, src.url), 'tekrar');
    assert.deepEqual([again.replay, again.room.coverAnimUrl], [true, v.room.coverAnimUrl]);
    const audit = await q("SELECT detail FROM audit_events WHERE actor = $1 AND action = 'rank.dynamic_cover'", [owner.user.id]);
    assert.equal(audit.rowCount, 1);
    assert.equal(audit.rows[0].detail.room, id);

    // The same room's cover replaced (Kont's quota is one room, already in use: replacing needs no free place).
    const v2 = await ok(animate(owner, id, source(owner, clip({ ext: 'gif', seconds: 2, w: 200, h: 200 }), 'gif').url), 'değiştir');
    assert.notEqual(v2.room.coverAnimUrl, v.room.coverAnimUrl);
    assert.ok(await until(() => !stored.has(keyOf(v.room.coverAnimUrl)) && !stored.has(keyOf(v.room.coverUrl))), 'eskileri silinir');

    // Taken off by the owner: the still frame stays as the cover.
    const off = await ok(call('POST', '/api/rooms/cover/animated/remove', { room: id }, owner.session), 'kaldır');
    assert.deepEqual([off.removed, off.room.coverAnimUrl, off.room.coverUrl], [true, null, v2.room.coverUrl]);
    assert.ok(await until(() => !stored.has(keyOf(v2.room.coverAnimUrl))));
  });

  test('ret: Vikont, sahip olmayan, başkasının dosyası, video olmayan dosya; yükleme adresi rütbe ister', async () => {
    const vik = await member('Kapaksız Vikont', 2);
    const vid = await openRoom(vik);
    // Vikont has the animated photo's upload kind, but not this right.
    const s0 = source(vik);
    const [st, j] = await animate(vik, vid, s0.url);
    assert.deepEqual([st, j.code], [403, 'rank_required']);
    assert.match(j.error, /Kont ve üzeri/);
    assert.ok(await until(() => !stored.has(s0.key)), 'reddedilen kaynak silinir');
    const none = await member('Rütbesiz Sahip', 0);
    assert.equal((await call('POST', '/api/media/upload-url', { kind: 'animsrc', contentType: 'video/mp4', size: 1000 }, none.session))[0], 403);

    const owner = await member('Kont Sahip', 3);
    const id = await openRoom(owner);
    const stranger = await member('Başka Kont', 3);
    assert.equal((await animate(stranger, id, source(stranger).url))[0], 403, 'yalnız sahibi');
    const [bst, bj] = await animate(owner, id, source(stranger).url);
    assert.deepEqual([bst, bj.code], [400, 'bad_upload'], 'başkasının dosyası');
    const fake = source(owner, png(200, 200));
    assert.equal((await animate(owner, id, fake.url))[0], 400);
    assert.ok(await until(() => !stored.has(fake.key)));
    assert.equal((await roomOf(id, owner)).coverAnimUrl, null);
  });

  test('rütbe bitince ve kapatınca durağan kapak; yenileyince geri; kota oda kapanınca boşalır', async () => {
    const admin = await h.account(`Kapak Yöneticisi ${rnd(3)}`, 'admin');
    const other = await signUp('Liste Bakanı');
    const owner = await member('Kapatan Kont', 3);
    const id = await openRoom(owner);
    const v = await ok(animate(owner, id, source(owner).url), 'kapak');
    // Not a switchable right: the preference is refused or ignored, the cover stays.
    await call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_DYNAMIC_ROOM_COVER: false } }, owner.session);
    assert.ok((await roomOf(id, other)).coverAnimUrl);

    await ok(call('POST', '/api/admin/ranks/suspend', { userId: owner.user.id, reason: 'İnceleme' }, admin.session), 'askı');
    assert.ok(await until(async () => (await roomOf(id, other)).coverAnimUrl === null), 'askıda durağan');
    assert.equal((await roomOf(id, other)).coverUrl, v.room.coverUrl, 'durağan kapak kalır');
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: owner.user.id, reason: 'Tamam' }, admin.session), 'askı kalktı');
    assert.ok(await until(async () => !!(await roomOf(id, other)).coverAnimUrl), 'geri');

    // A Rütbe that ends in a few seconds: the animated cover stops at its end.
    const short = await signUp('Kısa Kont');
    await q(
      `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, actor)
       VALUES ($1, 'noble-3', 'noble', 3, 0, now() - interval '1 day', now() + interval '15 seconds', 'admin', $2, $3)`,
      [short.user.id, `admin:${rnd(8)}`, admin.user.id],
    );
    const sid = await openRoom(short);
    const sv = await ok(animate(short, sid, source(short).url), 'kısa');
    const end = (await q("SELECT ends_at FROM entitlements WHERE user_id = $1 AND kind = 'noble'", [short.user.id])).rows[0].ends_at;
    assert.equal((await q('SELECT cover_anim_until FROM rooms WHERE id = $1', [sid])).rows[0].cover_anim_until.getTime(), end.getTime());
    await new Promise((r) => setTimeout(r, Math.max(0, end.getTime() - Date.now()) + 50));
    const after = await roomOf(sid, other);
    assert.deepEqual([after.coverAnimUrl, after.coverUrl], [null, sv.room.coverUrl], 'rütbe bitince durağan');
    const decor = await ok(call('GET', `/api/rooms/decor?room=${sid}`, null, short.session), 'ayar');
    assert.deepEqual([decor.decor.cover.animShown, decor.decor.cover.right.status, !!decor.decor.cover.animUrl], [false, 'expired', true], 'dosya saklanır');
    await h.credit(short.user.id, PRICE[2]);
    await ok(call('POST', '/api/shop/buy', { sku: 'noble-3', price: PRICE[2], ref: rnd(8) }, short.session), 'yenile');
    assert.ok(await until(async () => !!(await roomOf(sid, other)).coverAnimUrl), 'yenileyince geri');

    // Kont's quota is one room: the room closed, a new room takes the cover again.
    await ok(call('POST', '/api/rooms/close', { id }, owner.session), 'kapat');
    assert.ok(await until(() => !stored.has(keyOf(v.room.coverAnimUrl))), 'kapanan odanın hareketli kapağı silinir');
    const id2 = await openRoom(owner);
    await ok(animate(owner, id2, source(owner).url), 'yeni odada');
  });

  test('düz kapak, yönetim ve hesap silme hareketli kapağı da götürür; panelden bakılır', async () => {
    const admin = await h.account(`Oda Moderatörü ${rnd(3)}`, 'admin');
    const owner = await member('Moderasyon Kontu', 4);
    const id = await openRoom(owner);
    const v = await ok(animate(owner, id, source(owner).url), 'kapak');
    const seen = await ok(call('GET', `/api/admin/rooms/background?room=${id}`, null, admin.session), 'bak');
    assert.deepEqual([!!seen.coverAnimUrl, seen.coverAnimShown, !!seen.coverUrl], [true, true, true]);
    assert.equal((await ok(call('POST', '/api/admin/rooms/cover/remove', { room: id, reason: 'Uygunsuz kapak' }, admin.session), 'kaldır')).removed, true);
    const r = await roomOf(id, owner);
    assert.deepEqual([r.coverUrl, r.coverAnimUrl], [null, null]);
    const a = (await q("SELECT detail FROM sanction_audit_logs WHERE action = 'room_cover_remove' AND target_user = $1", [owner.user.id])).rows[0].detail;
    assert.equal(keyOf(a.animated), keyOf(v.room.coverAnimUrl), 'denetimde hareketli kapak da');
    assert.ok(await until(() => !stored.has(keyOf(v.room.coverAnimUrl)) && !stored.has(keyOf(v.room.coverUrl))), 'dosyalar silinir');

    // A plain cover put up takes an animated one's place.
    const v2 = await ok(animate(owner, id, source(owner).url), 'yeniden');
    const plain = `${CDN}/roomcover/${owner.user.id}/${rnd(6)}.png`;
    stored.set(keyOf(plain), { body: png(300, 300), type: 'image/png' });
    const p = await ok(call('POST', '/api/rooms/cover', { room: id, url: plain }, owner.session), 'düz');
    assert.equal(p.room.coverAnimUrl, null);
    assert.ok(await until(() => !stored.has(keyOf(v2.room.coverAnimUrl))));

    const v3 = await ok(animate(owner, id, source(owner).url), 'son');
    await ok(call('DELETE', '/api/me', {}, owner.session), 'hesabı sil');
    assert.equal((await q('SELECT cover_anim_url FROM rooms WHERE id = $1', [id])).rows[0].cover_anim_url, null);
    assert.ok(v3.room.coverAnimUrl);
  });
});
