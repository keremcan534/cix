// Değişmez sahip kuralları, the app's side (server: server/api/test/sahip-kurallari.test.mjs). Owners, 15 Dec 2026:
// agency owners on the crowned mic 1 went to the Balkon each time the room owner came in, never on mic 2. The owner's
// phone took mic 1 by itself the moment the room opened, before it knew who sat there.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { bumpMic, freeMic } from '@/lib/crown-seat';

const room = readFileSync(resolve(import.meta.dirname, '../src/components/room/live-room.tsx'), 'utf8');

describe('Değişmez sahip kuralları (uygulama)', () => {
  test('sunucu odasında sahip odaya girince 1. koltuğu kendi yazmaz; sunucudan alır, oturanı boş mikrofona alır', () => {
    const enter = room.slice(room.indexOf('const ownerEntry = useRef(false);'), room.indexOf('return () => {', room.indexOf('const ownerEntry = useRef(false);')));
    assert.ok(enter.length > 0, 'giriş etkisi bulunamadı');
    assert.match(enter, /if \(!back && real\) ownerEntry\.current = true;/);
    const take = room.slice(room.indexOf('if (!real || !ownerEntry.current'), room.indexOf('}, [real, id, meJoinedAt]);'));
    assert.match(take, /roomSeat\(id, \{ action: 'take', seat: 0/, 'sunucudan alınmalı');
    assert.match(take, /bumpMic\(/, 'oturan boş mikrofona');
    assert.match(take, /if \(there && bump === null\) return;/, 'boş mikrofon yoksa oturan kalır');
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

