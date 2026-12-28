/// <reference types="node" />
// The PK's result in the room chat (owner, 28 Dec 2026): the line says what the result screen shows, by the same rule.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { ServerPk } from '@/lib/api';
import { pkResultLine } from '@/lib/pk-result-line';
import { serverPkSession } from '@/lib/pk';

const T0 = Date.parse('2026-12-28T18:00:00.000Z');
const NAMES: Record<string, string> = { me: 'Sen', 'u-a': 'Ada', 'u-b': 'Bora', 'u-c': 'Can', 'u-d': 'Derya', 'u-fan': 'Efe' };
const nameOf = (id: string) => NAMES[id] ?? id;
const done = (over: Partial<ServerPk>) =>
  serverPkSession(
    {
      id: '7',
      room: 'srv-room',
      mode: 'solo',
      status: 'done',
      durationMin: 15,
      startAt: new Date(T0).toISOString(),
      endAt: new Date(T0 + 15 * 60_000).toISOString(),
      participants: ['u-a', 'u-b', 'u-c', 'u-d'],
      red: [],
      blue: [],
      pairs: [],
      ...over,
    } as ServerPk,
    (id) => id,
    0,
    T0 + 16 * 60_000,
  );
const pair = (from: string, to: string, points: number, team: 'red' | 'blue' | null = null) => ({ from, to, team, points, gifts: 1 });

describe('PK sonucu oda sohbetinde', () => {
  test('Normal PK: kazanan, ilk üç kişi ve taç kazandıranlar', () => {
    const line = pkResultLine(done({ pairs: [pair('u-fan', 'u-a', 12_500), pair('u-b', 'u-b', 900), pair('u-fan', 'u-c', 300), pair('u-fan', 'u-d', 100)] }), nameOf);
    assert.equal(line, ['🏆 Normal PK bitti · Kazanan: Ada', '🥇 Ada · 12.5k', '🥈 Bora · 900', '🥉 Can · 300', '🎁 En Çok Atış Yapan: Efe · 12.9k', '👑 En Çok Atışı Alan: Ada · 12.5k'].join('\n'));
  });

  test('Normal PK beraberlik: kazanan yazılmaz, eşitler aynı sırada', () => {
    const line = pkResultLine(done({ pairs: [pair('u-fan', 'u-a', 500), pair('u-fan', 'u-b', 500), pair('u-fan', 'u-c', 100)] }), nameOf)!.split('\n');
    assert.equal(line[0], '🤝 Normal PK bitti · Berabere');
    assert.deepEqual(line.slice(1, 4), ['🥇 Ada · 500', '🥇 Bora · 500', '🥉 Can · 100']);
  });

  test('Takım PK: kazanan takım ve iki skor alt alta', () => {
    const line = pkResultLine(done({ mode: 'team', red: ['u-a'], blue: ['u-b'], pairs: [pair('u-fan', 'u-a', 100, 'red'), pair('u-fan', 'u-b', 2_000, 'blue')] }), nameOf)!.split('\n');
    assert.equal(line[0], '🏆 Takım PK bitti · Kazanan: Mavi Takım');
    assert.deepEqual(line.slice(1, 3), ['🥇 Mavi Takım · 2k', '🥈 Kırmızı Takım · 100'], 'kazanan üstte');
    assert.equal(line.length, 5);
  });

  test('kimse puan almadıysa tek satır', () => {
    assert.equal(pkResultLine(done({}), nameOf), '🏁 Normal PK bitti · Kazanan yok');
    assert.equal(pkResultLine(done({ mode: 'team', red: ['u-a'], blue: ['u-b'] }), nameOf), '🤝 Takım PK bitti · Berabere', 'ekran da 0–0’a berabere der');
  });

  test('bitmemiş ya da iptal edilmiş PK’nın sonucu yok', () => {
    assert.equal(pkResultLine(done({ status: 'cancelled' }), nameOf), null);
  });

  test('sonuç ekranı ve sohbet kazananı aynı yerden okur', () => {
    const src = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
    assert.match(src('src/components/room/pk-result.tsx'), /import \{ duelOf[^}]*\} from '@\/lib\/pk-result-line'/);
    assert.match(src('src/components/room/live-room.tsx'), /pkResultLine\(lastPk, nameOf\)/);
  });
});
