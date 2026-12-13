import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { seatHeal, seatWinners, type SeatClaim } from '@/lib/live/seat-claims';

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

describe('seatHeal: telefon kendi koltuğunu sunucununkiyle düzeltir', () => {
  const G = 4_000;
  test('13 Ara: MEYRA 2 numarada sanıyor, sunucu onu indirmiş; 4 sn sonra telefon da indirir', () => {
    let h = seatHeal(2, null, { since: 0, lastWrite: 0, now: 10_000, graceMs: G });
    assert.deepEqual(h, { act: 'wait', since: 10_000 });
    h = seatHeal(2, null, { since: h.since, lastWrite: 0, now: 12_000, graceMs: G });
    assert.equal(h.act, 'wait');
    h = seatHeal(2, null, { since: h.since, lastWrite: 0, now: 14_000, graceMs: G });
    assert.deepEqual(h, { act: 'adopt', since: 0 });
  });
  test('yönetici taşıdıysa telefon yeni koltuğa geçer', () => {
    assert.equal(seatHeal(2, 5, { since: 1, lastWrite: 0, now: 10_000, graceMs: G }).act, 'adopt');
  });
  test('kendi yazdığım daha yeniyse bekler (cevabı yolda)', () => {
    assert.deepEqual(seatHeal(3, null, { since: 1, lastWrite: 9_000, now: 10_000, graceMs: G }), { act: 'wait', since: 1 });
  });
  test('koltukta değilim ama sunucu beni oturtmuş görüyor: inişimi yeniden gönderir', () => {
    assert.equal(seatHeal(null, 4, { since: 1, lastWrite: 0, now: 10_000, graceMs: G }).act, 'push');
  });
  test('aynıysa hiçbir şey yapmaz ve sayaç sıfırlanır', () => {
    assert.deepEqual(seatHeal(4, 4, { since: 5, lastWrite: 0, now: 10_000, graceMs: G }), { act: 'none', since: 0 });
  });
});
