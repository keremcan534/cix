// İtiraz incelemesi (16 Dec 2026): automatic mutes in room chat for 'social' that the people say came from ordinary
// lines ("her yazdığıma hata veriyor"). Everyday uses of three channel words are no longer read as the channel; the
// channel itself still is. Ordinary Turkish chat lines, emoji and names pass. Made-up lines only.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { checkRival, checkText } from '../contact-filter.mjs';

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

// Başka uygulama adları (owners, 19 Dec 2026).
test('başka sohbet ve yayın uygulamaları engellenir; kelime de olan adlar yalnız uygulamadan söz edilince', () => {
  for (const t of ['sugoya gel', 'LivU', 'l i v u', 'welive indir', 'blindid', 'chamete gel', 'zili uygulaması', 'zili indir', 'uygulamanın adı Zili', 'tango indir', 'Layla uygulaması', 'h i y a uygulaması']) social(t);
  for (const t of [
    'Zili', 'kapının zili bozuk', 'okul zili çaldı', 'telefonun zili çalıyor uygulama mı o', 'hiya', 'lama', 'omega 3 alıyorum', 'Layla hoş geldin',
    'Layla uygulamaya gir', 'halı ve koltuk aldık', 'tüm ile gittik', 'su götür', 'uygulama dondu', 'uygulamayı güncelle', 'tangoda dans ettik',
  ])
    passes(t);
});

test('parça parça reklam: uygulama konuşulurken tek başına gelen ad', () => {
  const talk = ['Başka bir yer kullanmak istermisin', 'Buyrun', 'Uygulama', 'ismi ne'];
  for (const t of ['Zili', 'zıli', 'z i l i', 'Zili var', 'Tango', 'hiya']) assert.equal(checkRival(talk, t).category, 'social', t);
  for (const t of ['Ne', 'Layla', 'zili çaldı kapıya bakıyorum', 'kapının zili çaldı', 'tamam canım', 'jeton']) assert.deepEqual(checkRival(talk, t), { ok: true }, t);
  assert.deepEqual(checkRival(['selam', 'nasılsın'], 'Zili'), { ok: true }, 'uygulamadan söz edilmemiş');
  assert.equal(checkRival(null, 'Zili').ok, false, 'öncesine bakmak gerekir');
  assert.equal(checkRival(null, 'nasılsın').ok, true, 'öncesine bakılmaz');
});
