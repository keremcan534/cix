import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reportReasonCode } from '../report-reasons.mjs';

test('Şikâyet nedeni: iki taciz yazımı da taciz sayılır', () => {
  assert.equal(reportReasonCode('Taciz veya hakaret'), 'harassment');
  assert.equal(reportReasonCode('Taciz / hakaret'), 'harassment');
  assert.equal(reportReasonCode('  taciz   veya hakaret '), 'harassment');
  assert.equal(reportReasonCode('Spam veya reklam'), 'spam');
  assert.equal(reportReasonCode('Nefret söylemi'), 'hate');
  assert.equal(reportReasonCode('bilinmeyen'), 'other');
  assert.equal(reportReasonCode(undefined), 'other');
});

test('Şikâyet nedeni: uygulamanın şikâyet listelerindeki her neden bir kategoriye eşlenir', () => {
  const src = ['../../../app/src/components/report-sheet.tsx', '../../../app/src/lib/line-report.ts', '../../../app/src/app/kullanici/[id].tsx', '../../../app/src/app/tanis.tsx']
    .map((f) => readFileSync(new URL(f, import.meta.url), 'utf8'))
    .join('\n');
  const lists = [...src.matchAll(/(?:REPORT_REASONS[^=]*=|\b(?:user|room|moment|comment|family):)\s*\[([^\]]*)\]/g)].map((m) => m[1]);
  const reasons = new Set(lists.flatMap((l) => [...l.matchAll(/'([^']+)'/g)].map((m) => m[1])));
  assert.ok(reasons.size > 10, 'nedenler bulunamadı');
  // Age reports go to a person (no automatic category for them).
  const manual = new Set(['18 yaşından küçük olabilir', 'Reşit değil']);
  const missing = [...reasons].filter((r) => !manual.has(r) && reportReasonCode(r) === 'other');
  assert.deepEqual(missing, []);
});
