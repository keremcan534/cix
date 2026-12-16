// explainRefusal (contact-filter.mjs): which words of a refused text the filter catches, for the panel's appeal
// decision (owners, 16 Dec 2026). The whole text runs again, then is cut down from each end while still refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { explainRefusal } from '../contact-filter.mjs';

const caught = (text, seq = false) => {
  const r = explainRefusal(text, seq);
  return r.category ? [r.category, text.slice(r.start, r.end)] : [null, null];
};

test('telefon: numara yakalanır, çevresindeki sözler değil', () => {
  const [cat, part] = caught('beni ara 0532 123 45 67 akşam görüşürüz');
  assert.equal(cat, 'phone');
  assert.ok(part.includes('0532 123 45 67') && !part.includes('görüşürüz'), part);
});

test('e-posta ve bağlantı', () => {
  assert.deepEqual(caught('selam ayse@gmail.com yaz'), ['email', 'ayse@gmail.com']);
  const [cat, part] = caught('bak www.ornek-site.com burada');
  assert.equal(cat, 'link');
  assert.ok(part.includes('ornek-site.com'), part);
});

test('parça parça numara: satırlar birlikte okunur', () => {
  const [cat, part] = caught('0532\n123\n45\n67', true);
  assert.equal(cat, 'phone');
  assert.equal(part, '0532\n123\n45\n67');
});

test('bugünkü filtrenin geçirdiği metin: kategori yok', () => {
  assert.deepEqual(explainRefusal('her yazdığıma hata veriyor'), { category: null });
  assert.deepEqual(explainRefusal('merhaba nasılsın'), { category: null });
});
