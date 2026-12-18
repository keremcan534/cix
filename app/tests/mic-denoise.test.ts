/// <reference types="node" />
// "Gürültü Engelleme": the line under the switch says whether the AI cleaning really runs on this phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { denoiseLine } from '@/lib/mic-denoise';

test('kapalıyken ya da yapay zekâ temizleme olmayan telefonda bir şey yazılmaz', () => {
  assert.equal(denoiseLine(false, { attached: true, frames: 120 }), null);
  assert.equal(denoiseLine(true, null), null);
});

test('mikrofonun yoluna girip ses temizlediyse "çalışıyor", henüz ses gelmediyse mikrofon açılınca', () => {
  assert.deepEqual(denoiseLine(true, { attached: true, frames: 0 }), { text: 'Mikrofonun açıkken devreye girer.', tone: 'wait' });
  assert.equal(denoiseLine(true, { attached: true, frames: 500 })?.tone, 'ok');
  assert.match(denoiseLine(true, { attached: true, frames: 500 })!.text, /^Çalışıyor/);
});

test('başlatılamadıysa (ör. LiveKit güncellemesi kancayı taşıdı) açıkça söylenir', () => {
  const line = denoiseLine(true, { attached: false, frames: 0 });
  assert.equal(line?.tone, 'bad');
  assert.match(line!.text, /başlatılamadı/);
});

test('güncelleme 6: "çalışıyor" yalnızca sayaç şu an artıyorsa (mikrofon açık, ses temizleniyor); kapanınca bekleme yazısı', () => {
  assert.equal(denoiseLine(true, { attached: true, frames: 600 }, 500)?.tone, 'ok');
  assert.equal(denoiseLine(true, { attached: true, frames: 600 }, 600)?.tone, 'wait', 'mikrofon kapalı: sayaç durdu');
  assert.match(denoiseLine(true, { attached: true, frames: 600 }, 500)!.text, /karşı taraf duyar/);
});

test('hangi temizlemenin çalıştığı yazılır; eski APK bunu bildirmezse yazı eskisi gibi kalır', () => {
  const s = { attached: true, frames: 600 };
  assert.match(denoiseLine(true, { ...s, engine: 'strong', strongMs: 2.84 }, 500)!.text, /\(güçlü temizleme, yük %28\)/);
  assert.match(denoiseLine(true, { ...s, engine: 'strong', strongMs: 0 }, 500)!.text, /\(güçlü temizleme\)/);
  assert.match(denoiseLine(true, { ...s, engine: 'light', tooHeavy: false }, 500)!.text, /\(hafif temizleme\)/);
  assert.match(denoiseLine(true, { ...s, engine: 'light', tooHeavy: true }, 500)!.text, /ağır geldi/);
  assert.match(denoiseLine(true, s, 500)!.text, /temizleniyor\. Farkı/);
});
