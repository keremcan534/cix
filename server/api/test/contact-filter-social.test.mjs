// İtiraz incelemesi (16 Dec 2026): automatic mutes in room chat for 'social' that the people say came from ordinary
// lines ("her yazdığıma hata veriyor"). Everyday uses of three channel words are no longer read as the channel; the
// channel itself still is. Ordinary Turkish chat lines, emoji and names pass. Made-up lines only.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { checkText } from '../contact-filter.mjs';

const passes = (t) => assert.deepEqual(checkText(t), { ok: true }, t);
const social = (t) => assert.equal(checkText(t).category, 'social', t);

test('gündelik anlamı: dc (bağlantı koptu), signal (çekmiyor), face to face', () => {
  for (const t of ['dc oldum', 'dc oldum internet gitti', 'yine dc oldu', 'dc atıyor sürekli', 'dc oluyorum lag var', 'signal yok', 'signal zayıf burada', 'signal çekmiyor', 'şebeke yok signal gitti', 'face to face konuşalım'])
    passes(t);
});

test('kanalın kendisi yine engellenir', () => {
  for (const t of ['dc kanalına gel', 'dcden yaz', 'signal ver', 'signaldan yaz', 'faceden ekle', 'instadan yaz bana', 'wp ye gel', 'telegramdan yaz']) social(t);
});

test('sıradan sohbet, emoji ve adlar geçer', () => {
  for (const t of [
    'selam nasılsın', 'herkese iyi akşamlar', 'sesin gelmiyor mikrofonunu aç', 'abi şarkıyı değiştir', 'bu akşam maç var',
    'of çok sıkıldım', 'off ya yine düştüm', 'gg', 'gg wp', 'tamam anladım', 'çay içiyorum', 'kanka napıyon', 'tele gelmedi',
    'line up güzelmiş', 'azar yedim', 'fb kazandı', 'ofsayt', 'iğde', ':) :D 😂😂', '❤️❤️❤️', '👍', '🙏🙏',
    'ayşe hanım hoşgeldiniz', 'mehmet bey', 'deniz', 'derya', 'efe', 'ece', 'ada', 'yağmur', 'azra', 'naz', 'kaan', 'selin', 'sena', 'inci',
  ])
    passes(t);
});
