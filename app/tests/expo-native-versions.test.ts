/// <reference types="node" />
// iPhone 1.2.3 closed right after the logo (15 Dec 2026): expo-image 58.0.19 came in with "~58.0.19", and its prebuilt
// iOS framework calls code that only a newer expo-modules-core has than this SDK's (58.0.26). Expo's own modules ship
// prebuilt on iOS, so each must be the version this SDK lists (expo bundledNativeModules), not a newer patch.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => JSON.parse(readFileSync(resolve(APP, f), 'utf8'));

describe('Expo yerel modülleri SDK’nın sürümünde', () => {
  test('kilit dosyasındaki her expo-* modülü, expo’nun listelediği sürümle aynı', () => {
    const lock = read('package-lock.json').packages as Record<string, { version?: string }>;
    const sdk = read('node_modules/expo/bundledNativeModules.json') as Record<string, string>;
    assert.equal(lock['node_modules/expo']?.version, read('node_modules/expo/package.json').version, 'kurulu expo kilitteki expo');
    const off: string[] = [];
    for (const [name, want] of Object.entries(sdk)) {
      if (!name.startsWith('expo-')) continue;
      const v = lock[`node_modules/${name}`]?.version;
      if (v && v !== want.replace(/^[~^]/, '')) off.push(`${name} ${v} (SDK: ${want})`);
    }
    assert.deepEqual(off, []);
  });

  test('expo-image tam sürümle sabit (~ ile daha yenisi gelmez)', () => {
    assert.equal(read('package.json').dependencies['expo-image'], '58.0.17');
  });
});
