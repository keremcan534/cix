import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { seatWinners, type SeatClaim } from '@/lib/live/seat-claims';

const seats = (n: number, at: Record<number, string> = {}) => Array.from({ length: n }, (_, i) => at[i] ?? null);

describe('seatWinners: iki kişi aynı koltukta', () => {
  test('mikrofonu açık olan çizilir (12 Ara: SanalÂlim konuşuyor, LUCKY STAR sessiz)', () => {
    const here = new Map<string, SeatClaim>([
      ['lucky', { seat: 11, micOn: false, joinedAt: 1_000 }],
      ['sanal', { seat: 11, micOn: true, joinedAt: 9_000 }],
    ]);
    assert.equal(seatWinners(here, seats(12)).get(11), 'sanal');
  });

  test('ikisi de sessizse odaya önce giren, sonra küçük kimlik', () => {
    const a = new Map<string, SeatClaim>([
      ['b', { seat: 3, micOn: false, joinedAt: 2_000 }],
      ['a', { seat: 3, micOn: false, joinedAt: 5_000 }],
    ]);
    assert.equal(seatWinners(a, seats(5)).get(3), 'b');
    const tie = new Map<string, SeatClaim>([
      ['z', { seat: 3, micOn: false, joinedAt: 2_000 }],
      ['y', { seat: 3, micOn: false, joinedAt: 2_000 }],
    ]);
    assert.equal(seatWinners(tie, seats(5)).get(3), 'y');
  });

  test('her telefonda aynı sonuç: liste sırası fark etmez', () => {
    const list: [string, SeatClaim][] = [
      ['p1', { seat: 4, micOn: false, joinedAt: 3_000 }],
      ['p2', { seat: 4, micOn: false, joinedAt: 0 }],
      ['p3', { seat: 4, micOn: false, joinedAt: 1_000 }],
    ];
    const one = seatWinners(new Map(list), seats(6)).get(4);
    const two = seatWinners(new Map([...list].reverse()), seats(6)).get(4);
    assert.equal(one, 'p3');
    assert.equal(two, 'p3');
  });

  test('benim oturduğum koltuk benim ekranımda benim kalır; olmayan koltuk ve koltuksuzlar sayılmaz', () => {
    const here = new Map<string, SeatClaim>([
      ['x', { seat: 2, micOn: true, joinedAt: 1 }],
      ['y', { seat: 9, micOn: true, joinedAt: 1 }],
      ['z', { seat: null, micOn: true, joinedAt: 1 }],
      ['w', { seat: 1, micOn: false, joinedAt: 1 }],
    ]);
    const wins = seatWinners(here, seats(5, { 2: 'me' }));
    assert.equal(wins.has(2), false);
    assert.equal(wins.has(9), false);
    assert.equal(wins.get(1), 'w');
    assert.equal(wins.size, 1);
  });
});
