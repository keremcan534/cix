// Mesajlar: sabitleme ve silme (owners, 13 Dec 2026). A chat deleted on another phone leaves this one too, up to
// the server's line; what came after stays. The screen offers Sabitle / Seç / Sil and a Seç mode with Sil (N).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { dropDeleted, dropKeys, sameRecord } from '@/lib/chat-prefs';
import type { Conversation } from '@/data/mock';

const msg = (sid: number | undefined, fromMe = false) => ({ id: `m${sid ?? 'x'}`, fromMe, text: 'Selam', time: '', ...(sid !== undefined && { sid }) });
const conv = (userId: string, sids: (number | undefined)[], unread = 0): Conversation => ({ id: `c-${userId}`, userId, messages: sids.map((s) => msg(s)), unread });

describe('silinen sohbetler', () => {
  test('silinen satırlar gider; sonra gelen kalır; boş kalan sohbet listeden çıkar', () => {
    const list = [conv('a', [1, 2, 5], 2), conv('b', [3, 4]), conv('c', [6])];
    const out = dropDeleted(list, { a: 2, b: 4 });
    assert.deepEqual(out.map((c) => c.userId), ['a', 'c']);
    assert.deepEqual(out[0].messages.map((m) => m.sid), [5]);
    assert.equal(out[0].unread, 1);
  });
  test('değişiklik yoksa aynı liste döner; gönderilmemiş mesaj kalır', () => {
    const list = [conv('a', [7, undefined])];
    assert.equal(dropDeleted(list, { a: 3 }), list);
    assert.equal(dropDeleted(list, {}), list);
    assert.deepEqual(dropDeleted([conv('a', [1, undefined])], { a: 5 })[0].messages.map((m) => m.sid), [undefined]);
  });
  test('yardımcılar', () => {
    const r = { a: '1', b: '2' };
    assert.equal(dropKeys(r, ['z']), r);
    assert.deepEqual(dropKeys(r, ['a']), { b: '2' });
    assert.ok(sameRecord({ a: '1' }, { a: '1' }));
    assert.ok(!sameRecord({ a: '1' }, { a: '2' }));
  });
});

describe('Mesajlar ekranı', () => {
  const screen = readFileSync(new URL('../src/app/(tabs)/mesajlar.tsx', import.meta.url), 'utf8');
  test('uzun basınca (iPhone’da kaydırınca, tests/swipe-row) Sabitle, Seç, Sil; seçme modunda Tümünü seç ve Sil (N)', () => {
    for (const w of ["'Sohbeti sabitle'", "'Sabitlemeyi kaldır'", "label: 'Seç'", "'Sohbeti sil'", "'Sohbetleri seç'", 'Tümünü seç', 'Sil (${picked.size})', 'onLongPress={ROWS_SWIPE ? undefined : () => onLongPress(conv.userId)}'])
      assert.ok(screen.includes(w), w);
  });
  test('sabitlenenler üstte (Yakınlık sırası hariç)', () => {
    // The rule itself is lib/chat-list (tests/chat-list.test.ts); the screen sorts its rows through it.
    assert.match(screen, /chatListRows\(visibleConvs, filter, chatPins,/);
    const rule = readFileSync(new URL('../src/lib/chat-list.ts', import.meta.url), 'utf8');
    assert.match(rule, /filter !== 'intimacy' && Object\.keys\(pins\)\.length/);
  });
});
