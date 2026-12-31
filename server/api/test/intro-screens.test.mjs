// Açılış ekranı (intro-screens.mjs) against a real Postgres and a stand-in bucket: the owners' "Çok Yakında" test
// poster comes with the migration; admins add, change, switch and remove posters (a new one starts off); the phones
// get the one that went live last; an uploaded poster must be tall like a phone screen; views, taps and skips count
// once a day per person; only admins manage them.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { bucketEnv, png, standInBucket } from './stand-in-bucket.mjs';
import { jpegSize, posterError } from '../intro-rules.mjs';

const BUCKET = 28000 + (process.pid % 900);
standInBucket(BUCKET);
const h = startApi({ ...bucketEnv(BUCKET), INTRO_CACHE_MS: '0' });
const { call, signUp } = h;
const q = async (s, p) => (await h.sql.query(s, p)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j.error}`);
  if (re) assert.match(j.error, re);
  return j;
};

/** A baseline JPEG's first bytes: SOI, an APP0 segment, then the frame header with its size. */
function jpegHead(w, h) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const sof = Buffer.alloc(19);
  sof.writeUInt16BE(0xffc0, 0);
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(h, 5);
  sof.writeUInt16BE(w, 7);
  sof[9] = 3;
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(64)]);
}

describe('Açılış ekranı: görselin biçimi', () => {
  test('JPEG boyutu çerçeve başlığından okunur', () => {
    assert.deepEqual(jpegSize(jpegHead(1080, 1920)), { width: 1080, height: 1920 });
    assert.equal(jpegSize(Buffer.from('not a jpeg')), null);
  });
  test('dikey, en az 540 piksel, telefon oranında olmalı', () => {
    assert.equal(posterError({ width: 1080, height: 1920 }), null);
    assert.equal(posterError({ width: 1080, height: 2340 }), null, '9:19.5 telefonlar');
    assert.match(posterError({ width: 1920, height: 1080 }), /dikey/);
    assert.match(posterError({ width: 1080, height: 1080 }), /dikey/);
    assert.match(posterError({ width: 400, height: 720 }), /540/);
    assert.match(posterError(null), /JPEG, PNG ya da WebP/);
  });
});

describe('Açılış ekranı', () => {
  let admin, user;
  const list = async () => (await ok(call('GET', '/api/admin/intro-screens', null, admin.session), 'liste')).screens;
  const phone = async (s = user.session) => (await ok(call('GET', '/api/intro', null, s), 'telefon')).intro;
  const save = (b) => call('POST', '/api/admin/intro-screens', b, admin.session);
  const upload = async (body, type) => {
    const up = await ok(call('POST', '/api/media/upload-url', { kind: 'intro', contentType: type, size: body.length }, admin.session), 'yükleme adresi');
    assert.equal((await fetch(up.uploadUrl, { method: 'PUT', headers: up.headers, body })).status, 200);
    return up.publicUrl;
  };

  test('"Çok Yakında" örneği yayında gelir; telefon onu alır', async () => {
    admin = await signUp('Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    user = await signUp('Kullanıcı');
    const [seed] = await q("SELECT id, ends_at FROM intro_screens WHERE art = 'cok-yakinda'");
    assert.ok(seed.ends_at < new Date('2027-01-02'), 'yıl sonunda kendiliğinden biter');
    // Its day has passed since: kept on so the rest can be tried.
    await q("UPDATE intro_screens SET ends_at = now() + interval '1 day' WHERE id = $1", [seed.id]);
    const p = await phone();
    assert.equal(p.art, 'cok-yakinda');
    assert.deepEqual(
      Object.keys(p).sort(),
      ['art', 'countdownAt', 'countdownLabel', 'countdownSize', 'countdownSpot', 'countdownTo', 'endsAt', 'eventFrom', 'eventTo', 'id', 'imageUrl', 'link', 'perDay', 'rev', 'seconds', 'showText', 'skipAfter', 'title'],
    );
    assert.deepEqual([p.title, p.seconds, p.skipAfter, p.perDay, p.showText], ['Çok Yakında', 5, 0, 0, false]);
    const all = await list();
    assert.equal(all.length, 1);
    assert.deepEqual([all[0].state, all[0].showing], ['live', true]);
    // Signed out: nothing.
    assert.equal((await call('GET', '/api/intro', null, null))[0], 401);
  });

  test('yalnız yönetici; eksik ya da yanlış alan reddedilir', async () => {
    await refused(call('GET', '/api/admin/intro-screens', null, user.session), 403);
    await refused(call('POST', '/api/admin/intro-screens', { title: 'X', art: 'sahne' }, user.session), 403);
    await refused(call('POST', '/api/media/upload-url', { kind: 'intro', contentType: 'image/png', size: 1000 }, user.session), 403);
    const bad = (b, re) => refused(save(b), 400, re);
    await bad({ title: 'A', art: 'sahne' }, /Başlık/);
    await bad({ title: 'Görselsiz' }, /görsel/);
    await bad({ title: 'Yabancı', art: 'baska-resim' }, /hazır görsel/);
    await bad({ title: 'Dış bağlantı', art: 'sahne', link: 'https://ornek.com' }, /uygulamada bir yol/);
    await bad({ title: 'Ters tarih', art: 'sahne', startsAt: '2030-01-02T00:00:00Z', endsAt: '2030-01-01T00:00:00Z' }, /Bitiş başlangıçtan sonra/);
    await bad({ title: 'Geçmiş', art: 'sahne', endsAt: '2020-01-01T00:00:00Z' }, /geçmişte/);
    await bad({ title: 'Ters gün', art: 'sahne', eventFrom: '2026-12-26', eventTo: '2026-12-01' }, /bitiş günü/);
    await bad({ title: 'Gün', art: 'sahne', eventFrom: '2026-13-01' }, /geçerli bir gün/);
    await bad({ title: 'Süre', art: 'sahne', seconds: 30 }, /3 ile 15/);
    await bad({ title: 'Atla', art: 'sahne', seconds: 5, skipAfter: 6 }, /Atla/);
    await bad({ title: 'Kaç kez', art: 'sahne', perDay: 11 }, /Günde kaç kez/);
    for (const countdownSpot of [{ x: 0, y: 1001 }, { x: 501, y: 10 }, { x: 0 }, { x: 1.5, y: 2 }, { x: '1', y: 2 }, 'orta']) await bad({ title: 'Sayaç yeri', art: 'sahne', countdownSpot }, /Geri sayımın yeri/);
    await bad({ title: 'Sayaç boyu', art: 'sahne', countdownSize: 'huge' }, /büyük ya da küçük/);
    await bad({ title: 'Duyuru resmi', imageUrl: 'https://pub-test.r2.dev/notice/00000000-0000-0000-0000-000000000000/a.png' }, /Geçersiz görsel/);
  });

  test('yeni kapalı gelir; açılınca en son yayına gireni telefon alır; planlı, süresi dolan, kaldırılan; denetim', async () => {
    const d = (await ok(save({ title: 'Hafta Sonu Şenliği', art: 'sahne', eventFrom: '2026-12-01', eventTo: '2026-12-26', countdownTo: '2026-12-01T20:00:00+03:00', countdownLabel: 'Başlangıca kalan', link: '/?etkinlik=12' }), 'taslak')).screen;
    assert.deepEqual([d.state, d.enabled, d.seconds, d.skipAfter, d.perDay, d.eventFrom, d.eventTo], ['draft', false, 5, 0, 0, '2026-12-01', '2026-12-26']);
    assert.equal((await phone()).art, 'cok-yakinda', 'taslak telefona gitmez');
    const on = (await ok(call('POST', '/api/admin/intro-screens/toggle', { id: d.id, enabled: true }, admin.session), 'aç')).screen;
    assert.equal(on.state, 'live');
    const p = await phone();
    assert.equal(p.id, d.id, 'en son yayına giren gösterilir');
    assert.deepEqual([p.countdownLabel, p.link, p.eventFrom], ['Başlangıca kalan', '/?etkinlik=12', '2026-12-01']);
    assert.equal(Date.parse(p.countdownTo), Date.parse('2026-12-01T17:00:00Z'));
    // A change gives the phones a new rev (they count it afresh).
    const changed = (await ok(save({ id: d.id, seconds: 8, skipAfter: 3, perDay: 2 }), 'değiştir')).screen;
    assert.deepEqual([changed.seconds, changed.skipAfter, changed.perDay, changed.title], [8, 3, 2, 'Hafta Sonu Şenliği']);
    assert.notEqual((await phone()).rev, p.rev);
    const off = (await ok(call('POST', '/api/admin/intro-screens/toggle', { id: d.id, enabled: false }, admin.session), 'kapat')).screen;
    assert.equal(off.state, 'off');
    assert.equal((await phone()).art, 'cok-yakinda');

    const later = new Date(Date.now() + 86_400_000).toISOString();
    const plan = (await ok(save({ title: 'Yılbaşı', art: 'sahne', startsAt: later, enabled: true }), 'planlı')).screen;
    assert.equal(plan.state, 'scheduled');
    assert.equal((await phone()).art, 'cok-yakinda', 'zamanı gelmemiş gösterilmez');
    // Its start comes: it went live last, so it wins over the sample.
    await q("UPDATE intro_screens SET starts_at = now() WHERE id = $1", [plan.id]);
    assert.equal((await phone()).id, plan.id);
    await q("UPDATE intro_screens SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 minute' WHERE id = $1", [plan.id]);
    assert.equal((await list()).find((s) => s.id === plan.id).state, 'expired');
    assert.equal((await phone()).art, 'cok-yakinda');

    const sample = (await list()).find((s) => s.art === 'cok-yakinda');
    await ok(call('POST', '/api/admin/intro-screens/remove', { id: sample.id }, admin.session), 'kaldır');
    assert.equal(await phone(), null, 'yayında olan kalmayınca telefon hiçbir şey göstermez');
    assert.ok(!(await list()).some((s) => s.id === sample.id));
    await refused(call('POST', '/api/admin/intro-screens/remove', { id: sample.id }, admin.session), 404);
    const acts = (await q("SELECT action FROM audit_events WHERE action LIKE 'intro.%' ORDER BY id")).map((r) => r.action);
    assert.deepEqual(acts, ['intro.create', 'intro.toggle', 'intro.update', 'intro.toggle', 'intro.create', 'intro.remove']);
  });

  test('geri sayımın yeri ve boyu: seçilmezse eski yerinde büyük; başka seçimde eski uygulama sayaç almaz', async () => {
    const to = '2031-01-01T00:00:00+03:00';
    const at = new Date(to).toISOString();
    const s = (await ok(save({ title: 'Sayaçlı', art: 'sahne', countdownTo: to, countdownLabel: 'Kalan süre', enabled: true }), 'sayaçlı')).screen;
    assert.deepEqual([s.countdownSpot, s.countdownSize], [null, 'big']);
    const seen = async () => {
      const p = await phone();
      assert.equal(p.id, s.id);
      return [p.countdownSpot, p.countdownSize, p.countdownAt, p.countdownTo];
    };
    assert.deepEqual(await seen(), [null, 'big', at, at]);
    for (const [countdownSpot, countdownSize] of [[{ x: 0, y: 830 }, 'small'], [{ x: -120, y: 0 }, 'big'], [null, 'small'], [{ x: 40, y: 700 }, 'small']]) {
      const c = (await ok(save({ id: s.id, countdownSpot, countdownSize }), 'yer')).screen;
      assert.deepEqual([c.countdownSpot, c.countdownSize, c.countdownTo], [countdownSpot, countdownSize, at], 'panel hedefi hep görür');
      assert.deepEqual(await seen(), [countdownSpot, countdownSize, at, null]);
    }
    // A save that doesn't name them (an older panel) keeps them; null puts it back where it always was.
    const kept = (await ok(save({ id: s.id, seconds: 6 }), 'eski panel')).screen;
    assert.deepEqual([kept.countdownSpot, kept.countdownSize, kept.seconds], [{ x: 40, y: 700 }, 'small', 6]);
    await ok(save({ id: s.id, countdownSpot: null, countdownSize: 'big' }), 'eski yerine');
    assert.deepEqual(await seen(), [null, 'big', at, at]);
    await ok(call('POST', '/api/admin/intro-screens/remove', { id: s.id }, admin.session), 'kaldır');
  });

  test('yüklenen görsel telefon ekranı gibi dikey olmalı', async () => {
    const wide = await upload(png(1280, 720, { alpha: false }), 'image/png');
    await refused(save({ title: 'Yatay', imageUrl: wide }), 400, /dikey/);
    const small = await upload(png(360, 640, { alpha: false }), 'image/png');
    await refused(save({ title: 'Küçük', imageUrl: small }), 400, /540/);
    const tall = await upload(png(540, 960, { alpha: false }), 'image/png');
    const s = (await ok(save({ title: 'Dikey poster', imageUrl: tall, showText: false, enabled: true }), 'dikey')).screen;
    assert.equal(s.art, null);
    assert.match(s.imageUrl, /\/api\/media\/f\/intro\//, 'telefon dosyayı bu sunucudan alır');
    assert.equal((await phone()).id, s.id);
    await refused(call('POST', '/api/media/upload-url', { kind: 'intro', contentType: 'image/gif', size: 1000 }, admin.session), 400);
    await refused(call('POST', '/api/media/upload-url', { kind: 'intro', contentType: 'image/png', size: 6 * 1024 * 1024 }, admin.session), 400);
  });

  test('görüntülenme, dokunma ve atlama kişi başı günde bir kez sayılır', async () => {
    const id = (await phone()).id;
    const seen = (kind, s = user.session) => ok(call('POST', '/api/intro/seen', { id, kind }, s), kind);
    await seen('view');
    await seen('view');
    await seen('click');
    await seen('skip');
    await seen('view', admin.session);
    await refused(call('POST', '/api/intro/seen', { id, kind: 'other' }, user.session), 400);
    await refused(call('POST', '/api/intro/seen', { id: 'x', kind: 'view' }, user.session), 400);
    const st = await ok(call('GET', '/api/admin/intro-screens/stats?days=7', null, admin.session), 'sayılar');
    const row = st.rows.find((r) => r.id === id);
    assert.deepEqual([row.views, row.clicks, row.skips], [2, 1, 1]);
    const mine = (await list()).find((s) => s.id === id);
    assert.deepEqual([mine.views7, mine.clicks7, mine.skips7], [2, 1, 1]);
  });
});
