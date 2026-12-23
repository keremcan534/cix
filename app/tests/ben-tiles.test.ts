/// <reference types="node" />
// Ben's agency box under Oyun merkezi (owners, 23 Dec 2026; lib/me-view benTiles): what stands in it for whom. The box
// took the place of four rows, so nobody may lose a page they had, and nobody gains one but a streamer her agency's chat.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Me } from '@/lib/agency-net';
import { agencyScreensHidden, benTiles, joinWaiting, streamerCenterVisible, twoLines, type AgencyLink, type BenTile } from '@/lib/me-view';

type Ctx = Parameters<typeof benTiles>[0];
const ctx = (p: Partial<Ctx>): Ctx => ({ gender: 'Kadın', hasAgency: false, role: null, streamer: false, deviceTaken: false, ...p });

describe('Ben › ajans kutusu: kim ne görür', () => {
  test('kadın ajans sahibi: Ajans Merkezi, Yayıncı Merkezi, Ajans Sohbet Grubu', () => {
    assert.deepEqual(benTiles(ctx({ hasAgency: true, role: 'owner', streamer: true })), ['agency', 'center', 'chat']);
  });
  test('erkek ajans sahibi ve ajans ekibi: Ajans Merkezi, Ajans Sohbet Grubu', () => {
    assert.deepEqual(benTiles(ctx({ gender: 'Erkek', hasAgency: true, role: 'owner' })), ['agency', 'chat']);
    assert.deepEqual(benTiles(ctx({ gender: 'Erkek', hasAgency: true, role: 'staff' })), ['agency', 'chat']);
    assert.deepEqual(benTiles(ctx({ hasAgency: true, role: 'staff' })), ['agency', 'chat']);
  });
  test('ajanslı yayıncı: Yayıncı Merkezi, Ajans Sohbet Grubu', () => {
    assert.deepEqual(benTiles(ctx({ hasAgency: true, role: 'member', streamer: true })), ['center', 'chat']);
  });
  test('ajanssız yayıncı: Yayıncı Merkezi ve ajansa geçme yolu', () => {
    assert.deepEqual(benTiles(ctx({ streamer: true })), ['center', 'move']);
  });
  test('yayıncı olmayan kadın: Yayıncı Ol', () => {
    assert.deepEqual(benTiles(ctx({})), ['start']);
  });
  test('ajansa girmiş ama yayıncı sayılmayan kadın: kutu yok, eskisi gibi', () => {
    assert.deepEqual(benTiles(ctx({ hasAgency: true, role: 'member', streamer: false })), []);
    assert.deepEqual(benTiles(ctx({ hasAgency: true, role: 'member', streamer: null })), [], 'sunucunun cevabı gelmeden de');
  });
  test('ajansı olmayan erkek, cinsiyeti belli olmayan ve telefonunda başka yayıncı olan kadın: kutu yok', () => {
    assert.deepEqual(benTiles(ctx({ gender: 'Erkek' })), []);
    assert.deepEqual(benTiles(ctx({ gender: undefined })), []);
    assert.deepEqual(benTiles(ctx({ deviceTaken: true })), []);
  });
  test('ajansım henüz okunmadıysa ajans kutuları ve Yayıncı Ol çıkmaz', () => {
    assert.deepEqual(benTiles(ctx({ hasAgency: null })), []);
    assert.deepEqual(benTiles(ctx({ hasAgency: null, streamer: true })), ['center']);
  });

  test('her durumda: eski satırlardan açılan sayfa kaybolmaz, yalnız yayıncıya ajans sohbeti eklenir', () => {
    const PAGE: Record<BenTile, string> = { agency: '/ajans', center: '/yayinci', chat: '/ajans/sohbet', move: '/ajans', start: '/ajans' };
    let seen = 0;
    for (const gender of ['Kadın', 'Erkek', undefined] as Ctx['gender'][])
      for (const [hasAgency, role] of [[null, null], [false, null], [true, 'owner'], [true, 'staff'], [true, 'member']] as [boolean | null, AgencyLink['role'] | null][])
        for (const streamer of [true, false, null])
          for (const deviceTaken of [true, false]) {
            // The rows as they were until 23 Dec 2026.
            const rows = new Set<string>();
            const hidden = agencyScreensHidden(gender, role);
            if (gender === 'Kadın' && !deviceTaken && hasAgency === false) rows.add('/ajans');
            if (hasAgency === true && !hidden) rows.add('/ajans').add('/ajans/sohbet');
            if (streamerCenterVisible(gender, streamer)) rows.add('/yayinci');
            const tiles = benTiles({ gender, hasAgency, role, streamer, deviceTaken });
            const now = new Set(tiles.map((t) => PAGE[t]));
            const at = JSON.stringify({ gender, hasAgency, role, streamer, deviceTaken });
            assert.equal(now.size, tiles.length, `${at}: aynı sayfaya iki kutu`);
            assert.ok(tiles.length <= 3, at);
            for (const p of rows) assert.ok(now.has(p), `${at}: ${p} kayboldu`);
            const added = [...now].filter((p) => !rows.has(p));
            assert.deepEqual(added, hidden && streamer === true ? ['/ajans/sohbet'] : [], at);
            seen++;
          }
    assert.equal(seen, 90);
  });
});

describe('Ben › ajans kutusu: bekleyen katılma isteği', () => {
  const me = (p: Partial<Me>): Me => ({ membership: null, requests: [], transfer: null, agencies: [], platform: [], ...p });
  const ask = (kind: 'join' | 'invite'): Me['requests'][number] => ({ id: 1, kind, method: 'code', agency: { id: 'a', name: 'Ajans', code: 'A1' }, note: null, createdAt: '2026-12-20' });
  test('yalnız benim gönderdiğim istek bekliyor sayılır, ajansın daveti sayılmaz', () => {
    assert.equal(joinWaiting(me({ requests: [ask('join')] })), true);
    assert.equal(joinWaiting(me({ requests: [ask('invite')] })), false);
    assert.equal(joinWaiting(me({})), false);
  });
  test('istek listesi göndermeyen sunucuda bekleyen yok', () => {
    assert.equal(joinWaiting({ ...me({}), requests: undefined } as unknown as Me), false);
  });
});

describe('Ben › ajans kutusu: üç kutuda adlar iki satır', () => {
  test('ortaya en yakın boşluktan bölünür', () => {
    assert.equal(twoLines('Ajans Merkezi'), 'Ajans\nMerkezi');
    assert.equal(twoLines('Ajans Sohbet Grubu'), 'Ajans Sohbet\nGrubu');
    assert.equal(twoLines('Agency group chat'), 'Agency\ngroup chat');
  });
  test('tek kelime olduğu gibi kalır', () => assert.equal(twoLines('Ajans'), 'Ajans'));
});
