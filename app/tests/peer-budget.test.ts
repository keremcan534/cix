/// <reference types="node" />
// What one phone may send to the others in a room (lib/live/peer-budget): a flood from a modified app is dropped on
// arrival, a person typing and tapping never notices, and server packets have no budget.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { MAX_PEER_PACKET, newPeerBudget } from '@/lib/live/peer-budget';

describe('Odada telefondan telefona gelen paketler', () => {
  test('bir saniyede 500 sohbet satırı: yalnız birkaçı gösterilir, başkası etkilenmez', () => {
    const take = newPeerBudget();
    const t0 = 1_000_000;
    let shown = 0;
    for (let i = 0; i < 500; i++) if (take('flood', 'chat', t0 + i * 2)) shown++;
    assert.ok(shown >= 5 && shown <= 7, `gösterilen: ${shown}`);
    assert.equal(take('someone', 'chat', t0 + 1000), true, 'başka kişinin satırı gelir');
    let reacts = 0;
    for (let i = 0; i < 500; i++) if (take('flood', 'react', t0 + i * 2)) reacts++;
    assert.ok(reacts <= 11, `emoji: ${reacts}`);
  });

  test('insan hızı: saniyede bir satır, art arda birkaç satır her zaman geçer', () => {
    const take = newPeerBudget();
    const t0 = 5_000_000;
    for (let i = 0; i < 5; i++) assert.equal(take('a', 'chat', t0 + i * 100), true, `art arda ${i + 1}. satır`);
    for (let i = 0; i < 60; i++) assert.equal(take('a', 'chat', t0 + 2_000 + i * 1_000), true, `dakikada 60 satır: ${i}`);
    for (let i = 0; i < 8; i++) assert.equal(take('a', 'react', t0 + i * 50), true, 'emoji yağmuru başı');
  });

  test('sunucunun paketleri (hediye, efekt) sayılmaz; paket boyu sınırı uygulamanın en uzun satırından büyük', () => {
    const take = newPeerBudget();
    for (let i = 0; i < 100; i++) assert.equal(take('gifter', 'gift', 0), true);
    for (let i = 0; i < 100; i++) assert.equal(take('gifter', 'fx', 0), true);
    // A 300-character line of 4-byte emoji with its JSON around it still fits.
    const longest = new TextEncoder().encode(JSON.stringify({ t: 'chat', text: '😀'.repeat(300) })).byteLength;
    assert.ok(longest < MAX_PEER_PACKET, `${longest}`);
  });
});
