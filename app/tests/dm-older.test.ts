/// <reference types="node" />
// Özel sohbetin geçmişi (2 Ocak 2027: "mesaj geçmişi siliniyor mu? insanlar şikayet ediyor"): the server keeps every
// message, and the phone kept the newest ones and had no way to the rest. Scrolling up reads the older pages, a chat
// that fell off the phone's save comes back, and what was deleted here stays deleted through both.
import { register } from 'node:module';
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Conversation } from '@/data/mock';
import { applyThread, mergeThread, type ServerDm, type ThreadSync } from '@/lib/dm-thread';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['expo-crypto', 'expo-router', 'react-native', '@/lib/live', '@/lib/live/live-line'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const PEER = '11111111-2222-4333-8444-555555555555';
const READ = '2026-12-20T11:00:00.000Z';
const dm = (id: number, from = PEER, readAt: string | null = READ): ServerDm => ({ id, from, to: from === PEER ? 'A' : PEER, text: `m${id}`, createdAt: '2026-12-20T10:00:00.000Z', readAt });
const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const have = (id: number) => ({ id: `s${id}`, fromMe: false, text: `m${id}`, time: '', sid: id });
const chat = (sids: number[], unread = 0): Conversation => ({ id: `c-${PEER}`, userId: PEER, unread, messages: sids.map(have) });
const sidsOf = (list: Conversation[]) => list.find((c) => c.userId === PEER)?.messages.map((m) => m.sid);

// The server: every message of the chat, 50 a page, newest first.
let all: number[] = [];
let asked: (number | null)[] = [];
let fail = false;
let hold: Promise<void> | null = null;
let list: unknown[] = [];
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input));
  if (url.pathname === '/api/conversations') return new Response(JSON.stringify({ conversations: list, deletedUpTo: {} }), { status: 200 });
  if (url.pathname !== '/api/messages') return new Response('{}', { status: 200 });
  if (hold) await hold;
  if (fail) return new Response('{}', { status: 500 });
  const before = Number(url.searchParams.get('before') ?? 0);
  asked.push(before || null);
  const page = all.filter((id) => !before || id < before).sort((a, b) => b - a).slice(0, 50);
  return new Response(JSON.stringify({ messages: page.map((id) => dm(id)) }), { status: 200 });
}) as typeof fetch;
const live = await import('@/lib/live/messages');

/** The store's part: the chats on this phone. */
function phone(start: Conversation[] = []) {
  const box = {
    chats: start,
    importDms: (u: string, d: readonly ServerDm[], s: ThreadSync, n: number | null) => void (box.chats = applyThread(box.chats, u, d, s, n)),
  };
  return box;
}

beforeEach(() => {
  live.forgetSeen();
  all = ids(1, 130);
  asked = [];
  fail = false;
  hold = null;
  list = [];
});

describe('Yukarı kaydırınca eski mesajlar gelir', () => {
  test('yeni girişte son 50; kaydırdıkça hepsi, sırayla, bir kez; sonunda "bitti"', async () => {
    const p = phone();
    await live.syncThread(PEER, p);
    assert.deepEqual(sidsOf(p.chats), ids(81, 130));
    p.chats = p.chats.map((c) => ({ ...c, unread: 0 }));
    assert.deepEqual(await live.olderDms(PEER, p, 81), { before: 31, end: false });
    assert.deepEqual(sidsOf(p.chats), ids(31, 130));
    assert.deepEqual(await live.olderDms(PEER, p, 31), { before: 1, end: true });
    assert.deepEqual(sidsOf(p.chats), ids(1, 130));
    assert.equal(p.chats[0].unread, 0, 'eski mesaj okunmamış sayılmaz');
    await live.syncThread(PEER, p);
    assert.deepEqual(sidsOf(p.chats), ids(1, 130), 'sonraki okuma ikinci kez eklemez');
  });

  test('burada silinen mesaj geçmişle geri gelmez; tamamı silinmiş sayfa atlanır', async () => {
    const p = phone();
    await live.syncThread(PEER, p);
    await live.hideDms(PEER, [85]);
    p.chats = [chat(ids(100, 130))];
    await live.olderDms(PEER, p, 100);
    assert.deepEqual(sidsOf(p.chats), [...ids(50, 84), ...ids(86, 130)]);
    await live.hideDms(PEER, ids(50, 99));
    p.chats = [chat(ids(100, 130))];
    assert.deepEqual(await live.olderDms(PEER, p, 100), { before: 1, end: true });
    assert.deepEqual(sidsOf(p.chats), [...ids(1, 49), ...ids(100, 130)]);
  });

  test('bağlantı yoksa hata döner, sohbet olduğu gibi kalır', async () => {
    const p = phone([chat(ids(81, 130))]);
    fail = true;
    await assert.rejects(live.olderDms(PEER, p, 81));
    assert.deepEqual(sidsOf(p.chats), ids(81, 130));
  });

  test('uzun süre girmeyende arada boşluk kalmaz: yenilerden başlar, gerisi kaydırınca gelir', async () => {
    const p = phone();
    await live.syncThread(PEER, p);
    all = ids(1, 700);
    await live.syncThread(PEER, p);
    const now = sidsOf(p.chats)!;
    assert.deepEqual(now, ids(now[0]!, 700));
    assert.ok(now[0]! > 130);
    await live.olderDms(PEER, p, now[0]!);
    assert.deepEqual(sidsOf(p.chats), ids(now[0]! - 50, 700));
  });
});

describe('Telefonun kaydından düşen sohbet geri gelir', () => {
  const row = (id: number, unread = 0) => ({ user: { id: PEER, name: 'Deneme', avatarUrl: null }, last: dm(id), unread });

  test('listede olmayan sohbet son mesajıyla döner; açılınca eskileri de gelir', async () => {
    const p = phone();
    await live.syncThread(PEER, p);
    // The save had no room for it (lib/save-fit): "seen" stands at 130 and the chat isn't there.
    p.chats = [];
    list = [row(130)];
    await live.pollMessages(p);
    assert.deepEqual([sidsOf(p.chats), p.chats[0].unread], [[130], 0]);
    await live.olderDms(PEER, p, 130);
    assert.deepEqual(sidsOf(p.chats), ids(80, 130));
  });

  test('silinen sohbet, sunucu silmeyi duymadan okunan listeyle geri gelmez; yeni mesaj gelince yalnız o gelir', async () => {
    const p = phone();
    await live.syncThread(PEER, p);
    await live.hideDms(PEER, ids(81, 130), true);
    p.chats = [];
    list = [row(130)];
    await live.pollMessages(p);
    assert.deepEqual(p.chats, []);
    all = ids(1, 131);
    list = [row(131, 1)];
    await live.pollMessages(p);
    assert.deepEqual(sidsOf(p.chats), [131]);
  });

  test('sohbet okunurken silinirse, yoldaki cevap onu geri getirmez', async () => {
    const p = phone();
    await live.syncThread(PEER, p);
    let go = () => {};
    hold = new Promise<void>((r) => (go = r));
    const reading = [live.syncThread(PEER, p), live.olderDms(PEER, p, 81)];
    await new Promise((r) => setTimeout(r, 20));
    await live.hideDms(PEER, ids(81, 130), true);
    p.chats = [];
    go();
    await Promise.all(reading);
    assert.deepEqual(p.chats, []);
  });

  test('kişinin sayfasından açılınca da gelir; okunmuşlar okunmamış sayılmaz', () => {
    const r = applyThread([], PEER, ids(1, 50).map((id) => dm(id)), { peer: PEER, after: 50 }, null);
    assert.deepEqual([sidsOf(r)?.length, r[0].unread], [50, 0]);
  });
});

test('telefondaki sohbette aradan silinen mesaj, olağan okumada yine gelmez', () => {
  const r = mergeThread([have(1), have(3)], [dm(3), dm(2), dm(1)], { peer: PEER, after: 3 });
  assert.equal(r.changed, false);
});

test('eski sayfa yalnız telefondakilerin üstüne ekler, aradaki silineni getirmez', () => {
  const r = mergeThread([have(10), have(12)], [dm(11), dm(9), dm(8)], { peer: PEER, after: 12, older: true });
  assert.deepEqual([r.messages.map((m) => m.sid), r.incoming], [[8, 9, 10, 12], 0]);
});
