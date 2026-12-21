// Emülatör engeli on the phone (lib/device-check-core, modules/similar-device-check): the signs it may report, the
// Play Integrity field and nonce, and that the native side, the manifest and the server agree on the codes.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

import { SIGNS, cleanSigns, integrityField, integrityStep, nonceSource } from '@/lib/device-check-core';
import { EMPTY_CONFIG, parseConfig } from '@/lib/remote-config';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const KOTLIN = read('../modules/similar-device-check/android/src/main/java/expo/modules/similardevicecheck/SimilarDeviceCheckModule.kt');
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
