/// <reference types="node" />
// Ben's red dots (owners, 23 Dec 2026): Çantam's was lit for anyone who owned anything, and Kimlik Doğrulamam's read
// the old blue badge, so someone whose gender check had passed kept it too.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { bagHasNew, bagKept, bagNow, parseLooks } from '@/lib/bag-seen-core';
import { verifyDot } from '@/lib/verify-core';

const item = (sku: string, kind = 'frame') => ({ sku, kind });
const gift = (giftId: string, count: number, source = 'call_task') => ({ giftId, count, source });
const read = (f: string) => readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8');

describe('Çantam noktası', () => {
  test('eşyası olan ama yenisi gelmeyen kişide yanmaz; ilk okuma görülmüş sayılır', () => {
    const now = bagNow([item('cerceve-1'), item('giris-1', 'entry')], [gift('gul', 3)]);
    assert.equal(bagHasNew(now, undefined), false, 'güncellemeden sonra kendiliğinden yanmaz');
    const seen = bagKept(now, undefined);
    assert.deepEqual(seen, { items: ['cerceve-1', 'giris-1'], gifts: { 'call_task:gul': 3 } });
    assert.equal(bagHasNew(now, seen), false);
  });

  test('yeni eşya ya da yeni hediye gelince yanar, bakılınca söner', () => {
    const seen = bagKept(bagNow([item('cerceve-1')], [gift('gul', 1)]), undefined);
    const more = bagNow([item('cerceve-1'), item('cerceve-2')], [gift('gul', 1)]);
    assert.equal(bagHasNew(more, seen), true, 'yeni çerçeve');
    assert.equal(bagHasNew(more, { ...seen, ...more }), false, 'bakıldı');
    assert.equal(bagHasNew(bagNow([item('cerceve-1')], [gift('gul', 2)]), seen), true, 'aynı hediyeden bir tane daha');
    assert.equal(bagHasNew(bagNow([item('cerceve-1')], [gift('gul', 1), gift('kalp', 1)]), seen), true, 'başka hediye');
  });

  test('biten eşya ya da gönderilen hediye yakmaz; sonra yeniden gelirse yenidir', () => {
    const seen = bagKept(bagNow([item('a'), item('b')], [gift('gul', 3)]), undefined);
    const less = bagNow([item('a')], [gift('gul', 1)]);
    assert.equal(bagHasNew(less, seen), false);
    const kept = bagKept(less, seen);
    assert.deepEqual(kept, { items: ['a'], gifts: { 'call_task:gul': 1 } });
    assert.equal(bagHasNew(bagNow([item('a'), item('b')], [gift('gul', 1)]), kept), true);
    assert.equal(bagHasNew(bagNow([item('a')], [gift('gul', 2)]), kept), true);
    assert.equal(bagKept(less, kept), kept, 'değişen yoksa yeniden yazılmaz');
  });

  test('okunmayan yarı hiçbir şey söylemez ve görüleni silmez', () => {
    const seen = bagKept(bagNow([item('a')], [gift('gul', 1)]), undefined);
    assert.equal(bagHasNew(bagNow(null, null), seen), false);
    assert.equal(bagKept(bagNow(null, null), seen), seen);
    // Only the items were read so far: the gifts' first read is seen when it comes.
    const half = bagKept(bagNow([item('a')], null), undefined);
    assert.equal(bagHasNew(bagNow([item('a')], [gift('gul', 5)]), half), false);
  });

  test('Çantam’da sekmesi olmayan eşya (çıkartma paketi) yakmaz', () => {
    const seen = bagKept(bagNow([], []), undefined);
    assert.equal(bagHasNew(bagNow([item('paket-1', 'pack')], []), seen), false);
  });

  test('telefondaki bozuk kayıt okunmaz sayılır', () => {
    assert.deepEqual(parseLooks(null), {});
    assert.deepEqual(parseLooks([1]), {});
    assert.deepEqual(parseLooks({ a: 5, b: { items: 'x', gifts: [] }, c: { items: ['s', 4], gifts: { g: 2, h: 'x' } } }), { b: {}, c: { items: ['s'], gifts: { g: 2 } } });
  });

  test('Ben bu kurala bakar, Çantam açılınca görülmüş sayılır', () => {
    assert.match(read('app/(tabs)/profil.tsx'), /label: 'Çantam', dot: bagUnseen/);
    assert.match(read('app/canta.tsx'), /useMarkBagSeen\(inventory\)/);
  });
});

describe('Kimlik Doğrulamam noktası', () => {
  test('cinsiyet doğrulamasını yapanda yanmaz, yapmayanda yanar', () => {
    assert.equal(verifyDot({ verified: false, genderVerified: true }), false, 'mavi rozeti olmasa da');
    assert.equal(verifyDot({ verified: false, genderVerified: false }), true);
    assert.equal(verifyDot({ verified: false, womanVerified: true, genderVerified: undefined }), false, 'doğrulanmış kadın hemen');
  });
  test('sunucunun cevabı gelmeden yanmaz; eski sunucuda mavi rozete bakar', () => {
    assert.equal(verifyDot({ verified: false, genderVerified: undefined }), false);
    assert.equal(verifyDot({ verified: false, genderVerified: null }), true);
    assert.equal(verifyDot({ verified: true, genderVerified: null }), false);
  });
  test('Ben sunucunun cinsiyet doğrulaması cevabını kullanır', () => {
    assert.match(read('app/(tabs)/profil.tsx'), /dot: verifyDot\(\{[^}]*genderVerified: live \? server\.genderVerified : null \}\)/);
  });
});
