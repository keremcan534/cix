// Destek talepleri on the Destek screen (lib/support-tickets): a server ticket in the demo's shape (status words, "Destek"
// for staff lines, photos), the form's checks before sending, and the Sorun Takibi summary.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import type { ServerTicket } from '@/lib/api';
import { SUPPORT_ACTIONS, supportActionOf } from '@/lib/support-actions';
import { AI_CATEGORIES, AI_PREFIX, TICKET_STATUS_LABEL, aiNote, ticketProblem, ticketSummary, ticketView } from '@/lib/support-tickets';
// Plain JavaScript module of the server; TypeScript reads it through allowJs.
import * as server from '../../server/api/support-ai-rules.mjs';

const at = (h: number, m = 0) => new Date(2026, 10, 10, h, m).toISOString();
const ticket = (p: Partial<ServerTicket> = {}): ServerTicket => ({
  id: '7',
  number: 'TK-10007',
  category: 'Ödeme',
  feedback: false,
  text: 'Ödemem bakiyeme yansımadı',
  photos: ['https://x/ticket/u/a.jpg'],
  status: 'answered',
  createdAt: at(9, 5),
  updatedAt: at(10),
  closedAt: null,
  messages: [
    { id: '1', from: 'support', text: 'İnceliyoruz', createdAt: at(9, 30) },
    { id: '2', from: 'user', text: 'Teşekkürler', createdAt: at(9, 45) },
  ],
  ...p,
});

describe('Destek talepleri', () => {
  test('sunucudaki talep demodaki gibi görünür', () => {
    const v = ticketView(ticket(), new Date(2026, 10, 10, 12));
    assert.deepEqual(
      { id: v.id, number: v.number, category: v.category, status: v.status, time: v.time, photos: v.photos, feedback: v.feedback },
      { id: '7', number: 'TK-10007', category: 'Ödeme', status: 'Yanıtlandı', time: '10 Kas 09:05', photos: ['https://x/ticket/u/a.jpg'], feedback: false },
    );
    assert.deepEqual(v.replies, [
      { from: 'support', text: 'İnceliyoruz', time: '10 Kas 09:30' },
      { from: 'me', text: 'Teşekkürler', time: '10 Kas 09:45' },
    ]);
  });

  test('yanıttaki düğme: yalnız bilinen anahtar, yalnız destek satırında; bağlantı ve bozuk değer düşer', () => {
    const line = (from: 'user' | 'support', action: unknown, id = '9') => ({ id, from, text: 'Yol', createdAt: at(10), action });
    const v = ticketView(ticket({ messages: [line('support', 'agency_apply'), line('support', 'family', '10')] }));
    assert.deepEqual(v.replies.map((r) => r.action), ['agency_apply', 'family']);
    for (const bad of ['https://kotu.example', '/ajans?basvuru=1', 'yeni_bir_anahtar', '__proto__', 'toString', 3, null, { key: 'vip' }])
      assert.equal(ticketView(ticket({ messages: [line('support', bad)] })).replies[0].action, undefined, String(bad));
    assert.equal(ticketView(ticket({ messages: [line('user', 'vip')] })).replies[0].action, undefined, 'kişinin satırında düğme olmaz');
    assert.equal(SUPPORT_ACTIONS.agency_apply.href, '/ajans?basvuru=1');
    assert.equal(supportActionOf('agency_apply'), 'agency_apply');
  });

  test('durumlar ve bilinmeyen kategori', () => {
    assert.deepEqual(Object.values(TICKET_STATUS_LABEL), ['Açık', 'Yanıtlandı', 'Yeniden açıldı', 'Çözüldü']);
    assert.equal(ticketView(ticket({ status: 'closed' })).status, 'Çözüldü');
    assert.equal(ticketView(ticket({ status: 'reopened' })).status, 'Yeniden açıldı');
    assert.equal(ticketView(ticket({ category: 'Eski kategori' })).category, 'Teknik', 'listede olmayan Teknik görünür');
  });

  test('yapay zekâ yanıtı etiketle, önsözü olmadan görünür', () => {
    const ai = { id: '3', from: 'support' as const, text: `${AI_PREFIX}Ben > Yükleme`, createdAt: at(10), ai: true };
    const v = ticketView(ticket({ ai: true, human: false, messages: [ai] }), new Date(2026, 10, 10, 12));
    assert.deepEqual(v.replies, [{ from: 'support', text: 'Ben > Yükleme', time: '10 Kas 10:00', ai: true }]);
    assert.deepEqual([v.toStaff, v.waitsStaff], [true, false]);
    // A person who writes the same words is never shown as the AI.
    const fake = ticketView(ticket({ messages: [{ id: '4', from: 'user', text: `${AI_PREFIX}ben`, createdAt: at(10) }] }));
    assert.equal(fake.replies[0].text, `${AI_PREFIX}ben`);
    assert.equal(fake.replies[0].ai, undefined);
  });

  test('yetkiliye aktarma yalnız son yanıt yapay zekânınsa ve talep açıksa', () => {
    const ai = { id: '3', from: 'support' as const, text: `${AI_PREFIX}x`, createdAt: at(10), ai: true };
    const staff = { id: '4', from: 'support' as const, text: 'Buyurun', createdAt: at(11) };
    const state = (p: Partial<ServerTicket>) => { const v = ticketView(ticket({ ai: true, human: false, ...p })); return [v.toStaff, v.waitsStaff]; };
    assert.deepEqual(state({ messages: [ai] }), [true, false]);
    assert.deepEqual(state({ messages: [ai, staff] }), [false, false]);
    assert.deepEqual(state({ messages: [ai], status: 'closed' }), [false, false]);
    assert.deepEqual(state({ messages: [ai], human: true, status: 'reopened' }), [false, true]);
    assert.deepEqual(state({ messages: [], human: true, status: 'open' }), [false, true]);
    assert.deepEqual(state({ messages: [], human: true, status: 'answered' }), [false, false]);
    // A server without the AI: no buttons, no state.
    const old = ticketView(ticket());
    assert.deepEqual([old.toStaff, old.waitsStaff], [false, false]);
  });

  test('formdaki yapay zekâ notu yalnız ona gidebilecek talepte görünür', () => {
    assert.match(aiNote(true, 'Teknik', false, 0) ?? '', /yapay zekâ/);
    assert.equal(aiNote(false, 'Teknik', false, 0), null);
    assert.equal(aiNote(true, 'Teknik', true, 0), null);
    assert.equal(aiNote(true, 'Teknik', false, 1), null);
    for (const c of ['Güvenlik', 'Şikâyet', 'Moderasyon kararı']) assert.equal(aiNote(true, c, false, 0), null, c);
    // The same on both sides (server/api/support-ai-rules.mjs).
    assert.deepEqual([...AI_CATEGORIES], server.AI_CATEGORIES);
    assert.equal(AI_PREFIX, server.AI_PREFIX);
  });

  test('form kontrolleri ve özet', () => {
    assert.match(ticketProblem('kısa', 0) ?? '', /en az 10 karakter/);
    assert.equal(ticketProblem('Uygulama açılışta donuyor', 3), null);
    assert.match(ticketProblem('Uygulama açılışta donuyor', 4) ?? '', /En fazla 3 fotoğraf/);
    assert.match(ticketProblem('x'.repeat(2001), 0) ?? '', /en fazla 2\.000 karakter/);
    assert.equal(ticketSummary([]), undefined);
    assert.equal(ticketSummary([{ status: 'Yanıtlandı' }, { status: 'Açık' }, { status: 'Yanıtlandı' }]), '3 talep · 2 yanıtlandı');
  });
});
