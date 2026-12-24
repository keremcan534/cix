// Takvim ve Özel Günler (calendar.mjs) against a real Postgres: the seeded burç seasons and special days, the admin's
// checks (a burç's dates, nothing ready without content and a verified date, no gifts on an anma günü), and the sale
// gate: a seasonal gift or shop item leaves the shelves and is refused out of its season, comes back in it, and a
// pause closes it; a draft's items wait too; the catalog's version moves with the season. Setler (24 Dec 2026): each
// year has its own set, only the running year's is sold, an item taken out of its season is closed, one made for a
// season is never on sale outside it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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
    // Taken out of their seasons they were closed: on sale again for the tests below.
    await ok(call('POST', '/api/admin/gifts/update', { id: 'g5', enabled: true }, admin.session), 'yeniden aç');
    await ok(call('POST', '/api/admin/shop/update', { id: SKU, enabled: true }, admin.session), 'yeniden aç');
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

  test('sezonluk ürün yalnız döneminde satılır; taslağın ürünü de bekler; duraklatma kapatır; alınan kalır', async () => {
    let s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [true, false], 'bağsız ürün normal satılır');
    await ok(buy(), 'sezondan önce alınır');
    // A past one-day event holds the items: once it's ready, they're out of season.
    const past = (await ok(save({ category: 'kampanya', name: 'Geçmiş Kampanya', model: 'once', rule: { start: '2026-01-05' } }), 'geçmiş')).event;
    await ok(items(past.id, [{ kind: 'gift', id: GIFT }, { kind: 'shop', id: SKU }]), 'bağla');
    await settle();
    s = await shelf();
    // Until 24 Dec 2026 a draft's items were sold all year; now they wait for their season like the rest.
    assert.deepEqual([s.gift, s.shopOff], [false, true], 'taslağın ürünü satılmaz');
    await no(send(), 409, /dönemi dışında/);
    await no(buy(), 409, /dönemi dışında/);
    const placed = await catalog();
    assert.deepEqual(placed.shop.items.find((x) => x.sku === SKU).season, { key: `e${past.id}`, name: 'Geçmiş Kampanya' });
    // The panel's lists say it too (its Sezonluk page groups by it; Hediyeler and Mağaza ürünleri leave them out).
    const ag = await ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session), 'yönetici hediyeleri');
    assert.equal(ag.gifts.find((g) => g.id === GIFT).season?.name, 'Geçmiş Kampanya');
    const as = await ok(call('GET', '/api/admin/shop', null, admin.session), 'yönetici mağazası');
    assert.equal(JSON.stringify(as).includes('"season":{"key":"e'), true);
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
    // In no season any more, an item goes back to its own page closed (Kapalı): never on sale by surprise.
    await ok(status(now.id, 'draft'), 'taslak');
    await ok(items(now.id, []), 'boşalt');
    await ok(items(past.id, []), 'boşalt geçmiş');
    await settle();
    s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [false, true], 'sezondan çıkan kapanır');
    const row = (await ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session), 'hediyeler')).gifts.find((g) => g.id === GIFT);
    assert.deepEqual([row.enabled, row.season], [false, undefined], 'Hediyeler sayfasına Kapalı döner');
    await ok(call('POST', '/api/admin/gifts/update', { id: GIFT, enabled: true }, admin.session), 'yeniden aç');
    await ok(call('POST', '/api/admin/shop/update', { id: SKU, enabled: true }, admin.session), 'yeniden aç');
    await settle();
    s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [true, false], 'açılınca normal satılır');
  });

  const add = (id, year, list) => call('POST', '/api/admin/calendar/items/add', { id, year, items: list }, admin.session);
  const remove = (id, year, list, all) => call('POST', '/api/admin/calendar/items/remove', { id, year, items: list, ...(all ? { all } : {}) }, admin.session);
  const setAt = (ev, year) => ev.sets.find((x) => x.year === year)?.items.map((x) => x.id) ?? null;
  const G = { kind: 'gift', id: GIFT };
  const B = { kind: 'shop', id: SKU };
  const actions = async (a) => (await h.sql.query('SELECT detail FROM audit_events WHERE action = $1 ORDER BY id DESC', [a])).rows.map((r) => r.detail);
  let season, thisYear;

  test('her yılın kendi seti: yalnız bu yılınki satılır, gelecek yılınki bekler, geçen yılınki durur', async () => {
    thisYear = trYear(Date.now());
    const [, m, d] = today.split('-').map(Number);
    // A yearly day that is today: its occurrence is this year's.
    season = (await ok(save({ category: 'similar', name: 'Yıllık Gün', model: 'fixed', rule: m === 2 && d === 29 ? { month: 2, day: 28 } : { month: m, day: d }, after: 1, priority: 9 }), 'yıllık')).event;
    assert.equal(season.year, thisYear);
    assert.deepEqual(season.sets.map((x) => x.year), [thisYear, thisYear + 1], 'bu yılın ve gelecek yılın seti');
    assert.ok(season.problems.includes('İçerik bağlanmadı'));
    let ev = (await ok(add(season.id, thisYear + 1, [G]), 'gelecek yıla ekle')).event;
    assert.deepEqual([setAt(ev, thisYear), setAt(ev, thisYear + 1)], [[], [GIFT]]);
    assert.ok(ev.problems.includes(`${thisYear} seti boş`));
    await no(status(season.id, 'ready'), 409, /seti boş/);
    ev = (await ok(add(season.id, thisYear, [B]), 'bu yıla ekle')).event;
    await no(add(season.id, thisYear, [B]), 409, /zaten var/);
    await no(add(season.id, thisYear - 1, [G]), 409, /geçmişte kaldı/);
    await no(add(season.id, thisYear + 2, [G]), 400, /En çok/);
    await ok(status(season.id, 'ready'), 'hazır');
    await settle();
    let s = await shelf();
    assert.deepEqual([s.gift, s.shopOff], [false, false], 'yalnız bu yılın ürünü satılır');
    await no(send(), 409, /dönemi dışında/);
    // Last year's set, as the years leave it behind: found, never sold, copied into this year's in one step.
    await h.sql.query("INSERT INTO calendar_items (event_id, year, item_kind, item_id, sort) VALUES ($1, $2, 'gift', 'g5', 0)", [season.id, thisYear - 1]);
    await h.sql.query("UPDATE calendar_events SET rev = nextval('calendar_rev_seq') WHERE id = $1", [season.id]);
    await settle();
    ev = (await list()).events.find((e) => e.id === season.id);
    assert.deepEqual(setAt(ev, thisYear - 1), ['g5'], 'geçen yılın seti durur');
    assert.equal((await catalog()).gifts.some((g) => g.id === 'g5'), false, 'geçen yılınki kendiliğinden satılmaz');
    const g5 = (await ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session), 'hediyeler')).gifts.find((g) => g.id === 'g5');
    assert.deepEqual(g5.season, { key: `e${season.id}`, name: 'Yıllık Gün', id: season.id, year: thisYear - 1 });
    await ok(add(season.id, thisYear, [{ kind: 'gift', id: 'g5' }]), 'geçen yıldan al');
    await settle();
    assert.equal((await catalog()).gifts.some((g) => g.id === 'g5'), true, 'bu yılın setine alınınca satılır');
    assert.deepEqual((await actions('calendar.items.add'))[0].items, [{ kind: 'gift', id: 'g5' }], 'kayda geçer');
  });

  test('sıra, taşıma ve çıkarma: başka yılda duran ürün kapanmaz, hiçbir sette kalmayan kapanır', async () => {
    const order = (l) => call('POST', '/api/admin/calendar/items/order', { id: season.id, year: thisYear, items: l }, admin.session);
    const F = { kind: 'gift', id: 'g5' };
    let ev = (await ok(order([F, B]), 'sırala')).event;
    assert.deepEqual(setAt(ev, thisYear), ['g5', SKU]);
    await no(order([F]), 409, /bu arada değişti/);
    // The app gets the season's gifts in the set's order too.
    await ok(add(season.id, thisYear, [G]), 'ekle');
    await settle();
    const inApp = async () => (await catalog()).gifts.filter((g) => g.season?.key === `e${season.id}`).map((g) => g.id);
    assert.deepEqual(await inApp(), ['g5', GIFT]);
    await ok(order([G, B, F]), 'sırala');
    await settle();
    assert.deepEqual(await inApp(), [GIFT, 'g5'], 'uygulamada da bu sırayla');
    // To another season: there it waits for that season; its state stays.
    const other = (await ok(save({ category: 'similar', name: 'Öbür Sezon', model: 'fixed', rule: { month: 6, day: 15 } }), 'öbür')).event;
    const moved = await ok(call('POST', '/api/admin/calendar/items/move', { id: season.id, year: thisYear, items: [B], to: { id: other.id, year: other.year } }, admin.session), 'taşı');
    assert.deepEqual([setAt(moved.event, thisYear), setAt(moved.target, other.year)], [[GIFT, 'g5'], [SKU]]);
    await settle();
    assert.equal((await shelf()).shopOff, true, 'öbür sezonu bekler');
    const item = async (id) => (await ok(call('GET', '/api/admin/shop', null, admin.session), 'mağaza')).items.find((x) => x.id === id);
    assert.deepEqual([(await item(SKU)).enabled, (await item(SKU)).season.name], [true, 'Öbür Sezon']);
    // Out of this year's set only: still in last year's (g5) or next year's (GIFT), so not an everyday item yet.
    const r = await ok(remove(season.id, thisYear, [F]), 'yalnız bu yıldan çıkar');
    assert.equal(r.closed, 0);
    assert.deepEqual(setAt(r.event, thisYear - 1), ['g5']);
    // Out of every year's: back to Hediyeler, closed.
    const all = await ok(remove(season.id, thisYear - 1, [F], true), 'tamamen çıkar');
    assert.equal(all.closed, 1);
    await no(remove(season.id, thisYear, [F]), 404, /sette yok/);
    const g5 = (await ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session), 'hediyeler')).gifts.find((g) => g.id === 'g5');
    assert.deepEqual([g5.enabled, g5.season], [false, undefined]);
    assert.deepEqual((await actions('calendar.items.remove'))[0].closed, [{ kind: 'gift', id: 'g5' }]);
    // Whoever isn't staff can do none of it.
    for (const p of ['add', 'remove', 'move', 'order']) assert.equal((await call('POST', `/api/admin/calendar/items/${p}`, { id: season.id, items: [G] }, user.session))[0], 403);
  });

  test('takvim kapalı ya da sezon arşivde olsa da ürün panelde sezonunda kalır', async () => {
    await h.setLive({ calendar_on: 0 });
    await settle();
    const seasonOf = async () => (await ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session), 'hediyeler')).gifts.find((g) => g.id === GIFT).season?.name;
    assert.equal(await seasonOf(), 'Yıllık Gün', 'takvim kapalı');
    await h.setLive({ calendar_on: 1 });
    await ok(status(season.id, 'archived'), 'arşiv');
    await settle();
    assert.equal(await seasonOf(), 'Yıllık Gün', 'arşiv');
    await ok(status(season.id, 'ready'), 'geri');
  });

  test('Yakında ürün sezonundan önce de gri görünür, satılmaz', async () => {
    await ok(call('POST', '/api/admin/shop/update', { id: SKU, soon: true }, admin.session), 'yakında');
    await settle();
    const x = (await catalog()).shop.items.find((i) => i.sku === SKU);
    assert.deepEqual([x.off, x.soon, x.season.name], [undefined, true, 'Öbür Sezon']);
    assert.notEqual((await buy())[0], 200);
    await ok(call('POST', '/api/admin/shop/update', { id: SKU, soon: false }, admin.session), 'geri');
  });

  test('sezon için oluşturulan ürün kapalı doğar, açılınca yalnız sezonunda satılır; silinince setten de çıkar', async () => {
    const other = (await list()).events.find((e) => e.name === 'Öbür Sezon');
    const make = (b) => call('POST', '/api/admin/shop', { kind: 'bubble', name: 'Set Balonu', price: 500, days: 30, look: { colors: ['#FF0000', '#FF0000'], text: '#FFFFFF' }, ...b }, admin.session);
    const made = (await ok(make({ season: { id: other.id } }), 'balon')).item;
    assert.deepEqual([made.enabled, made.season?.id, made.season?.year], [false, other.id, other.year]);
    await no(make({ name: 'Boşta Kalan', season: { id: '999999' } }), 404, /Etkinlik bulunamadı/);
    assert.equal((await h.sql.query("SELECT 1 FROM shop_items WHERE name = 'Boşta Kalan'")).rowCount, 0, 'sezon yoksa ürün de oluşmaz');
    await ok(call('POST', '/api/admin/shop/update', { id: made.id, enabled: true }, admin.session), 'aç');
    await settle();
    assert.equal((await catalog()).shop.items.find((x) => x.sku === made.id).off, true);
    await no(call('POST', '/api/shop/buy', { sku: made.id, price: 500, days: 30, ref: rnd(6) }, user.session), 409, /dönemi dışında/);
    // Mağaza ürünleri lists and orders its kind without the seasonal ones.
    const kind = (await ok(call('GET', '/api/admin/shop', null, admin.session), 'mağaza')).items.filter((x) => x.kind === 'bubble');
    const own = kind.filter((x) => !x.season).map((x) => x.id);
    assert.ok(own.length < kind.length);
    await ok(call('POST', '/api/admin/shop/order', { kind: 'bubble', ids: [...own].reverse() }, admin.session), 'sezonluksuz sıra');
    await ok(call('POST', '/api/admin/shop/delete', { id: made.id }, admin.session), 'sil');
    const ev = (await list()).events.find((e) => e.id === other.id);
    assert.equal(setAt(ev, other.year).includes(made.id), false, 'setten de çıkar');
  });

  test('emoji paketi ve ücretli oda arka planı da sezona girer', async () => {
    const other = (await list()).events.find((e) => e.name === 'Öbür Sezon');
    const c = (await list()).choices;
    const pack = c.shop.find((x) => x.kind === 'sticker' && x.enabled && !x.soon && x.price > 0);
    const bg = c.roombg[0];
    await ok(call('POST', '/api/admin/room-bgs/update', { id: bg.id, sale: true }, admin.session), 'arka plan satışta');
    await ok(add(other.id, other.year, [{ kind: 'shop', id: pack.id }, { kind: 'roombg', id: bg.id }]), 'bağla');
    await no(add(other.id, other.year, [{ kind: 'roombg', id: 'yok' }]), 400, /arka planı bulunamadı/);
    await settle();
    const cat = await ok(call('GET', '/api/catalog?gifts=2&emoji=1&roombg=1', null, user.session), 'katalog');
    assert.equal(cat.emoji.packs.find((p) => `pack-${p.id}` === pack.id).off, true);
    assert.equal(cat.roomBgs.items.find((x) => x.id === bg.id).onSale, false);
    await no(call('POST', '/api/shop/buy', { sku: pack.id, price: pack.price, ref: rnd(6) }, user.session), 409, /dönemi dışında/);
    const room = (await ok(call('POST', '/api/rooms', { title: 'Sezon Odası' }, user.session), 'oda')).room.id;
    await no(call('POST', '/api/rooms/decor/buy', { room, ref: rnd(8), sku: bg.id, price: bg.price, days: bg.days, bgs: 2 }, user.session), 409, /dönemi dışında/);
    const out = await ok(remove(other.id, other.year, [{ kind: 'shop', id: pack.id }, { kind: 'roombg', id: bg.id }]), 'çıkar');
    assert.equal(out.closed, 2, 'ikisi de kapanır');
  });

  test('tek seferlik etkinlik başka yıla ertelenince seti de gelir', async () => {
    const once = (await ok(save({ category: 'kampanya', name: 'Ertelenen', model: 'once', rule: { start: `${thisYear + 1}-02-01` } }), 'kur')).event;
    assert.deepEqual(once.sets.map((x) => x.year), [thisYear + 1]);
    await ok(add(once.id, thisYear + 1, [{ kind: 'gift', id: 'g4' }]), 'bağla');
    const later = (await ok(save({ id: once.id, model: 'once', rule: { start: `${thisYear + 2}-02-01` } }), 'ertele')).event;
    assert.deepEqual([later.year, setAt(later, thisYear + 2), setAt(later, thisYear + 1)], [thisYear + 2, ['g4'], null]);
  });

  test('göç: eski bağlar kendi yılının setine girer; geri alınıp yeniden uygulanır', async () => {
    const dir = path.join(import.meta.dirname, '..', 'migrations');
    const up = fs.readFileSync(path.join(dir, '328_season_sets.sql'), 'utf8');
    const down = fs.readFileSync(path.join(dir, 'down', '328_season_sets.down.sql'), 'utf8');
    // One item in every seeded event, in the set the server shows for it now.
    await h.sql.query('DELETE FROM calendar_items');
    const evs = (await list()).events.filter((e) => e.key);
    for (const e of evs) await h.sql.query("INSERT INTO calendar_items (event_id, year, item_kind, item_id, sort) VALUES ($1, $2, 'shop', $3, 0)", [e.id, e.year, SKU]);
    await h.sql.query(down);
    assert.equal((await h.sql.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'calendar_items' AND column_name = 'year'")).rowCount, 0);
    await h.sql.query(up);
    const rows = (await h.sql.query('SELECT event_id, year FROM calendar_items')).rows;
    assert.equal(rows.length, evs.length);
    // Drafts: exactly the server's year. (A published one's last set is kept 60 days after its end.)
    assert.deepEqual(rows.map((r) => [String(r.event_id), r.year]).sort(), evs.map((e) => [String(e.id), e.year]).sort());
  });
});
