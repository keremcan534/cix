// Destek yanıtındaki düğme (support-actions.mjs) and the knowledge that tells opening something from joining it
// (support-ai-knowledge.mjs): pure, no database. The owners' report (16 Dec 2026): "Ajans açmak istiyorum" got the way
// to join an agency.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { ACTION_KEYS, SUPPORT_ACTIONS, actionList, actionOf } from '../support-actions.mjs';
import { qa } from '../support-ai-knowledge.mjs';
import { plain } from '../support-ai-rules.mjs';

test('düğme anahtarı yalnız izin listesinden: bağlantı, uydurma ve nesne adları reddedilir', () => {
  for (const k of ACTION_KEYS) assert.equal(actionOf(k), k);
  for (const none of [null, undefined, '']) assert.equal(actionOf(none), null);
  for (const bad of ['https://kotu.example', '/ajans?basvuru=1', 'similarclub://ajans', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'AGENCY_APPLY', ' agency_apply', 1, true, {}, ['vip']])
    assert.equal(actionOf(bad), undefined, String(bad));
  // The column's check (migration 280) takes every key.
  for (const k of ACTION_KEYS) assert.match(k, /^[a-z_]{1,40}$/);
  assert.deepEqual(actionList().map((a) => a.key), ACTION_KEYS);
  for (const { key, label } of actionList()) assert.ok(label.length >= 2 && label.length <= 24 && SUPPORT_ACTIONS[key].when.length > 5, key);
});

test('uygulamanın düğme listesi sunucununkiyle aynı (eski APK bilmediği anahtarda düğme göstermez)', () => {
  const app = fs.readFileSync(new URL('../../../app/src/lib/support-actions.ts', import.meta.url), 'utf8');
  for (const k of ACTION_KEYS) assert.ok(new RegExp(`\\b${k}: \\{ label: '${SUPPORT_ACTIONS[k].label}'`).test(app), `uygulamada ${k}`);
  const appKeys = [...app.matchAll(/^ {2}([a-z_]+): \{ label:/gm)].map((m) => m[1]);
  assert.deepEqual(appKeys, ACTION_KEYS);
});

const entry = (re) => qa().filter(([q]) => re.test(plain(q)));

test('"ajans açmak" kendi girişine düşer; katılma girişi açmayı anlatmaz', () => {
  const opening = entry(/ajans .*(?:acilir|kurarim)/);
  assert.equal(opening.length, 1, 'tek bir "ajans açma" girişi');
  const [, a] = opening[0];
  assert.match(a, /Ajans Başvurusu afişine/);
  assert.match(a, /yönetim değerlendirir/);
  assert.doesNotMatch(a, /Davet koduyla katıl|Yayıncı ol/);
  const joining = entry(/ajansa nasil katilinir/);
  assert.equal(joining.length, 1);
  assert.match(joining[0][1], /Davet koduyla katıl/);
  assert.match(joining[0][1], /kendi ajansını açmak değildir/);
});

test('karışabilecek çiftlerin ikisi de ayrı giriş: aile kurmak/katılmak, oda açmak/girmek', () => {
  assert.equal(entry(/ailemi nasil kurarim/).length, 1);
  assert.equal(entry(/aileye nasil katilinir/).length, 1);
  assert.equal(entry(/odami nasil acarim/).length, 1);
  assert.equal(entry(/odasina nasil girilir/).length, 1);
  // No question mixes the two any more.
  assert.equal(entry(/kurulur ya da .*katilinir/).length, 0);
});
