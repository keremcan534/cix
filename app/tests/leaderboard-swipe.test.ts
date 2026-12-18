// Sıralama'da sağa/sola kaydırma (owners, 18 Dec 2026): önce dönemler, sonra yandaki sekme.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { swipeStop } from '@/lib/leaderboard-swipe';

const ALL = ['daily', 'weekly', 'monthly'] as const;
type P = (typeof ALL)[number];
const BOARDS: { key: string; periods: readonly P[] }[] = [
  { key: 'zengin', periods: ALL },
  { key: 'oda', periods: [] },
  { key: 'odaxp', periods: ALL },
  { key: 'aile', periods: ['weekly', 'monthly'] },
];
const go = (board: string, period: P, dir: 1 | -1) => swipeStop(BOARDS, board, period, dir);

test('sola kaydırma Günlük → Haftalık → Aylık, sağa kaydırma tersi', () => {
  assert.deepEqual(go('zengin', 'daily', 1), { board: 'zengin', period: 'weekly' });
  assert.deepEqual(go('zengin', 'weekly', 1), { board: 'zengin', period: 'monthly' });
  assert.deepEqual(go('zengin', 'monthly', -1), { board: 'zengin', period: 'weekly' });
});

test('dönemler bitince yandaki sekme; dönemi olmayan Odalar tek durak', () => {
  assert.deepEqual(go('zengin', 'monthly', 1), { board: 'oda', period: undefined });
  assert.deepEqual(go('oda', 'monthly', 1), { board: 'odaxp', period: 'daily' });
  assert.deepEqual(go('oda', 'daily', -1), { board: 'zengin', period: 'monthly' });
  assert.deepEqual(go('odaxp', 'monthly', 1), { board: 'aile', period: 'weekly' });
  assert.deepEqual(go('aile', 'weekly', -1), { board: 'odaxp', period: 'monthly' });
});

test('iki uçta ve bilinmeyen sekmede hiçbir şey olmaz', () => {
  assert.equal(go('zengin', 'daily', -1), null);
  assert.equal(go('aile', 'monthly', 1), null);
  assert.equal(go('yok', 'daily', 1), null);
});

test('ekran: kaydırma dönemleri ve listeyi sarar, sekme şeridi kendi kaydırmasını korur ve seçileni izler', () => {
  const src = readFileSync(new URL('../src/app/siralama.tsx', import.meta.url), 'utf8');
  const pan = src.indexOf('{...swipe.pan.panHandlers}');
  assert.ok(pan > src.indexOf('</ScrollView>'), 'sekme şeridinin dışında');
  assert.ok(pan < src.indexOf('<FlatList') && pan < src.indexOf('styles.periods}'));
  assert.match(src, /row\.current\?\.scrollTo/);
});
