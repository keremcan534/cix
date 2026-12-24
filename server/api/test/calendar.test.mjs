// Takvim ve Özel Günler (calendar.mjs) against a real Postgres: the seeded burç seasons and special days, the admin's
// checks (a burç's dates, nothing ready without content and a verified date, no gifts on an anma günü), and the sale
// gate: a seasonal gift or shop item leaves the shelves and is refused out of its season, comes back in it, and a
// pause closes it; a draft's links don't count; the catalog's version moves with the season.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { isoDay, trYear } from '../calendar-rules.mjs';

const h = startApi({ CALENDAR_POLL_MS: '200', CALENDAR_SWEEP_MS: '200', CUSTOM_GIFTS_POLL_MS: '200' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const no = async (p, status, re) => {
  const [st, j] = await p;
  assert.equal(st, status, `${status} beklenirdi: ${j.error}`);
  if (re) assert.match(j.error, re);
  return j;
};
const GIFT = 'g6';
const SKU = 'bb-lotus';
const today = isoDay(Date.now() - ((Date.now() + 3 * 3600_000) % 86_400_000));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Takvim ve Özel Günler', () => {
  let admin, user, friend;
  const list = async () => ok(call('GET', '/api/admin/calendar', null, admin.session), 'liste');
  const save = (b) => call('POST', '/api/admin/calendar', b, admin.session);
  const status = (id, s) => call('POST', '/api/admin/calendar/status', { id, status: s }, admin.session);
  const items = (id, list) => call('POST', '/api/admin/calendar/items', { id, items: list }, admin.session);
  const catalog = async () => ok(call('GET', '/api/catalog?gifts=2&shop=1', null, user.session), 'katalog');
  const shelf = async () => {
    const c = await catalog();
    return { gift: c.gifts.some((g) => g.id === GIFT), shopOff: c.shop.items.find((x) => x.sku === SKU)?.off === true, v: c.v };
  };
  const send = () => call('POST', '/api/gifts/send', { to: friend.user.id, giftId: GIFT, count: 1, ref: rnd(6) }, user.session);
  const buy = () => call('POST', '/api/shop/buy', { sku: SKU, price: 700, ref: rnd(6) }, user.session);
  // The API reads the calendar again within its poll; the phones see the change in the catalog's version.
  const settle = () => wait(600);

  test('burçlar ve özel günler taslak olarak hazır gelir', async () => {
    admin = await signUp('Takvim Yöneticisi');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    user = await signUp('Takvim Alıcı');
    friend = await signUp('Takvim Arkadaş');
    await h.credit(user.user.id, 50_000);
    // Off by default (Canlı ayarlar calendar_on, owners 8 Dec 2026): the app sees no season and no event.
    const off = await ok(call('GET', '/api/calendar', null, user.session), 'kapalı');
    assert.deepEqual([off.zodiac, off.events], [null, []]);
    assert.equal((await list()).on, false, 'panel kapalı olduğunu bilir');
    await h.setLive({ calendar_on: 1 });
    const l = await list();
    assert.equal(l.on, true);
    assert.equal(l.events.length, 34);
    assert.ok(l.events.every((e) => e.status === 'draft'));
    const burc = l.events.filter((e) => e.category === 'burc');
    assert.equal(burc.length, 12);
    assert.ok(burc.every((e) => e.locked && e.notify));
    assert.equal(l.zodiac.filter((z) => z.now).length, 1, 'şu an tek burç');
    // The picker's choices: gifts without the bond gifts, shop items and emoji packs.
    assert.ok(l.choices.gifts.some((g) => g.id === GIFT) && !l.choices.gifts.some((g) => g.id.startsWith('bag-')));
    assert.ok(l.choices.shop.some((x) => x.id === SKU) && l.choices.shop.some((x) => x.kind === 'sticker'));
    // The religious days come with Diyanet's verified dates (2026–2028): no date problem, a day ahead.
    const dini = l.events.find((e) => e.key === 'ramazan-bayrami');
    assert.deepEqual([dini.profile, dini.notify], ['religious', false]);
    assert.ok(dini.occurrence, 'Diyanet tarihi');
    assert.ok(!dini.problems.some((p) => /doğrulanmış tarihi/.test(p)));
    const seeded = await h.sql.query("SELECT e.key, d.year, d.starts_on::text AS day, d.verified FROM calendar_dates d JOIN calendar_events e ON e.id = d.event_id WHERE e.key IN ('regaip', 'ramazan-bayrami') ORDER BY 1, 2");
    assert.deepEqual(seeded.rows.map((r) => `${r.key} ${r.day} ${r.verified}`), ['ramazan-bayrami 2027-03-09 true', 'ramazan-bayrami 2028-02-26 true', 'regaip 2026-12-10 true', 'regaip 2027-12-02 true', 'regaip 2028-11-23 true']);
    assert.equal(l.events.find((e) => e.key === '10-kasim').profile, 'commemoration');
    // The app's current season is there, with what runs now (nothing ready yet).
    const pub = await ok(call('GET', '/api/calendar', null, user.session), 'uygulama');
    assert.ok(pub.zodiac.name && pub.zodiac.symbol);
    assert.deepEqual(pub.events, []);
  });

  test('yalnız yönetici; burç tarihi sabit; içeriksiz ya da tarihsiz hazır olmaz; anma gününe hediye bağlanmaz', async () => {
    assert.equal((await call('GET', '/api/admin/calendar', null, user.session))[0], 403);
    assert.equal((await call('POST', '/api/admin/calendar/status', { id: '1', status: 'ready' }, user.session))[0], 403);
    const l = await list();
    const yay = l.events.find((e) => e.key === 'burc-yay');
    await no(save({ id: yay.id, rule: { from: { month: 1, day: 1 }, to: { month: 2, day: 1 } } }), 400, /sabittir/);
    await no(save({ category: 'burc', name: 'On Üçüncü Burç', model: 'fixed', rule: { month: 1, day: 1 } }), 400, /yenisi eklenmez/);
    await no(status(yay.id, 'ready'), 409, /İçerik bağlanmadı/);
    // A burç's name and days around may change.
    const renamed = await ok(save({ id: yay.id, name: 'Yay Sezonu', announceDays: 3 }), 'ad');
    assert.deepEqual([renamed.event.name, renamed.event.announceDays, renamed.event.rule.from], ['Yay Sezonu', 3, { month: 11, day: 22 }]);
    const anma = l.events.find((e) => e.key === '10-kasim');
    await no(items(anma.id, [{ kind: 'gift', id: GIFT }]), 400, /Anma günlerine hediye bağlanmaz/);
    await ok(items(anma.id, [{ kind: 'shop', id: SKU }]), 'anma çerçeve/ürün');
    await ok(items(anma.id, []), 'geri al');
    await no(items(yay.id, [{ kind: 'gift', id: 'yok-boyle' }]), 400, /Hediye bulunamadı/);
    await no(items(yay.id, [{ kind: 'shop', id: 'yok-boyle' }]), 400, /Mağaza ürünü bulunamadı/);
    await no(items(yay.id, [{ kind: 'gift', id: GIFT }, { kind: 'gift', id: GIFT }]), 400, /iki kez/);
    await no(save({ category: 'kampanya', name: 'Bozuk', model: 'fixed', rule: { month: 2, day: 29 } }), 400, /29 Şubat/);
    await no(save({ category: 'kampanya', name: 'Bozuk', model: 'nth', rule: { month: 5, weekday: 9, nth: 2 } }), 400, /haftanın günü/);
    // A yearly day: an unverified record doesn't make it ready, a verified one does.
    const bayram = l.events.find((e) => e.key === 'ramazan-bayrami');
    // Without its seeded dates, as a day no one has checked yet.
    await h.sql.query('DELETE FROM calendar_dates WHERE event_id = $1', [bayram.id]);
    await ok(items(bayram.id, [{ kind: 'gift', id: 'g5' }]), 'bayram hediyesi');
    const year = trYear(Date.now()) + 1;
    const dates = (verified) => call('POST', '/api/admin/calendar/dates', { rows: [{ event: 'ramazan-bayrami', year, startsOn: `${year}-03-10`, days: 3, source: 'Diyanet dinî günler tablosu', verified }] }, admin.session);
    await ok(dates(false), 'doğrulanmamış');
    await no(status(bayram.id, 'ready'), 409, /doğrulanmış tarihi/);
    const d = await ok(dates(true), 'doğrulanmış');
    assert.equal(d.events[0].occurrence.year, year);
    assert.deepEqual(d.events[0].problems, []);
    await no(call('POST', '/api/admin/calendar/dates', { rows: [{ event: 'burc-yay', year, startsOn: `${year}-11-22`, source: 'x y', verified: true }] }, admin.session), 400, /burç tarihleri sabittir/);
    await no(call('POST', '/api/admin/calendar/dates', { rows: [{ event: 'ramazan-bayrami', year, startsOn: `${year + 1}-03-01`, source: 'Diyanet', verified: true }] }, admin.session), 400, /yılında olmalı/);
    await ok(call('POST', '/api/admin/calendar/dates/remove', { event: bayram.id, year }, admin.session), 'sil');
    await ok(items(bayram.id, []), 'boşalt');
    const audit = await h.sql.query("SELECT action FROM audit_events WHERE actor = $1 AND action LIKE 'calendar.%'", [admin.user.id]);
    assert.ok(['calendar.update', 'calendar.items', 'calendar.date', 'calendar.date.remove'].every((a) => audit.rows.some((r) => r.action === a)));
  });

  test('kapalı hediye de sezona bağlanır; silinmiş ve bağ hediyesi bağlanmaz', async () => {
    // Every gift waiting for its season is off the shelves (Kapalı): linking must not ask for it to be on sale first.
    await h.sql.query(
      `INSERT INTO custom_gifts (id, name, emoji, price, cat, sort, enabled, icon_url, created_by, updated_by, deleted_at)
       VALUES ('a900001', 'Kapalı Sezon Hediyesi', '🎁', 999, 'hot', 1, false, 'https://pub-test.r2.dev/gifticon/x.png', $1, $1, NULL),
              ('a900002', 'Silinmiş Hediye', '🎁', 999, 'hot', 2, false, 'https://pub-test.r2.dev/gifticon/y.png', $1, $1, now())`,
      [admin.user.id],
    );
    await settle();
    const koc = (await list()).events.find((e) => e.key === 'burc-koc');
    const r = await ok(items(koc.id, [{ kind: 'gift', id: 'a900001' }]), 'kapalı hediye');
    assert.deepEqual(r.event.items, [{ kind: 'gift', id: 'a900001', name: 'Kapalı Sezon Hediyesi' }]);
    await no(items(koc.id, [{ kind: 'gift', id: 'a900002' }]), 400, /Hediye bulunamadı/);
    await no(items(koc.id, [{ kind: 'gift', id: 'bag-cift' }]), 400, /Hediye bulunamadı/);
    // Linked, it stays closed: nobody sees it or can send it.
    await settle();
    assert.equal((await catalog()).gifts.some((g) => g.id === 'a900001'), false);
    await no(call('POST', '/api/gifts/send', { to: friend.user.id, giftId: 'a900001', count: 1, ref: rnd(6) }, user.session), 400);
    await ok(items(koc.id, []), 'boşalt');
  });

  test('sezonluk ürün yalnız döneminde satılır; taslak bağ saymaz; duraklatma kapatır; alınan kalır', async () => {
    let s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [true, false], 'bağsız ürün normal satılır');
    // A past one-day event holds the items: once it's ready, they're out of season.
    const past = (await ok(save({ category: 'kampanya', name: 'Geçmiş Kampanya', model: 'once', rule: { start: '2026-01-05' } }), 'geçmiş')).event;
    await ok(items(past.id, [{ kind: 'gift', id: GIFT }, { kind: 'shop', id: SKU }]), 'bağla');
    await settle();
    s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [true, false], 'taslağın bağı saymaz');
    // Sezonluk: a draft's link already places them under its name (the app's Sezonluk shelf), on sale as before.
    const placed = await catalog();
    assert.deepEqual(placed.gifts.find((g) => g.id === GIFT).season, { key: `e${past.id}`, name: 'Geçmiş Kampanya' });
    assert.deepEqual(placed.shop.items.find((x) => x.sku === SKU).season, { key: `e${past.id}`, name: 'Geçmiş Kampanya' });
    // The panel's lists say it too (its Sezonluk page groups by it; Hediyeler and Mağaza ürünleri leave them out).
    const ag = await ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session), 'yönetici hediyeleri');
    assert.equal(ag.gifts.find((g) => g.id === GIFT).season?.name, 'Geçmiş Kampanya');
    const as = await ok(call('GET', '/api/admin/shop', null, admin.session), 'yönetici mağazası');
    assert.equal(JSON.stringify(as).includes('"season":{"key":"e'), true);
    await ok(buy(), 'taslakta alınır');
    const v0 = s.v;
    // A past once has no date ahead: it can't be made ready; archived, it keeps its items seasonal.
    await no(status(past.id, 'ready'), 409, /Önümüzdeki tarihi yok/);
    await ok(status(past.id, 'archived'), 'arşiv');
    await settle();
    s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [false, true], 'dönemi dışında raftan iner');
    assert.equal((await catalog()).shop.items.find((x) => x.sku === SKU).season, undefined, 'arşiv yer göstermez');
    assert.notEqual(s.v, v0, 'katalog sürümü değişir');
    const g = await no(send(), 409, /dönemi dışında/);
    assert.equal(g.code, 'off_season');
    await no(buy(), 409, /dönemi dışında/);
    // Bought before: still had and worn.
    const eco = await ok(call('GET', '/api/economy', null, user.session), 'ekonomi');
    assert.ok(JSON.stringify(eco).includes(SKU), 'alınan kalır');

    // Today's event opens them again, with the app's list of what runs now.
    const now = (await ok(save({ category: 'similar', name: 'Bugünün Etkinliği', model: 'once', rule: { start: today }, priority: 5 }), 'bugün')).event;
    await ok(items(now.id, [{ kind: 'gift', id: GIFT }, { kind: 'shop', id: SKU }]), 'bağla');
    await ok(status(now.id, 'ready'), 'hazır');
    await settle();
    s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [true, false], 'döneminde satılır');
    await ok(send(), 'gönderilir');
    await ok(buy(), 'alınır');
    const pub = await ok(call('GET', '/api/calendar', null, user.session), 'uygulama');
    const shown = pub.events.find((e) => e.id === now.id);
    assert.deepEqual([shown?.onSale, shown?.items.length], [true, 2]);

    // The whole calendar switched off: nothing is sold or placed under Sezonluk, the app sees no event; on again, back.
    await h.setLive({ calendar_on: 0 });
    await settle();
    s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [false, true], 'takvim kapalıyken satılmaz');
    assert.equal((await catalog()).shop.items.find((x) => x.sku === SKU).season, undefined, 'kapalıyken Sezonluk boş');
    await no(send(), 409, /dönemi dışında/);
    assert.deepEqual((await ok(call('GET', '/api/calendar', null, user.session), 'kapalı')).events, []);
    await h.setLive({ calendar_on: 1 });
    await settle();
    assert.equal((await shelf()).gift, true, 'yeniden açılınca satılır');

    // A pause closes it (the clock never reopens a paused one).
    await ok(status(now.id, 'paused'), 'duraklat');
    await settle();
    s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [false, true]);
    await no(send(), 409, /dönemi dışında/);
    await ok(status(now.id, 'ready'), 'devam');
    await settle();
    assert.equal((await shelf()).gift, true);
    // Unlinking every event's items puts the items back to normal sale.
    await ok(status(now.id, 'draft'), 'taslak');
    await ok(items(now.id, []), 'boşalt');
    await ok(items(past.id, []), 'boşalt geçmiş');
    await settle();
    s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [true, false]);
  });
});
