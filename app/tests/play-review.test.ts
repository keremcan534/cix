// "Similar Club'ı Google Play'de değerlendir" (lib/play-review-core): when our card may open. Only after a good visit that
// the person ended, on a calm screen, never on their first days; "Daha sonra" asks again a week later, "Değerlendir" never.
import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DAYS_NEEDED, MIN_VISIT_MS, NEW_REVIEW, SETTLE_MS, SNOOZE_MS, afterGoodVisit, askNow, calmPath, rateNow, dayOf, goodVisit, mayAsk, noteDay, reviewOf, withDay, type ReviewDoor, type ReviewState } from '@/lib/play-review-core';

const read = (f: string) => readFileSync(resolve(import.meta.dirname, '..', f), 'utf8');
const T = Date.UTC(2027, 0, 10, 12);
const visit = (p: object = {}) => ({ roomId: 'r1', startedAt: T - MIN_VISIT_MS, status: 'connected', everConnected: true, ...p }) as Parameters<typeof goodVisit>[0];

describe('Google Play değerlendirme penceresi', () => {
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

  test('üç ayrı gün dolmadan sorulmaz; Daha sonra diyene 7 gün sonra, Değerlendir diyene hiç', () => {
    assert.equal(DAYS_NEEDED, 3);
    assert.equal(SNOOZE_MS, 7 * 24 * 3600_000);
    assert.equal(mayAsk(NEW_REVIEW, T), false);
    assert.equal(mayAsk({ days: ['a', 'b'], askedAt: null, done: false }, T), false);
    const three = { days: ['a', 'b', 'c'], askedAt: null, done: false };
    assert.equal(mayAsk(three, T), true);
    assert.equal(mayAsk({ ...three, askedAt: T }, T + SNOOZE_MS - 1), false);
    assert.equal(mayAsk({ ...three, askedAt: T }, T + SNOOZE_MS), true);
    assert.equal(mayAsk({ ...three, askedAt: T, done: true }, T + SNOOZE_MS * 9), false);
    assert.equal(mayAsk({ ...three, askedAt: T + SNOOZE_MS * 99 }, T), true, 'telefonun saati ileriyken sorulmuş');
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

  test('telefonda kalan bozuk kayıt baştan başlar; eski sürümün sorduğu kişi sorulmuş ama değerlendirmemiş sayılır', () => {
    for (const bad of [null, undefined, 'x', 5, [], {}]) assert.deepEqual(reviewOf(bad), NEW_REVIEW);
    assert.deepEqual(reviewOf({ days: ['2027-01-01', 7, '2027-01-01', 'dün', '2027-01-02'], askedAt: 'x', done: 'x' }), { days: ['2027-01-01', '2027-01-02'], askedAt: null, done: false });
    assert.deepEqual(reviewOf({ days: 1, askedAt: T }), { days: [], askedAt: T, done: false });
    assert.equal(reviewOf({ days: [], askedAt: T, done: true }).done, true);
  });

  /** A phone in memory: what is kept, how many times the card opened and the store page, and what a case changes. */
  const phone = (kept: ReviewState, p: Partial<ReviewDoor> = {}) => {
    const x = { kept, shown: 0, stores: 0 };
    const door: ReviewDoor = {
      load: async () => x.kept,
      save: async (s) => void (x.kept = s),
      calm: () => true,
      show: () => void (x.shown += 1),
      store: async () => void (x.stores += 1),
      ...p,
    };
    return { x, door };
  };
  const READY: ReviewState = { days: ['2027-01-01', '2027-01-02', '2027-01-03'], askedAt: null, done: false };

  test('üçüncü günden sonra açılır; bir şeye basılmasa da (uygulama kapansa da) bir hafta yeniden açılmaz', async () => {
    const { x, door } = phone(NEW_REVIEW);
    for (const d of ['2027-01-01', '2027-01-01', '2027-01-02']) await noteDay(door, d);
    await askNow(door, T);
    assert.equal(x.shown, 0);
    await noteDay(door, '2027-01-05');
    await askNow(door, T);
    await askNow(door, T + 1);
    assert.equal(x.shown, 1);
    assert.equal(x.kept.askedAt, T);
    await askNow(door, T + SNOOZE_MS);
    assert.equal(x.shown, 2);
  });

  test('Değerlendir: mağaza sayfası açılır ve bir daha sorulmaz; sayfa açılamazsa bir hafta sonra yine sorulur', async () => {
    const { x, door } = phone({ ...READY, askedAt: T });
    await rateNow(door);
    assert.equal(x.stores, 1);
    assert.deepEqual(x.kept, { ...READY, askedAt: T, done: true });
    await askNow(door, T + SNOOZE_MS * 2);
    assert.equal(x.shown, 0);

    const bad = phone({ ...READY, askedAt: T }, { store: async () => { throw new Error('no Play'); } });
    await assert.rejects(rateNow(bad.door));
    assert.equal(bad.x.kept.done, false);
  });

  test('ekran uygun değilse ya da kayıt okunamaz, yazılamazsa açılmaz', async () => {
    let looks = 0;
    for (const p of [{ calm: () => false }, { calm: () => ++looks === 1 }, { load: async () => null }]) {
      const { x, door } = phone(READY, p);
      await askNow(door, T);
      assert.equal(x.shown, 0);
      assert.deepEqual(x.kept, READY);
    }
    const full = phone(READY, { save: async () => { throw new Error('disk full'); } });
    await assert.rejects(askNow(full.door, T));
    assert.equal(full.x.shown, 0, 'yazılamazsa her çıkışta yeniden sorardı');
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

  test("yalnız Google Play'den kurulan Android sürümünde; aramanın altında kalır", () => {
    assert.match(read('src/components/play-review.tsx'), /ASKS_REVIEW = Platform\.OS === 'android' && !IS_DEMO && APP_BUILD === 0/);
    const layout = read('src/app/_layout.tsx');
    assert.match(layout, /\{loggedIn && ASKS_REVIEW && <PlayReview \/>\}/);
    assert.ok(layout.indexOf('<PlayReview />') < layout.indexOf('<IncomingCall />'));
    assert.doesNotMatch(read('src/components/play-review.tsx'), /<Modal/);
  });

  test('Google kuralı: pencerede ödül, yıldız sorusu ya da beğendin mi sorusu yok; iki seçenek var', () => {
    const card = read('src/components/play-review.tsx').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
    assert.match(card, /title="Değerlendir"/);
    assert.match(card, /title="Daha sonra"/);
    assert.doesNotMatch(card, /jeton|coin|ödül|hediye|5 yıldız|beğendin|seviyor mus/i);
  });
});
