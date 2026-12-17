/// <reference types="node" />
// Everyone's own number (lib/public-no, data/profile publicIdOf, data/catalog roomIdText; server/api/public-no.mjs):
// a profile shows the number the server gave the account and a room its owner's; with an older server, which sends
// none, the numbers made from the ids as before. GET /api/lookup's answer is read defensively: a malformed one is
// nobody, never a crash.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { roomCode, roomIdText } from '@/data/catalog';
import { displayId, publicIdOf } from '@/data/profile';
import { parseLookup, serverNo } from '@/lib/public-no';

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const ROOM = 'cccccccc-0000-4000-8000-000000000003';

describe('Kimlik numarası', () => {
  test('sunucunun numarası yalnızca 8 hane (eski 12 haneli artık yok)', () => {
    assert.equal(serverNo('10100001'), '10100001');
    for (const v of [10100001, '1010000', '101000010', '100000007919', ' 10100001', 'ID10100001', '', null, undefined, {}])
      assert.equal(serverNo(v), null, String(v));
  });

  test('profil yalnız sunucunun verdiği numarayı gösterir; gelene kadar hiçbirini (telefonda uydurulan 12 haneli yok)', () => {
    assert.equal(publicIdOf({ publicNo: '10100001' }), '10100001');
    assert.equal(publicIdOf({}), null);
    assert.equal(publicIdOf({ publicNo: null }), null);
    assert.equal(publicIdOf({ publicNo: 'bozuk' }), null);
    assert.equal(publicIdOf({ publicNo: '100000007919' }), null, 'eski 12 haneli biçim');
    assert.equal(publicIdOf(null), null);
  });

  test('demonun uydurma numarası sunucunun biçiminde: 8 hane', () => {
    assert.match(displayId(ID), /^\d{8}$/);
    assert.ok(Number(displayId(ID)) >= 10_100_000);
  });

  test('oda ID’si sahibinin numarası; eski sunucuda odanın kendi kodu', () => {
    assert.equal(roomIdText({ id: ROOM, code: '10100001' }), '10100001');
    assert.equal(roomIdText({ id: ROOM }), roomCode(ROOM));
    assert.equal(roomIdText({ id: ROOM, code: '1234' }), roomCode(ROOM));
  });
});

describe('Numarayla arama cevabı', () => {
  test('kişi ve açık odası', () => {
    assert.deepEqual(
      parseLookup({ user: { id: ID, name: 'Zeynep', avatarUrl: 'https://cdn.test/a.jpg', publicNo: '10100001' }, room: { id: ROOM, title: 'Sohbet', code: '10100001' } }),
      { user: { id: ID, name: 'Zeynep', avatarUrl: 'https://cdn.test/a.jpg', publicNo: '10100001' }, room: { id: ROOM, title: 'Sohbet', code: '10100001' } },
    );
  });

  test('odası kapalıysa oda yok', () => {
    assert.equal(parseLookup({ user: { id: ID, name: 'Zeynep', avatarUrl: null, publicNo: '10100001' }, room: null })?.room, null);
    assert.equal(parseLookup({ user: { id: ID, name: 'Zeynep' } })?.room, null);
  });

  test('bozuk cevap kimse değildir; eksik alanlar boş kalır, çökmez', () => {
    for (const raw of [null, undefined, 'x', 7, [], {}, { user: null }, { user: { name: 'Adsız' } }, { user: { id: '' } }, { user: { id: 5 } }])
      assert.equal(parseLookup(raw), null, JSON.stringify(raw));
    assert.deepEqual(parseLookup({ user: { id: ID, name: 7, avatarUrl: 3, publicNo: 10100001 }, room: { title: 'Kimliksiz' } }), {
      user: { id: ID, name: 'Kullanıcı', avatarUrl: null, publicNo: null },
      room: null,
    });
    assert.deepEqual(parseLookup({ user: { id: ID, name: 'Zeynep' }, room: { id: ROOM, code: 'x' } })?.room, { id: ROOM, title: 'Oda', code: null });
  });
});
