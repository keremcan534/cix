// API oyunları (lib/api-games-core, lib/remote-config): the server's answers read defensively, only https opened;
// nothing of the games shows unless the server says they are on; TingU's page bridge: only its own calls are heard.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import vm from 'node:vm';

import { BRIDGE_JS, GAME_CALLS, NO_GAMES, appEventJs, gameCallOf, isLobby, isSplashGone, leavesApp, mayNavigate, parseApiGames, parseApiLaunch, safeUrl, stageOf, vibrateMs } from '@/lib/api-games-core';
import { EMPTY_CONFIG, parseConfig } from '@/lib/remote-config';

const SRC = resolve(import.meta.dirname, '../src');
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');

describe('API oyunları: sunucunun cevabı', () => {
  test('liste okunur; bozuk oyun bırakılır, aynı oyun bir kez; http ikon yok', () => {
    const r = parseApiGames({
      games: [
        { id: 'tingu-20004', name: 'Zeus The Thunderer', icon: 'https://static.tingu.net/icons/zeus.png', category: 'slot', provider: 'TingU', orientation: 'portrait', money: true, needLevel: 10, locked: true },
        { id: 'tingu-20005', name: 'Teen Patti', icon: 'http://static.tingu.net/t.png' },
        { id: 'tingu-20004', name: 'Tekrar' },
        { name: 'kimliksiz' },
        'çöp',
      ],
      gameCoins: 0,
      coins: 2500,
    });
    assert.deepEqual(
      r.games.map((g) => [g.id, g.icon, g.locked, g.needLevel]),
      [
        ['tingu-20004', 'https://static.tingu.net/icons/zeus.png', true, 10],
        ['tingu-20005', null, false, 0],
      ],
    );
    assert.equal(r.coins, 2500);
    assert.deepEqual(parseApiGames(null), NO_GAMES);
    assert.deepEqual(parseApiGames({ games: 'x' }), NO_GAMES);
  });

  test('Gecenin oyunu: sunucunun seçtiği, listede yoksa ya da eski sunucuda yok; vitrinde başta, bir kez, en çok 3', () => {
    const g = (id: string, category = 'slot') => ({ id, name: id, category });
    const games = [g('a'), g('b'), g('c', 'masa'), g('d', 'kart'), g('e', 'arcade')];
    assert.equal(parseApiGames({ games, night: 'b' }).night, 'b');
    for (const night of [undefined, null, 'yok', 7, {}]) assert.equal(parseApiGames({ games, night }).night, null, String(night));
    const [a, b, c, d, e] = parseApiGames({ games }).games;
    const ids = (shelves: (typeof a)[][], night: string | null) => stageOf(shelves, night).map((x) => x.id);
    const all = [[a, b], [c], [d], [e]];
    assert.deepEqual(ids(all, 'b'), ['b', 'a', 'c']);
    assert.deepEqual(ids(all, 'a'), ['a', 'c', 'd'], 'iki kez çıkmaz');
    assert.deepEqual(ids(all, null), ['a', 'c', 'd'], 'eski sunucu: rafların ilkleri');
    assert.deepEqual(ids([[c]], 'b'), ['c'], 'seçili rafta değilse o rafın ilki');
    assert.deepEqual(ids([], 'b'), []);
  });

  test('odadaki simge: adı ve resmi sunucudan, resimsiz ya da eksikse yok; listede sayılmaz', () => {
    const inRoom = { id: 'x', name: 'Oda oyunu', icon: 'https://a.test/i.webp', orientation: 'portrait' };
    const r = parseApiGames({ games: [], inRoom });
    assert.deepEqual(r.inRoom, { id: 'x', name: 'Oda oyunu', icon: 'https://a.test/i.webp' });
    assert.equal(r.games.length, 0);
    for (const bad of [undefined, null, 'x', [], { ...inRoom, id: 7 }, { ...inRoom, name: ' ' }, { ...inRoom, icon: null }, { ...inRoom, icon: 'http://a.test/i.webp' }])
      assert.equal(parseApiGames({ games: [], inRoom: bad }).inRoom, null, JSON.stringify(bad));
  });

  test('açılış: yalnız https adres; dönüş bağlantısı oyunu kapatır', () => {
    assert.equal(parseApiLaunch({ url: 'https://h5-demo.tingu.net/zeus/index.html?token=a', expiresAt: '2026-12-12T18:00:00Z' })?.url, 'https://h5-demo.tingu.net/zeus/index.html?token=a');
    for (const url of ['http://h5-demo.tingu.net/', 'javascript:alert(1)', 'file:///etc/passwd', 'intent://x', 42]) assert.equal(parseApiLaunch({ url }), null, String(url));
    assert.equal(safeUrl('https://x'), 'https://x/');
    assert.equal(mayNavigate('market://details?id=x'), false);
    assert.equal(isLobby('similarclub://oyunlar'), true);
    // A frame inside the game: its own pages load, an address that opens another app doesn't.
    for (const u of ['https://a.b/c', 'about:blank', 'about:srcdoc', 'data:text/html,x', 'blob:https://a.b/1', '']) assert.equal(leavesApp(u), false, u);
    for (const u of ['tel:155', 'market://details?id=x', 'intent://x#Intent;end', 'sms:1', 'whatsapp://send']) assert.equal(leavesApp(u), true, u);
  });

  test('oyunlar sunucudan açılmadıkça yok (Şanslı hediye gibi): yalnız gerçek true açar', () => {
    assert.equal(EMPTY_CONFIG.games, false);
    assert.equal(parseConfig({}).games, false);
    assert.equal(parseConfig({ games: 1 }).games, false);
    assert.equal(parseConfig({ games: true }).games, true);
  });
});

describe('API oyunları: TingU köprüsü', () => {
  /** BRIDGE_JS run in a page-like sandbox; what it posts to the app. */
  const page = () => {
    const sent: string[] = [];
    const window: Record<string, any> = { ReactNativeWebView: { postMessage: (s: string) => sent.push(s) } };
    vm.runInNewContext(BRIDGE_JS, { window, JSON });
    return { window, sent };
  };

  test('Android, iOS ve Flutter yolu aynı mesaja varır; iki kez konsa da bir kez kurulur', () => {
    const { window, sent } = page();
    window.sgame_inside.showRecharge(true);
    window.webkit.messageHandlers.closeGame.postMessage(null);
    window.sgame_flutter.postMessage(JSON.stringify({ methodName: 'updateAppCoin', params: '{"balance":900}' }));
    window.sgame_inside.eventVibrat(80);
    assert.deepEqual(
      sent.map((s) => gameCallOf(s)),
      [
        { call: 'showRecharge', arg: true },
        { call: 'closeGame', arg: null },
        { call: 'updateAppCoin', arg: { balance: 900 } },
        { call: 'eventVibrat', arg: 80 },
      ],
    );
    const first = window.sgame_inside;
    vm.runInNewContext(BRIDGE_JS, { window, JSON });
    assert.equal(window.sgame_inside, first);
    assert.deepEqual(Object.keys(first).sort(), [...GAME_CALLS].sort());
  });

  test('bilinmeyen çağrı ve bozuk mesaj duyulmaz', () => {
    for (const data of ['{"methodName":"openUrl","params":"https://x"}', 'çöp', '{}', 5, 'x'.repeat(30_000)]) assert.equal(gameCallOf(data), null, String(data).slice(0, 30));
  });

  test('titreşim 10–1000 ms; sayı değilse yok', () => {
    assert.deepEqual([vibrateMs(80), vibrateMs('3'), vibrateMs(99_999), vibrateMs({ time: 200 }), vibrateMs('abc'), vibrateMs(0)], [80, 10, 1000, 200, 0, 0]);
  });

  test('uygulamanın oyuna söyledikleri: sayfada o işlev varsa çağrılır', () => {
    const calls: string[] = [];
    const window: Record<string, any> = { recharge_end: () => calls.push('recharge_end') };
    vm.runInNewContext(appEventJs('recharge_end'), { window });
    vm.runInNewContext(appEventJs('application_enter_background'), { window });
    assert.deepEqual(calls, ['recharge_end']);
  });
  test("TingU'nun açılış ekranı (#splash) gizlenir; gidince kapak kalkar", () => {
    assert.match(BRIDGE_JS, /#splash\{visibility:hidden!important/);
    assert.ok(isSplashGone(JSON.stringify({ similar: 'splash_gone' })));
    assert.ok(!isSplashGone('{"methodName":"closeGame"}'));
    assert.equal(gameCallOf(JSON.stringify({ similar: 'splash_gone' })), null, 'oyunun çağrısı sayılmaz');
  });
});

describe('API oyunları: uygulamadaki yeri', () => {
  test('Profil › Oyun merkezi ve odanın ⋯ menüsü yalnız oyunlar açıkken; ana sayfada kısayol yok; "bahis" yazmaz', () => {
    const ben = read('app/(tabs)/profil.tsx');
    assert.match(ben, /\{apiGames\.length > 0 && \(/, 'Ben: Oyun merkezi kartı yalnız oyunlar listelenince');
    assert.match(ben, /accessibilityLabel="Oyun merkezi"/);
    assert.match(read('components/room/live-room.tsx'), /real && gamesOn \? \[\{ key: 'games', label: 'Oyunlar'/);
    assert.ok(!/oyunlar|Oyunlar/.test(read('app/(tabs)/index.tsx').replace(/\/\/.*$/gm, '')), 'ana sayfada oyun kısayolu yok');
    for (const f of ['app/oyunlar.tsx', 'app/oyun.tsx', 'components/api-games.tsx', 'components/room/room-games.tsx', 'components/api-game-view.tsx']) assert.ok(!/bahis/i.test(read(f)), f);
  });
});

describe('Oyun merkezi: son kazananlar şeridi', () => {
  // The phone's layout engine holds a row to its parent's width unless the parent scrolls: the names then ran past the
  // row's end, and the second copy began on top of them (30 Dec 2026).
  test('satır kayan bir alanda durur, pencere genişliğine sıkışmaz; ikinci kopya ilkinin üstüne binmez', () => {
    const src = read('app/oyunlar.tsx');
    const band = src.slice(src.indexOf('function Winners('), src.indexOf('/** The cashier'));
    assert.match(band, /<ScrollView\s+horizontal\s+scrollEnabled=\{false\}/);
    assert.ok(band.indexOf('<ScrollView') < band.indexOf('<Animated.View'), 'kayan satır ScrollView içinde');
    // One short win: the run still fills the band, so the second copy doesn't pop in at the turn.
    assert.match(band, /minWidth: room/);
  });
});

describe('Odadaki oyun simgesi', () => {
  const room = read('components/room/live-room.tsx');
  const shortcuts = read('components/room/room-shortcuts.tsx');
  test('roketin üstünde durur, sunucu verdikçe; dokununca yalnız o oyun açılır, kapanınca oda kalır', () => {
    assert.ok(shortcuts.indexOf('{game && <GameShortcut') < shortcuts.indexOf('{rocket && <RocketShortcut'));
    assert.match(shortcuts, /source=\{\{ uri: game\.icon \}\}/);
    assert.match(room, /<RoomShortcuts game=\{roomGame\} onGame=\{\(g\) => \(setIconGame\(g\), setGamesOpen\(true\)\)\}/);
    assert.match(room, /\{real && \(gamesOn \|\| iconGame\) && <RoomGames visible=\{gamesOpen && full\} only=\{iconGame\} onClose=\{closeGames\} \/>\}/);
  });
  test('hangi oyun olduğunu uygulama bilmez (sahipler, 24 Aralık 2026: "uygulamada kodu olmasın")', () => {
    for (const f of ['lib/api-games-core.ts', 'lib/live/api-games.ts', 'components/api-games.tsx', 'components/api-game-view.tsx', 'components/room/room-games.tsx', 'components/room/room-shortcuts.tsx']) assert.ok(!/r[uü]zg[aâ]r/i.test(read(f)), f);
  });
});

describe('Oda oyunları: oyunun üstüne efekt çizilmez', () => {
  // The number written for `name` in a component's styles.
  const z = (file: string, name: string) => Number(new RegExp(`\\b${name}: \\{[^}]*zIndex: (\\d+)`).exec(read(file))?.[1]);
  const game = z('components/room/room-games.tsx', 'layer');
  test('oyun; giriş efektinin üstünde, müzik çubuğunun ve sorulan kartların altında', () => {
    assert.ok(z('components/fx/entry.tsx', 'band') < game);
    assert.ok(game < z('components/room/music-float.tsx', 'float'));
    assert.ok(game < z('components/room/live-room.tsx', 'moveBanner'));
    assert.ok(game < z('components/room/balcony.tsx', 'prompt'));
    assert.ok(game < z('components/room/pk.tsx', 'prompt'));
  });
  test('hediye, roket ve Hareketli kendine katman vermez: oyunun altında kalır', () => {
    for (const f of ['gift-flight', 'gift-show', 'video-fx', 'anim-player', 'anim-layer']) assert.ok(!/zIndex|elevation/.test(read(`components/fx/${f}.tsx`)), f);
    assert.ok(!/zIndex|elevation/.test(read('components/room/room-rocket.tsx')));
  });
  test('Ludo masası da aynı katmandadır', () => {
    assert.equal(z('components/tables/screen.tsx', 'panel'), game);
  });
  // Owners, 27 Dec 2026: "normalde odanın üstünde çıkıyor, masa açıkken masanın altına gidiyormuş".
  test('kazanan bandı masa açıkken de odanın üstünde çıkar; tam ekran masada pencerenin içinde, aynı yerde, bir kez', () => {
    const room = read('components/room/live-room.tsx');
    assert.match(room, /\{visible && !promptUp && !inWindow && <NewsBanner top=\{newsTop\(insets\.top\)\} /);
    assert.equal(room.match(/<NewsBanner/g)?.length, 1);
    const table = read('components/tables/screen.tsx');
    assert.match(table, /<NewsBanner top=\{newsTop\(inset\.top\)\} [^>]*onGo=\{onClose\}/, 'başka odaya giderken masa penceresi kapanır');
    assert.equal(table.match(/<TopNews /g)?.length, 1, 'yalnız tam ekran pencerede; odadaki masada bandı oda çizer');
    assert.ok(z('components/fx/win-banner.tsx', 'wrap') > game && z('components/fx/global-gift-banner.tsx', 'wrap') > game);
  });
  test('Şanslı şeritleri ve tekrar tekerleği oyun açıkken alta iner', () => {
    const room = read('components/room/live-room.tsx');
    assert.match(room, /const overGame = gamesOpen \|\| tableEnd > 0;/);
    assert.match(room, /<LuckyAir [^>]*under=\{overGame\}/);
    assert.match(read('components/room/room-air.tsx'), /<LuckyStrips [^>]*under=\{under\}/);
    assert.match(room, /<ComboWheel [^\n]*under=\{overGame\}/);
    for (const f of ['lucky-banner', 'gift-combo']) assert.match(read(`components/room/${f}.tsx`), /under && \{ zIndex: 0 \}/, f);
  });
});
