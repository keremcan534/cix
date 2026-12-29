// Ekip › "Ekibe ekle" (owners, 29 Dec 2026): who can be picked, and the search by ID or name.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { teamCandidates } from '@/lib/agency-team';

const person = (i: number, x: object = {}) => ({ id: `u${i}`, name: `Yayıncı ${i}`, no: String(20000000 + i), ...x });
const many = Array.from({ length: 35 }, (_, i) => person(i + 1));
const ids = (l: { id: string }[]) => l.map((p) => p.id);

test('35 yayıncının hepsi seçilebilir, 12’de kesilmez', () => {
  assert.equal(teamCandidates(many, [], '').length, 35);
});

test('silinmiş hesap ve ekipte olan çıkmaz', () => {
  const rows = [person(1), person(2, { name: 'Silinmiş hesap', deleted: true }), person(3), person(4, { deleted: false })];
  assert.deepEqual(ids(teamCandidates(rows, ['u3'], '')), ['u1', 'u4']);
  assert.deepEqual(teamCandidates(rows, [], '20000002'), []);
});

test('ID ile arama: tamamı, bir parçası, boşluklu', () => {
  assert.deepEqual(ids(teamCandidates(many, [], '20000024')), ['u24']);
  assert.deepEqual(ids(teamCandidates(many, [], ' 2000 0024 ')), ['u24']);
  assert.deepEqual(ids(teamCandidates(many, [], '0003')), ['u3', 'u30', 'u31', 'u32', 'u33', 'u34', 'u35']);
});

test('adla arama: büyük küçük harf ve Türkçe harf', () => {
  const rows = [person(1, { name: 'IŞIL Su' }), person(2, { name: 'İpek 77' }), person(3, { name: 'Derya' })];
  assert.deepEqual(ids(teamCandidates(rows, [], 'ışıl')), ['u1']);
  assert.deepEqual(ids(teamCandidates(rows, [], 'İPEK')), ['u2']);
  assert.deepEqual(ids(teamCandidates(rows, [], '77')), ['u2']);
  assert.deepEqual(teamCandidates(rows, [], 'yok böyle biri'), []);
});

test('ID’si ya da adı gelmeyen satır çökertmez', () => {
  const rows = [{ id: 'a', name: 'Derya' }, { id: 'b', name: null as unknown as string, no: null }];
  assert.deepEqual(ids(teamCandidates(rows, [], 'der')), ['a']);
  assert.equal(teamCandidates(rows, [], '').length, 2);
});
