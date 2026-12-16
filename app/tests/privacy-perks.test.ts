// Gizlilik as a VIP / Rütbe right (lib/privacy-perks; server/api/privacy.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { boosts, putBoost } from '@/lib/live/levels';
import { demoPrivacyPerks, lockLine, perkLevelsFromServer, perksFromServer, privacyShown } from '@/lib/privacy-perks';

describe('Gizlilik: VIP ve Rütbe ayrıcalığı', () => {
  test('normal kullanıcı hiçbirini görmez', () => {
    const none = demoPrivacyPerks(0, 0);
    for (const k of ['showCurrentRoom', 'globalHideName', 'showOnline', 'showLastSeen', 'profileMarks', 'profilePublic'] as const) assert.equal(privacyShown(none, k), false, k);
  });

  test('VIP seviyesine ve rütbeye göre açılır', () => {
    const vip2 = demoPrivacyPerks(2, 0);
    assert.equal(privacyShown(vip2, 'showCurrentRoom'), true);
    assert.equal(privacyShown(vip2, 'globalHideName'), false);
    const vip6 = demoPrivacyPerks(6, 0);
    assert.equal(privacyShown(vip6, 'profilePublic'), true);
    const kont = demoPrivacyPerks(0, 3);
    assert.deepEqual([privacyShown(kont, 'showOnline'), privacyShown(kont, 'showLastSeen'), privacyShown(kont, 'profilePublic')], [true, true, false]);
  });

  test('Sessiz ziyaret düğmesi VIP 7 ya da Kont ile görünür; eski sunucuda görünmez', () => {
    assert.equal(privacyShown(demoPrivacyPerks(6, 0), 'silentVisit'), false);
    assert.equal(privacyShown(demoPrivacyPerks(7, 0), 'silentVisit'), true);
    assert.equal(privacyShown(demoPrivacyPerks(0, 3), 'silentVisit'), true);
    assert.equal(privacyShown(perksFromServer(['silent_visit']), 'silentVisit'), true);
    assert.equal(privacyShown(undefined, 'silentVisit'), false, 'eski sunucu bu ayarı tanımaz');
  });

  test('VIP ikonu ve çerçevesi VIP 1 ile açılır, Rütbe vermez (onun kendi düğmeleri var)', () => {
    assert.equal(privacyShown(demoPrivacyPerks(1, 0), 'vipIcon'), true);
    assert.equal(privacyShown(demoPrivacyPerks(1, 0), 'vipFrame'), true);
    assert.equal(privacyShown(demoPrivacyPerks(0, 5), 'vipIcon'), false, 'Dük ama VIP değil');
    assert.equal(privacyShown(undefined, 'vipFrame'), false, 'eski sunucu tanımaz');
  });

  test("Ana Sayfa'da öne çıkma Yankı 1 ile açılır; kilit satırı Yankı'yı yazar", () => {
    assert.equal(privacyShown(demoPrivacyPerks(0, 0, 0), 'discoverBoost'), false);
    assert.equal(privacyShown(demoPrivacyPerks(0, 0, 1), 'discoverBoost'), true);
    assert.equal(privacyShown(demoPrivacyPerks(9, 5, 0), 'discoverBoost'), false, 'VIP ya da Rütbe vermez');
    assert.equal(privacyShown(perksFromServer(['discover_boost']), 'discoverBoost'), true);
    assert.equal(privacyShown(undefined, 'discoverBoost'), false, 'eski sunucu tanımaz');
    const levels = perkLevelsFromServer({ discover_boost: { vip: null, noble: null, charm: 3 } });
    assert.deepEqual(levels.discover_boost, { vip: null, noble: null, charm: 3 });
    assert.equal(lockLine(levels.discover_boost, () => ''), 'Yankı 3 ile açılır');
    assert.deepEqual(perkLevelsFromServer(null).discover_boost, { vip: null, noble: null, charm: 1 });
  });

  test("Keşfet: sunucu noBoost dediyse Yankı o kişiyi üste taşımaz; sonra açarsa yine taşır", () => {
    assert.equal(boosts('u1'), true, 'sunucu söylemedikçe taşır (eski sunucu)');
    putBoost('u1', true);
    assert.equal(boosts('u1'), false);
    putBoost('u1', undefined);
    assert.equal(boosts('u1'), true);
  });

  test('kilit satırı sunucunun seviyesini yazar; bozuk cevapta varsayılan kalır', () => {
    const levels = perkLevelsFromServer({ silent_visit: { vip: 5, noble: 2 }, badge: { vip: 2, noble: null }, frame: 'bozuk' });
    assert.deepEqual(levels.silent_visit, { vip: 5, noble: 2 });
    assert.deepEqual(levels.frame, { vip: 1, noble: null });
    const name = (t: number) => ['', 'Şövalye', 'Vikont', 'Kont'][t];
    assert.equal(lockLine(levels.silent_visit, name), 'VIP 5 ya da Vikont ile açılır');
    assert.equal(lockLine(levels.badge, name), 'VIP 2 ile açılır');
    assert.equal(lockLine({ vip: null, noble: null }, name), 'Şu an kapalı');
    assert.deepEqual(perkLevelsFromServer(null).silent_visit, { vip: 7, noble: 3 });
  });

  test('sunucu söylemezse (eski sunucu) hepsi görünür; henüz okunmadıysa hiçbiri', () => {
    assert.equal(privacyShown(undefined, 'profilePublic'), true);
    assert.equal(privacyShown(null, 'profilePublic'), false);
    assert.equal(perksFromServer(undefined), undefined);
    assert.deepEqual([...perksFromServer(['privacy_room', 3, null])!], ['privacy_room']);
  });
});
