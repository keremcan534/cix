/// <reference types="node" />
// Mesajlar's family row (owners, 24 Dec 2026): someone in a family has "Aile sohbeti" there (its name, emblem and the
// unread count), anyone else "Aileni bul"; the profile visitors are on the Ben tab only. The read behind the row
// (lib/live/my-family) runs here with the account and the live line stood in (tests/live-stub-hooks.mjs).
import { register } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

register('./live-stub-hooks.mjs', import.meta.url, { data: ['expo-crypto', 'expo-router', 'react-native', '@/lib/live'] });
register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type G = { __asyncStore?: Map<string, string>; __live: { id: string | null; switchTo: (id: string | null) => void } };
const g = globalThis as unknown as G;
const store = (g.__asyncStore ??= new Map<string, string>());
const realFetch = globalThis.fetch;

/** The fake server: each path answers with what the test gave it (a number: that error status). */
let answers: Record<string, unknown> = {};
let asked: string[] = [];
beforeEach(() => {
  store.set('similarclub:api-session', 'session-1');
  asked = [];
  globalThis.fetch = (async (url: string) => {
    const { pathname, search } = new URL(String(url));
    asked.push(pathname + search);
    const a = answers[pathname];
    const status = typeof a === 'number' ? a : 200;
    return new Response(JSON.stringify(status === 200 ? a : { error: 'olmadı' }), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const mine = await import('@/lib/live/my-family');
const inFamily = (unread: number, id = '7') => ({ family: { id, name: 'Kutup Yıldızı', emblem: 'aslan', color: 'mor' }, members: [], myRole: 'member', myRank: 'uye', requests: [], unread });
const none = { family: null, members: [], myRole: null, myRank: null, requests: [], unread: 0 };

describe('Mesajlar › aile satırı', () => {
  test('ailesi olan: ailesinin adı ve okunmamış sayısı gelir', async () => {
    g.__live?.switchTo('A');
    answers = { '/api/family': inFamily(3) };
    assert.equal(mine.myFamilyNow(), undefined, 'okunmadan önce bilinmez');
    await mine.refreshMyFamily();
    const f = mine.myFamilyNow();
    assert.equal(f?.name, 'Kutup Yıldızı');
    assert.equal(f?.unread, 3);
  });

  test('aynı cevap satırı yeniden çizdirmez', async () => {
    answers = { '/api/family': inFamily(3) };
    const had = mine.myFamilyNow();
    await mine.refreshMyFamily();
    assert.equal(mine.myFamilyNow(), had);
  });

  test('okuma olmazsa eldeki kalır, "Aileni bul"a dönmez', async () => {
    answers = { '/api/family': 500 };
    await assert.rejects(mine.refreshMyFamily());
    assert.equal(mine.myFamilyNow()?.name, 'Kutup Yıldızı');
  });

  test('sohbete yeni satır gelince yalnız sayı okunur, satırlar indirilmez', async () => {
    answers = { '/api/family/chat': { messages: [], pins: [], unread: 5, mutedUntil: null } };
    await mine.refreshFamilyUnread();
    assert.equal(mine.myFamilyNow()?.unread, 5);
    assert.deepEqual(asked, [`/api/family/chat?v=2&after=${Number.MAX_SAFE_INTEGER}`]);
  });

  test('aileden çıkarılan kişide satır "Aileni bul"a döner', async () => {
    answers = { '/api/family/chat': 403, '/api/family': none };
    await mine.refreshFamilyUnread();
    assert.equal(mine.myFamilyNow(), null);
  });

  test('ailesi olmayana sayı sorulmaz', async () => {
    await mine.refreshFamilyUnread();
    assert.deepEqual(asked, []);
  });

  test('telefonda başka hesaba geçilince öncekinin ailesi görünmez', async () => {
    answers = { '/api/family': inFamily(1) };
    await mine.refreshMyFamily();
    assert.ok(mine.myFamilyNow());
    g.__live.switchTo('B');
    assert.equal(mine.myFamilyNow(), undefined);
    answers = { '/api/family': none };
    await mine.refreshMyFamily();
    assert.equal(mine.myFamilyNow(), null);
  });

  test('ekran: satır sohbete, ailesiz olan aile sayfasına gider; ziyaretçiler yalnız Ben sekmesinde', () => {
    const src = (f: string) => readFileSync(resolve(import.meta.dirname, '../src/app/(tabs)', f), 'utf8');
    const s = src('mesajlar.tsx');
    assert.match(s, /title="Aile sohbeti"[\s\S]{0,200}KABILE_ROUTES\.sohbet/);
    assert.match(s, /'Aileni bul'[\s\S]{0,300}router\.push\('\/aile'\)/);
    assert.doesNotMatch(s, /[Vv]isitor/);
    assert.match(src('profil.tsx'), /<VisitorsSheet /);
  });
});
