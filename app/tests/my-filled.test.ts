/// <reference types="node" />
// Profil tamamlama yüzdesi: Ben'deki hap ile profilimdeki "Profilini tamamla" kartı aynı sayıyı gösterir (owners,
// 23 Dec 2026: the same account read %46 on Ben and %77 on its profile). Both count from one place, what the server
// last said about my extras, album, photo posts, clip and gender check (lib/live/my-filled); nothing shows until that
// is read, and a save, a photo, a clip or a post moves it at once. Someone who filled in everything reads %100. The phone's storage, React and lib/live's account are stand-ins
// (tests/api-stub-hooks.mjs, tests/live-stub-hooks.mjs); fetch is a fake server.
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', { parentURL: import.meta.url, data: ['expo-router', 'react-native', 'react', '@/lib/live'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
// Ben is behind another screen, so drawing its hook starts no read of its own: the tests ask for them.
(globalThis as { __focused?: boolean }).__focused = false;
const live = ((globalThis as { __live?: { id: string | null } }).__live ??= { id: A, listeners: new Set() } as unknown as { id: string | null });

type Reply = { status?: number; body?: unknown };
const EMPTY_EXTRAS = { height: null, weight: null, job: null, languages: [], zodiac: null, tags: [], relationship: null, education: null, slogan: null, country: null };
const FULL_EXTRAS = { ...EMPTY_EXTRAS, job: 'Öğretmen', languages: ['Türkçe'], tags: ['Kahve'] };
const POST = (id: string, imageUrl: string | null) => ({ id, author: { id: live.id, name: 'Ben', avatarUrl: null, gender: null, age: null, vipLevel: 0, frame: null }, text: 'selam', imageUrl, topic: null, likes: 0, comments: 0, liked: false, createdAt: '2026-12-01T10:00:00.000Z' });

let seen: string[] = [];
let extras: object = FULL_EXTRAS;
let album: { id: number; url: string }[] = [];
let posts: ReturnType<typeof POST>[] = [];
let down: string[] = [];
let voice: { url: string; ms: number } | null = null;
let genderVerified = false;
const user = (id: string) => ({ id, name: 'Ben', username: null, gender: 'Erkek', age: 30, city: 'Bursa', bio: 'Selam', interests: ['☕ Kahve'], avatarUrl: 'https://cdn.test/a.jpg', followers: 1, following: 1, isFollowing: false, blockedByMe: false, extras, photos: album, voice, genderVerified });
function route(method: string, path: string, body: Record<string, unknown>): Reply {
  if (down.some((d) => path.startsWith(d))) return { status: 500, body: { error: 'yok' } };
  if (path.startsWith('/api/user?')) return { body: { user: user(live.id!) } };
  if (path.startsWith('/api/agency/me')) return { body: { membership: null, requests: [], transfer: null, agencies: [], platform: [] } };
  if (method === 'PATCH' && path === '/api/me/extras') return { body: { extras: (extras = { ...EMPTY_EXTRAS, ...body }) } };
  if (path === '/api/media/upload-url') return { body: { uploadUrl: 'https://storage.test/x.jpg', method: 'PUT', headers: {}, publicUrl: 'https://cdn.test/x.jpg', expiresIn: 300 } };
  if (path === '/api/me/photos') return { body: { photos: (album = [{ id: album.length + 1, url: String(body.url) }, ...album]) } };
  if (path === '/api/me/photos/remove') return { body: { photos: (album = album.filter((p) => p.id !== body.id)) } };
  if (path === '/api/me/voice') return { body: { voice: (voice = { url: String(body.url), ms: 5000 }) } };
  if (path === '/api/me/voice/remove') return { body: { voice: (voice = null) } };
  if (path === '/api/moments/delete') return ((posts = posts.filter((p) => p.id !== body.id)), { body: { deleted: true } });
  if (method === 'POST' && path === '/api/moments') return ((posts = [POST('9', (body.imageUrl as string) ?? null), ...posts]), { body: { moment: posts[0] } });
  if (path.startsWith('/api/moments?')) return { body: { moments: posts } };
  return { status: 404, body: { error: 'yok' } };
}
const realFetch = globalThis.fetch;
const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
beforeEach(() => {
  store.set('similarclub:device-key', 'device-key-1');
  store.set('similarclub:api-session', 'S1');
  seen = [];
  extras = FULL_EXTRAS;
  album = [];
  posts = [];
  down = [];
  voice = null;
  genderVerified = false;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (url.protocol === 'file:' || url.protocol === 'blob:') return new Response(new Blob([new Uint8Array(64)], { type: 'image/jpeg' }));
    if (url.host === 'storage.test') return new Response(null, { status: 200 });
    seen.push(`${method} ${url.pathname}${url.search}`);
    const r = route(method, url.pathname + url.search, typeof init?.body === 'string' ? JSON.parse(init.body) : {});
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const { ME } = await import('@/data/mock');
const { myCompletion } = await import('@/lib/me-view');
const { refreshMeStats, useMeStats } = await import('@/lib/live/me-stats');
const { useMyFilled } = await import('@/lib/live/my-filled');
const { addAlbumPhoto, loadPublicProfile, removeAlbumPhoto, saveMyExtras } = await import('@/lib/live/profile');
const { removeVoiceIntro, saveVoiceIntro } = await import('@/lib/live/voice-intro');
const moments = await import('@/lib/live/moments');
const { draftFromExtras, extrasFromServer } = await import('@/lib/profile-more');

/** My basics filled in, without the blue badge: 6 of the 13. */
const me = { ...ME, name: 'Ben', bio: 'Selam', city: 'Bursa', gender: 'Erkek' as const, interests: ['☕ Kahve'], avatar: 'https://cdn.test/a.jpg', verified: false };
/** What Ben's pill and my profile's card show now; the two are always the same. */
function shown() {
  const ben = myCompletion(me, true, useMeStats().filled);
  assert.equal(myCompletion(me, true, useMyFilled(live.id)), ben, 'iki ekran aynı');
  return ben;
}
const asked = (part: string) => seen.filter((s) => s.includes(part)).length;
const draft = (x: object) => ({ ...draftFromExtras(extrasFromServer(EMPTY_EXTRAS)), ...x });
const PICKED = { uri: 'file:///secilen.jpg', mimeType: 'image/jpeg', width: 100, height: 100 };
const ALBUM = [{ id: 1, url: 'https://cdn.test/1.jpg' }];
/** Each test is another account on this phone: nothing of it read yet. */
let n = 0;
beforeEach(() => {
  live.id = `cccccccc-0000-4000-8000-${String(++n).padStart(12, '0')}`;
});

describe('Ben’deki profil yüzdesi profil sayfasınınkiyle aynı', () => {
  test('dolu ek bilgiler ve albüm sayılır: %46 değil %77', async () => {
    album = ALBUM;
    await refreshMeStats();
    assert.equal(shown(), 77);
    assert.equal(asked('/api/user?'), 1);
    assert.equal(asked('/api/moments'), 0, 'albüm doluyken Anlar sorulmaz');
  });

  test('profil sayfasının okuması da Ben’in sayısını günceller', async () => {
    album = ALBUM;
    await loadPublicProfile(live.id!, true, true);
    assert.equal(shown(), 77);
  });

  test('sunucu cevap vermeden sayı yok (yanlış düşük bir sayı görünüp zıplamaz)', async () => {
    album = ALBUM;
    assert.equal(shown(), null);
    down = ['/api/user?'];
    await refreshMeStats();
    assert.equal(shown(), null);
    down = [];
    await refreshMeStats();
    assert.equal(shown(), 77);
    // Read before: a later read that fails keeps the number.
    down = ['/api/user?'];
    await refreshMeStats();
    assert.equal(shown(), 77);
  });

  test('albüm boşken Anlar’daki fotoğraflı paylaşım sayılır; paylaşımlarım bir kez sorulur', async () => {
    posts = [POST('2', null), POST('1', 'https://cdn.test/an.jpg')];
    await refreshMeStats();
    assert.equal(shown(), 77);
    await refreshMeStats();
    assert.equal(asked('/api/moments?'), 1);
  });

  test('paylaşımlar okunamazsa sayı yok, sonraki okumada gelir', async () => {
    down = ['/api/moments?'];
    await refreshMeStats();
    assert.equal(shown(), null);
    down = [];
    await refreshMeStats();
    assert.equal(shown(), 69, 'fotoğraf yok: 13 maddenin 9’u');
  });

  test('başka hesaba geçince öncekinin sayısı kalmaz', async () => {
    album = ALBUM;
    await refreshMeStats();
    assert.equal(shown(), 77);
    live.id = 'dddddddd-0000-4000-8000-000000000001';
    assert.equal(shown(), null);
  });

  test('eski sunucu ek bilgi, albüm ve ses göndermezse yalnız temel bilgiler sayılır', async () => {
    const all = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      const res = await all(input, init);
      if (!String(input).includes('/api/user?')) return res;
      const { user: u } = (await res.json()) as { user: Record<string, unknown> };
      for (const k of ['extras', 'photos', 'voice', 'genderVerified']) delete u[k];
      return new Response(JSON.stringify({ user: u }));
    }) as typeof fetch;
    await refreshMeStats();
    assert.equal(shown(), 46);
  });
});

describe('Profil değişince sayı hemen değişir', () => {
  test('slogan, etiket, meslek, dil: kaydedilince ve silinince', async () => {
    extras = EMPTY_EXTRAS;
    album = ALBUM;
    await refreshMeStats();
    assert.equal(shown(), 54);
    await saveMyExtras(draft({ slogan: 'Merhaba', job: 'Öğretmen', languages: ['Türkçe'], tags: ['Kahve'] }), null, false);
    assert.equal(shown(), 85);
    await saveMyExtras(draft({ job: 'Öğretmen' }), null, false);
    assert.equal(shown(), 62);
  });

  test('albüm fotoğrafı eklenince ve son fotoğraf silinince', async () => {
    await refreshMeStats();
    assert.equal(shown(), 69);
    const now = await addAlbumPhoto(PICKED);
    assert.equal(shown(), 77);
    await removeAlbumPhoto(now[0].id);
    assert.equal(shown(), 69);
  });

  test('Anlar’a fotoğraflı paylaşım eklenince; silinince paylaşımlar yeniden sorulur', async () => {
    await refreshMeStats();
    assert.equal(shown(), 69);
    await moments.post('selam', null, null);
    assert.equal(shown(), 69, 'yazılı paylaşım fotoğraf değil');
    const m = await moments.post('selam', PICKED, null);
    assert.equal(shown(), 77);
    await moments.remove(m.id);
    await refreshMeStats();
    assert.equal(shown(), 69);
    assert.equal(asked('GET /api/moments?'), 2);
  });

  test('ses tanıtımı kaydedilince ve silinince', async () => {
    album = ALBUM;
    await refreshMeStats();
    assert.equal(shown(), 77);
    await saveVoiceIntro('file:///ses.m4a');
    assert.equal(shown(), 85);
    await removeVoiceIntro();
    assert.equal(shown(), 77);
  });
});

describe('Her şeyi dolduran %100 görür (sahipler, 23 Aralık 2026)', () => {
  test('sesli tanıtımı ve cinsiyet doğrulaması da olan: %100; biri eksikse %92', async () => {
    extras = { ...FULL_EXTRAS, slogan: 'Merhaba' };
    album = ALBUM;
    voice = { url: 'https://cdn.test/ses.m4a', ms: 5000 };
    genderVerified = true;
    await refreshMeStats();
    assert.equal(shown(), 100);
    voice = null;
    await refreshMeStats();
    assert.equal(shown(), 92);
    voice = { url: 'https://cdn.test/ses.m4a', ms: 5000 };
    genderVerified = false;
    await refreshMeStats();
    assert.equal(shown(), 92);
    assert.equal(myCompletion({ ...me, verified: true }, true, useMeStats().filled), 100, 'eski mavi rozet de yeter');
  });

  test('demoda telefondaki ses kaydı sayılır', () => {
    assert.ok(myCompletion(me, false, { voice: true })! > myCompletion(me, false, { voice: false })!);
  });
});

test('iki ekran da ortak hesabı kullanır; yüzdenin yanında kırmızı nokta yok', () => {
  const read = (p: string) => readFileSync(resolve(import.meta.dirname, '../src/app', p), 'utf8');
  const benTab = read('(tabs)/profil.tsx');
  const mine = read('kullanici/[id].tsx');
  for (const src of [benTab, mine]) {
    assert.match(src, /const completion = .*myCompletion\(me, live, /);
    assert.ok(!src.includes('profileCompletion'), 'kendi hesabı yok');
  }
  const pill = benTab.slice(benTab.indexOf('style={styles.completion}'));
  assert.ok(!pill.slice(0, pill.indexOf('</Pressable>')).includes('redDot'));
});
