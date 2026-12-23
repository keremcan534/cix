// What the APK reads from the server carries no word of the retired games (deleted 30 Nov 2026: Oyun Salonu, Rüzgâr
// Gülü, Canlı Yörünge, the room tables, Şanslı hediye, Şanslı çanta) or of chance play: the config, the catalog it
// asks for, my account, my ledger and coins, my income sources, the API games list, the start posters and my data
// copy. Store reviewers and filters may look at the traffic. Şanslı hediye came back on 11 Dec 2026 behind a switch
// that is off by default (lucky-live-rules.mjs): off, none of these carries a word of it. Hamle's dice (stickers) stay, so "zar" is not a word here.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;
// The words a filter would catch (Turkish and English), as whole words or name parts, and the retired fields.
const WORDS = /casino|kasino|jackpot|lucky|kumar|bahis|rulet|poker|piyango|gambl|wager|lottery|[şŞ]anslı|SANSLI|[oO]yun [sS]alonu|[rR]üzgâr [gG]ülü|[çÇ]ark|pachinko|[bB]ilye|gamesOff|gamesStaff|paidGames|luckyArt|casinoOff/;
// The API games list keeps its game-coin balance (game-providers.mjs; API games pay in game coins), so gameCoins is
// checked on /api/me only. Canlı Yörünge too, but not in the catalog: "Yörünge" is a frame's name there (the shop's fr-ocean, a look).
const ORBIT = /[yY]örünge|YÖRÜNGE/;
const APP_CATALOG = '/api/catalog?gifts=2&family=1&emoji=1&levels=1&shop=1&marks=1&marks=2&bondlooks=1&soon=1';

describe('APK’nın okuduğu cevaplarda oyun sözü yok', () => {
  test('ayar, katalog, hesap, defter, jetonlar, gelir kaynakları, oyun listesi, açılış afişleri, veri kopyası', async () => {
    const u = await signUp('Okuyan');
    await h.credit(u.user.id, 1_000);
    for (const [path, session] of [
      ['/api/config', null],
      ['/api/config?games=0', null],
      [APP_CATALOG, null],
      [`${APP_CATALOG}&games=0&lucky=1`, null],
      ['/api/me', u.session],
      ['/api/ledger', u.session],
      ['/api/ledger/diamonds?period=month', u.session],
      ['/api/ledger/gifts?period=month', u.session],
      ['/api/wallet/coins', u.session],
      ['/api/wallet/income?period=all', u.session],
      ['/api/games', u.session],
      ['/api/intro', u.session],
      // Şanslı hediye (lucky.mjs), off by default: { active: false } and nothing else.
      ['/api/lucky', u.session],
      ['/api/me/export', u.session],
    ]) {
      const [st, j] = await call('GET', path, null, session);
      assert.equal(st, 200, `${path}: ${j.error ?? ''}`);
      const text = JSON.stringify(j);
      for (const re of path.startsWith('/api/catalog') ? [WORDS] : [WORDS, ORBIT]) {
        const m = re.exec(text);
        assert.equal(m, null, `${path}: "${m?.[0]}" … ${m ? text.slice(Math.max(0, m.index - 60), m.index + 40) : ''}`);
      }
    }
  });

  test('oyunların alanları ve uçları yok: config, hesap, seviye hakları; eski uçlar 404', async () => {
    const u = await signUp('Bakan');
    const [, cfg] = await call('GET', '/api/config');
    assert.deepEqual([cfg.gamesOff, cfg.gamesStaff], [undefined, undefined]);
    assert.equal(cfg.featuresOff.includes('games'), false);
    const [, me] = await call('GET', '/api/me', null, u.session);
    assert.deepEqual([me.user.paidGames, me.user.gameCoins], [undefined, undefined]);
    const [, cat] = await call('GET', '/api/catalog?gifts=2&family=1&levels=1');
    assert.equal(cat.levels.perks.some((p) => p.key === 'casino'), false);
    for (const [m, p] of [
      ['GET', '/api/wheel'],
      ['GET', '/api/casino'],
      ['GET', '/api/lucky-bags?room=x'],
    ]) assert.equal((await call(m, p, null, u.session))[0], 404, p);
    assert.equal((await fetch(`${h.base}/api/fx/l/lk1.mp4`)).status, 404, 'eski paket videosu');
  });
});
