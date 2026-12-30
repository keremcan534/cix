// Emülatör engeli on the phone (lib/device-check-core, modules/similar-device-check): the signs it may report, the
// Play Integrity field and nonce, and that the native side, the manifest and the server agree on the codes.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

import { PROOF_EVERY_MS, SIGNS, cleanDrmId, cleanMarkToken, cleanSigns, integrityField, integrityStep, nonceSource, proofDue } from '@/lib/device-check-core';
import { EMPTY_CONFIG, parseConfig } from '@/lib/remote-config';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const KOTLIN = read('../modules/similar-device-check/android/src/main/java/expo/modules/similardevicecheck/SimilarDeviceCheckModule.kt');
const SWIFT = read('../modules/similar-device-check/ios/SimilarDeviceCheckModule.swift');
const JS = read('../modules/similar-device-check/index.ts');
const MARKS = read('../../server/api/device-marks.mjs');
const SANCTIONS = read('../../server/api/sanctions.mjs');
const MANIFEST = read('../modules/similar-device-check/android/src/main/AndroidManifest.xml');
const SERVER = read('../../server/api/device-env.mjs');

describe('Emülatör işaretleri', () => {
  test('yalnız bilinen işaretler, birer kez ve sırayla; bozuk yanıt boş liste', () => {
    assert.deepEqual(cleanSigns(['x86', 'files', 'files', 'uydurma', 3, null, 'qemu']), ['qemu', 'files', 'x86']);
    for (const raw of [null, undefined, 'files', 42, {}, { 0: 'files' }]) assert.deepEqual(cleanSigns(raw), []);
  });

  test('yerel modülün gönderdiği her işaret uygulamanın listesinde var', () => {
    const sent = [...KOTLIN.matchAll(/out\.add\("([a-z_]+)"\)/g)].map((m) => m[1]);
    assert.ok(sent.length >= 7);
    for (const s of sent) assert.ok((SIGNS as readonly string[]).includes(s), s);
  });

  test('sunucunun güçlü ve zayıf işaretleri uygulamanınkilerle aynı', () => {
    const list = (name: string) => JSON.parse(`[${new RegExp(`export const ${name} = Object\\.freeze\\(\\[([^\\]]*)\\]\\)`).exec(SERVER)![1].replace(/'/g, '"')}]`) as string[];
    const strong = list('STRONG');
    const weak = list('WEAK');
    assert.deepEqual([...strong, ...weak].sort(), [...SIGNS].sort());
    // A sign a real phone can show never refuses on its own.
    for (const w of ['x86', 'no_sensors', 'not_device']) assert.ok(weak.includes(w), w);
  });

  test('manifestteki paket sorguları modülün baktığı paketlerle aynı', () => {
    const inManifest = [...MANIFEST.matchAll(/<package android:name="([^"]+)"/g)].map((m) => m[1]).sort();
    const block = /private val PACKAGES = listOf\(([\s\S]*?)\n {2}\)/.exec(KOTLIN)![1];
    const inKotlin = [...block.matchAll(/"([a-z0-9.]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(inKotlin, inManifest);
    assert.ok(inManifest.length >= 10);
  });
});

describe('Play Integrity alanı', () => {
  test('jeton ya da hata, adımla birlikte; uydurma jeton hata olur', () => {
    const token = 'x'.repeat(40);
    assert.deepEqual(integrityField({ token }, 5), { token, step: 5 });
    assert.deepEqual(integrityField({ error: '-2' }, 5), { error: '-2', step: 5 });
    assert.deepEqual(integrityField({ token: 'kısa' }, 5), { error: 'failed', step: 5 });
    assert.deepEqual(integrityField({ error: 'bir şey <b>' }, 5), { error: 'failed', step: 5 });
    for (const raw of [null, undefined, 'tok', [], 7]) assert.deepEqual(integrityField(raw, 1), { error: 'failed', step: 1 });
  });

  test('adım on dakikalık; nonce sunucununkiyle aynı', () => {
    assert.equal(integrityStep(0), 0);
    assert.equal(integrityStep(599_999), 0);
    assert.equal(integrityStep(600_000), 1);
    const src = nonceSource('abc', 7);
    assert.equal(src, 'similarclub-signin:abc:7');
    // The native module hashes src (SHA-256, base64url without padding); the server does the same in nonceOf.
    assert.match(SERVER, /similarclub-signin:\$\{installId\}:\$\{step\}/);
    assert.match(KOTLIN, /Base64\.URL_SAFE or Base64\.NO_WRAP or Base64\.NO_PADDING/);
    assert.equal(crypto.createHash('sha256').update(src).digest('base64url').length, 43);
  });

  test('config: yalnız gerçek true jeton istetir', () => {
    assert.equal(EMPTY_CONFIG.integrity, false);
    assert.equal(parseConfig({ integrity: true }).integrity, true);
    for (const v of [1, 'true', null, undefined, {}]) assert.equal(parseConfig({ integrity: v }).integrity, false, String(v));
  });
});

describe('Sıfırlanan banlı telefon', () => {
  test('DRM kimliği yalnız modülün özeti olarak gider; sunucu aynı biçimi ister', () => {
    const id = 'a1'.repeat(32);
    assert.equal(cleanDrmId(id), id);
    for (const raw of [null, undefined, 7, '', 'A1'.repeat(32), id.slice(1), `${id}0`]) assert.equal(cleanDrmId(raw), undefined);
    assert.ok(SANCTIONS.includes('/^[0-9a-f]{64}$/.test(d.drmId'));
    assert.match(KOTLIN, /MessageDigest\.getInstance\("SHA-256"\)\.digest\(id\)/, 'ham kimlik telefondan çıkmaz');
  });

  test('Apple jetonu tek satır base64; sunucu aynı biçimi ister', () => {
    const t = `${'aB9+/'.repeat(8)}==`;
    assert.equal(cleanMarkToken(t), t);
    for (const raw of [null, 3, 'kısa', `${t}\n${t}`, 'x'.repeat(10_001)]) assert.equal(cleanMarkToken(raw), undefined);
    assert.ok(MARKS.includes('/^[A-Za-z0-9+/=]{20,10000}$/'));
  });

  test('JS’in çağırdığı adlar iki yerel modülde de aynı', () => {
    for (const code of [KOTLIN, SWIFT]) assert.match(code, /Name\("SimilarDeviceCheck"\)/);
    assert.match(KOTLIN, /AsyncFunction\("drmId"\)/);
    assert.match(SWIFT, /AsyncFunction\("markToken"\)/);
    assert.match(JS, /native\.drmId\(\)/);
    assert.match(JS, /native\.markToken\(\)/);
  });

  test('açılışta jeton: iPhone her seferinde, Android haftada bir', () => {
    const now = 1_800_000_000_000;
    assert.equal(proofDue('ios', now, now), true);
    for (const last of [0, NaN]) assert.equal(proofDue('android', last, now), true);
    assert.equal(proofDue('android', now - 1000, now), false);
    assert.equal(proofDue('android', now - PROOF_EVERY_MS, now), true);
    assert.equal(proofDue('android', now + 1000, now), true, 'geri alınmış saat susturmaz');
  });

  test('config: yalnız gerçek true jeton istetir', () => {
    assert.equal(EMPTY_CONFIG.mark, false);
    assert.equal(parseConfig({ mark: true }).mark, true);
    for (const v of [1, 'true', null, undefined, {}]) assert.equal(parseConfig({ mark: v }).mark, false, String(v));
  });
});
