/// <reference types="node" />
// Bildirimler in a live build (lib/notices-core, lib/live/notices; server/api/notices.mjs): the server's answer read
// defensively, each type's group and icon, the muted types, a row's time and where it opens, the server's list merged
// with this phone's own notices, the pages put together, and the client's requests. The phone's storage is a
// stand-in (tests/api-stub-hooks.mjs); fetch is a fake server.
import { register } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const core = () => import('@/lib/notices-core');
const client = () => import('@/lib/live/notices');

const AT = '2026-11-30T10:15:00.000Z';
const N = (id: number, p: Record<string, unknown> = {}) => ({ id, type: 'follow', title: 'Yeni takipçi', body: `Kişi ${id} seni takip etmeye başladı`, data: { type: 'follow', from: `u-${id}` }, at: AT, read: false, ...p });

describe('Sunucunun cevabı', () => {
  test('düzgün sayfa olduğu gibi okunur', async () => {
    const { parseNoticePage } = await core();
    const p = parseNoticePage({ notices: [N(9), N(8, { read: true, type: 'gift', data: { type: 'gift', from: 'u-8' } })], unread: 4, more: true });
    assert.equal(p.unread, 4);
    assert.equal(p.more, true);
    assert.deepEqual(p.notices[0], { id: 9, type: 'follow', title: 'Yeni takipçi', body: 'Kişi 9 seni takip etmeye başladı', data: { type: 'follow', from: 'u-9' }, at: Date.parse(AT), read: false });
    assert.equal(p.notices[1].read, true);
    assert.equal(p.notices[1].type, 'gift');
  });

  test('bozuk cevap boş sayfa, bozuk satır atlanır; uygulama çökmez', async () => {
    const { parseNoticePage, parseUnread } = await core();
    for (const bad of [null, undefined, 'x', 42, [], { notices: 'x' }, { notices: null, unread: -1 }]) assert.deepEqual(parseNoticePage(bad), { notices: [], unread: 0, more: false }, JSON.stringify(bad));
    const p = parseNoticePage({
      notices: [
        null,
        'x',
        N(0),
        N(-3),
        { ...N(5), id: '5' },
        { ...N(6), at: 'dün' },
        { ...N(7), title: '', body: '' },
        { ...N(8), type: 'Kötü Tür!', data: { type: 'Kötü Tür!', from: 'u-8', nested: { a: 1 }, list: [1], n: 3, ok: true, none: null } },
        N(5),
      ],
      more: true,
    });
    assert.deepEqual(p.notices.map((n) => n.id), [5, 8], 'kimliksiz, zamansız, yazısız ve tekrar eden düşer');
    assert.equal(p.notices[1].type, 'note');
    assert.deepEqual(p.notices[1].data, { type: 'note', from: 'u-8', n: 3, ok: true, none: null });
    assert.equal(p.unread, 2, 'sayı yoksa sayfadaki okunmamışlar');
    assert.equal(parseNoticePage({ notices: [], unread: 3, more: true }).more, false, 'boş sayfanın devamı yok');
    assert.equal(parseUnread({ unread: 2 }), 2);
    assert.equal(parseUnread({ unread: '2' }), null);
    assert.equal(parseUnread(null), null);
  });
});

describe('Tür, grup ve simge', () => {
  test('kişilerden gelenler Sosyal, para Finans, gerisi Sistem', async () => {
    const { kindOf } = await core();
    for (const t of ['follow', 'gift', 'visit', 'room_invite', 'call', 'bond', 'family_joined', 'family_closed', 'moment']) assert.equal(kindOf(t), 'social', t);
    for (const t of ['withdrawal', 'invite', 'rocket']) assert.equal(kindOf(t), 'finance', t);
    for (const t of ['event', 'support', 'agency_assistant', 'level_drop', 'yepyeni']) assert.equal(kindOf(t), 'system', t);
    assert.equal(kindOf('team', { category: 'voice_call' }), 'finance', 'arama kazancı');
    assert.equal(kindOf('team', { category: 'pk' }), 'social');
    assert.equal(kindOf('team', { category: 'vip' }), 'system');
    assert.equal(kindOf('team'), 'system', 'Similar Ekibi duyurusu');
  });

  test('sunucunun gönderdiği her türün kendi simgesi var ve simge gerçekten var', async () => {
    const { iconOf } = await core();
    const glyphs = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json'), 'utf8')) as Record<string, number>;
    const root = path.resolve(import.meta.dirname, '../../server/api');
    const types = new Set<string>();
    for (const f of fs.readdirSync(root).filter((x) => x.endsWith('.mjs'))) {
      for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/notify\([\s\S]{0,400}?type: '([a-z_]+)'/g)) types.add(m[1]);
    }
    assert.ok(types.has('follow') && types.has('family_joined') && types.has('team'), 'sunucudaki türler okundu');
    // Not kept in Bildirimler (server/api/notices.mjs noticeKept): the retired bag's prize.
    types.delete('bag');
    for (const t of types) {
      assert.notEqual(iconOf(t), 'notifications', `${t}: kendi simgesi olmalı`);
      assert.ok(iconOf(t) in glyphs, `${t}: ${iconOf(t)}`);
    }
    assert.equal(iconOf('yepyeni'), 'notifications');
  });

  test('Bildirim tercihleri: Sosyal kapalıyken kişilerden gelenler, davetler kapalıyken oda ve PK davetleri susar', async () => {
    const { mutedTypes, SOCIAL_TYPES } = await core();
    const on = { notifySocial: true, notifyTypes: { invite: true } };
    assert.deepEqual(mutedTypes(on), []);
    assert.deepEqual(mutedTypes({ ...on, notifyTypes: { invite: false } }), ['pk_invite', 'room_invite']);
    const social = mutedTypes({ ...on, notifySocial: false });
    assert.deepEqual(social, [...SOCIAL_TYPES].sort());
    assert.ok(social.includes('follow') && !social.includes('withdrawal') && !social.includes('team'), 'ödeme ve sistem susmaz');
  });
});

describe('Satır', () => {
  test('saat: bugün saat, dün "Dün", bu yıl gün ay, önceki yıllar tam tarih', async () => {
    const { noticeTime } = await core();
    const now = new Date(2026, 10, 30, 18, 0).getTime();
    assert.equal(noticeTime(new Date(2026, 10, 30, 9, 5).getTime(), now), '09:05');
    assert.equal(noticeTime(new Date(2026, 10, 29, 23, 59).getTime(), now), 'Dün');
    assert.equal(noticeTime(new Date(2026, 10, 28, 12, 0).getTime(), now), '28 Kas');
    assert.equal(noticeTime(new Date(2026, 0, 3, 12, 0).getTime(), now), '3 Oca');
    assert.equal(noticeTime(new Date(2025, 11, 31, 12, 0).getTime(), now), '31.12.2025');
  });

  test('dokununca push ile aynı yer; bu liste dışında yeri olmayan hiçbir yere gitmez', async () => {
    const { noticeTarget } = await core();
    assert.equal(noticeTarget({ data: { type: 'follow', from: 'u-1' } }), '/kullanici/u-1');
    assert.equal(noticeTarget({ data: { type: 'room_invite', room: 'r-1' } }), '/oda/r-1');
    assert.equal(noticeTarget({ data: { type: 'family_request', family: '4' } }), '/aile');
    assert.equal(noticeTarget({ data: { type: 'team', category: 'voice_call' } }), '/(tabs)/mesajlar?ekip=1', 'SimilarClub Sistem sohbeti');
    assert.equal(noticeTarget({ data: { type: 'call', call: 7, missed: true } }), null, 'cevapsız arama: bu liste');
    assert.equal(noticeTarget({ data: { type: 'moment', id: '3' } }), null);
  });

  test('sunucununkiler ve telefonunkiler zamana göre; sonraki sayfa gelmeden eskiler beklemez', async () => {
    const { mergeNotices, parseNoticePage } = await core();
    const t = Date.parse(AT);
    const server = parseNoticePage({
      notices: [N(3, { at: new Date(t).toISOString() }), N(2, { at: new Date(t - 60_000).toISOString(), read: true })],
      more: true,
    }).notices;
    const local = [
      { id: 'a', kind: 'finance' as const, icon: 'gift', title: 'Hediye aldın', body: '', time: '13:14', read: false, at: t - 30_000, href: '/gelir' },
      { id: 'b', kind: 'system' as const, icon: 'rose', title: 'Eski seviye', body: '', time: '09:00', read: true, at: t - 3_600_000 },
      { id: 'c', kind: 'system' as const, icon: 'sparkles', title: 'Zamansız', body: '', time: '08:00', read: true },
    ];
    const rows = mergeNotices(server, local, true, t + 1000);
    assert.deepEqual(rows.map((r) => r.key), ['s3', 'la', 's2'], 'en eski sunucu bildiriminden eskiler sonraki sayfayı bekler');
    assert.equal(rows[0].href, '/kullanici/u-3');
    assert.equal(rows[0].kind, 'social');
    assert.equal(rows[0].icon, 'person-add');
    assert.equal(rows[1].href, '/gelir');
    assert.deepEqual(mergeNotices(server, local, false, t + 1000).map((r) => r.key), ['s3', 'la', 's2', 'lb', 'lc'], 'son sayfada hepsi');
    assert.deepEqual(mergeNotices([], local, false, t).map((r) => r.key), ['la', 'lb', 'lc']);
  });

  test('ilk sayfa yeniden okununca altta yüklü eskiler kalır; sonraki sayfa tekrarsız eklenir; okundu işareti', async () => {
    const { appendPage, markRead, parseNoticePage, takeFirstPage } = await core();
    const page = (ids: number[], more: boolean) => parseNoticePage({ notices: ids.map((id) => N(id)), more, unread: 0 });
    const loaded = [...page([10, 9], true).notices, ...page([8, 7], true).notices];
    const again = takeFirstPage(loaded, true, page([11, 10], true));
    assert.deepEqual(again.list.map((n) => n.id), [11, 10, 9, 8, 7]);
    assert.equal(again.more, true, 'yüklü eskilerin devamı hâlâ var');
    assert.deepEqual(takeFirstPage(loaded, true, page([11, 10], false)).list.map((n) => n.id), [11, 10], 'hepsi bu kadar');
    assert.deepEqual(takeFirstPage([], false, page([2, 1], true)), { list: page([2, 1], true).notices, more: true });
    assert.deepEqual(appendPage(page([3, 2], true).notices, page([2, 1], false).notices).map((n) => n.id), [3, 2, 1]);
    const marked = markRead(loaded, [9]);
    assert.deepEqual(marked.map((n) => n.read), [false, true, false, false]);
    assert.ok(markRead(loaded, null).every((n) => n.read));
  });
});

type Seen = { method: string; path: string; body: unknown };
let seen: Seen[] = [];
let route: (s: Seen) => unknown = () => ({});
const realFetch = globalThis.fetch;
const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());

describe('İstemci', () => {
  beforeEach(() => {
    store.clear();
    store.set('similarclub:device-key', 'device-key-1');
    store.set('similarclub:api-session', 'S1');
    seen = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const raw = init?.body;
      const s: Seen = { method: init?.method ?? 'GET', path: url.pathname + url.search, body: typeof raw === 'string' ? JSON.parse(raw) : raw };
      seen.push(s);
      return new Response(JSON.stringify(route(s)), { status: 200 });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test('sayfa, sonraki sayfa, susturulan türler ve okundu; sayı her cevaptan alınır', async () => {
    const { markNoticesRead, noticePage, noticeState, refreshNoticeCount, resetNotices, setMutedTypes } = await client();
    route = (s) => (s.path === '/api/notices/read' ? { unread: 1 } : { notices: [N(5)], unread: 3, more: true });
    const p = await noticePage();
    assert.deepEqual(p.notices.map((n) => n.id), [5]);
    assert.equal(noticeState().unread, 3);
    await noticePage(5, 20);
    setMutedTypes(['follow', 'visit']);
    await refreshNoticeCount();
    assert.equal(await markNoticesRead([5]), 1);
    assert.equal(noticeState().unread, 1);
    await markNoticesRead('all');
    assert.equal(await markNoticesRead([]), 1, 'boş liste sunucuya gitmez');
    assert.deepEqual(
      seen.map((s) => `${s.method} ${s.path}`),
      [
        'GET /api/notices?limit=30',
        'GET /api/notices?limit=20&before=5',
        'GET /api/notices?limit=1&hide=follow%2Cvisit',
        'GET /api/notices?limit=1&hide=follow%2Cvisit',
        'POST /api/notices/read',
        'POST /api/notices/read',
      ],
    );
    assert.deepEqual(seen[4].body, { ids: [5], hide: ['follow', 'visit'] });
    assert.deepEqual(seen[5].body, { all: true, hide: ['follow', 'visit'] });
    const news = noticeState().news;
    resetNotices();
    assert.equal(noticeState().unread, 0, 'çıkışta sayı sıfırlanır');
    assert.equal(noticeState().news, news + 1);
  });

  test('bozuk cevap sayıyı bozmaz', async () => {
    const { markNoticesRead, noticePage, noticeState } = await client();
    route = () => ({ notices: [N(1)], unread: 2 });
    await noticePage();
    route = () => ({ ok: true });
    assert.deepEqual((await noticePage()).notices, []);
    assert.equal(noticeState().unread, 0, 'sayısız boş sayfa: 0');
    route = () => ({ notices: [N(1)], unread: 2 });
    await noticePage();
    route = () => 'bozuk';
    assert.equal(await markNoticesRead([1]), null);
    assert.equal(noticeState().unread, 2, 'sayısız cevap sayıyı değiştirmez');
  });
});
