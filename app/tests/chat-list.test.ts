/// <reference types="node" />
// Mesajlar listesi kaydırırken kendiliğinden zıplıyordu (16 Dec 2026, Android, bir odadayken): oda olayları uygulamanın
// ortak durumunu saniyede birkaç kez değiştiriyor, ekran her seferinde yeniden çiziliyor ve listeye her seferinde yeni
// satır dizisi, yeni işlevler, yeni stil nesneleri veriliyordu; liste de bütün satırlarını yeniden çiziyordu. Artık
// listeye giden her şey, gösterdiği bir şey değişmedikçe aynı kalıyor.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { chatListRows, visibleChats, type ChatListLookups } from '@/lib/chat-list';
import { keepSet } from '@/lib/owned-extras';
import type { Conversation } from '@/data/mock';

const conv = (userId: string, time = '12:00'): Conversation => ({ id: `c-${userId}`, userId, unread: 0, messages: [{ id: `m-${userId}`, fromMe: true, text: 'Selam', time }] });
const on = (points: Record<string, number> = {}, online: string[] = [], today: string[] = []): ChatListLookups => ({
  heartPoints: (id) => points[id] ?? 0,
  online: (id) => online.includes(id),
  today: (c) => today.includes(c.userId),
});

describe('Mesajlar satırları', () => {
  const list = [conv('a'), conv('b'), conv('c'), conv('d')];

  test('engellenen yoksa aynı dizi döner (liste yeniden çizilmez)', () => {
    assert.equal(visibleChats(list, new Set()), list);
    assert.equal(visibleChats(list, new Set(['x'])), list);
    assert.deepEqual(visibleChats(list, new Set(['b'])).map((c) => c.userId), ['a', 'c', 'd']);
  });

  test('Hepsi: sıra korunur, sabitlenen en üstte (en yeni sabitleme önce)', () => {
    assert.equal(chatListRows(list, 'all', {}, on()), list);
    const pins = { c: '2026-12-13T10:00:00Z', d: '2026-12-14T10:00:00Z' };
    assert.deepEqual(chatListRows(list, 'all', pins, on()).map((c) => c.userId), ['d', 'c', 'a', 'b']);
  });

  test('Sıcaklık puana göre; sabitleme sırayı bozmaz', () => {
    const rows = chatListRows(list, 'intimacy', { a: '2026-12-14T10:00:00Z' }, on({ b: 5, c: 9 }));
    assert.deepEqual(rows.map((c) => c.userId), ['c', 'b', 'a', 'd']);
  });

  test('Çevrimiçi ve Bugün süzer', () => {
    assert.deepEqual(chatListRows(list, 'online', {}, on({}, ['b', 'd'])).map((c) => c.userId), ['b', 'd']);
    assert.deepEqual(chatListRows(list, 'today', {}, on({}, [], ['a'])).map((c) => c.userId), ['a']);
  });
});

describe('Takip ve engel listeleri', () => {
  test('aynı liste gelince aynı küme kalır; değişince yenisi', () => {
    const had = new Set(['1', '2']);
    assert.equal(keepSet(had, ['2', '1']), had);
    const next = keepSet(had, ['1', '3']);
    assert.notEqual(next, had);
    assert.deepEqual([...next], ['1', '3']);
  });
});

describe('Mesajlar ekranının listeleri', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/app/(tabs)/mesajlar.tsx'), 'utf8');
  const lists = [...src.matchAll(/<FlatList\b([\s\S]*?)\/>/g)].map((m) => m[1]);

  test('üç liste var (Mesajlar, Arkadaşlarım, Aramalar)', () => {
    assert.equal(lists.length, 3);
  });

  test('listelere her çizimde yeni nesne ya da işlev verilmez', () => {
    for (const props of lists) {
      // An inline arrow, object, array or element in a prop is a new value on every redraw of the screen.
      for (const m of props.matchAll(/(\w+)=\{([^}]*)/g)) {
        const [, name, value] = m;
        assert.doesNotMatch(value, /=>|^\s*[[{<]|^\s*\(/, `${name} her çizimde yeni bir değer alıyor: ${value.trim()}`);
      }
    }
  });

  test('satırlar ve başlık önbellekte tutulur', () => {
    assert.match(src, /const convs = useMemo\(/);
    assert.match(src, /const messagesHeader = useMemo\(/);
    assert.match(src, /const renderChat = useCallback\(/);
    assert.match(src, /const friends = useMemo\(/);
    assert.match(src, /const calls: CallRowData\[\] = useMemo\(/);
  });
});
