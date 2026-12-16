// Rütbe Emojileri on the phone (lib/rank-emoji-core, lib/live/room-bus): the app's list equals the server's
// (server/api/rank-catalog.mjs RANK_EMOJI), the server's answer is read defensively, a room drops a Rütbe emoji a
// phone sent and takes only the server's packet.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { RANK_EMOJI } from '@/data/rank';
import { hasRankEmoji, isRankEmojiId, lockText, parseRankEmoji } from '@/lib/rank-emoji-core';
import { parseServerRankEmoji, parseSignal } from '@/lib/live/room-bus';

import * as server from '../../server/api/rank-catalog.mjs';

const answer = (over: Record<string, unknown> = {}) => ({
  tier: 2,
  status: 'available',
  quota: 6,
  emoji: RANK_EMOJI.map((e, i) => ({ ...e, art: `https://api.example/api/fx/art/rank-emoji/${e.id}.webp`, minTier: [1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5][i], minTierName: ['Şövalye', 'Vikont', 'Kont', 'Markiz', 'Dük'][[1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5][i] - 1], open: i < 6 })),
  ...over,
});

describe('Rütbe Emojileri', () => {
  test('uygulamanın listesi sunucununkiyle aynı (sıra, ad, emoji)', () => {
    assert.deepEqual(RANK_EMOJI, server.RANK_EMOJI.map((e: object) => ({ ...e })));
    assert.equal(RANK_EMOJI.length, 20);
  });

  test('sunucunun yanıtı: açık olanlar, kilitlinin kademesi; bozuk kayıt kilitli kalır', () => {
    const l = parseRankEmoji(answer())!;
    assert.equal(l.tier, 2);
    assert.equal(l.emoji.filter((e) => e.open).length, 6);
    assert.equal(lockText(l.emoji[6]), 'Kont ve üzeri rütbelerde açılır');
    const bad = answer();
    (bad.emoji as Record<string, unknown>[])[0] = { id: 'rutbe-kalkan', art: 'javascript:alert(1)', minTier: 9, open: 'evet' };
    const b = parseRankEmoji(bad)!;
    assert.deepEqual([b.emoji[0].art, b.emoji[0].minTier, b.emoji[0].open, b.emoji[0].name], [null, null, false, 'Şövalye Kalkanı']);
    assert.equal(lockText(b.emoji[0]), 'Şu an hiçbir rütbede açık değil');
    assert.equal(parseRankEmoji(null), null);
    assert.equal(parseRankEmoji({ emoji: 'x' }), null);
    assert.equal(parseRankEmoji({ emoji: [] }), null, 'resimsiz liste sekme açmaz');
  });

  test('odada: telefonun gönderdiği rütbe emojisi tanınır (düşürülür), sunucunun paketi alınır', () => {
    assert.ok(isRankEmojiId('rutbe-tac'));
    assert.ok(!isRankEmojiId('duygu-kahkaha'));
    assert.ok(hasRankEmoji('⟦rutbe-gul⟧'));
    assert.ok(hasRankEmoji('selam ⟦rutbe-gul⟧'));
    assert.ok(!hasRankEmoji('⟦duygu-kahkaha⟧ rutbe-gul'));
    assert.deepEqual(parseServerRankEmoji({ type: 'rankEmoji', id: 'rutbe-gul', from: 'u1', seat: true }), { from: 'u1', msg: { t: 'rankEmoji', id: 'rutbe-gul', seat: true } });
    assert.equal(parseServerRankEmoji({ type: 'rankEmoji', id: 'Rutbe Gul', from: 'u1' }), null);
    assert.equal(parseServerRankEmoji({ type: 'rankEmoji', id: 'rutbe-gul' }), null);
    // A phone can't send the server's kind.
    assert.equal(parseSignal({ t: 'rankEmoji', id: 'rutbe-gul', seat: true }), null);
  });
});
