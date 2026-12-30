/// <reference types="node" />
// Jeton Yükle's "Kredi kartı" tab (lib/card-choice, lib/live/billing-choice) and the coin top-up's cash sound
// (lib/coin-notice, lib/coin-sound): when the card shows, and when a top-up rings.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';

import { cardStoreOf } from '@/lib/card-choice';
import { COIN_SOUND_CATEGORIES, COIN_SOUND_GAP_MS, coinSoundDue, isCoinNotice } from '@/lib/coin-notice';

const APP = resolve(import.meta.dirname, '..');

describe('Kredi kartı seçeneği', () => {
  const play = { inApp: true, image: 'https://play.example/choice.png' };
  const shop = { packs: [{ code: '1000', coins: 1000, bonusCoins: 50, priceKurus: 25_300, currency: 'TRY' }], custom: null, legal: { version: 'v', termsUrl: 'https://x.example/a', saleUrl: 'https://x.example/b' } };
  test('yalnız sunucu açtıysa, Android’de ve Google Play izin verdiyse görünür', () => {
    assert.deepEqual(cardStoreOf(shop, true, play), { on: true, shop, playImage: play.image });
    const off = { on: false, shop: null, playImage: null };
    assert.deepEqual(cardStoreOf(null, true, play), off, 'panelden kapalı');
    assert.deepEqual(cardStoreOf(shop, false, play), off, 'iPhone');
    assert.deepEqual(cardStoreOf(shop, true, null), off, 'Google Play yok');
    assert.deepEqual(cardStoreOf(shop, true, { inApp: false, image: null }), off, 'Play Console kaydı yok, kişi Türkiye dışında');
    assert.deepEqual(cardStoreOf(shop, true, { inApp: true, image: null }), { on: true, shop, playImage: null });
  });

  test('ödeme uygulamanın içinde, Google Play’in billing choice akışıyla: önce jeton ve bilgi ekranı, sonra sipariş', () => {
    const src = readFileSync(join(APP, 'src/lib/live/play-store.ts'), 'utf8');
    for (const call of ['createBillingProgramReportingDetailsAndroid', 'showBillingProgramInformationDialogAndroid', "developerBillingType: 'in-app'", "'developer-rendered'"]) assert.ok(src.includes(call), call);
    const flow = readFileSync(join(APP, 'src/lib/live/billing-choice.ts'), 'utf8');
    assert.ok(flow.indexOf('playPayToken()') > 0 && flow.indexOf('playPayToken()') < flow.indexOf('api.cardOrder('), 'önce jeton ve bilgi ekranı, sonra sipariş');
    // Nobody is sent out of the app (owners, 30 Dec 2026): no browser, no link out, in the flow or its window.
    const all = [src, flow, readFileSync(join(APP, 'src/components/card-pay-window.tsx'), 'utf8')];
    for (const way of ['Linking', 'openURL', 'openBrowserAsync', 'WebBrowser', 'launchExternalLinkAndroid', 'external-link']) for (const x of all) assert.ok(!x.includes(way), way);
  });
});

describe('Jeton yüklemesinin para sesi', () => {
  test('yalnız jeton yükleme bildirimleri çalar', () => {
    assert.deepEqual([...COIN_SOUND_CATEGORIES], ['topup', 'coins_bank']);
    assert.ok(isCoinNotice({ type: 'team', category: 'topup' }));
    assert.ok(isCoinNotice({ type: 'team', category: 'coins_bank' }));
    for (const d of [{ type: 'team', category: 'gift' }, { type: 'team' }, { type: 'message', category: 'topup' }, null, 'topup', 42]) assert.ok(!isCoinNotice(d), JSON.stringify(d));
  });

  test('bir yükleme bir kez çalar: canlı hat ve bildirim art arda gelse de', () => {
    assert.ok(coinSoundDue(1_000, 0), 'ilk');
    assert.ok(!coinSoundDue(1_000 + 1_500, 1_000), 'aynı yüklemenin ikinci haberi');
    assert.ok(coinSoundDue(1_000 + COIN_SOUND_GAP_MS, 1_000), 'sonraki yükleme');
  });

  test('ses uygulamada, Android kanalında ve sunucuda aynı adla', () => {
    const app = JSON.parse(readFileSync(join(APP, 'app.json'), 'utf8'));
    const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-notifications');
    assert.deepEqual(plugin[1].sounds, ['./assets/sounds/kasa.wav']);
    const wav = readFileSync(join(APP, 'assets/sounds/kasa.wav'));
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    // Under a second at 44.1 kHz mono 16-bit: a notification sound, not a tune.
    assert.ok(wav.readUInt32LE(40) / (44_100 * 2) < 1);
    const push = readFileSync(join(APP, 'src/lib/push.ts'), 'utf8');
    assert.match(push, /setNotificationChannelAsync\('coins', \{[^}]*sound: 'kasa\.wav'/);
    const server = readFileSync(join(APP, '../server/api/push.mjs'), 'utf8');
    assert.match(server, /COIN_SOUND_FILE = 'kasa\.wav'/);
    assert.match(server, /channel_id: ringing \? 'calls' : coins \? 'coins' : 'default'/);
  });
});
