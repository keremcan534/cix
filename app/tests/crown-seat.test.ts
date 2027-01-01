/// <reference types="node" />
// Taçlı 1. koltuk (14 Dec 2026): mic 1 (index 0) is anyone's unless the owner keeps it; free mics are offered with
// mic 1 last; the owner coming back moves whoever sits there (lib/crown-seat, components/room/live-room).
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { bumpMic, crownBumpLine, crownBumpNotice, crownOpen, entryMic, freeMic } from '@/lib/crown-seat';
import { inviteSeat } from '@/lib/room-social';
import { planInside } from '@/lib/room-modes';
import { parseOwnerSeat } from '@/lib/live/room-bus';

const n = null;

describe('Taçlı 1. koltuk', () => {
  test('sahip her zaman, başkası "yalnız bana" kapalıyken oturur', () => {
    assert.equal(crownOpen(false, false), true);
    assert.equal(crownOpen(undefined, false), true);
    assert.equal(crownOpen(true, false), false);
    assert.equal(crownOpen(true, true), true);
  });

  test('boş mikrofon ararken 1. koltuk en sona kalır', () => {
    assert.equal(freeMic([n, 'a', n, n], [], true), 2, 'önce diğer boşlar');
    assert.equal(freeMic([n, 'a', 'b'], [], true), 0, 'başka boş yoksa 1. koltuk');
    assert.equal(freeMic([n, 'a', 'b'], [], false), -1, 'sahibe ayrılmışsa yok');
    assert.equal(freeMic([n, 'a', 'b'], [0], true), -1, 'kilitli 1. koltuk');
    assert.equal(freeMic(['h', n, n], [1], true), 2, 'kilitli atlanır');
    assert.equal(freeMic(['h', 'a', 'me'], [], false, 2), 2, 'kalkılan mikrofon boş sayılır');
  });

  test('sahip odaya girince kimseyi kaldırmaz: 1. koltuk boşsa oraya, doluysa başka boş mikrofona, o da yoksa Balkon', () => {
    assert.equal(entryMic([n, 'a', n], []), 0);
    assert.equal(entryMic(['x', 'a', n, n], []), 2);
    assert.equal(entryMic(['x', n, n], [1]), 2, 'kilitli atlanır');
    assert.equal(entryMic(['x', 'a', 'b'], []), null, 'boş yok: Balkon');
    assert.equal(entryMic(['x', 'a', n], [2]), null);
    // The entry asks for no one's mic: `bump` goes only with the owner's own tap.
    const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'components', 'room', 'live-room.tsx'), 'utf8');
    const entry = src.slice(src.indexOf('const meJoinedAt = roomMeta.meJoinedAt;'), src.indexOf('OWNER_ENTRY_WAIT_MS);'));
    assert.ok(entry.length > 100);
    assert.match(entry, /entryMic\(/);
    assert.doesNotMatch(entry, /bump/i);
  });

  test('sahip koltuğa kendi dokununca oturan kişinin gideceği mikrofon: boş olan ya da sahibin bıraktığı, yoksa Balkon', () => {
    assert.equal(bumpMic(['x', 'a', n, n], [], -1), 2);
    assert.equal(bumpMic(['x', 'a', 'me', 'b'], [], 2), 2, 'yer değiştirir');
    assert.equal(bumpMic(['x', 'a', 'b'], [], -1), null, 'boş yok: Balkon');
    assert.equal(bumpMic(['x', 'a', n], [2], -1), null, 'kilitli sayılmaz');
  });

  test('davet: kendi mikrofonu, yoksa ilk boş; 1. koltuk en son', () => {
    assert.equal(inviteSeat(0, ['h', n], []), 0, '1. koltuğa davet');
    assert.equal(inviteSeat(undefined, [n, 'u1', n], [], true), 2);
    assert.equal(inviteSeat(undefined, [n, 'u1', 'u2'], [], true), 0);
    assert.equal(inviteSeat(undefined, [n, 'u1', 'u2'], []), -1, 'sahibe ayrılmışken');
  });

  test('küçülen düzen: 1. koltuk önce sahibin, başkasına en son ve yalnız açıksa', () => {
    assert.deepEqual(planInside([n, 'a', n, 'b', 'host'], [], 3, 'host', true), [
      { uid: 'host', seat: 0 },
      { uid: 'b', seat: 2 },
    ]);
    // Mic 1 taken: the owner goes to another free mic, whoever sits there stays; made room for only when none is free.
    assert.deepEqual(planInside(['x', 'a', n, 'host'], [], 3, 'host', true), [{ uid: 'host', seat: 2 }]);
    assert.deepEqual(planInside(['x', 'a', 'c', 'host'], [], 3, 'host', true), [
      { uid: 'x', seat: null },
      { uid: 'host', seat: 0 },
    ]);
    assert.deepEqual(planInside([n, 'a', 'c', 'b'], [], 3, 'host', true), [{ uid: 'b', seat: 0 }]);
    assert.deepEqual(planInside([n, 'a', 'c', 'b'], [], 3, 'host'), [{ uid: 'b', seat: null }], 'sahibe ayrılmışsa Balkon');
  });

  test("sunucunun 'ownerSeat' paketi ve yazılar", () => {
    assert.deepEqual(parseOwnerSeat({ type: 'ownerSeat', user: 'u1', seat: 3 }), { user: 'u1', seat: 3 });
    assert.deepEqual(parseOwnerSeat({ type: 'ownerSeat', user: 'u1', seat: null }), { user: 'u1', seat: null });
    assert.deepEqual(parseOwnerSeat({ type: 'ownerSeat', user: 'u1', seat: 0 }), { user: 'u1', seat: null }, '0 geçersiz');
    assert.equal(parseOwnerSeat({ type: 'afkSeat', user: 'u1' }), null);
    assert.equal(crownBumpLine('Ayşe', 2), '👑 Oda sahibi taçlı 1. koltuğa döndü · Ayşe 3. mikrofona geçti');
    assert.equal(crownBumpLine(null, null), "👑 Oda sahibi taçlı 1. koltuğa döndü · Balkon'a geçtin");
    assert.match(crownBumpNotice(4), /5\. mikrofona/);
  });

  test('oda ekranı: "yalnız bana" kapalıyken 1. koltuğa dokunan uyarı almaz, sahip oturanı kaldırabilir', () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'components', 'room', 'live-room.tsx'), 'utf8');
    assert.match(src, /if \(index === 0 && crownKept && !crownLocked\)\s+return hostId === 'me' \? sitMe\(0\) : showAlert\('Oda sahibinin koltuğu'/);
    assert.match(src, /label: 'Koltuğuma geç'/);
    assert.match(src, /tap: true, \.\.\.\(bump !== null && \{ bump \}\)/);
    assert.match(src, /crown=\{host && \(!uid \|\| uid === hostId\)\}/);
    assert.doesNotMatch(src, /i > 0 && x === null && !lockedSeats/, 'boş mikrofon hep lib/crown-seat ile');
  });
});
