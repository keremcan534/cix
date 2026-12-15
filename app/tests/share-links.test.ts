/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { shareText } from '@/lib/share-text';

// Owners, 15 Dec 2026: a shared profile showed the account's server id and a github.io address. Never again.
test('paylaşım metni sunucu kimliği ya da geliştirme adresi taşımaz', () => {
  const t = shareText("A Similar Club'da, profilime göz at! 6b11aa8c-ae4d-4233-90d4-cc2471110540", 'Similar Club ID: 10100412');
  assert.doesNotMatch(t, /[0-9a-f]{8}-[0-9a-f]{4}-/i);
  assert.doesNotMatch(t, /github|sslip|similarclub:\/\//i);
  assert.match(t, /Similar Club ID: 10100412/);
  assert.match(t, /Uygulamayı indir: https:\/\/similarclub\.online$/);
  assert.equal(shareText('Gel!', null), 'Gel!\n\nUygulamayı indir: https://similarclub.online');
});

test('uygulamanın hiçbir yerinde github.io bağlantısı ya da kullanici/<sunucu kimliği> paylaşımı yok', () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  for (const f of walk(join(import.meta.dirname, '../src')).filter((f) => /\.(ts|tsx)$/.test(f))) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /keremcan534\.github\.io/, f);
    assert.doesNotMatch(src, /shareLink\([^)]*kullanici\//, f);
  }
});
