// API oyunları (lib/api-games-core): the server's answers read defensively, only https opened; and the app's own games
// stay out of the app (Kasım 2026, the owners: "APK'dan oyunları çıkar, Şanslı dahil hepsi").
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';

import { NO_GAMES, isLobby, mayNavigate, parseApiGames, parseApiLaunch, safeUrl } from '@/lib/api-games-core';

const SRC = resolve(import.meta.dirname, '../src');
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));

describe('API oyunları: sunucunun cevabı', () => {
  test('liste okunur; bozuk oyun bırakılır, aynı oyun bir kez', () => {
    const r = parseApiGames({
      games: [
        { id: 'acme-1', name: 'Kule', icon: 'https://cdn.acme.example/k.png', category: 'Bulmaca', provider: 'acme', orientation: 'landscape', chance: false, money: false, needLevel: 0, locked: false },
        { id: 'acme-2', name: 'Çark', icon: 'http://cdn.acme.example/c.png', needLevel: 2, locked: true },
        { id: 'acme-1', name: 'Kule tekrar' },
        { id: '', name: 'Adsız' },
        { name: 'Kimliksiz' },
        'bozuk',
        null,
      ],
      gameCoins: 120,
      coins: -5,
    });
    assert.deepEqual(
      r.games.map((g) => [g.id, g.name, g.icon, g.orientation, g.chance, g.money, g.needLevel, g.locked]),
      [
        ['acme-1', 'Kule', 'https://cdn.acme.example/k.png', 'landscape', false, false, 0, false],
        // http icon is dropped; unknown chance and money are taken as yes (the stricter notes show).
        ['acme-2', 'Çark', null, 'portrait', true, true, 2, true],
      ],
    );
    assert.equal(r.gameCoins, 120);
    assert.equal(r.coins, null);
  });

  test('beklenmeyen cevapta oyun yok', () => {
    for (const v of [null, undefined, 'x', 42, [], {}, { games: 'çok' }]) assert.deepEqual(parseApiGames(v), NO_GAMES);
    const many = { games: Array.from({ length: 150 }, (_, i) => ({ id: `g${i}`, name: `Oyun ${i}` })) };
    assert.equal(parseApiGames(many).games.length, 100);
  });

  test('yalnız https adresi açılır', () => {
    assert.equal(parseApiLaunch({ url: 'https://play.acme.example/?token=abc', expiresAt: '2026-11-28T12:00:00Z', orientation: 'landscape' })?.orientation, 'landscape');
    assert.equal(parseApiLaunch({ url: 'https://play.acme.example/' })?.expiresAt, null);
    for (const url of ['http://play.acme.example/', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'intent://x', '', 5, null])
      assert.equal(parseApiLaunch({ url }), null, String(url));
    assert.equal(safeUrl('https://a.example/' + 'x'.repeat(5000)), null, 'çok uzun adres');
    assert.equal(mayNavigate('https://other.example/page'), true);
    assert.equal(mayNavigate('market://details?id=x'), false);
    assert.equal(mayNavigate('tel:123'), false);
    // The server's {lobby} (game-providers.mjs, similarclub://oyunlar): the game screen closes.
    assert.equal(isLobby('similarclub://oyunlar'), true);
    assert.equal(isLobby('https://similarclub.example/oyunlar'), false);
  });
});

describe('Uygulamanın kendi oyunları APK’da yok', () => {
  test('oyun klasörleri ve modülleri yok', () => {
    for (const p of ['components/games', 'lib/bilye', 'lib/room-games', 'lib/games.ts', 'lib/lucky.ts', 'lib/casino-odds.ts', 'lib/wheel.ts', 'data/wheel.ts', 'lib/live/casino.ts', 'lib/live/lucky.ts', 'lib/live/rocket-live.ts', 'lib/live/room-table.ts', 'data/games.ts', 'app/cark.tsx', 'app/lucky-yonetimi.tsx', 'app/oyun-yonetimi.tsx'])
      assert.ok(!existsSync(join(SRC, p)), p);
    assert.ok(!existsSync(resolve(SRC, '../assets/games')) && !existsSync(resolve(SRC, '../assets/sfx')), 'oyun görselleri ve sesleri');
  });

  test('hiçbir ekran oyun sunucusu uçlarını çağırmaz', () => {
    // Oyun Salonu, Yörünge, Rüzgâr Gülü, Şanslı hediye (not Şanslı çanta: /api/lucky-bags) and the room tables; the
    // live line's game news.
    const banned = /['`]\/api\/(casino|wheel|lucky)(['`/?])|\/api\/rooms\/table|[?&](wins|rocket)=1/;
    for (const f of walk(SRC).filter((x) => /\.(ts|tsx)$/.test(x))) assert.doesNotMatch(readFileSync(f, 'utf8'), banned, f);
  });

  test('hediye panelinde Şanslı rafı, odada oyun menüsü yok', () => {
    const sheet = read('components/room/gift-sheet.tsx');
    assert.doesNotMatch(sheet, /key: 'lucky'|onSendLucky|Şanslı'/);
    const room = read('components/room/live-room.tsx');
    assert.doesNotMatch(room, /Oyun Salonu'|Oda Oyunları|Rüzgâr Gülü'|GamePanel|sendLuckyGift/);
    // The room menu lists API games when the server has any, and opens them on their own screen.
    assert.match(room, /title: 'Oyunlar'/);
    assert.match(room, /pathname: '\/oyun'/);
  });

  test('oyun ekranı yalnız sunucunun verdiği adresi açar, dosya ve başka uygulama yok', () => {
    const view = read('components/api-game-view.tsx');
    for (const p of ["originWhitelist={['https://*']}", 'return mayNavigate(r.url);', 'allowFileAccess={false}', 'mixedContentMode="never"', 'setSupportMultipleWindows={false}'])
      assert.ok(view.includes(p), p);
  });
});
