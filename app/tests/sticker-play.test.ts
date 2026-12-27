import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { FRESH_MS, restsAtOnce } from '@/lib/sticker-play';

const now = Date.UTC(2026, 11, 26, 12);
const rests = (o: Partial<Parameters<typeof restsAtOnce>[0]>) => restsAtOnce({ platform: 'ios', hidden: false, now, ...o });

test('iPhone: yeni satırın çıkartması oynar, eskisinin durur', () => {
  assert.equal(rests({ at: now }), false);
  assert.equal(rests({ at: now - FRESH_MS }), false);
  assert.equal(rests({ at: now - FRESH_MS - 1 }), true);
  // A private message says it as text.
  assert.equal(rests({ at: new Date(now - 5_000).toISOString() }), false);
  assert.equal(rests({ at: '2026-12-25T10:00:00.000Z' }), true);
});

test('iPhone: saati geri kalan telefonda da, zamanı yazmayan satırda da oynar', () => {
  assert.equal(rests({ at: now + 90_000 }), false);
  assert.equal(rests({}), false);
  assert.equal(rests({ at: 'Dün' }), false);
});

test('iPhone: gizli sekmedeki çıkartma yeni de olsa durur; Android hep oynatır', () => {
  assert.equal(rests({ at: now, hidden: true }), true);
  for (const platform of ['android', 'web']) assert.equal(rests({ platform, at: 0, hidden: true }), false);
});

test('her hareketli çıkartmanın duran resmi var; sohbetler satırın zamanını verir', () => {
  const at = (f: string) => resolve(import.meta.dirname, '..', f);
  const art = readFileSync(at('src/components/ReactionArt.tsx'), 'utf8');
  const [, moving] = art.split('const ANIM:');
  const ids = [...moving.split('\n};')[0].matchAll(/^ {2}'([a-z0-9-]+)': \(\) => require/gm)].map((m) => m[1]);
  const [, stills] = art.split('const ANIM_STILL:');
  const still = new Map([...stills.split('\n};')[0].matchAll(/^ {2}'([a-z0-9-]+)': require\('\.\.\/\.\.\/(.+?)'\)/gm)].map((m) => [m[1], m[2]]));
  assert.ok(ids.length > 70);
  for (const id of ids) assert.ok(still.has(id) && existsSync(at(still.get(id)!)), id);
  for (const f of ['src/components/chat-thread.tsx']) assert.ok(!/<MessageText (?![^>]*at=)/.test(readFileSync(at(f), 'utf8')), f);
  assert.match(readFileSync(at('src/components/room/parts.tsx'), 'utf8'), /play="once" at=\{msg\.at\}/);
});
