/// <reference types="node" />
// A call screen link from outside the app (app-screens#3, lib/call-link): it opens the call screen with `dis=1` (the
// person and an "Ara" button first, components/live-call) and never with a call to pick up or answer; every other link
// opens as it is. The line shown before such a call says its price per minute, or why it is closed.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { askFirstLine, guardExternalLink, myMinutePrice, priceParam } from '@/lib/call-link';
import type { CallGate, Pair } from '@/lib/live/one-on-one';

const ID = '0b1c2d3e-0000-4000-8000-000000000001';

test('dışarıdan gelen arama bağlantısı önce sorar; çağrı alma ve cevaplama düşer', () => {
  for (const url of [`similarclub://arama/${ID}?mode=goruntulu`, `similarclub:///arama/${ID}?mode=goruntulu`, `https://similar.club/arama/${ID}?mode=goruntulu`, `/arama/${ID}?mode=goruntulu`]) {
    assert.equal(guardExternalLink(url), `/arama/${ID}?mode=goruntulu&dis=1`, url);
  }
  assert.equal(guardExternalLink(`similarclub://arama/${ID}`), `/arama/${ID}?dis=1`, 'tür yoksa da sorar');
  assert.equal(guardExternalLink(`similarclub://arama/${ID}?mode=sesli&call=42&answer=1&dis=0`), `/arama/${ID}?mode=sesli&dis=1`, 'bağlantı çağrı açamaz, soruyu kapatamaz');
  assert.equal(guardExternalLink(`similarclub://Arama/${ID}/`), `/Arama/${ID}?dis=1`, 'büyük harf ve sondaki eğik çizgi');
  assert.equal(guardExternalLink(`similarclub://%61rama/${ID}`), `/arama/${ID}?dis=1`, 'kodlanmış yol');
});

test('başka bağlantılar olduğu gibi açılır', () => {
  for (const url of [`similarclub://oda/${ID}`, 'similarclub://', 'https://similar.club/', `similarclub://kullanici/${ID}`, 'exp+similarclub://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8081', `similarclub://aramalar/${ID}`]) {
    assert.equal(guardExternalLink(url), url, url);
  }
});

test('aramadan önceki satır: kapalıysa neden, ücretliyse dakikası', () => {
  const gate = (g: Partial<CallGate>): CallGate => ({ open: true, price: 0, why: null, ...g });
  const pair = (voice: CallGate, iPay = true) => ({ iPay, calls: { voice, video: gate({ open: false }) } }) as unknown as Pair;
  assert.deepEqual(askFirstLine(null, 'video'), { text: 'Bu arama bir bağlantıdan açıldı. Aramak istiyor musun?', open: true });
  assert.deepEqual(askFirstLine(pair(gate({ price: 1200 })), 'voice'), { text: 'Bu arama ücretlidir; dakika başına 1.200 jeton ücret kesilir. Aramak istiyor musun?', open: true });
  assert.deepEqual(askFirstLine(pair(gate({ price: 1200, iPay: false })), 'voice'), { text: 'Aramak istiyor musun?', open: true });
  assert.deepEqual(askFirstLine(pair(gate({ open: false, why: 'Kalp seviyesi 3 gerekli' })), 'voice'), { text: 'Kalp seviyesi 3 gerekli', open: false });
  assert.equal(askFirstLine(pair(gate({})), 'video').open, false);
});

test('bağlantı bir fiyat taşıyamaz: yalnız "Ara" ekranının gösterdiği fiyat aramayla gider', () => {
  assert.equal(guardExternalLink(`similarclub://arama/${ID}?mode=sesli&price=1`), `/arama/${ID}?mode=sesli&dis=1`);
});

test('aramayla giden dakika ücreti: benim ödeyeceğim, ödemiyorsam ya da bilinmiyorsa 0', () => {
  const gate = (g: Partial<CallGate>): CallGate => ({ open: true, price: 0, why: null, ...g });
  const pair = (voice: CallGate, iPay = true) => ({ iPay, calls: { voice, video: gate({ open: false }) } }) as unknown as Pair;
  assert.equal(myMinutePrice(pair(gate({ price: 1200, iPay: true })), 'voice'), 1200);
  assert.equal(myMinutePrice(pair(gate({ price: 1200, iPay: false })), 'voice'), 0, 'yayıncı arar, öteki öder');
  assert.equal(myMinutePrice(pair(gate({ price: 1200 }), false), 'voice'), 0, 'eski sunucu: ikilinin iPay değeri');
  assert.equal(myMinutePrice(pair(gate({ price: 1200 })), 'voice'), 1200, 'eski sunucu: ödeyen benim');
  assert.equal(myMinutePrice(pair(gate({ price: 0, iPay: false, free: { total: 3, left: 2, seconds: 58, nextAt: null } })), 'voice'), 0, 'ücretsiz hak');
  assert.equal(myMinutePrice(null, 'voice'), 0, 'ikili henüz okunmadı');
});

test('arama ekranının fiyat parametresi: yalnız düz bir tam sayı', () => {
  assert.equal(priceParam('2000'), 2000);
  assert.equal(priceParam('0'), 0);
  for (const v of [undefined, '', '-5', '1.5', '12a', ' 12', '1e3', '9999999999', ['12']]) assert.equal(priceParam(v), undefined, String(v));
});
