/// <reference types="node" />
// İlişki (lib/relationship-view): the server's answers (server/api/relationships.mjs) read defensively, and the
// settings and texts kept the same as the server's (relationship-rules.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { END_TEXTS, KEEP_TEXTS, PREF_DEFAULTS, PREF_ROWS, RULES_DEFAULT, parseMine, parsePrefs, parsePreview, parseProposal, parseRules, parseSeen, proposalConditions, timeLeft } from '@/lib/relationship-view';
// Plain JavaScript module of the server; TypeScript reads it through allowJs.
import * as server from '../../server/api/relationship-rules.mjs';

const person = (id: string) => ({ id, name: `Kişi ${id}`, avatarUrl: null });

describe('İlişki: sunucunun cevabı', () => {
  test('ayarlar sunucununkiyle aynı: sekiz anahtar, aynı varsayılanlar', () => {
    assert.deepEqual(Object.keys(PREF_DEFAULTS).sort(), Object.values(server.PREF_FIELDS).sort());
    assert.deepEqual(PREF_DEFAULTS, server.prefsOf(null));
    assert.deepEqual(PREF_ROWS.map(([k]) => k).sort(), Object.keys(PREF_DEFAULTS).sort(), 'her ayarın bir satırı var');
    assert.equal(RULES_DEFAULT.answerHours, server.REL_DEFAULTS.relAnswerHours);
    assert.equal(RULES_DEFAULT.noteMax, server.REL_DEFAULTS.relNoteMax);
    assert.equal(RULES_DEFAULT.minAge, server.REL_DEFAULTS.relMinAge);
  });

  test('bozuk ya da eksik cevap çökertmez, varsayılana düşer', () => {
    for (const bad of [null, undefined, 'x', 3, [], {}]) {
      assert.equal(parseMine(bad), null);
      assert.equal(parseSeen(bad), null);
      assert.equal(parseProposal(bad), null);
      assert.equal(parsePreview(bad), null);
      assert.deepEqual(parseRules(bad), RULES_DEFAULT);
      assert.deepEqual(parsePrefs(bad), PREF_DEFAULTS);
    }
    assert.deepEqual(parsePrefs({ showDays: false, notify: 'evet' }), { ...PREF_DEFAULTS, showDays: false });
    const rules = parseRules({ answerHours: 12, free: false, proposalGifts: [{ id: 'bag-cift', name: 'Kalbim Seninle', price: 4999 }, { id: 'x', name: 'Bedava', price: 0 }, 'bozuk'] });
    assert.equal(rules.answerHours, 12);
    assert.equal(rules.free, false);
    assert.deepEqual(rules.proposalGifts.map((g) => g.id), ['bag-cift'], 'fiyatsız ya da bozuk hediye listeye girmez');
  });

  test('ilişkim, profildeki ilişki, teklif ve bitirme önizlemesi', () => {
    const mine = parseMine({ id: 7, since: '2026-11-01T10:00:00Z', days: 29, partner: person('b'), proposedByMe: true, proposalGift: { id: 'free', name: 'İlk Bağ' }, note: 'selam', score: 50, shared: { showDays: false } });
    assert.equal(mine?.partner.id, 'b');
    assert.equal(mine?.shared.showDays, false);
    assert.equal(mine?.proposalGift.name, 'İlk Bağ');
    assert.equal(parseMine({ id: 7, partner: { name: 'kimliksiz' } }), null);
    const seen = parseSeen({ id: 7, a: person('a'), b: person('b'), since: null, days: null, shared: { showLevel: false } });
    assert.deepEqual([seen?.days, seen?.showLevel, seen?.mine], [null, false, false]);
    const p = parseProposal({ id: 3, from: person('a'), to: person('b'), gift: { id: 'c7', name: 'Evlilik Teklifi' }, price: 19999, note: null, expiresAt: '2026-11-30T10:00:00Z' });
    assert.equal(p?.price, 19999);
    const pv = parsePreview({ id: 7, partner: person('b'), days: 12, cooldownDays: 7, ends: ['level', 'card', 'bilinmeyen'], keeps: ['purchases'] });
    assert.deepEqual(pv?.ends.filter((k) => END_TEXTS[k]), ['level', 'card'], 'bilinmeyen madde gösterilmez');
    assert.ok(KEEP_TEXTS[pv!.keeps[0]]);
  });

  test('kalan süre ve koşullar', () => {
    const now = Date.parse('2026-11-29T10:00:00Z');
    assert.equal(timeLeft('2026-11-30T09:30:00Z', now), '23 sa 30 dk');
    assert.equal(timeLeft('2026-11-29T10:20:00Z', now), '20 dk');
    assert.equal(timeLeft('2026-11-29T09:00:00Z', now), 'süresi doldu');
    assert.equal(timeLeft(null, now), null);
    const c = proposalConditions(RULES_DEFAULT, 'Can', false);
    assert.match(c[1], /Can 24 saat içinde/);
    assert.match(c[2], /jeton harcanmaz/);
    assert.match(proposalConditions(RULES_DEFAULT, 'Can', true)[2], /bekletilir/);
  });
});
