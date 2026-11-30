// What the new APK (no built-in games, 28 Nov 2026) reads from the server carries no word of the retired games or of
// chance play: the config (?games=0), the catalog it asks for (games=0, no lucky=1), my account, my income sources, the
// API games list. Store reviewers and filters may look at the traffic; older apps keep getting what they asked for.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;
// The words a filter would catch (Turkish and English), as whole words or name parts.
const WORDS = /casino|kasino|jackpot|lucky|kumar|bahis|rulet|poker|piyango|gambl|wager|lottery|şanslı|Şanslı|oyun salonu|Oyun Salonu|rüzgâr gülü|Rüzgâr Gülü|pachinko|bilye/;
const APP_CATALOG = '/api/catalog?gifts=2&family=1&emoji=1&levels=1&shop=1&marks=1&marks=2&bondlooks=1&soon=1&games=0';

describe('Yeni APK’nın okuduğu cevaplarda oyun sözü yok', () => {
  test('ayar, katalog, hesap, gelir kaynakları, oyun listesi', async () => {
    const u = await signUp('Okuyan');
    // Something in Bildirimler (notices.mjs) to read.
    await call('POST', '/api/follow', { to: u.user.id }, (await signUp('Takip Eden')).session);
    for (const [path, session] of [
      ['/api/config?games=0', null],
      [APP_CATALOG, null],
      ['/api/me', u.session],
      ['/api/wallet/income?period=all', u.session],
      ['/api/games', u.session],
      ['/api/intro', u.session],
      ['/api/notices', u.session],
    ]) {
      const [st, j] = await call('GET', path, null, session);
      assert.equal(st, 200, `${path}: ${j.error ?? ''}`);
      const text = JSON.stringify(j);
      const m = WORDS.exec(text);
      assert.equal(m, null, `${path}: "${m?.[0]}" … ${m ? text.slice(Math.max(0, m.index - 60), m.index + 40) : ''}`);
    }
  });

  test('eski uygulama istediğini yine alır: kapalı oyunlar listesi ve seviye kapısı', async () => {
    const [, cfg] = await call('GET', '/api/config');
    assert.ok(Array.isArray(cfg.gamesOff));
    const [, cat] = await call('GET', '/api/catalog?gifts=2&family=1&levels=1');
    assert.ok(cat.levels.perks.some((p) => p.key === 'casino'), 'eski uygulama seviye kapısını görür');
  });
});
