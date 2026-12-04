/// <reference types="node" />
// Yayıncı Merkezi (app-screens#4, lib/host-center): "Yayıncı başvurusu yap" fills in the demo's made-up diamonds, week
// and locks only in the demo, never in a live build; and a streamer the server already counts opens on her dashboard.
// The live sync's sign-in retries back off (lib/live/requests signInRetryMs).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dashboardAgency, dashboardWeek, hostDashboard, levelPoints, seedsDemoHost, withdrawalCount } from '@/lib/host-center';
import { mayHaveLanded, signInRetryMs } from '@/lib/live/requests';

test('canlı sürüm uydurma elmas, hafta ve kilit yazmaz; demo yazar', () => {
  assert.equal(seedsDemoHost(true), false);
  assert.equal(seedsDemoHost(false), true);
});

test('sunucunun yayıncı saydığı hesap panele açılır; anahtar yalnız demoda tek başına karar verir', () => {
  assert.equal(hostDashboard(true, false, true), true, 'sunucu yayıncı diyor');
  assert.equal(hostDashboard(true, false, false), false);
  assert.equal(hostDashboard(true, false, null), false, 'cevap gelmeden tanıtım');
  assert.equal(hostDashboard(true, true, false), true, 'başvuran (yerel anahtar)');
  assert.equal(hostDashboard(false, false, true), false, 'demoda sunucu yok');
  assert.equal(hostDashboard(false, true, undefined), true);
});

test('giriş tekrarı giderek seyrekleşir, en çok dakikada bir', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 20].map(signInRetryMs), [3_000, 6_000, 12_000, 24_000, 48_000, 60_000, 60_000, 60_000]);
  assert.equal(signInRetryMs(0), 3_000);
});

test('cevabı kaybolan istek: 0 ve 502–504; kesin cevaplar değil', () => {
  assert.deepEqual([0, 502, 503, 504].map(mayHaveLanded), [true, true, true, true]);
  assert.deepEqual([200, 400, 401, 409, 500, 501, 505].map(mayHaveLanded), [false, false, false, false, false, false, false]);
});

test('panel canlıda ajansı sunucudan alır; cevap gelmeden hiçbir şey göstermez', () => {
  const server = { id: 'a1', name: 'Yıldız Ajans', role: 'member' as const };
  assert.deepEqual(dashboardAgency(true, server, { name: 'Örnek Ajans', logo: '⭐' }), { name: 'Yıldız Ajans', logo: '🏢' });
  assert.equal(dashboardAgency(true, undefined, { name: 'Örnek Ajans' }), undefined, 'okunuyor');
  assert.equal(dashboardAgency(true, null, { name: 'Örnek Ajans' }), null, 'ajanssız; telefondaki örnek ajans okunmaz');
  assert.deepEqual(dashboardAgency(false, server, { name: 'Örnek Ajans', logo: '⭐' }), { name: 'Örnek Ajans', logo: '⭐' }, 'demo kendi ajansı');
  assert.deepEqual(dashboardAgency(false, undefined, { name: 'Örnek Ajans' }), { name: 'Örnek Ajans', logo: '🏢' });
  assert.equal(dashboardAgency(false, server, undefined), null);
});

test('bu hafta canlıda sunucunun günleri; okunmadan telefondaki sayım değil', () => {
  const server = { days: [1, 2, 3, 0, 0, 0, 0], today: 2 };
  assert.equal(dashboardWeek(true, server, [9, 9, 9]), server);
  assert.equal(dashboardWeek(true, null, [9, 9, 9]), null);
  // Wednesday 2 Dec 2026, Türkiye noon: the demo's tally laid on the week.
  const demo = dashboardWeek(false, server, [5, 6, 7], Date.UTC(2026, 11, 2, 9));
  assert.deepEqual(demo, { days: [5, 6, 7, 0, 0, 0, 0], today: 2 });
});

test('para çekme talebi sayısı canlıda sunucunun listesinden', () => {
  assert.equal(withdrawalCount(true, { loaded: true, list: [{}, {}] }, 0), 2);
  assert.equal(withdrawalCount(true, { loaded: false, list: [] }, 5), null, 'okunmadan bilinmiyor');
  assert.equal(withdrawalCount(false, { loaded: true, list: [{}] }, 3), 3, 'demo telefondakini sayar');
});

test('yayıncı seviyesi canlıda sunucunun saydığı elmastan', () => {
  assert.equal(levelPoints(true, 25_000, 0), 25_000);
  assert.equal(levelPoints(false, 25_000, 700), 700);
  assert.equal(levelPoints(true, Number.NaN, 700), 0);
  assert.equal(levelPoints(true, -3, 700), 0);
});
