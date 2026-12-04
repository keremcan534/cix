/// <reference types="node" />
// The device save stays small enough to be read back (lib/save-fit): Android can't read a value above about 2 MB,
// and a save that can't be read starts the app signed out with every setting gone.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { FIT_MESSAGES, SAVE_LIMIT, fitSave } from '@/lib/save-fit';

const chat = (k: number, messages: number) => ({
  id: `c${k}`,
  userId: `u${k}`,
  messages: Array.from({ length: messages }, (_, i) => ({
    id: `m${k}-${i}`,
    fromMe: i % 2 === 0,
    text: 'Merhaba, bugün odaya gelecek misin? Akşam PK var, şimdiden haber vereyim dedim.',
    time: '',
    // Chat k's last message is k minutes after the start: higher k is newer.
    at: new Date(Date.UTC(2026, 10, 1) + k * 60_000 - (messages - i) * 1_000).toISOString(),
    sid: k * 1_000 + i,
  })),
});

describe('Cihaz kaydı boyutu', () => {
  test('200 sohbet × 200 mesaj: kayıt sınırın altında kalır, en yeni sohbetler kalır', () => {
    const state = { loggedIn: true, coins: 5, settings: { a: 1 }, conversations: Array.from({ length: 200 }, (_, k) => chat(k, 200)) };
    // Before: one value of several MB, which Android can't read back.
    assert.ok(JSON.stringify(state).length > 3 * SAVE_LIMIT);
    const text = fitSave(state);
    assert.ok(text.length <= SAVE_LIMIT, `${text.length}`);
    const back = JSON.parse(text) as typeof state;
    assert.equal(back.loggedIn, true);
    assert.deepEqual(back.settings, { a: 1 });
    assert.ok(back.conversations.length > 50, `${back.conversations.length}`);
    assert.ok(back.conversations.every((c) => c.messages.length === FIT_MESSAGES));
    // The newest chats are the ones kept, in their own order, each with its newest messages.
    const ids = back.conversations.map((c) => Number(c.id.slice(1)));
    assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
    assert.equal(ids[ids.length - 1], 199);
    assert.equal(ids[0], 200 - ids.length);
    assert.equal(back.conversations[0].messages[FIT_MESSAGES - 1].sid, ids[0] * 1_000 + 199);
  });

  test('küçük kayıt olduğu gibi yazılır', () => {
    const state = { loggedIn: true, conversations: [chat(1, 300), chat(2, 3)] };
    assert.equal(fitSave(state), JSON.stringify(state));
    assert.equal(fitSave(null), 'null');
    // Too big for other reasons and no chats to cut: written as it is.
    assert.equal(fitSave({ ledger: 'x'.repeat(50) }, 20), JSON.stringify({ ledger: 'x'.repeat(50) }));
  });
});
