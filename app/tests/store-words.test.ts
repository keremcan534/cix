// Before the store (the owners, 28 Nov 2026): nothing that goes into the APK may carry a word a store review or a
// filter reads as gambling or as the retired games. Every source file (code, strings and comments), every asset's file
// name and the app config are read. A word that has to come back (a new feature) is a decision for the owners, not a
// change to this list. Words that only look alike (ruleText, a seat's slot) are not matched.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, test } from 'node:test';

const APP = resolve(import.meta.dirname, '..');
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));

// Turkish and English, matched anywhere in a word unless marked \b.
const WORDS = [
  'kumar', 'bahis', 'casino', 'kasino', 'jackpot', 'rulet(?!ext)', 'poker', 'blackjack', 'piyango', 'ikramiye', 'iddaa',
  'gambl', 'wager', 'lottery', 'lucky', 'şanslı', 'şans oyun', 'şans çark', 'çekiliş', '\\bodds\\b', 'olasılık', 'kasa payı',
  'oyun salonu', 'rüzgâr gülü', 'pachinko', 'slot makine', 'slot machine', 'fortune wheel', 'şans çarkı',
];
const BANNED = new RegExp(WORDS.join('|'), 'iu');

describe('APK’da filtreye takılacak söz yok', () => {
  test('kaynak kodda (yazılar ve yorumlar dahil)', () => {
    const hits: string[] = [];
    for (const f of walk(join(APP, 'src')).filter((x) => /\.(ts|tsx|js|json)$/.test(x))) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          const m = BANNED.exec(line);
          if (m) hits.push(`${relative(APP, f)}:${i + 1}: ${m[0]}`);
        });
    }
    assert.deepEqual(hits, []);
  });

  test('görsel, ses ve video dosyalarının adlarında', () => {
    const names = walk(join(APP, 'assets')).map((f) => relative(APP, f));
    const bad = names.filter((n) => BANNED.test(n.replace(/[-_]/g, ' ')) || /(^|[/-])(slot|cark|wheel)[-.]/i.test(n));
    assert.deepEqual(bad, []);
  });

  test('ikon kütüphanesinin tamamı pakete girmez (simge adları arasında kumar simgeleri var)', () => {
    // '@expo/vector-icons' as a whole brings every icon set's name list (poker-chip, slot-machine…); one set at a time.
    const whole = walk(join(APP, 'src')).filter((f) => /\.(ts|tsx)$/.test(f) && /from '@expo\/vector-icons'/.test(readFileSync(f, 'utf8')));
    assert.deepEqual(whole.map((f) => relative(APP, f)), []);
  });

  test('uygulama ayarında (ad, açıklama, izinler)', () => {
    for (const f of ['app.json', 'package.json']) assert.doesNotMatch(readFileSync(join(APP, f), 'utf8'), BANNED, f);
  });
});
