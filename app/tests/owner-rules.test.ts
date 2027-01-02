// Değişmez sahip kuralları, the app's side (server: server/api/test/sahip-kurallari.test.mjs). Owners, 15 Dec 2026:
// agency owners on the crowned mic 1 went to the Balkon each time the room owner came in. The owner's phone took mic 1 by
// itself the moment the room opened. Since 1 Jan 2027 the owner coming in moves nobody at all.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { bumpMic, freeMic } from '@/lib/crown-seat';

const room = readFileSync(resolve(import.meta.dirname, '../src/components/room/live-room.tsx'), 'utf8');

describe('Değişmez sahip kuralları (uygulama)', () => {
  test('sunucu odasında sahip odaya girince koltuğu kendi yazmaz, sunucudan boş bir mikrofon ister; kimseyi kaldırmaz', () => {
    const enter = room.slice(room.indexOf('const ownerEntry = useRef(false);'), room.indexOf('return () => {', room.indexOf('const ownerEntry = useRef(false);')));
    assert.ok(enter.length > 0, 'giriş etkisi bulunamadı');
    assert.match(enter, /if \(!back && real\) ownerEntry\.current = true;/);
    const take = room.slice(room.indexOf('if (!real || !ownerEntry.current'), room.indexOf('}, [real, id, meJoinedAt]);'));
    assert.match(take, /entryMic\(r\.seats, r\.locked\)/);
    assert.match(take, /if \(seat === null\) return;/, 'boş mikrofon yoksa Balkon');
    assert.match(take, /roomSeat\(id, \{ action: 'take', seat \}\)/, 'sunucudan alınmalı');
    assert.doesNotMatch(take, /bump|leaveSeat/i, 'oturan yerinde kalır');
  });

  test('oturanın gideceği mikrofon: sahibin bıraktığı da boş sayılır, 1. koltuk asla; yoksa yok', () => {
    assert.equal(bumpMic(['ajans', null, 'x'], [], -1), 1);
    assert.equal(bumpMic(['ajans', 'x', 'me'], [], 2), 2);
    assert.equal(bumpMic(['ajans', 'x', null], [2], -1), null);
    assert.equal(freeMic(['ajans', 'x', 'y'], [], true), -1);
  });

  test('kilitli 1. koltuk: yöneticiye kilidini açacak menü açılır, kilit görünür (kural ne olursa olsun)', () => {
    assert.match(room, /const crownLocked = index === 0 && lockedSeats\.includes\(0\) && canManage;/);
    assert.match(room, /if \(index === 0 && crownKept && !crownLocked\)/);
    assert.match(room, /label: locked \? 'Kilidi aç' : 'Mikrofonu kilitle'/);
    assert.match(room, /locked=\{!uid && seatLocked\(i\)\}/);
    assert.match(room, /const seatLocked = \(i: number\) => lockedSeats\.includes\(i\) \|\|/);
  });
});

