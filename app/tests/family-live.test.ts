/// <reference types="node" />
// Live mode, Aile Faz 1 (lib/live/family): an older server's answers still open the screens (every new field falls
// back), the ranks a manager may give are below their own and within the quota, an invite code is recognised in the
// search, the family's history reads as plain words, and the server's lists (ranks, emblems, colors, categories)
// are the app's (server/api/family-rules.mjs). The phone's storage is a stand-in (tests/api-stub-hooks.mjs); fetch
// is a fake server.
import { register } from 'node:module';
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as rules from '../../server/api/family-rules.mjs';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
/** The fake server answers `body` to every request and keeps what was asked. */
function serve(body: unknown) {
  const asked: { method: string; url: string; body: unknown }[] = [];
  store.set('similarclub:api-session', 'session-1');
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    asked.push({
      method: init?.method ?? 'GET',
      url: String(url),
      body: init?.body ? JSON.parse(init.body) : null,
    });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return asked;
}

/** A family as a server from before Faz 1 sent it. */
const OLD_FAMILY = {
  id: '7',
  name: 'Martılar',
  announcement: '',
  joinMode: 'approve',
  leader: { id: 'u1', name: 'Ayşe', avatarUrl: null },
  members: 3,
  power: 1200,
  weekly: 300,
  level: 2,
  capacity: 75,
  createdAt: '2026-11-01T10:00:00.000Z',
  tag: 'MRT',
  theme: 'gece',
};

describe('Aile Faz 1, canlı istemci', () => {
  test('eski sunucunun cevabı: yeni alanlar varsayılanla dolar, roller rütbeye döner, yetkiler eski kurallarla', async () => {
    const fam = await import('@/lib/live/family');
    serve({
      family: OLD_FAMILY,
      members: [
        {
          id: 'u1',
          name: 'Ayşe',
          avatarUrl: null,
          gender: null,
          role: 'owner',
          joinedAt: '2026-11-01',
          weekly: 0,
        },
        {
          id: 'u2',
          name: 'Mert',
          avatarUrl: null,
          gender: null,
          role: 'helper',
          joinedAt: '2026-11-02',
          weekly: 0,
        },
      ],
      myRole: 'helper',
      requested: false,
      requests: [],
      rejoinAt: null,
      leaveDays: null,
    });
    const d = await fam.family();
    assert.equal(d.family?.access, 'approve');
    assert.equal(d.family?.emblem, 'cadir');
    assert.deepEqual(d.family?.conditions, {
      minLevel: 0,
      minDays: 0,
      language: null,
      country: null,
    });
    assert.equal(d.family?.status, 'active');
    assert.deepEqual(
      d.members.map((m) => m.rank),
      ['reis', 'yardimci'],
    );
    assert.equal(d.myRank, 'yardimci');
    assert.equal(d.may.members, true, 'yardımcı başvurulara bakar');
    assert.equal(d.may.ranks, false, 'eski kural: rütbeyi yalnız lider verir');
    assert.equal(d.offer, null);
    assert.equal(d.ranks.length, 5);
  });

  test('Keşfet sekmesi sorguya yazılır; aile kurmak profili de gönderir', async () => {
    const fam = await import('@/lib/live/family');
    let asked = serve({ families: [OLD_FAMILY], mine: null, foundPrice: 5000 });
    const r = await fam.families('', 'rising');
    assert.ok(asked[0].url.endsWith('/api/families?tab=rising'), asked[0].url);
    assert.equal(r.families[0].access, 'approve');
    asked = serve({ family: null, user: { id: 'u1', coins: 0 } });
    await fam.create('Kartallar', 'ref-1', 5000, {
      emblem: 'tac',
      color: 'altin',
      access: 'open',
    });
    assert.deepEqual(asked[0].body, {
      name: 'Kartallar',
      ref: 'ref-1',
      price: 5000,
      emblem: 'tac',
      color: 'altin',
      access: 'open',
    });
  });

  test('verilebilecek rütbeler: kendi rütbemin altı, kontenjanı dolmayan', async () => {
    const fam = await import('@/lib/live/family');
    const may = {
      profile: true,
      announce: true,
      members: true,
      link: true,
      ranks: true,
      kick: true,
      log: true,
      chat: true,
      rooms: true,
      challenge: true,
      treasury: true,
      transfer: true,
      disband: true,
    };
    const d = {
      myRank: 'reis' as const,
      may,
      quotas: { yardimci: { used: 2, max: 2 }, yonetici: { used: 1, max: 5 } },
    };
    assert.deepEqual(fam.ranksToGive(d, 'uye'), ['yonetici', 'kidemli'], 'yardımcı kontenjanı dolu');
    assert.deepEqual(fam.ranksToGive({ ...d, myRank: 'yardimci' }, 'yonetici'), ['kidemli', 'uye']);
    assert.deepEqual(fam.ranksToGive({ ...d, myRank: 'yardimci' }, 'yardimci'), [], 'eşit rütbeye dokunamaz');
    assert.deepEqual(fam.ranksToGive({ ...d, may: { ...may, ranks: false } }, 'uye'), []);
    assert.equal(fam.mayActOn(may, 'kick', 'yonetici', 'kidemli'), true);
    assert.equal(fam.mayActOn(may, 'kick', 'yonetici', 'yonetici'), false);
  });

  test('davet kodu tanınır; geçmiş satırları sade Türkçe', async () => {
    const fam = await import('@/lib/live/family');
    assert.equal(fam.isCode('ab3defgh'), true);
    assert.equal(fam.isCode('AB1DEFGH'), false, '1 ve 0 kodda yok');
    assert.equal(fam.isCode('Martılar'), false);
    const e = (kind: string, detail = {}) => ({
      id: '1',
      kind,
      at: '2026-11-29T10:00:00.000Z',
      actor: { id: 'a', name: 'Ayşe' },
      target: { id: 'b', name: 'Mert' },
      detail,
    });
    assert.equal(fam.logText(e('joined', { via: 'link' })), 'Mert davet bağlantısıyla katıldı');
    assert.equal(fam.logText(e('rank', { from: 'uye', to: 'yonetici' })), 'Mert artık Aile Yöneticisi');
    assert.equal(fam.logText(e('removed')), 'Mert aileden çıkarıldı');
    assert.equal(fam.logText(e('bilinmeyen')), 'Ailede bir değişiklik oldu');
  });

  test('sunucunun listeleri uygulamadakiyle aynı: rütbeler, arma, renk, kategori', async () => {
    const fam = await import('@/lib/live/family');
    assert.deepEqual(
      rules.FAMILY_RANKS.map((r) => r.id),
      fam.RANKS,
    );
    assert.deepEqual(
      rules.FAMILY_RANKS.map((r) => r.name),
      fam.RANKS.map((r) => fam.RANK_NAME[r]),
    );
    // data/family-look.ts loads the pictures (require), so its ids are read from the file.
    const look = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/family-look.ts'), 'utf8');
    const ids = (name: string) =>
      [
        ...look
          .slice(look.indexOf(`export const ${name}`))
          .split('];')[0]
          .matchAll(/id: '([a-z]+)'/g),
      ].map((m) => m[1]);
    assert.deepEqual(ids('FAMILY_EMBLEMS'), rules.FAMILY_EMBLEMS);
    assert.deepEqual(ids('FAMILY_COLORS'), rules.FAMILY_COLORS);
    // Rütbe armaları: the same ids, names and tiers on both sides, each with its picture, none an ordinary emblem's id.
    const arms = look.slice(look.indexOf('export const RANK_FAMILY_EMBLEMS')).split('];')[0];
    assert.deepEqual(
      [...arms.matchAll(/\{ id: '([a-z]+)', name: '([^']+)', minTier: (\d), image: require\('\.\.\/\.\.\/assets\/icons\/rutbe-arma-[a-z]+\.png'\) \}/g)].map((m) => ({ id: m[1], name: m[2], minTier: Number(m[3]) })),
      rules.RANK_FAMILY_EMBLEMS,
    );
    for (const e of rules.RANK_FAMILY_EMBLEMS) {
      assert.match(e.id, /^[a-z]{1,20}$/, 'families.emblem sütununa sığar');
      assert.ok(!rules.FAMILY_EMBLEMS.includes(e.id));
    }
    const cats = /export const FAMILY_CATEGORIES = raw\(\[([^\]]+)\]/
      .exec(look)![1]
      .split(',')
      .map((x) => x.trim().replace(/^'|'$/g, ''));
    assert.deepEqual(cats, rules.FAMILY_CATEGORIES);
  });
});

describe('Rütbe armaları', () => {
  test('sunucunun yanıtı savunmayla okunur: bilinmeyen arma, bozuk alanlar, eski sunucu', async () => {
    const fam = await import('@/lib/live/family');
    const known = rules.RANK_FAMILY_EMBLEMS.map((e) => e.id);
    const r = fam.parseRankEmblems(
      {
        status: 'available',
        available: true,
        requiredRank: 4,
        requiredRankName: 'Markiz',
        emblems: [
          { id: 'rutbekalkan', name: 'Şövalye Kalkanı', unlocked: true, fromName: 'Markiz' },
          { id: 'rutbetac', name: 'Dük Tacı', unlocked: false, fromName: 'Dük' },
          { id: 'rutbeyeni', name: 'Bu uygulamanın çizmediği', unlocked: true },
          { id: 'rutbekalkan', name: 'İkinci kez' },
          null,
          'x',
        ],
      },
      known,
    );
    assert.deepEqual(r, {
      status: 'available',
      available: true,
      requiredRankName: 'Markiz',
      emblems: [
        { id: 'rutbekalkan', name: 'Şövalye Kalkanı', fromName: 'Markiz', unlocked: true },
        { id: 'rutbetac', name: 'Dük Tacı', fromName: 'Dük', unlocked: false },
      ],
    });
    assert.equal(fam.parseRankEmblems({ error: 'Bulunamadı' }, known), null, 'eski sunucu: bölüm görünmez');
    assert.equal(fam.parseRankEmblems(null, known), null);
    assert.deepEqual(fam.parseRankEmblems({ status: 'rank_required', emblems: [{ id: 'rutbegul', unlocked: 'evet' }] }, known)?.emblems, [{ id: 'rutbegul', name: 'rutbegul', fromName: null, unlocked: false }]);
    const asked = serve({ status: 'soon', available: false, requiredRank: 4, requiredRankName: 'Markiz', emblems: [] });
    assert.equal((await fam.rankEmblems(known))?.status, 'soon');
    assert.deepEqual([asked[0].method, asked[0].url], ['GET', 'http://api.test/api/family/rank-emblems']);
  });
});
