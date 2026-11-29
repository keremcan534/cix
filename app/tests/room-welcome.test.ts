// Özel oda karşılama mesajı on the phone (lib/room-welcome): the server's answers read defensively, the newcomer's line,
// the editor's preview and why it is locked (server/api/rank-room-welcome.mjs decides everything).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { parseTakenWelcome, parseWelcomeEditor, previewWelcome, welcomeHelp, welcomeLine, welcomeLock } from '@/lib/room-welcome';

const editor = (over: Record<string, unknown> = {}) => ({
  welcome: { text: 'Hoş geldin {ad}!', enabled: true, author: { id: 'u1', name: 'Kont Ali', publicNo: '100000000001' }, mine: false, showing: true, updatedAt: '2026-11-29T20:00:00Z' },
  right: { status: 'available', active: true, requiredRank: 3, requiredRankName: 'Kont' },
  maxChars: 120,
  repeatHours: 24,
  variable: '{ad}',
  ...over,
});

describe('Oda karşılama mesajı', () => {
  test('düzenleyicinin görünümü okunur; bozuk cevap düşmez', () => {
    const v = parseWelcomeEditor(editor());
    assert.deepEqual(v, {
      welcome: { text: 'Hoş geldin {ad}!', enabled: true, authorName: 'Kont Ali', mine: false, showing: true },
      right: { status: 'available', active: true, requiredRankName: 'Kont' },
      maxChars: 120,
      repeatHours: 24,
    });
    assert.equal(parseWelcomeEditor(editor({ welcome: null }))?.welcome, null);
    for (const bad of [null, 'x', 3, [], {}, { right: 'x' }]) assert.equal(parseWelcomeEditor(bad), null, JSON.stringify(bad));
    const odd = parseWelcomeEditor(editor({ maxChars: 9999, repeatHours: -1, right: { status: 'uçuk', active: true } }));
    assert.deepEqual([odd?.maxChars, odd?.repeatHours, odd?.right.status, odd?.right.active], [120, 24, 'soon', false], 'bilinmeyen durum kilitli sayılır');
  });

  test('girenin satırı: sunucunun metni, sistem satırı; yoksa hiçbir şey', () => {
    const w = parseTakenWelcome({ welcome: { text: '  Hoş geldin Ayşe!  ', by: { name: 'Kont Ali' } } });
    assert.deepEqual(w, { text: 'Hoş geldin Ayşe!', by: 'Kont Ali' });
    assert.equal(welcomeLine(w!), '👋 Hoş geldin Ayşe!');
    for (const none of [{ welcome: null }, {}, null, { welcome: { text: '   ' } }, { welcome: { text: 5 } }]) assert.equal(parseTakenWelcome(none), null);
    assert.equal(parseTakenWelcome({ welcome: { text: 'a'.repeat(2000) } })?.text.length, 400, 'uzun metin kırpılır');
  });

  test('önizleme adı koyar; kilit nedenleri yapılacak şeyi söyler', () => {
    assert.equal(previewWelcome(' Selam {AD}, {ad} hoş geldin ', 'Ayşe'), 'Selam Ayşe, Ayşe hoş geldin');
    assert.equal(welcomeLock({ status: 'available', active: true, requiredRankName: 'Kont' }), null);
    assert.match(welcomeLock({ status: 'rank_required', active: false, requiredRankName: 'Kont' }) ?? '', /Kont ve üzeri/);
    assert.match(welcomeLock({ status: 'rank_required', active: false, requiredRankName: null }) ?? '', /hiçbir rütbede/);
    assert.match(welcomeLock({ status: 'expired', active: false, requiredRankName: 'Kont' }) ?? '', /yenile/);
    assert.match(welcomeLock({ status: 'off', active: false, requiredRankName: 'Kont' }) ?? '', /Rütbe Ayrıcalıklarım/);
    assert.match(welcomeLock({ status: 'suspended', active: false, requiredRankName: 'Kont' }) ?? '', /Geçici/);
    assert.match(welcomeHelp(12), /12 saatte bir/);
  });
});
