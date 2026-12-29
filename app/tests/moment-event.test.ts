/// <reference types="node" />
// Etkinliği anında paylaş (29 Dec 2026): what goes to the server, the open lists take the new post on top, and an
// answer without a whole event falls back to the post's words.
import { register } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { EventItem } from '@/lib/api';
import type { LiveMoment } from '@/lib/live/moments';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');
const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
const AUTHOR = { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Deniz', avatarUrl: null, gender: null, age: null, vipLevel: 0, frame: null };
const EVENT = { id: 7, title: 'Akustik Gece', theme: 'sahne', stateLabel: 'Başlamadı', state: 'upcoming', startsAt: '2026-12-30T18:00:00.000Z', room: { id: 'r', title: 'Mavi Oda', closed: false }, category: { id: 'muzik', name: 'Müzik', icon: 'musical-notes' } } as unknown as EventItem;
const post = (id: string, over: Partial<LiveMoment> = {}): LiveMoment => ({ id, author: AUTHOR, text: 'Merhaba', imageUrl: null, topic: null, likes: 0, comments: 0, liked: false, createdAt: '2026-12-29T10:00:00.000Z', ...over });

let answer: { status: number; body: unknown } = { status: 200, body: {} };
let sent: { path: string; body: unknown }[] = [];
const realFetch = globalThis.fetch;
beforeEach(() => {
  store.set('similarclub:device-key', 'device-key-1');
  store.set('similarclub:api-session', 'S1');
  sent = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    sent.push({ path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body ?? 'null')) });
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('Etkinliği anında paylaş', () => {
  test('etkinlik, not ve istek kimliği gider; açık listeler yeni anı bir kez en üste alır', async () => {
    const lib = await import('@/lib/live/moment-list');
    let list: LiveMoment[] | null = [post('1')];
    let unread: LiveMoment[] | null = null;
    const offs = [lib.onNewMoment((m) => (list = lib.withNew(list, m))), lib.onNewMoment((m) => (unread = lib.withNew(unread, m)))];
    answer = { status: 200, body: { moment: post('2', { event: EVENT, note: 'Gelin' }), replay: false } };
    await lib.postEvent(7, 'Gelin', 'ref-1');
    await lib.postEvent(7, 'Gelin', 'ref-1');
    offs.forEach((f) => f());
    assert.deepEqual(sent[0], { path: '/api/moments', body: { event: 7, text: 'Gelin', ref: 'ref-1' } });
    assert.deepEqual(list!.map((m) => m.id), ['2', '1']);
    assert.equal(unread, null, 'okunmamış liste tek anla dolmaz');
  });

  test('reddedilen paylaşım listeye girmez', async () => {
    const lib = await import('@/lib/live/moment-list');
    let got = 0;
    const off = lib.onNewMoment(() => got++);
    answer = { status: 409, body: { error: 'Bu etkinliği zaten anında paylaştın', code: 'event_posted' } };
    await assert.rejects(lib.postEvent(7, '', 'ref-2'), /zaten anında paylaştın/);
    off();
    assert.equal(got, 0);
  });

  test('bozuk ya da eksik etkinlik kart çizdirmez', async () => {
    const { eventOf } = await import('@/lib/live/moments');
    assert.equal(eventOf({ event: EVENT })?.id, 7);
    for (const bad of [undefined, null, {}, 'x', { ...EVENT, title: null }, { ...EVENT, state: 'yeni' }, { ...EVENT, startsAt: 'dün' }, { ...EVENT, room: null }, { ...EVENT, category: null }])
      assert.equal(eventOf({ event: bad as unknown as EventItem }), null);
  });

  test('düğme yalnız sunucu izin verince çıkar; Anlar sekmesi ve kendi profilim yeni anı alır', () => {
    assert.match(src('components/events/event-share.tsx'), /\{e\.can\.post && <PostRow /);
    assert.match(src('app/(tabs)/anlar.tsx'), /useMyNewMoments\(setItems, !topic\)/);
    assert.match(src('app/kullanici/[id].tsx'), /useMyNewMoments\(setLiveMoments, isMe\)/);
  });
});
