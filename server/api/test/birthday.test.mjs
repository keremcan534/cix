// Doğum günü (birthday.mjs, birthday-rules.mjs) against a real Postgres: off until Canlı ayarlar turns it on; then
// everyone whose birthday is today (Türkiye) gets the day's frame and bubble in Çantam (the women's or the men's design)
// until the next 00:00, and SimilarClub Sistem's celebration with their name; once a year, never sold; the rooms see
// `birthday: true` in their look; the panel lists who was celebrated by public ID.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { BIRTHDAY_SKUS, birthdaysOn, fillName, isBirthday, itemsFor, trDay } from '../birthday-rules.mjs';

const h = startApi({ BIRTHDAY_SWEEP_MS: '200' });
const { call, signUp } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await wait(50);
  }
  return false;
}
const today = trDay();
/** A birth date `years` ago whose birthday is today (29 Feb people: the 28th in other years is theirs too). */
const bornToday = (years = 25) => `${today.year - years}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`;
/** A person with a birth date and a gender, as the profile would have them. */
async function person(name, gender, birth = bornToday()) {
  const u = await signUp(name);
  await q('UPDATE users SET birth_date = $2, gender = $3 WHERE id = $1', [u.user.id, birth, gender]);
  return u;
}
const items = (u) => q("SELECT sku, kind, price, source, origin, starts_at, ends_at FROM entitlements WHERE user_id = $1 AND ref LIKE 'birthday:%' ORDER BY kind", [u.user.id]);
const notices = (u) => q("SELECT title, body, link, data FROM team_notices WHERE target = $1 AND category = 'birthday'", [u.user.id]);

describe('Doğum günü: kurallar', () => {
  test('Türkiye günü 00.00’da başlar, ertesi 00.00’da biter', () => {
    const d = trDay(new Date('2026-12-06T20:59:00Z'));
    assert.equal(d.iso, '2026-12-06');
    assert.equal(d.end.toISOString(), '2026-12-06T21:00:00.000Z');
    assert.equal(trDay(new Date('2026-12-06T21:00:00Z')).iso, '2026-12-07');
  });
  test('29 Şubat doğumlular artık olmayan yılda 28 Şubat’ta kutlanır', () => {
    assert.deepEqual(birthdaysOn({ year: 2027, month: 2, day: 28 }), [[2, 28], [2, 29]]);
    assert.deepEqual(birthdaysOn({ year: 2028, month: 2, day: 28 }), [[2, 28]]);
    assert.ok(isBirthday('2000-02-29', { year: 2027, month: 2, day: 28 }));
    assert.ok(!isBirthday('2000-02-29', { year: 2028, month: 2, day: 28 }));
    assert.ok(isBirthday(new Date('1999-12-06T00:00:00Z'), { year: 2026, month: 12, day: 6 }));
    assert.ok(!isBirthday(null, { year: 2026, month: 12, day: 6 }));
  });
  test('kadına kadın tasarımı, diğerlerine erkek tasarımı; {ad} adı olur', () => {
    assert.equal(itemsFor('Kadın').frame, 'fr-dogum-kadin');
    assert.equal(itemsFor('Erkek').bubble, 'bb-dogum-erkek');
    assert.equal(itemsFor(null).frame, 'fr-dogum-erkek');
    assert.equal(fillName('İyi ki doğdun {ad}! {AD}', 'Ada'), 'İyi ki doğdun Ada! Ada');
  });
});

describe('Doğum günü: sunucu', () => {
  test('kapalıyken kimseye bir şey verilmez', async () => {
    const u = await person('Kapalı Gün', 'Kadın');
    await wait(800);
    assert.equal((await items(u)).length, 0);
    assert.equal((await notices(u)).length, 0);
    assert.equal((await q('SELECT 1 FROM birthday_gifts WHERE user_id = $1', [u.user.id])).length, 0);
  });

  test('açılınca: çanta hediyeleri gün sonuna kadar, kutlama mesajı adıyla, yılda bir kez', async () => {
    const woman = await person('Ayşe Doğum', 'Kadın');
    const man = await person('Mert Doğum', 'Erkek');
    const none = await person('Gizli Doğum', null);
    const other = await person('Başka Gün', 'Kadın', `${today.year - 30}-${today.month === 1 ? '02' : '01'}-15`);
    const noDate = await signUp('Tarihsiz');
    await h.setLive({ birthday_on: 1 });
    assert.ok(await until(async () => (await items(woman)).length === 2 && (await items(man)).length === 2 && (await items(none)).length === 2), 'hediyeler gelmedi');

    const w = await items(woman);
    assert.deepEqual(w.map((x) => x.sku), ['bb-dogum-kadin', 'fr-dogum-kadin']);
    for (const x of w) {
      assert.equal(Number(x.price), 0);
      assert.equal(x.source, 'event');
      assert.equal(x.origin, 'Doğum günü hediyesi');
      // Gone at the next 00:00 in Türkiye.
      assert.equal(new Date(x.ends_at).toISOString(), today.end.toISOString());
    }
    assert.deepEqual((await items(man)).map((x) => x.sku), ['bb-dogum-erkek', 'fr-dogum-erkek']);
    assert.deepEqual((await items(none)).map((x) => x.sku), ['bb-dogum-erkek', 'fr-dogum-erkek']);
    assert.equal((await items(other)).length, 0);
    assert.equal((await items(noDate)).length, 0);

    // SimilarClub Sistem's celebration, with the name, pointing to Çantam.
    assert.ok(await until(async () => (await notices(woman)).length === 1));
    const [n] = await notices(woman);
    assert.equal(n.title, 'İyi ki doğdun Ayşe Doğum! 🎂');
    assert.match(n.body, /Çantam/);
    assert.equal(n.link, '/canta');
    assert.equal(n.data.frame, 'fr-dogum-kadin');
    assert.equal(n.data.design, 'kadin');

    // Çantam shows them (an older app reads sku, kind and until only).
    const eco = await ok(call('GET', '/api/economy', null, woman.session), 'ekonomi');
    const bag = eco.items.filter((x) => BIRTHDAY_SKUS.includes(x.sku));
    assert.equal(bag.length, 2);
    assert.ok(bag.every((x) => x.origin === 'Doğum günü hediyesi' && new Date(x.until).getTime() === today.end.getTime()));
    // Worn, the frame shows in the room; the look says it's their birthday; someone else's doesn't.
    await ok(call('POST', '/api/shop/equip', { slot: 'frame', sku: 'fr-dogum-kadin' }, woman.session), 'tak');
    const looks = await ok(call('GET', `/api/looks?ids=${woman.user.id},${other.user.id}`, null, man.session), 'görünüm');
    assert.equal(looks.looks[woman.user.id].birthday, true);
    assert.equal(looks.looks[woman.user.id].frame, 'fr-dogum-kadin');
    assert.equal(looks.looks[other.user.id].birthday, undefined);

    // Once a year: support corrects the birth date (another year, the same day), the next rounds give nothing more.
    await q('UPDATE users SET birth_date = $2 WHERE id = $1', [woman.user.id, bornToday(30)]);
    await wait(800);
    assert.equal((await items(woman)).length, 2);
    assert.equal((await notices(woman)).length, 1);
    assert.equal((await q('SELECT count(*)::int AS n FROM birthday_gifts WHERE user_id = $1', [woman.user.id]))[0].n, 1);

    // Turned off: the rooms stop showing it (the items stay till the day ends).
    await h.setLive({ birthday_on: 0 });
    const off = await ok(call('GET', `/api/looks?ids=${woman.user.id}`, null, man.session), 'görünüm');
    assert.equal(off.looks[woman.user.id].birthday, undefined);
  });

  test('doğum günü eşyaları satılmaz; uygulamaların mağazasında rafta değil', async () => {
    const u = await signUp('Alıcı');
    await h.credit(u.user.id, 1_000);
    for (const sku of BIRTHDAY_SKUS) {
      const [st] = await call('POST', '/api/shop/buy', { sku, price: 0, ref: `b-${sku}` }, u.session);
      assert.notEqual(st, 200, sku);
    }
    assert.equal((await q("SELECT 1 FROM entitlements WHERE user_id = $1 AND sku LIKE '%-dogum-%'", [u.user.id])).length, 0);
    const cat = await ok(call('GET', '/api/catalog?shop=1&shopfree=1', null, u.session), 'katalog');
    for (const sku of BIRTHDAY_SKUS) assert.equal(cat.shop.items.find((x) => x.sku === sku)?.off, true, sku);
  });

  test('panel: kutlananlar uygulama ID’siyle; yalnız yönetici', async () => {
    const admin = await h.account('Doğum Yöneticisi', 'admin');
    const u = await signUp('Sıradan');
    const [st] = await call('GET', '/api/admin/birthdays', null, u.session);
    assert.equal(st, 403);
    const [bad] = await call('GET', '/api/admin/birthdays?day=yarın', null, admin.session);
    assert.equal(bad, 400);
    const j = await ok(call('GET', '/api/admin/birthdays', null, admin.session), 'liste');
    assert.equal(j.day, today.iso);
    assert.ok(j.given.length >= 3);
    for (const x of j.given) {
      assert.match(x.publicNo, /^\d{12}$/);
      assert.equal(x.id, undefined);
      assert.equal(x.userId, undefined);
    }
    assert.equal(typeof j.due, 'number');
  });

  test('mesaj metni: boş, çok uzun ya da şans oyunu sözü kaydedilmez', async () => {
    const admin = await h.account('Metin Yöneticisi', 'admin');
    const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
    for (const changes of [{ birthday_title: '' }, { birthday_title: 'x'.repeat(81) }, { birthday_body: 'Bugün kumar gecesi' }, { birthday_title: 'iki\nsatır' }]) {
      const [st] = await call('POST', '/api/admin/live-settings', { changes, reason: 'Test', baseV: view.v, confirm: true }, admin.session);
      assert.equal(st, 400, JSON.stringify(changes));
    }
    await h.setLive({ birthday_title: 'Mutlu yıllar {ad}' });
  });
});
