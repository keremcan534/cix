/// <reference types="node" />
// Birebir sohbetin üst çubuğundaki oda hapı (lib/chat-room-pill, 15 Ara 2026): yalnız kişi bir odadayken ve gizliliği
// izin verirken görünür, profildeki kurallarla aynı; dokununca o odaya, takip ederek (`via`) gider.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { chatRoomPill } from '@/lib/chat-room-pill';
import { followRoute } from '@/data/presence';
import { ROOMS } from '@/data/mock';
import { privacyOf } from '@/data/privacy';

const ROOM = '11111111-2222-4333-8444-555555555555';
const THEM = 'aaaaaaaa-0000-4000-8000-0000000000a1';
const saved = process.env.EXPO_PUBLIC_API_URL;
after(() => {
  if (saved === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = saved;
});

describe('Sohbet üst çubuğundaki oda hapı', () => {
  test('canlı: sunucu odayı verdiyse görünür ve o odaya takip ederek gider', () => {
    const pill = chatRoomPill({ userId: THEM, live: true, here: { id: ROOM, title: 'Gece Sohbeti', locked: false }, blocked: false, missing: false });
    assert.deepEqual(pill, { title: 'Gece Sohbeti', locked: false, route: { pathname: '/oda/[id]', params: { id: ROOM, via: THEM } } });
    assert.deepEqual(pill?.route, followRoute(ROOM, THEM));
  });

  test('canlı: şifreli oda kilitli görünür (şifre kapıda sorulur)', () => {
    assert.equal(chatRoomPill({ userId: THEM, live: true, here: { id: ROOM, title: 'Özel', locked: true }, blocked: false, missing: false })?.locked, true);
  });

  test('canlı: oda yok, gizli ya da henüz okunmadıysa hap yok', () => {
    for (const here of [null, undefined]) assert.equal(chatRoomPill({ userId: THEM, live: true, here, blocked: false, missing: false }), null);
  });

  test('engellediğim kişide ya da bilinmeyen kişide hap yok', () => {
    const here = { id: ROOM, title: 'Gece Sohbeti', locked: false };
    assert.equal(chatRoomPill({ userId: THEM, live: true, here, blocked: true, missing: false }), null);
    assert.equal(chatRoomPill({ userId: THEM, live: true, here, blocked: false, missing: true }), null);
  });

  test('demo: örnek odadaki kişi görünür; "Bulunduğum odayı göster" kapalıysa görünmez', () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    const host = ROOMS.find((r) => privacyOf(r.hostId).showCurrentRoom);
    assert.ok(host);
    const pill = chatRoomPill({ userId: host.hostId, live: false, here: undefined, blocked: false, missing: false });
    assert.ok(pill);
    assert.equal(pill.route.params.via, host.hostId);
    assert.equal(chatRoomPill({ userId: host.hostId, live: false, here: undefined, blocked: true, missing: false }), null);
    // u9 hides their room (data/privacy): no pill even when a sample room has them.
    assert.equal(privacyOf('u9').showCurrentRoom, false);
    assert.equal(chatRoomPill({ userId: 'u9', live: false, here: undefined, blocked: false, missing: false }), null);
  });

  test('sohbet ekranı hapı aramaların solunda, küçük boyda gösterir ve her mesajda değil aralıkla okur', () => {
    const src = readFileSync(new URL('../src/app/sohbet/[id].tsx', import.meta.url), 'utf8');
    const pill = src.indexOf('<RoomPill small');
    assert.ok(pill > 0);
    assert.ok(pill < src.indexOf('callsAvailable() ?'), 'hap arama düğmelerinden önce (solunda)');
    assert.match(src, /useFocusEffect/);
    assert.match(src, /everyWhileActive\(read, CHAT_ROOM_EVERY_MS\)/);
  });
});
