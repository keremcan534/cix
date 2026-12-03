// Android packs every picture under its path without the extension: two files that differ only there (kupa.png and
// kupa.webp) fail the APK build ("Duplicate resources"), and only after a merge (3 Dec 2026).
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';

test('no two pictures share an Android resource name', () => {
  const root = new URL('../assets/', import.meta.url);
  const seen = new Map<string, string>();
  for (const f of readdirSync(root, { recursive: true }) as string[]) {
    if (!/[.](png|jpe?g|webp|gif)$/i.test(f)) continue;
    const path = f.split(/[^a-zA-Z0-9._ @()-]/).join('/');
    const name = path.toLowerCase().replace(/[.][a-z]+$/, '').replaceAll('/', '_').replace(/[^a-z0-9_]/g, '');
    assert.equal(seen.get(name), undefined, `${path} ve ${seen.get(name)}: Android'de aynı ad`);
    seen.set(name, path);
  }
  assert.ok(seen.size > 100);
});
