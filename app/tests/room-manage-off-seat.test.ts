// Oda yöneticisi, koltukta olmayan (odadan çıkmış) birini de yönetir (owners, 13 Dec 2026): sohbetteki satırdan ya da
// listelerden açılan kişi kartında "Yönet" durur: süreli sustur, odadan at (giriş yasağı), kara liste.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const room = readFileSync(new URL('../src/components/room/live-room.tsx', import.meta.url), 'utf8');

describe('kişi kartında Yönet', () => {
  test('koltuk dışından açılan karta da verilir', () => {
    assert.match(room, /onManage=\{person\.manage \?\? \(canManageOffSeat\(person\.uid\) \? \(\) => manageOffSeat\(person\.uid\) : undefined\)\}/);
  });
  test('yalnız oda yetkilisine; oda sahibine ve kendine değil; üst role dokunmaz', () => {
    assert.match(room, /const canManageOffSeat = \(uid: string\) => canManage && uid !== 'me' && uid !== hostId/);
    assert.match(room, /if \(myRank <= rankOf\(uid\)\) \{/);
  });
  test('sustur, odadan at ve kara liste', () => {
    for (const w of ["label: 'Süreli sustur'", 'dk giriş yasağı`', "label: 'Kara listeye ekle'", 'onPress: () => blacklistPerson(uid)'])
      assert.ok(room.includes(w), w);
  });
});
