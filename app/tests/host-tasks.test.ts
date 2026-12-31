/// <reference types="node" />
// Yayıncı görevleri (lib/host-tasks): the server's answer checked, every task of the server's table with its words, the
// rewards waiting first, and Görev Merkezi showing the three tabs only to who the server gives them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { HOST_TASKS } from '../../server/api/host-tasks-rules.mjs';
import { daysLeft, listed, minutesText, parseHostTasks, progressText, readyCount, readyIn, sums, taskTitle, type HostTask } from '@/lib/host-tasks';

type Row = { id: string; period: string; area: string; unit: string; goal: number; least: number | null; reward: number };
const rows = HOST_TASKS as unknown as Row[];
const period = (p: string, x: object = {}) => ({ start: '2026-12-28', end: '2027-01-03', min: 0, earned: 0, met: true, tasks: rows.filter((t) => t.period === p).map((t) => ({ ...t, done: 0, state: 'open' })), ...x });
const answer = (x: object = {}) => ({ on: true, eligible: true, day: period('day'), week: period('week', { min: 1000, earned: 640, met: false }), month: period('month'), ...x });

test('sunucunun her görevi okunur ve sözü vardır', () => {
  const a = parseHostTasks(answer());
  assert.ok(a);
  const all = [...a.day.tasks, ...a.week.tasks, ...a.month.tasks];
  assert.equal(all.length, rows.length, 'hiçbir görev düşmez');
  const titles = Object.fromEntries(all.map((t) => [t.id, taskTitle(t)]));
  for (const p of [a.day, a.week, a.month]) assert.equal(new Set(p.tasks.map(taskTitle)).size, p.tasks.length, 'aynı sekmede her biri ayrı yazılır');
  assert.deepEqual(
    ['d_mic_easy', 'd_mic', 'd_video', 'w_mic', 'w_cam', 'w_voice', 'm_video', 'd_match', 'd_msg', 'd_gift', 'd_moment', 'w_moment'].map((id) => titles[id]),
    ['15 dakika mikrofonda kal', '2 saat mikrofonda kal', '1 görüntülü arama yap (en az 3 dakika)', '5 gün, günde 2 saat mikrofonda kal', '3 saat odada kameranı aç', '30 dakika sesli arama yap', '1 saat 30 dakika görüntülü arama yap', 'Hemen Tanış’ta 2 kişiyle konuş', '5 kişiye cevap yaz', '3 kişiden hediye al', 'Bir an paylaş', '3 ayrı günde an paylaş'],
  );
  assert.deepEqual([a.week.min, a.week.earned, a.week.met], [1000, 640, false]);
});

test('kapalıyken, yayıncı olmayana ve bozuk yanıtta görev yok; bilinmeyen görev atlanır', () => {
  for (const x of [null, 'x', {}, { on: false, eligible: false }, answer({ on: false }), answer({ eligible: false }), answer({ week: null }), answer({ day: period('day', { start: 'dün' }) })]) assert.equal(parseHostTasks(x), null);
  const none = { tasks: [] };
  assert.equal(parseHostTasks({ on: true, eligible: true, day: period('day', none), week: period('week', none), month: period('month', none) }), null, 'hepsi kapalı');
  const a = parseHostTasks(answer({ day: period('day', { tasks: [{ id: 'yeni', area: 'dans', unit: 'min', goal: 5, reward: 5, done: 0, state: 'open' }, { id: 'd', area: 'mic', unit: 'min', goal: 15, reward: 10, done: 99, state: 'ready' }] }) }));
  assert.deepEqual(a?.day.tasks.map((t) => [t.id, t.done, t.state]), [['d', 15, 'ready']]);
});

test('hazır ödül üstte, alınan altta; toplamlar ve kalan gün', () => {
  const t = (id: string, state: HostTask['state'], reward: number): HostTask => ({ id, area: 'mic', unit: 'min', goal: 15, least: 0, reward, done: 15, state });
  const p = { start: '2026-12-28', end: '2027-01-03', min: 0, earned: 0, met: true, tasks: [t('a', 'taken', 10), t('b', 'open', 20), t('c', 'ready', 30)] };
  assert.deepEqual(listed(p).map((x) => x.id), ['c', 'b', 'a']);
  assert.deepEqual(sums(p), { taken: 10, all: 60 });
  assert.equal(readyIn(p), 1);
  assert.equal(readyCount({ day: p, week: p, month: p }), 3);
  assert.equal(daysLeft('2027-01-03', Date.parse('2026-12-28T00:00:00+03:00')), 6);
  assert.equal(daysLeft('2027-01-03', Date.parse('2027-01-03T10:00:00+03:00')), 0);
  assert.deepEqual([15, 60, 90, 720].map(minutesText), ['15 dakika', '1 saat', '1 saat 30 dakika', '12 saat']);
  assert.deepEqual([progressText({ unit: 'min', goal: 120, done: 15 }), progressText({ unit: 'person', goal: 5, done: 3 })], ['15/120 dk', '3/5']);
});

test('Görev Merkezi: yayıncıya üç sekme, görüntülü arama iki kez gösterilmez; ötekiler bugünkü ekranı görür', () => {
  const read = (f: string) => readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8');
  const screen = read('app/gorevler.tsx');
  assert.match(screen, /const hostTasks = useLiveHostTasks\(liveMode\(\)\);/);
  assert.match(screen, /\{hostTasks && <HostTasksPanel /);
  assert.match(screen, /t\.key === 'calls' && hostTasks\?\.day\.tasks\.some\(\(x\) => x\.area === 'video'\)/);
  assert.match(read('app/yayinci/index.tsx'), /\{live && <HostTasksRow \/>\}/);
  // A refused or late "Al" reads the list again, so the row never stays "Al".
  assert.match(read('lib/live/call-log.ts'), /finally \{\s+await hostTasks\.refreshFresh\(\);/);
});
