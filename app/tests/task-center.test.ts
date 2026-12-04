/// <reference types="node" />
// Görev Merkezi (lib/task-center): a live build never adds check-in or task coins on the phone, lists only the task
// the server pays (the call), shows the check-in as coming soon and puts no red dot on the home tile for it. The demo
// keeps paying from the phone. The store and the screens use these helpers (checked below by their source).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { TASKS } from '@/data/economy';
import { checkInOpen, paysOnPhone, taskListed, tasksDot } from '@/lib/task-center';

const read = (f: string) => readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8');

test('canlı sürüm görev ve giriş jetonunu telefonda eklemez; demo ekler', () => {
  assert.equal(paysOnPhone(true), false);
  assert.equal(paysOnPhone(false), true);
  assert.equal(checkInOpen(true), false, 'canlı: günlük giriş yakında');
  assert.equal(checkInOpen(false), true);
});

test('canlı sürüm yalnız sunucunun ödediği görüşme görevini listeler', () => {
  const listed = (live: boolean, calls: boolean) => TASKS.filter((t) => taskListed(t.key, live, calls)).map((t) => t.key);
  assert.deepEqual(listed(true, true), ['calls']);
  assert.deepEqual(listed(true, false), [], 'görüşme yoksa canlıda görev yok');
  assert.deepEqual(listed(false, true), TASKS.map((t) => t.key), 'demo hepsini gösterir');
  assert.deepEqual(listed(false, false), TASKS.filter((t) => t.key !== 'calls').map((t) => t.key));
});

test('ana sayfa Görevler noktası canlıda giriş için yanmaz', () => {
  assert.equal(tasksDot(true, false), false);
  assert.equal(tasksDot(false, false), true);
  assert.equal(tasksDot(false, true), false);
});

test('mağaza ve ekranlar bu kararları kullanır', () => {
  const store = read('store.tsx');
  for (const fn of ['claimTask: (taskId) => {', 'checkIn: () => {', 'claimStarter: (reward) => {']) {
    const at = store.indexOf(fn);
    assert.ok(at > 0, fn);
    assert.match(store.slice(at, at + 260), /paysOnPhone\(liveMode\(\)\)/, `${fn} canlıda ödemez`);
  }
  const screen = read('app/gorevler.tsx');
  assert.match(screen, /taskListed\(key, liveMode\(\), oneOnOneOpen\(\)\)/);
  // The check-in strip and its reward cards (Mesaj kartı, Merhaba kartı) only where the check-in is open.
  assert.match(screen, /\{!checkInOn \? \(/);
  assert.ok(screen.indexOf('TOMORROW(CHECKIN_REWARDS[selected])') > screen.indexOf('{!checkInOn ? ('));
  assert.match(read('app/(tabs)/index.tsx'), /dot: tasksDot\(liveMode\(\), checkedInToday\)/);
});
