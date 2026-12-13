// Mikrofonda AFK (afk-seat-rules.mjs, owners 30 Nov 2026): microphone on is never AFK; microphone off and no touch for
// the setting's minutes is; a warning 5 minutes before; never on a guess (no report, an old report unless the app went
// to the background, LiveKit not saying the microphone is off); the owner and the Patron koltuğu are never moved.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { FRESH_MS, WARN_MIN, afkExempt, afkSeatAction, afkSeatLine } from '../afk-seat-rules.mjs';
import { RANK_DEFAULTS } from '../room-rank-rules.mjs';

const now = 1_800_000_000_000;
const on = (over = {}) => ({ seat: 3, micOn: false, report: { idleSec: 0, at: now, background: false }, minutes: 60, now, ...over });
const idle = (min, extra = {}) => ({ idleSec: min * 60, at: now, background: false, ...extra });

describe('Mikrofonda AFK', () => {
  test('varsayılanlar: 60 dakika, sonra 15 dakika bekleme; uyarı 5 dakika önce', () => {
    assert.equal(RANK_DEFAULTS.rankAfkSeatMin, 60);
    assert.equal(RANK_DEFAULTS.rankAfkSeatHoldMin, 15);
    assert.equal(WARN_MIN, 5);
  });

  test('mikrofon kapalı ve dokunmuyor: 55. dakikada uyarı, 60. dakikada Balkon', () => {
    assert.equal(afkSeatAction(on({ report: idle(10) })), 'none');
    assert.equal(afkSeatAction(on({ report: idle(54) })), 'none');
    assert.equal(afkSeatAction(on({ report: idle(55) })), 'warn');
    assert.equal(afkSeatAction(on({ report: idle(60) })), 'remove');
    // The report is a minute old: its idle time runs on.
    assert.equal(afkSeatAction(on({ report: idle(59, { at: now - 60_000 }) })), 'remove');
  });

  test('mikrofon açıksa AFK değildir; mikrofonda değilse ya da bilinmiyorsa dokunulmaz', () => {
    assert.equal(afkSeatAction(on({ micOn: true, report: idle(500) })), 'none');
    assert.equal(afkSeatAction(on({ micOn: null, report: idle(500) })), 'none', 'ses sunucusu söylemiyor');
    assert.equal(afkSeatAction(on({ seat: null, report: idle(500) })), 'none', 'Balkon’daki');
  });

  test('tahminle yapılmaz: rapor yok, eski rapor; arka plana geçmiş telefonun son raporu geçerli', () => {
    assert.equal(afkSeatAction(on({ report: null })), 'none', 'eski uygulama rapor göndermez');
    assert.equal(afkSeatAction(on({ report: idle(70, { at: now - FRESH_MS - 1 }) })), 'none', 'rapor eskidi');
    // In the background the phone may stop reporting: the idle time runs on from its last word.
    assert.equal(afkSeatAction(on({ report: idle(1, { at: now - 60 * 60_000, background: true }) })), 'remove');
    assert.equal(afkSeatAction(on({ report: idle(1, { at: now - 55 * 60_000, background: true }) })), 'warn');
  });

  test('oda sahibi ve Patron koltuğundaki alınmaz; ayar 0 ise kapalı', () => {
    assert.equal(afkSeatAction(on({ report: idle(500), exempt: true })), 'none');
    assert.equal(afkSeatAction(on({ report: idle(500), minutes: 0 })), 'none');
    assert.equal(afkSeatAction(on({ report: idle(25), minutes: 30 })), 'warn', 'ayar 30 dakikaysa 25. dakikada uyarı');
  });

  // Owners, 13 Dec 2026: "Ajans sahipleri mikten düşmesin". The set is read fresh each count (room-rank.mjs).
  test('ajans sahibi düşmez, sıradan kişi düşer, ajansı biten düşer', () => {
    const room = { owner: 'sahip', boss: 'patron' };
    const move = (uid, agencyOwners) => afkSeatAction(on({ report: idle(500), exempt: afkExempt(uid, { ...room, agencyOwners }) }));
    assert.equal(move('ajansci', new Set(['ajansci'])), 'none', 'aktif ajansın sahibi');
    assert.equal(afkSeatAction(on({ report: idle(55), exempt: afkExempt('ajansci', { ...room, agencyOwners: new Set(['ajansci']) }) })), 'none', 'uyarı da yok');
    assert.equal(move('kisi', new Set(['ajansci'])), 'remove', 'sıradan kişi');
    assert.equal(move('ajansci', new Set()), 'remove', 'ajans sahipliği bitti');
    assert.equal(move('sahip', new Set()), 'none', 'oda sahibi');
    assert.equal(move('patron', new Set()), 'none', 'Patron koltuğu');
    assert.equal(afkExempt('kisi', { owner: 'sahip' }), false, 'Patron koltuğu boş');
  });

  test('odanın satırı', () => {
    assert.equal(afkSeatLine('Ayşe'), "Ayşe uzun süre hareketsiz kaldığı için Balkon'a alındı");
  });
});
