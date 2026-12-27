/// <reference types="node" />
// Anlar on a profile (27 Dec 2026, the owner: "kişilerin profilinden anlarına gidince orada beğen veya yorum
// yapılamıyor"): the profile drew its posts with a row of its own that only showed the counts. Both screens now draw
// the same card and comments, and a like or comment made in one reaches the list of the other (lib/live/moment-list).
import { register } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LiveMoment } from '@/lib/live/moments';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');
const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
const AUTHOR = { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Deniz', avatarUrl: null, gender: null, age: null, vipLevel: 0, frame: null };
const post = (id: string, over: Partial<LiveMoment> = {}): LiveMoment => ({ id, author: AUTHOR, text: 'Merhaba', imageUrl: null, topic: null, likes: 2, comments: 1, liked: false, createdAt: '2026-11-07T10:00:00.000Z', ...over });
const comment = (id: string) => ({ id, author: AUTHOR, text: 'Selam', likes: 0, liked: false, createdAt: '2026-11-07T10:00:00.000Z' });

let answer: () => { status?: number; body: unknown } = () => ({ body: {} });
let sent: { path: string; body: unknown }[] = [];
const realFetch = globalThis.fetch;
beforeEach(() => {
  store.set('similarclub:device-key', 'device-key-1');
  store.set('similarclub:api-session', 'S1');
  sent = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    sent.push({ path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body ?? 'null')) });
    const r = answer();
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** The Anlar tab and a profile over it, each with its own copy of the posts. */
async function twoLists(...posts: LiveMoment[]) {
  const lib = await import('@/lib/live/moment-list');
  const lists: { feed: LiveMoment[] | null; profile: LiveMoment[] | null } = { feed: [post('90'), ...posts], profile: [...posts] };
  const offs = (['feed', 'profile'] as const).map((k) => lib.onMomentChange((id, f) => (lists[k] = lib.withChange(lists[k], id, f))));
  const find = (k: 'feed' | 'profile', id: string) => lists[k]?.find((m) => m.id === id);
  return { lib, lists, find, off: () => offs.forEach((f) => f()) };
}

describe('Profildeki anlar', () => {
  test('profil, Anlar sekmesinin kartını ve yorumlarını kullanır; sayıları gösteren düz satır yok', () => {
    const profile = src('app/kullanici/[id].tsx');
    const feed = src('app/(tabs)/anlar.tsx');
    assert.doesNotMatch(profile, /function MomentItem/, 'beğenilemeyen kart duruyor');
    assert.match(profile, /<LiveProfileMoments /);
    assert.match(profile, /<DemoProfileMoments /);
    assert.match(src('components/moments/profile-moments.tsx'), /useLiveMomentCards\(/);
    assert.match(feed, /useLiveMomentCards\(/);
    // The profile's list follows a like made elsewhere, and the feed one made on the profile.
    assert.match(profile, /useMomentChanges\(setLiveMoments\)/);
    assert.match(feed, /useMomentChanges\(setItems\)/);
  });

  test('beğeni hemen görünür, iki listede de aynı kalır ve geri alınır', async () => {
    const { lib, find, off } = await twoLists(post('41'));
    answer = () => ({ body: { liked: true, likes: 7 } });
    const going = lib.toggleLike(find('profile', '41')!);
    assert.deepEqual([find('feed', '41')?.liked, find('feed', '41')?.likes], [true, 3], 'dokununca hemen');
    await going;
    for (const k of ['feed', 'profile'] as const) assert.deepEqual([find(k, '41')?.liked, find(k, '41')?.likes], [true, 7], k);
    assert.deepEqual(sent, [{ path: '/api/moments/like', body: { id: '41', like: true } }]);
    assert.equal(find('feed', '90')?.likes, 2, 'başka an değişmez');

    answer = () => ({ body: { liked: false, likes: 6 } });
    await lib.toggleLike(find('feed', '41')!);
    for (const k of ['feed', 'profile'] as const) assert.deepEqual([find(k, '41')?.liked, find(k, '41')?.likes], [false, 6], k);
    off();
  });

  test('sunucu beğeniyi reddederse iki listede de eski hâline döner ve sebep iletilir', async () => {
    const { lib, find, off } = await twoLists(post('41'));
    answer = () => ({ status: 404, body: { error: 'Bu an artık yok' } });
    await assert.rejects(lib.toggleLike(find('profile', '41')!), /Bu an artık yok/);
    for (const k of ['feed', 'profile'] as const) assert.deepEqual([find(k, '41')?.liked, find(k, '41')?.likes], [false, 2], k);
    off();
  });

  test('yorum, yorum silme ve an silme iki listeye de yansır; reddedilen yorum sayıyı değiştirmez', async () => {
    const { lib, lists, find, off } = await twoLists(post('41'));
    answer = () => ({ body: { comment: comment('8'), comments: [comment('7'), comment('8')] } });
    assert.equal((await lib.sendComment('41', 'Selam', 'ref-1')).length, 2);
    assert.deepEqual([find('feed', '41')?.comments, find('profile', '41')?.comments], [2, 2]);

    answer = () => ({ status: 403, body: { error: 'Şu an paylaşım ya da yorum yapamazsın' } });
    await assert.rejects(lib.sendComment('41', 'Selam', 'ref-2'), /yorum yapamazsın/);
    assert.deepEqual([find('feed', '41')?.comments, find('profile', '41')?.comments], [2, 2]);

    answer = () => ({ body: { deleted: true } });
    await lib.dropComment('41', '8');
    assert.deepEqual([find('feed', '41')?.comments, find('profile', '41')?.comments], [1, 1]);
    await lib.dropMoment('41');
    assert.deepEqual([lists.feed?.length, lists.profile?.length], [1, 0]);
    off();
  });

  test('henüz okunmamış liste ve anı taşımayan liste aynen kalır', async () => {
    const { withChange } = await import('@/lib/live/moment-list');
    const other = [post('1')];
    assert.equal(withChange(null, '41', () => null), null);
    assert.equal(withChange(other, '41', () => null), other);
  });
});
