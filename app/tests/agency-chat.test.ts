// Ajans sohbet grubu (lib/agency-chat-view): how a member's status reads, in which order members are listed, and how
// the lines read every 4 seconds and the one I just sent go into the chat.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { byPresence, lastSeenText, memberStatus, mergeMessages, type AgencyChatMember, type AgencyChatMessage } from '@/lib/agency-chat-view';

const NOW = Date.parse('2026-11-11T12:00:00Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const m = (name: string, x: Partial<AgencyChatMember>): AgencyChatMember => ({ id: name, name, avatarUrl: null, gender: null, role: 'streamer', online: false, room: null, lastSeenAt: null, ...x });

describe('Ajans sohbet grubu: üye durumu', () => {
  test('en son ne zaman', () => {
    assert.equal(lastSeenText(ago(0), NOW), 'Şimdi');
    assert.equal(lastSeenText(ago(12), NOW), '12 dk önce');
    assert.equal(lastSeenText(ago(3 * 60 + 5), NOW), '3 sa önce');
    assert.equal(lastSeenText(ago(30 * 60), NOW), 'Dün');
    assert.equal(lastSeenText(ago(4 * 24 * 60), NOW), '4 gün önce');
    assert.equal(lastSeenText(null, NOW), '');
    assert.equal(lastSeenText('bozuk', NOW), '');
  });
  test('oda, çevrim içi, son görülme, gizli', () => {
    assert.equal(memberStatus({ online: true, room: { id: 'r', title: 'Keyfe keder' }, lastSeenAt: ago(0) }, NOW), 'Odada · Keyfe keder');
    assert.equal(memberStatus({ online: true, room: null, lastSeenAt: ago(1) }, NOW), 'Çevrim içi');
    assert.equal(memberStatus({ online: false, room: null, lastSeenAt: ago(90) }, NOW), 'Son görülme: 1 sa önce');
    assert.equal(memberStatus({ online: false, room: null, lastSeenAt: null }, NOW), 'Çevrim dışı');
    assert.equal(memberStatus({ online: null, room: null, lastSeenAt: null }, NOW), 'Durumunu gizliyor');
  });
  test('sıra: odadakiler, çevrim içi olanlar, en son girenler, gizleyenler', () => {
    const list = [
      m('Gizli', { online: null }),
      m('Dün', { lastSeenAt: ago(30 * 60) }),
      m('Çevrim içi', { online: true, lastSeenAt: ago(1) }),
      m('Az önce', { lastSeenAt: ago(20) }),
      m('Odada', { online: true, room: { id: 'r', title: 'Oda' }, lastSeenAt: ago(2) }),
    ];
    assert.deepEqual(list.sort(byPresence).map((x) => x.name), ['Odada', 'Çevrim içi', 'Az önce', 'Dün', 'Gizli']);
  });
});

const line = (id: string, who = 'Ayşe'): AgencyChatMessage => ({ id, author: { id: who, name: who, avatarUrl: null, gender: null }, text: `satır ${id}`, createdAt: '2026-12-05T10:00:00.000Z' });

describe('Ajans sohbet grubu: satırlar', () => {
  test('benden önce yazılan satır, benimkinin altına değil üstüne girer', () => {
    // Read up to 10; Ayşe wrote 11, then I sent 12 before the next read; that read brings 11 and 12.
    let shown = mergeMessages([], [line('9'), line('10')]);
    shown = mergeMessages(shown, [line('12', 'Ben')]);
    shown = mergeMessages(shown, [line('11'), line('12', 'Ben')]);
    assert.deepEqual(shown.map((m) => m.id), ['9', '10', '11', '12']);
  });
  test("sıra sayıya göre: 100, 99'dan sonra gelir", () => {
    assert.deepEqual(mergeMessages([line('98'), line('99')], [line('100')]).map((m) => m.id), ['98', '99', '100']);
  });
  test('yeni bir şey gelmeyen okuma listeyi olduğu gibi bırakır (ekran yeniden çizilmez)', () => {
    const shown = [line('1'), line('2')];
    assert.equal(mergeMessages(shown, []), shown);
    assert.equal(mergeMessages(shown, [line('2')]), shown);
    const more = mergeMessages(shown, [line('3')]);
    assert.notEqual(more, shown);
    assert.equal(more[0], shown[0], 'eski satır aynı nesne kalır');
  });
});
