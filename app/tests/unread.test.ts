/// <reference types="node" />
// The Mesajlar tab badge counts the same chats the list shows: a blocked person's unread messages are left out,
// otherwise the badge could never be cleared.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { familyRow, unreadTotal } from '@/lib/unread';

describe('Mesajlar rozeti', () => {
  const convs = [
    { userId: 'a', unread: 3 },
    { userId: 'b', unread: 2 },
    { userId: 'c', unread: 0 },
  ];

  test('tüm okunmamışları toplar', () => {
    assert.equal(unreadTotal(convs, new Set()), 5);
  });

  test('engellenen kişinin okunmamışlarını saymaz', () => {
    assert.equal(unreadTotal(convs, new Set(['a'])), 2);
    assert.equal(unreadTotal([{ userId: 'a', unread: 3 }], new Set(['a'])), 0);
  });
});

describe('Mesajlar: aile sohbeti satırı', () => {
  test('okunmamış mesaj kırmızı +1, +2, +3 ve nazik bir yazıyla; okununca ailenin adı', () => {
    assert.deepEqual(familyRow('Yıldızlar', 1), { badge: '+1', text: 'Ailen seni bekliyor · 1 yeni mesaj' });
    assert.deepEqual(familyRow('Yıldızlar', 3), { badge: '+3', text: 'Ailen seni bekliyor · 3 yeni mesaj' });
    assert.deepEqual(familyRow('Yıldızlar', 0), { badge: null, text: 'Yıldızlar' });
  });
  test('sunucu en çok 99 sayar: 99 ve üstü +99', () => {
    assert.equal(familyRow('Yıldızlar', 99).badge, '+99');
    assert.equal(familyRow('Yıldızlar', 140).badge, '+99');
  });
});
