// Google Play'in puan penceresi (lib/play-review-core): when it may open. Only after a good visit that the person ended,
// on a calm screen, once on this phone, and never on their first days.
import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DAYS_NEEDED, MIN_VISIT_MS, NEW_REVIEW, SETTLE_MS, afterGoodVisit, askOnce, calmPath, dayOf, goodVisit, mayAsk, noteDay, reviewOf, withDay, type ReviewDoor, type ReviewState } from '@/lib/play-review-core';

const read = (f: string) => readFileSync(resolve(import.meta.dirname, '..', f), 'utf8');
const T = Date.UTC(2027, 0, 10, 12);
const visit = (p: object = {}) => ({ roomId: 'r1', startedAt: T - MIN_VISIT_MS, status: 'connected', everConnected: true, ...p }) as Parameters<typeof goodVisit>[0];

describe('Google Play puan penceresi', () => {
  test('uygulamanın açıldığı günler bir kez sayılır, gerekenden fazlası tutulmaz', () => {
    let s = NEW_REVIEW;
    s = withDay(s, '2027-01-01');
    assert.equal(withDay(s, '2027-01-01'), s);
    for (const d of ['2027-01-04', '2027-01-09', '2027-01-10']) s = withDay(s, d);
    assert.deepEqual(s.days, ['2027-01-01', '2027-01-04', '2027-01-09']);
  });

  test('gün telefonun kendi günüdür', () => {
    assert.equal(dayOf(new Date(2027, 0, 5, 0, 1)), '2027-01-05');
    assert.equal(dayOf(new Date(2027, 0, 5, 23, 59)), '2027-01-05');
  });

  test('üç ayrı gün dolmadan sorulmaz; bir kez sorulunca bir daha sorulmaz', () => {
    assert.equal(DAYS_NEEDED, 3);
    assert.equal(mayAsk(NEW_REVIEW), false);
    assert.equal(mayAsk({ days: ['a', 'b'], askedAt: null }), false);
    assert.equal(mayAsk({ days: ['a', 'b', 'c'], askedAt: null }), true);
    assert.equal(mayAsk({ days: ['a', 'b', 'c'], askedAt: T }), false);
  });

  test('kendi isteğiyle bitirdiği, en az 5 dakikalık oda ziyareti', () => {
    assert.equal(MIN_VISIT_MS, 5 * 60_000);
    assert.equal(goodVisit(visit(), null, T), true);
    assert.equal(goodVisit(visit({ startedAt: T - MIN_VISIT_MS + 1 }), null, T), false, 'kısa ziyaret');
    assert.equal(goodVisit(visit({ everConnected: false }), null, T), false, 'odaya hiç bağlanamadı');
    assert.equal(goodVisit(visit({ status: 'reconnecting' }), null, T), false, 'bağlantısı kopukken çıktı');
    assert.equal(goodVisit(visit({ status: 'ended' }), null, T), false, 'odadan çıkarıldı ya da oda kapandı');
    assert.equal(goodVisit(visit(), visit({ roomId: 'r2' }), T), false, 'başka odaya geçti');
    assert.equal(goodVisit(null, null, T), false);
  });

  test('yalnız ana sekmelerde: sohbetin, aramanın, cüzdanın üstüne açılmaz', () => {
    for (const p of ['/', '/kesfet', '/anlar', '/mesajlar', '/profil']) assert.equal(calmPath(p), true, p);
    for (const p of ['/oda/1', '/sohbet/1', '/arama/1', '/tanis', '/cuzdan', '/oyun', '/kimlik-dogrulama', '/destek', '']) assert.equal(calmPath(p), false, p);
  });

  test('telefonda kalan bozuk kayıt baştan başlar, sorulmuşsa sorulmuş kalır', () => {
    for (const bad of [null, undefined, 'x', 5, [], {}]) assert.deepEqual(reviewOf(bad), NEW_REVIEW);
    assert.deepEqual(reviewOf({ days: ['2027-01-01', 7, '2027-01-01', 'dün', '2027-01-02'], askedAt: 'x' }), { days: ['2027-01-01', '2027-01-02'], askedAt: null });
    assert.deepEqual(reviewOf({ days: 1, askedAt: T }), { days: [], askedAt: T });
  });

  /** A phone in memory: what is kept, how many times Google was asked, and what may be changed for a case. */
  const phone = (kept: ReviewState, p: Partial<ReviewDoor> = {}) => {
    const x = { kept, opened: 0 };
    const door: ReviewDoor = {
      load: async () => x.kept,
      save: async (s) => void (x.kept = s),
      calm: () => true,
      available: async () => true,
      open: async () => void (x.opened += 1),
      ...p,
    };
    return { x, door };
  };
  const READY: ReviewState = { days: ['2027-01-01', '2027-01-02', '2027-01-03'], askedAt: null };

  test('üçüncü günden sonra bir kez açılır, sonraki ziyaretlerde açılmaz', async () => {
    const { x, door } = phone(NEW_REVIEW);
    for (const d of ['2027-01-01', '2027-01-01', '2027-01-02']) await noteDay(door, d);
    await askOnce(door, T);
    assert.equal(x.opened, 0);
    await noteDay(door, '2027-01-05');
    await askOnce(door, T);
    await askOnce(door, T + 1);
    assert.equal(x.opened, 1);
    assert.equal(x.kept.askedAt, T);
  });

  test('Google açamazsa (internet yok) hak yanmaz, sonraki ziyarette yeniden denenir', async () => {
    let online = false;
    const { x, door } = phone(READY, { open: async () => { if (!online) throw new Error('offline'); x.opened += 1; } });
    await askOnce(door, T);
    assert.deepEqual(x.kept, READY);
    online = true;
    await askOnce(door, T);
    assert.equal(x.opened, 1);
  });

  test('ekran uygun değilse, Google Play yoksa ya da kayıt okunamazsa sorulmaz ve hak yanmaz', async () => {
    let looks = 0;
    for (const p of [{ calm: () => false }, { calm: () => ++looks === 1 }, { available: async () => false }, { load: async () => null }]) {
      const { x, door } = phone(READY, p);
      await askOnce(door, T);
      assert.equal(x.opened, 0);
      assert.deepEqual(x.kept, READY);
    }
  });

  test('odadan çıkınca kısa bir an sonra sorulur; o arada yeni odaya girene sorulmaz', () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
    try {
      let now: ReturnType<typeof visit> | null = visit();
      let tell = () => {};
      let asked = 0;
      const stop = afterGoodVisit(() => now, (l) => ((tell = l), () => (tell = () => {})), () => (asked += 1));
      const set = (s: typeof now) => { now = s; tell(); };
      set(visit({ miniHidden: true }));
      mock.timers.tick(SETTLE_MS);
      assert.equal(asked, 0, 'odadayken');
      set(null);
      mock.timers.tick(SETTLE_MS - 1);
      assert.equal(asked, 0);
      mock.timers.tick(1);
      assert.equal(asked, 1);
      set(visit());
      set(null);
      set(visit({ roomId: 'r2' }));
      mock.timers.tick(SETTLE_MS * 2);
      assert.equal(asked, 1, 'yeni odaya girdi');
      set(null);
      stop();
      mock.timers.tick(SETTLE_MS * 2);
      assert.equal(asked, 1, 'hesaptan çıktı');
    } finally {
      mock.timers.reset();
    }
  });

  test('Google kuralı: önceden soru, düğme ya da kendi yazımız yok; yalnız Android mağaza sürümü', () => {
    const host = read('src/components/play-review.tsx');
    assert.doesNotMatch(host, /showAlert|<Text|<Pressable|<Modal/);
    assert.match(host, /return null;/);
    assert.match(host, /Platform\.OS === 'android' && !IS_DEMO/);
    assert.match(read('src/app/_layout.tsx'), /\{loggedIn && ASKS_REVIEW && <PlayReview \/>\}/);
    for (const f of ['src/components/play-review.tsx', 'src/lib/play-review-core.ts']) assert.doesNotMatch(read(f), /^import .*expo-store-review/m, f);
  });
});
