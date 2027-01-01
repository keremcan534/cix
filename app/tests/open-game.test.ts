// One API game open on this phone at a time (lib/open-game). 2 Jan 2027: a game left under the room was opened again
// from the room, and the provider said "Hesabına başka bir konumdan giriş yapıldı" on the one underneath.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { openGame } from '@/lib/open-game';

test('ikinci oyun açılınca arkada kalan kapanır, yenisi açık kalır', () => {
  const closed: string[] = [];
  openGame(() => closed.push('ilk'));
  const second = openGame(() => closed.push('ikinci'));
  assert.deepEqual(closed, ['ilk']);
  second();
  assert.deepEqual(closed, ['ilk']);
});

test('kendisi kapanan oyuna sonradan açılan dokunmaz', () => {
  const closed: string[] = [];
  openGame(() => closed.push('ilk'))();
  const leave = openGame(() => closed.push('ikinci'));
  assert.deepEqual(closed, []);
  leave();
});

test('eskisi geç ayrılırsa yeni oyun yine tek açık oyun sayılır', () => {
  const closed: string[] = [];
  const leaveFirst = openGame(() => closed.push('ilk'));
  openGame(() => closed.push('ikinci'));
  leaveFirst(); // the old screen goes after the new one opened
  const leave = openGame(() => closed.push('üçüncü'));
  assert.deepEqual(closed, ['ilk', 'ikinci']);
  leave();
});

test('oyunu açan iki yer de bunu kullanır', () => {
  const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  assert.match(src('components/api-games.tsx'), /openGame\(/);
  for (const p of ['app/oyun.tsx', 'components/room/room-games.tsx']) assert.match(src(p), /s\.taken/, p);
});
