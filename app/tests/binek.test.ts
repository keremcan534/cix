// "Binek ve giriş efekti aynı şey, iki isme gerek yok" (owners, 23 Dec 2026): no screen says Binek or offers one; what a
// person enters a room with is a Giriş efekti. The word would come back in a text, so the sources are read.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CHARM_PERKS } from '@/data/charm';
import { RANK_PRIVILEGES } from '@/data/rank';
import { NOBLE_RIGHTS, NOBLE_TIERS } from '@/data/status';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? files(join(dir, x.name)) : /\.tsx?$/.test(x.name) ? [join(dir, x.name)] : []));
/** The source without its comments and picture paths. */
const words = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/require\([^)]*\)/g, '').replace(/'binek-[a-z]+'|artSource\([^)]*\)/g, '');

test('hiçbir ekranda "Binek" yazmaz; çeviri listesinde de yok', () => {
  assert.deepEqual(files(join(APP, 'src')).filter((f) => /binek/i.test(words(f))).map((f) => f.slice(APP.length + 1)), []);
  for (const l of ['en', 'az', 'same']) assert.doesNotMatch(readFileSync(join(APP, `i18n/${l}.json`), 'utf8'), /binek/i, l);
});

test('Rütbe ve Yankı ayrıcalıklarında ayrı araç hakkı yok; kademelerin hak sayısı listeyle aynı', () => {
  assert.ok(!NOBLE_RIGHTS.some((r) => /binek|araç/i.test(r.name)));
  // "Rütbelerde olan binekleri Giriş Efekti olarak değiştir": in its place, once, and one the tiers really give.
  const entry = NOBLE_RIGHTS.filter((r) => /giriş (efekti|ekranı|karşılaması|animasyonu)/i.test(r.name));
  assert.deepEqual(entry.map((r) => [r.name, r.perk, !!r.soon]), [['Giriş efekti', 'entry_greeting', false]]);
  assert.equal(RANK_PRIVILEGES.find((p) => p.key === 'RANK_ENTRY_EFFECT')!.name, 'Giriş efekti');
  assert.equal(NOBLE_TIERS.find((t) => t.rights > NOBLE_RIGHTS.indexOf(entry[0]))!.tier, 1);
  assert.ok(!CHARM_PERKS.some((p) => p.key === 'ride') && CHARM_PERKS.some((p) => p.key === 'entry'));
  assert.equal(NOBLE_TIERS.at(-1)!.rights, NOBLE_RIGHTS.length);
  // The same rights at the same tiers as before the row went (the list's order decides them).
  const at = (name: string) => NOBLE_TIERS.find((t) => t.rights > NOBLE_RIGHTS.findIndex((r) => r.name === name))!.tier;
  assert.deepEqual(['Odada rütbe koltuğu', 'Özel arka plan', 'Oda kenarlığı', 'Özel emoji paketleri', 'Sessiz ziyaret', 'Dolu odaya girme'].map(at), [1, 2, 2, 3, 3, 4]);
});
