// Kadın yüz doğrulaması's rule (woman-rule.mjs; docs/superpowers/specs/2026-11-30-kadin-yuz-dogrulama-design.md):
// whether a "Kadın" account counts as a woman now, in JS and in SQL. Pure: the day is passed in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shownGender, shownGenderSql, womanOk, womanRuleOn, womanSql } from '../woman-rule.mjs';

// 5 Nov 2026, 15:00 in Istanbul.
const NOW = Date.parse('2026-11-05T12:00:00Z');
const PAST = '2026-11-05';
const FUTURE = '2026-11-06';
const kadin = (o = {}) => ({ gender: 'Kadın', woman_verified_at: null, woman_check_open: false, gender_hidden: false, ...o });

test('kural: gün yoksa ya da gelmediyse kapalı; gün başladıysa açık (İstanbul 00.00)', () => {
  assert.equal(womanRuleOn(null, NOW), false);
  assert.equal(womanRuleOn('', NOW), false);
  assert.equal(womanRuleOn(FUTURE, NOW), false);
  assert.equal(womanRuleOn(PAST, NOW), true);
  assert.equal(womanRuleOn(FUTURE, Date.parse('2026-11-05T21:00:00Z')), true);
});

test('kadın sayılır mı: kural kapalıyken her Kadın; açıkken yalnız doğrulanmış ya da doğrulaması açık olan', () => {
  assert.equal(womanOk(kadin(), null, NOW), true);
  assert.equal(womanOk(kadin(), FUTURE, NOW), true);
  assert.equal(womanOk(kadin(), PAST, NOW), false);
  assert.equal(womanOk(kadin({ woman_verified_at: new Date() }), PAST, NOW), true);
  assert.equal(womanOk(kadin({ woman_check_open: true }), PAST, NOW), true);
  assert.equal(womanOk({ gender: 'Erkek', woman_verified_at: new Date() }, null, NOW), false);
  assert.equal(womanOk({ gender: null }, null, NOW), false);
  assert.equal(womanOk(null, null, NOW), false);
});

test('başkalarına görünen cinsiyet: gizli → yok; Erkek → Erkek; doğrulanmamış Kadın kural açıkken → yok', () => {
  assert.equal(shownGender(kadin(), PAST, NOW), null);
  assert.equal(shownGender(kadin(), FUTURE, NOW), 'Kadın');
  assert.equal(shownGender(kadin({ woman_verified_at: new Date() }), PAST, NOW), 'Kadın');
  assert.equal(shownGender(kadin({ gender_hidden: true, woman_verified_at: new Date() }), PAST, NOW), null);
  assert.equal(shownGender({ gender: 'Erkek', gender_hidden: false }, PAST, NOW), 'Erkek');
  assert.equal(shownGender({ gender: null }, PAST, NOW), null);
});

test('SQL: kural kapalıyken bugünkü ifade aynen; açıkken doğrulama sütunları', () => {
  assert.equal(womanSql('u', null, NOW), "(u.gender = 'Kadın')");
  assert.equal(womanSql('w', FUTURE, NOW), "(w.gender = 'Kadın')");
  assert.equal(womanSql('u', PAST, NOW), "(u.gender = 'Kadın' AND (u.woman_verified_at IS NOT NULL OR u.woman_check_open))");
  assert.equal(shownGenderSql('u', null, NOW), 'CASE WHEN u.gender_hidden THEN NULL ELSE u.gender END');
  assert.equal(
    shownGenderSql('u', PAST, NOW),
    "CASE WHEN u.gender_hidden THEN NULL WHEN u.gender = 'Erkek' THEN 'Erkek' WHEN (u.gender = 'Kadın' AND (u.woman_verified_at IS NOT NULL OR u.woman_check_open)) THEN 'Kadın' END",
  );
});
