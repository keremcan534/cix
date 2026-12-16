/// <reference types="node" />
// Aile Faz 2 in the app: the chat's pure rules (lib/family-chat-core: merging, the @ list, what a long press offers)
// and the live client (lib/live/family): a malformed line is dropped, an older server's answer still opens the chat,
// what a send carries, the notification choices and the family's rooms with my own. Aile Asistanı's switch names are
// the server's (server/api/family-rules.mjs). The phone's storage is a stand-in (tests/api-stub-hooks.mjs); fetch is
// a fake server.
import { register } from 'node:module';
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import * as rules from '../../server/api/family-rules.mjs';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
function serve(body: unknown) {
  const asked: { method: string; url: string; body: unknown }[] = [];
  store.set('similarclub:api-session', 'session-1');
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    asked.push({ method: init?.method ?? 'GET', url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return asked;
}

const person = (id: string, name: string) => ({ id, name, avatarUrl: null, gender: null });
const line = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  author: person('u1', 'Ayşe'),
  text: `satır ${id}`,
  createdAt: '2026-11-29T10:00:00.000Z',
  kind: 'text',
  about: null,
  replyTo: null,
  media: null,
  room: null,
  mentions: [],
  pinned: false,
  deleted: false,
  ...over,
});

describe('Aile sohbeti, kurallar', () => {
  test('birleştirme: yeniden okunan satır yerini alır, sıra sunucununki', async () => {
    const core = await import('@/lib/family-chat-core');
    const fam = await import('@/lib/live/family');
    const a = [fam.chatLine(line('2'))!, fam.chatLine(line('5'))!];
    const merged = core.mergeLines(a, [fam.chatLine(line('5', { deleted: true, text: '' }))!, fam.chatLine(line('10'))!, fam.chatLine(line('3'))!]);
    assert.deepEqual(
      merged.map((m) => [m.id, m.deleted]),
      [
        ['2', false],
        ['3', false],
        ['5', true],
        ['10', false],
      ],
    );
    assert.equal(core.newestId(merged), '10');
    assert.equal(core.newestId([]), undefined);
    // A new line after the newest is read with `after`; a delete or a pin reads the latest page again.
    assert.equal(core.readFor({ id: '11' }, '10'), 'after');
    assert.equal(core.readFor({ id: '5' }, '10'), 'latest');
    assert.equal(core.readFor({}, '10'), 'latest');
    assert.equal(core.readFor({ id: '3' }, undefined), 'latest');
  });

  test('@ etiketi: yazılan kelime, tam ad, metinde kalanlar', async () => {
    const core = await import('@/lib/family-chat-core');
    assert.equal(core.mentionQuery('selam @Ay'), 'Ay');
    assert.equal(core.mentionQuery('@'), '');
    assert.equal(core.mentionQuery('e-posta a@b'), null, 'kelime içindeki @ etiket değil');
    assert.equal(core.mentionQuery('@Ayşe naber'), null, 'boşluktan sonra bitti');
    assert.equal(core.applyMention('selam @Ay', 'Ayşe Yılmaz'), 'selam @Ayşe Yılmaz ');
    const members = [person('me', 'Mert'), person('u1', 'Ayşe Yılmaz'), person('u2', 'AYDIN'), person('u3', 'Can')];
    assert.deepEqual(
      core.matchMembers(members, 'ay', 'me').map((m) => m.id),
      ['u1', 'u2'],
    );
    assert.deepEqual(
      core.matchMembers(members, '', 'me', 2).map((m) => m.id),
      ['u1', 'u2'],
    );
    const picked = [person('u1', 'Ayşe Yılmaz'), person('u3', 'Can'), person('u1', 'Ayşe Yılmaz')];
    assert.deepEqual(core.mentionsIn('@Ayşe Yılmaz bakar mısın', picked), ['u1'], 'silinen etiket gitmez');
    assert.equal(core.namesMe({ mentions: ['me'] }, 'me'), true);
    assert.equal(core.namesMe({ mentions: ['me'] }, null), false);
  });

  test('uzun basma: yanıt, sabitleme, rütbeyle silme ve susturma', async () => {
    const core = await import('@/lib/family-chat-core');
    const fam = await import('@/lib/live/family');
    const ranks: Record<string, 'reis' | 'yonetici' | 'uye'> = { lead: 'reis', mgr: 'yonetici', m: 'uye' };
    const ctx = (me: string, may: { announce: boolean; chat: boolean }, muted = false) => ({ me, myRank: ranks[me] ?? null, may, rankOf: (id: string) => ranks[id] ?? null, muted });
    const of = (author: string | null, over: Record<string, unknown> = {}) => fam.chatLine(line('1', { author: author ? person(author, author) : null, kind: author ? 'text' : 'assistant', ...over }))!;
    // An ordinary member: answer, delete their own, someone's profile.
    assert.deepEqual(core.lineActions(of('m'), ctx('m', { announce: false, chat: false })), ['reply', 'delete']);
    assert.deepEqual(core.lineActions(of('mgr'), ctx('m', { announce: false, chat: false })), ['reply', 'profile']);
    // A manager: a member's line can be deleted and its writer muted; the leader's can't.
    assert.deepEqual(core.lineActions(of('m'), ctx('mgr', { announce: true, chat: true })), ['reply', 'pin', 'delete', 'mute', 'profile']);
    assert.deepEqual(core.lineActions(of('lead', { pinned: true }), ctx('mgr', { announce: true, chat: true })), ['reply', 'unpin', 'profile']);
    // Someone who left counts as the lowest rank: deletable, not mutable (not in the family).
    assert.deepEqual(core.lineActions(of('gone'), ctx('mgr', { announce: false, chat: true })), ['reply', 'delete', 'profile']);
    // Aile Asistanı's line: deleted with the right alone; no profile.
    assert.deepEqual(core.lineActions(of(null), ctx('mgr', { announce: false, chat: true })), ['reply', 'delete']);
    assert.deepEqual(core.lineActions(of(null), ctx('m', { announce: false, chat: false })), ['reply']);
    // Muted: no answer; a deleted line: nothing.
    assert.deepEqual(core.lineActions(of('m'), ctx('m', { announce: false, chat: false }, true)), ['delete']);
    assert.deepEqual(core.lineActions(of('m', { deleted: true }), ctx('lead', { announce: true, chat: true })), []);
    // Aile mesaj çevirisi (Rütbe): another person's words; open or locked as the server says; never while "Yakında".
    const tr = (me: string, translate: 'open' | 'locked' | null, muted = false) => ({ ...ctx(me, { announce: false, chat: false }, muted), translate });
    assert.deepEqual(core.lineActions(of('lead'), tr('m', 'open')), ['reply', 'translate', 'profile']);
    assert.deepEqual(core.lineActions(of('lead'), tr('m', 'locked')), ['reply', 'translate', 'profile']);
    assert.deepEqual(core.lineActions(of('lead'), tr('m', null)), ['reply', 'profile'], 'Yakında: Çevir yok');
    assert.deepEqual(core.lineActions(of('m'), tr('m', 'open')), ['reply', 'delete'], 'kendi satırım çevrilmez');
    assert.deepEqual(core.lineActions(of('lead', { kind: 'announcement' }), tr('m', 'open')), ['reply', 'translate', 'profile']);
    assert.deepEqual(core.lineActions(of('lead', { kind: 'image', text: '' }), tr('m', 'open')), ['reply', 'profile'], 'yazısız satır');
    assert.deepEqual(core.lineActions(of(null), tr('m', 'open')), ['reply'], 'Aile Asistanı');
    assert.deepEqual(core.lineActions(of('lead'), tr('m', 'open', true)), ['translate', 'profile'], 'susturulmuş da okur');
    assert.deepEqual(
      ['available', 'quota_exhausted', 'rank_required', 'expired', 'suspended', 'soon', 'disabled', 'off', undefined].map(core.translateRight),
      ['open', 'open', 'locked', 'locked', 'locked', null, null, null, null],
    );
  });

  test('yeni ya da değişen satır gelmezse aynı liste döner; değişmeyen satır aynı kalır (yeniden çizilmez)', async () => {
    const core = await import('@/lib/family-chat-core');
    const fam = await import('@/lib/live/family');
    const a = [fam.chatLine(line('2'))!, fam.chatLine(line('5'))!];
    // The 4-second read with nothing new, and the latest page read again with the same lines.
    assert.equal(core.mergeLines(a, []), a);
    assert.equal(core.mergeLines(a, [fam.chatLine(line('2'))!, fam.chatLine(line('5'))!]), a);
    const pinned = core.mergeLines(a, [fam.chatLine(line('2'))!, fam.chatLine(line('5', { pinned: true }))!]);
    assert.notEqual(pinned, a, 'değişen satır yeni liste');
    assert.equal(pinned[0], a[0], 'değişmeyen satır aynı nesne');
    assert.equal(pinned[1].pinned, true);
    // The pinned bar: the same pins read again are the same.
    assert.equal(core.sameLines(a, a.map((m) => ({ ...m }))), true);
    assert.equal(core.sameLines(a, [a[0]]), false);
    assert.equal(core.sameLines(a, pinned), false);
  });
  test('satırın saati Intl olmadan, Türkçe saatle birebir aynı', async () => {
    const { clockOf } = await import('@/lib/dm-thread');
    for (let h = 0; h < 24; h++)
      for (const min of [0, 5, 30, 59]) {
        const iso = new Date(2026, 10, 29, h, min, 17).toISOString();
        assert.equal(clockOf(iso), new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }), iso);
      }
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const src = readFileSync(resolve(import.meta.dirname, '../src/components/family-chat-live.tsx'), 'utf8');
    assert.doesNotMatch(src, /toLocaleTimeString/, 'satır başına Intl yok');
    // Lines are memo with taps that stay the same, so typing or a read with nothing new doesn't redraw them.
    assert.match(src, /const Row = memo\(function Row/);
    assert.match(src, /setPins\(\(cur\) => \(core\.sameLines\(cur, page\.pins\) \? cur : page\.pins\)\)/);
  });
  test('süre ve gün başlıkları', async () => {
    const core = await import('@/lib/family-chat-core');
    assert.equal(core.clock(7_400), '0:07');
    assert.equal(core.clock(61_000), '1:01');
    assert.equal(core.clock(null), '0:00');
    const now = new Date('2026-11-29T15:00:00');
    assert.equal(core.dayLabel('2026-11-29T09:00:00', now), 'Bugün');
    assert.equal(core.dayLabel('2026-11-28T23:00:00', now), 'Dün');
    assert.match(core.dayLabel('2026-11-12T10:00:00', now), /12 Kasım/);
    assert.match(core.dayLabel('2025-11-12T10:00:00', now), /2025/);
    assert.ok(core.MUTE_HOURS.every((x) => x.hours >= 1 && x.hours <= 168));
    // The server's stand-ins (family-chat.mjs) aren't shown as words under a photo, a voice note or a room.
    assert.equal(core.captionOf({ kind: 'image', text: '📷 Fotoğraf', room: null }), '');
    assert.equal(core.captionOf({ kind: 'image', text: 'Bakın', room: null }), 'Bakın');
    assert.equal(core.captionOf({ kind: 'voice', text: '🎤 Sesli mesaj', room: null }), '');
    assert.equal(core.captionOf({ kind: 'room', text: '🎙️ Masa', room: { id: 'r', title: 'Masa', open: true } }), '');
    assert.equal(core.captionOf({ kind: 'room', text: '🎙️ Bir oda', room: { id: 'r', title: '', open: true } }), '');
    assert.equal(core.captionOf({ kind: 'text', text: '📷 Fotoğraf', room: null }), '📷 Fotoğraf');
    assert.equal(core.giftWords('Hediye gönderdi: Gül ×5 → Mert'), 'hediye gönderdi: Gül ×5 → Mert');
  });
});

describe('Aile sohbeti, canlı istemci', () => {
  test('bozuk satır düşer, eksik alanlar varsayılanla; eski sunucu (v=2 bilmeyen) sohbeti açar', async () => {
    const fam = await import('@/lib/live/family');
    let asked = serve({
      messages: [line('1', { kind: 'nope', mentions: ['u2', 5], media: { url: 'https://x/y.jpg' } }), { id: 3 }, null, line('2', { author: null, kind: 'assistant', about: 'welcome' })],
      pins: [line('1', { pinned: true })],
      unread: 4,
      mutedUntil: '2026-11-30T10:00:00.000Z',
    });
    const page = await fam.chatPage({ after: '7' });
    assert.match(asked[0].url, /\/api\/family\/chat\?v=2&after=7$/);
    assert.deepEqual(
      page.messages.map((m) => [m.id, m.kind, m.author?.id ?? null]),
      [
        ['1', 'text', 'u1'],
        ['2', 'assistant', null],
      ],
    );
    assert.deepEqual(page.messages[0].mentions, ['u2']);
    assert.deepEqual(page.messages[0].media, { url: 'https://x/y.jpg', ms: null });
    assert.deepEqual([page.pins.length, page.unread, page.mutedUntil], [1, 4, '2026-11-30T10:00:00.000Z']);
    // A server from before Faz 2: only the old fields.
    asked = serve({ messages: [{ id: '9', author: person('u1', 'Ayşe'), text: 'Merhaba', createdAt: '2026-11-29T10:00:00.000Z' }] });
    const old = await fam.chatPage({ before: '20' });
    assert.match(asked[0].url, /before=20/);
    assert.deepEqual(
      old.messages.map((m) => [m.kind, m.pinned, m.deleted, m.replyTo]),
      [['text', false, false, null]],
    );
    assert.deepEqual([old.pins, old.unread, old.mutedUntil], [[], 0, null]);
  });

  test('gönderme ne taşır; tercihler ve odalar', async () => {
    const fam = await import('@/lib/live/family');
    let asked = serve({ message: line('12', { kind: 'room', room: { id: 'r1', title: 'Masa', open: true } }) });
    const sent = await fam.send({ text: 'Gelin', room: 'r1', replyTo: '4', mentions: ['u2'] });
    assert.deepEqual(asked[0].body, { text: 'Gelin', room: 'r1', replyTo: '4', mentions: ['u2'] });
    assert.deepEqual(sent.room, { id: 'r1', title: 'Masa', open: true });
    serve({ message: { id: 5 } });
    await assert.rejects(fam.send({ text: 'x' }), /gönderilemedi/);
    // Notification choices: an older server's empty answer means the defaults.
    serve({});
    assert.deepEqual(await fam.prefs(), fam.PREFS_DEFAULT);
    asked = serve({ prefs: { chat: 'all', announcements: false, assistant: true, showOnProfile: false } });
    assert.deepEqual(await fam.setPrefs({ chat: 'all' }), { chat: 'all', announcements: false, assistant: true, showOnProfile: false });
    assert.deepEqual(asked[0].body, { chat: 'all' });
    // Rooms, and my own room (none from an older server).
    serve({ rooms: [{ id: 'r1', title: 'Masa', owner: { id: 'u1', name: 'Ayşe' }, kind: 'uyeler', kindName: 'Yalnız üyelere', listeners: 3, linked: true }, { title: 'kimliksiz' }], mine: { id: 'r9', title: 'Benim', linked: 'garip' } });
    const r = await fam.rooms();
    assert.deepEqual(
      r.rooms.map((x) => [x.id, x.kind, x.listeners]),
      [['r1', 'uyeler', 3]],
    );
    assert.deepEqual(r.mine, { id: 'r9', title: 'Benim', linked: 'none' });
    serve({ rooms: [] });
    assert.equal((await fam.rooms()).mine, null);
  });

  test("Aile Asistanı'nın türleri ve oda türleri sunucununkiyle aynı", async () => {
    const fam = await import('@/lib/live/family');
    assert.deepEqual(Object.keys(fam.ROOM_KIND_NAME), rules.FAMILY_ROOM_KINDS);
    assert.deepEqual(Object.keys(fam.ASSISTANT_NAME), rules.ASSISTANT_KINDS);
  });
});
