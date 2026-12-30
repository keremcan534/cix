/// <reference types="node" />
// Yükleme kaynağı (lib/install-source-core): only a new account's, once, to our own server; what couldn't be sent waits
// for the next start of the same account, two days at most.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { KEY, WINDOW_MS, createInstallSource } from '@/lib/install-source-core';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

function phone() {
  const saved = new Map<string, string>();
  const p = {
    saved,
    sent: [] as string[],
    me: null as string | null,
    now: 1_800_000_000_000,
    play: true,
    net: true,
    launch: () =>
      createInstallSource(
        {
          referrer: async () => {
            if (!p.play) throw new Error('Play yok');
            return 'gclid=x';
          },
          send: async (r) => {
            if (!p.net) throw new Error('bağlantı yok');
            p.sent.push(`${p.me}:${r}`);
          },
          me: async () => p.me,
          get: async (k) => saved.get(k) ?? null,
          set: async (k, v) => void saved.set(k, v),
          remove: async (k) => void saved.delete(k),
        },
        () => p.now,
      ),
  };
  return p;
}

describe('Yükleme kaynağı', () => {
  test('yalnız sunucunun yeni açtığı hesap için, bir kez', async () => {
    const p = phone();
    const s = p.launch();
    p.me = 'a';
    for (const isNew of [false, undefined, null, 'true', 1]) await s.signedIn('a', isNew);
    for (const user of [undefined, null, '', 5]) await s.signedIn(user, true);
    await s.flush();
    assert.deepEqual(p.sent, []);
    await s.signedIn('a', true);
    await Promise.all([s.flush(), s.flush()]);
    assert.deepEqual(p.sent, ['a:gclid=x']);
    assert.equal(p.saved.size, 0);
  });

  test('girişte hesap henüz bilinmiyorsa, bilinince gider', async () => {
    const p = phone();
    const s = p.launch();
    await s.signedIn('a', true);
    assert.deepEqual(p.sent, []);
    p.me = 'a';
    await s.flush();
    assert.deepEqual(p.sent, ['a:gclid=x']);
  });

  test('gönderilemeyen sonraki açılışta gider; başka hesaba yazılmaz; iki günden sonra unutulur', async () => {
    for (const broken of ['net', 'play'] as const) {
      const p = phone();
      p.me = 'a';
      p[broken] = false;
      await p.launch().signedIn('a', true);
      p[broken] = true;
      p.me = 'b';
      await p.launch().flush();
      assert.deepEqual([p.sent, p.saved.has(KEY)], [[], true]);
      p.me = 'a';
      await p.launch().flush();
      assert.deepEqual(p.sent, ['a:gclid=x']);
    }
    const p = phone();
    p.me = 'a';
    p.net = false;
    await p.launch().signedIn('a', true);
    p.net = true;
    p.now += WINDOW_MS;
    await p.launch().flush();
    assert.deepEqual([p.sent, p.saved.size], [[], 0]);
    p.saved.set(KEY, '{bozuk');
    await p.launch().flush();
    assert.deepEqual([p.sent, p.saved.size], [[], 0]);
  });

  test('her giriş yolu haber verir; TikTok’un iznine ve SDK’sına bağlı değil; süre sunucununkiyle aynı', () => {
    const account = read('../src/lib/live/account.ts');
    assert.equal(account.match(/noteNewMember\(\w+\.id, isNew\)/g)?.length, account.match(/adMeasure\.signedIn\(/g)?.length);
    for (const f of ['../src/lib/install-source.ts', '../src/lib/install-source-core.ts']) assert.ok(!/ad-measure|tiktok/i.test(read(f)), f);
    const hours = /WINDOW = "interval '(\d+) hours'"/.exec(read('../../server/api/install-source.mjs'))?.[1];
    assert.equal(Number(hours) * 3600_000, WINDOW_MS);
  });
});
