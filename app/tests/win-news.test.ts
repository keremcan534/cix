/// <reference types="node" />
// Kazanç duyurusu on the phone (lib/win-news-core, lib/live/win-news, lib/broadcast; server/api/win-news.mjs): the line
// event read defensively (a hidden name is "Bir kullanıcı", anything malformed is left out), each announcement once,
// one person's waiting wins of one gift merged, a global gift ahead of the waiting wins, at most 6 waiting.
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { announceGlobal, announceWin, clearWinNews, getWinNews, NEWS_TTL_MS } from '@/lib/broadcast';
import { globalGiftOfLine, type GlobalGift } from '@/lib/global-gift-core';
import type { LineEvent } from '@/lib/live/line-events';
import { takeWinEvent } from '@/lib/live/win-news';
import { winBlocked, winOfLine, winText, winWhat } from '@/lib/win-news-core';

const DENIZ = '11111111-1111-4111-8111-111111111111';
const ECE = '22222222-2222-4222-8222-222222222222';
const ROOM = '33333333-3333-4333-8333-333333333333';
let n = 0;
const gift = (over: Record<string, unknown> = {}) => ({
  type: 'win',
  id: `l${++n}`,
  kind: 'gift',
  from: { id: DENIZ, name: 'Deniz', avatar: 'https://api.test/api/media/f/avatar/d.jpg' },
  gift: { id: 'lk3', name: 'Altın Nal', emoji: '🧲', icon: null },
  game: null,
  mult: 100,
  coins: 50_000,
  level: null,
  room: { id: ROOM, title: 'Gece Sohbeti' },
  ...over,
});
const rocket = (over: Record<string, unknown> = {}) => ({ type: 'win', id: `r${++n}`, kind: 'rocket', from: null, gift: null, game: null, mult: null, coins: 0, level: 3, room: { id: ROOM, title: 'Gece Sohbeti' }, ...over });
const globalGift = (): GlobalGift => globalGiftOfLine({ type: 'global_gift', id: ++n, from: { id: ECE, name: 'Ece' }, to: { id: DENIZ, name: 'Deniz' }, gift: { id: 'g6', name: 'Roket', emoji: '🚀' }, count: 1, room: null })!;

describe('Kazanç duyurusu: olay', () => {
  test('hediye, oyun ve roket okunur; sözler', () => {
    const w = winOfLine(gift())!;
    assert.deepEqual([w.kind, w.from, w.gift?.name, w.mult, w.coins, w.room?.title], ['gift', { id: DENIZ, name: 'Deniz', avatar: 'https://api.test/api/media/f/avatar/d.jpg' }, 'Altın Nal', 100, 50_000, 'Gece Sohbeti']);
    assert.equal(winWhat(w), 'Altın Nal ×100');
    assert.equal(winText(w), 'Deniz kazandı: Altın Nal ×100, 50.000 jeton, Gece Sohbeti odasında');
    const g = winOfLine(gift({ id: 'gacme:t1', kind: 'game', gift: null, game: { name: 'Yıldız Slot', icon: 'https://cdn.test/s.png' }, mult: null, coins: 250_000, room: null }))!;
    assert.deepEqual([g.kind, g.game, g.mult], ['game', { name: 'Yıldız Slot', icon: 'https://cdn.test/s.png' }, null]);
    assert.equal(winText(g), 'Deniz kazandı: Yıldız Slot, 250.000 jeton');
    const r = winOfLine(rocket())!;
    assert.deepEqual([r.kind, r.level, r.from], ['rocket', 3, null]);
    assert.equal(winText(r), 'Gece Sohbeti odasında 3. seviye roket patladı');
  });
  test('gizli ad "Bir kullanıcı", fotoğrafsız; bozuk olan atlanır', () => {
    assert.deepEqual(winOfLine(gift({ from: { id: null, name: null, avatar: null } }))!.from, { id: null, name: 'Bir kullanıcı' });
    assert.equal(winOfLine(gift({ from: { id: DENIZ, name: 'Deniz', avatar: 'http://x/a.jpg' } }))!.from?.avatar, undefined, 'https olmayan foto');
    for (const bad of [gift({ coins: 0 }), gift({ coins: -5 }), gift({ id: 42 }), gift({ gift: { id: 'x y', name: 'X' } }), gift({ kind: 'casino' }), rocket({ level: 9 }), rocket({ room: null }), { type: 'global_gift' }]) {
      assert.equal(winOfLine(bad), null, JSON.stringify(bad));
    }
    assert.equal(winBlocked(winOfLine(gift())!, new Set([DENIZ])), true);
    assert.equal(winBlocked(winOfLine(rocket())!, new Set([DENIZ])), false);
  });
});

describe('Kazanç duyurusu: bant sırası', () => {
  beforeEach(() => clearWinNews());

  test('her duyuru bir kez (hat yeniden bağlansa da)', () => {
    const e = gift() as unknown as LineEvent;
    assert.equal(takeWinEvent(e), true);
    assert.equal(takeWinEvent(e), true);
    assert.equal(takeWinEvent({ type: 'message' }), false);
    assert.equal(getWinNews().length, 1);
  });

  test('bekleyen aynı kişi ve hediye birleşir: jeton toplanır, en büyük kat kalır; gösterilen birleşmez; gizli ad birleşmez', () => {
    announceWin(winOfLine(rocket())!); // showing
    announceWin(winOfLine(gift({ mult: 50, coins: 25_000 }))!);
    announceWin(winOfLine(gift({ mult: 200, coins: 100_000 }))!);
    const q = getWinNews();
    assert.equal(q.length, 2);
    assert.deepEqual([q[1].win?.coins, q[1].win?.mult, q[1].win?.wins], [125_000, 200, 2]);
    // The one showing takes nothing in: a new one waits after it.
    clearWinNews();
    announceWin(winOfLine(gift())!);
    announceWin(winOfLine(gift())!);
    assert.equal(getWinNews().length, 2);
    const hidden = { from: { id: null, name: null } };
    announceWin(winOfLine(gift(hidden))!);
    announceWin(winOfLine(gift(hidden))!);
    assert.equal(getWinNews().length, 4, 'gizli adlar ayrı');
  });

  test('global hediye bekleyen kazançların önüne geçer, gösterilenin önüne geçmez; çakışma yok, tek tek', () => {
    announceWin(winOfLine(gift())!);
    announceWin(winOfLine(rocket())!);
    announceGlobal(globalGift());
    announceGlobal(globalGift());
    assert.deepEqual(
      getWinNews().map((x) => (x.global ? 'global' : x.win?.kind)),
      ['gift', 'global', 'global', 'rocket'],
    );
  });

  test('en çok 6 bekler: önce en eski bekleyen kazanç düşer; gösterilen kalır', () => {
    announceWin(winOfLine(gift({ from: { id: ECE, name: 'Ece' } }))!);
    announceGlobal(globalGift());
    for (let i = 0; i < 6; i++) announceWin(winOfLine(rocket({ level: (i % 5) + 1 }))!);
    const q = getWinNews();
    assert.equal(q.length, 6);
    assert.equal(q[0].win?.from?.name, 'Ece', 'gösterilen');
    assert.ok(q[1].global, 'global kalır');
    assert.deepEqual(q.slice(2).map((x) => x.win?.level), [3, 4, 5, 1], 'en eski iki roket düştü');
  });

  test('bayat: sırası geldiğinde 30 saniyeden eskiyse atlanır (bant bileşeni), birleşen yenilenir', () => {
    assert.equal(NEWS_TTL_MS, 30_000);
    announceWin(winOfLine(rocket())!);
    announceWin(winOfLine(gift())!);
    const first = getWinNews()[1].at;
    const old = Date.now;
    Date.now = () => first + 20_000;
    try {
      announceWin(winOfLine(gift())!);
    } finally {
      Date.now = old;
    }
    assert.equal(getWinNews()[1].at, first + 20_000, 'birleşince zamanı yenilenir');
  });
});
