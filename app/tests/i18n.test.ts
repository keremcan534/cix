// The app's languages (docs/DIL.md): both dictionaries are complete, the build puts the right words in, and what the
// program compares or the server reads stays in Turkish.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { fill, langOf, LANGS, LOCALE_OF } from '@/lib/i18n-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(ROOT, 'i18n', 'x.js'));
const json = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
type Words = Record<string, string>;
const en: Words = json('i18n/en.json');
const az: Words = json('i18n/az.json');
const SERVER = '../server/api/i18n/';

/** The numbers of a sentence's holes: "{0} {1|day|days}" → 0,1. */
const holes = (s: string) => [...new Set([...s.matchAll(/\{(\d+)(?:\|[^}]*)?\}/g)].map((m) => m[1]))].sort().join();

describe('Sözlükler', () => {
  for (const [name, one, two] of [
    ['uygulama', en, az],
    ['sunucu', json(`${SERVER}en.json`) as Words, json(`${SERVER}az.json`) as Words],
  ] as const)
    test(`${name}: iki dilde aynı sözler, boşu yok, boşlukları (değerleri) tam`, () => {
      assert.deepEqual(Object.keys(one), Object.keys(two));
      for (const k of Object.keys(one))
        for (const [lang, v] of [['en', one[k]], ['az', two[k]]]) {
          assert.ok(v.trim(), `${lang}: ${k}`);
          // A suffix that only Turkish needs may leave its hole out, never the other way round.
          for (const h of holes(v).split(',').filter(Boolean)) assert.ok(holes(k).split(',').includes(h), `${lang}: ${k} → ${v}`);
        }
    });

  test('kaynaktaki her söz sözlükte, sözlükte artık kullanılmayan söz yok (npm run i18n)', () => {
    const { seen, words } = require('./collect').collect() as { seen: Map<string, { at: string[] }>; words: string[] };
    const keys = Object.keys(en);
    const known = new Set(keys.map((k) => k.split('@@')[0]));
    assert.deepEqual(words.filter((k) => !known.has(k)).map((k) => `${k}  ${seen.get(k)!.at[0]}`), []);
    assert.deepEqual(keys.filter((k) => !seen.has(k.split('@@')[0])), []);
  });

  test('sunucunun her sözü sözlükte', () => {
    const r = spawnSync(process.execPath, [join(ROOT, 'i18n/collect-server.js')], { encoding: 'utf8' });
    assert.match(r.stdout, /, 0 eksik, 0 fazla/, r.stdout + r.stderr);
  });

  test('ham kalan sözlerin listesi güncel (npm run i18n:same)', () => {
    assert.deepEqual(require('./same').build(), json('i18n/same.json'));
  });

  test('Azerbaycanca ayrı bir dil: ə ile yazılır, Türkçesinin aynısı değildir', () => {
    const long = Object.keys(az).filter((k) => k.length > 30);
    const copied = long.filter((k) => az[k] === k);
    assert.ok(copied.length < long.length * 0.01, copied.join('\n'));
    assert.ok(Object.values(az).filter((v) => v.includes('ə')).length > Object.keys(az).length / 2);
  });

  test('kumar sözü yok', () => {
    for (const d of [en, az]) for (const [k, v] of Object.entries(d)) assert.doesNotMatch(v, /\b(gambl|casino|jackpot|betting|qumar|kazino)/i, k);
  });

  test('telefonun izin yazıları üç dilde de var', () => {
    const tr = json('i18n/native/tr.json');
    for (const l of ['en', 'az']) assert.deepEqual(Object.keys(json(`i18n/native/${l}.json`).ios ?? json(`i18n/native/${l}.json`)), Object.keys(tr.ios ?? tr));
  });
});

describe('Uygulamanın açıldığı dil', () => {
  test('telefonun dili; desteklenmiyorsa İngilizce', () => {
    assert.equal(langOf(['tr-TR']), 'tr');
    assert.equal(langOf(['az-Latn-AZ']), 'az');
    assert.equal(langOf(['en-US']), 'en');
    assert.equal(langOf(['de-DE']), 'en');
    assert.equal(langOf(['ru-RU', 'ar-SA']), 'en');
    assert.equal(langOf([]), 'en');
    assert.equal(langOf([null, undefined, '']), 'en');
  });
  test('Türkiye’de telefonun dili ne olursa olsun Türkçe', () => {
    for (const l of ['en-US', 'en-GB', 'de-DE', 'ru-RU', 'ar-SA', 'az-AZ']) assert.equal(langOf([l], 'Europe/Istanbul'), 'tr', l);
    for (const l of ['en-TR', 'ku_TR', 'ar-TR']) assert.equal(langOf([l], 'Europe/Berlin'), 'tr', l);
    assert.equal(langOf([], 'Europe/Istanbul'), 'tr');
  });
  test('Azerbaycan’da Azerbaycanca; oradaki Türkiye telefonu Türkçe kalır', () => {
    assert.equal(langOf(['ru-AZ'], 'Europe/Moscow'), 'az');
    assert.equal(langOf(['en-US'], 'Asia/Baku'), 'az');
    assert.equal(langOf(['tr-TR'], 'Asia/Baku'), 'tr');
  });
  test('başka ülkede telefonun dili, yoksa İngilizce', () => {
    assert.equal(langOf(['de-DE', 'tr-DE'], 'Europe/Berlin'), 'tr');
    assert.equal(langOf(['az-Latn'], 'Europe/Berlin'), 'az');
    assert.equal(langOf(['de-DE'], 'Europe/Berlin'), 'en');
  });
  test('her dilin kendi adı ve tarih yazımı var', () => {
    assert.deepEqual(LANGS.map((l) => l.name), ['Türkçe', 'English', 'Azerbaycan Türkçesi']);
    for (const l of LANGS) assert.ok(new Intl.DateTimeFormat(LOCALE_OF[l.code]).format(new Date()));
  });
});

test('değerler ve çoğullar', () => {
  assert.equal(fill('{0} {0|day|days} left', [1]), '1 day left');
  assert.equal(fill('{0} {0|day|days} left', [3]), '3 days left');
  assert.equal(fill('{1}: {0}', ['a', 'b']), 'b: a');
  assert.equal(fill('{0} {1}', ['$1', 'x']), '$1 x');
});

describe('Derlemede konan sözler', () => {
  const babel = require('@babel/core');
  const words = new Set(['Odadan çık', '{0} kişi', 'Açık', 'Merhaba {0}, hoş geldin']);
  const build = (code: string, same: Record<string, string[]> = {}) =>
    babel.transformSync(code, {
      filename: join(ROOT, 'src/app/deneme.tsx'),
      babelrc: false,
      configFile: false,
      parserOpts: { plugins: ['typescript', 'jsx'] },
      generatorOpts: { jsescOption: { minimal: true } },
      plugins: [[require('./plugin'), { words, same }]],
    }).code as string;

  test('yazı, özellik ve değerli cümle sözlükten okunur', () => {
    assert.match(build('<Text>Odadan çık</Text>'), /\{_t\("Odadan çık"\)\}/);
    assert.match(build('<B title="Odadan çık" />'), /title=\{_t\("Odadan çık"\)\}/);
    assert.match(build('const x = `${n} kişi`;'), /_t\("\{0\} kişi", n\)/);
    assert.match(build('<Text>Merhaba {ad}, hoş geldin</Text>'), /_tx\("Merhaba \{0\}, hoş geldin", ad\)/);
  });
  test('satır kırılan iki cümlenin ikisi de çevrilir', () => {
    assert.match(build("<Text>Odadan çık{'\\n'}Açık</Text>"), /_t\("Odadan çık"\)\}\{'\\n'\}\{_t\("Açık"\)/);
  });
  test('aynı dosyadaki her söz modül adımından sonra da çağrılabilir', () => {
    const code = babel.transformSync("export const a = ['Odadan çık', 'Açık', 'Odadan çık'].map((x) => x); const b = { x: 'Açık' };", {
      filename: join(ROOT, 'src/app/deneme.tsx'),
      babelrc: false,
      configFile: false,
      parserOpts: { plugins: ['typescript', 'jsx'] },
      plugins: [[require('./plugin'), { words, same: {} }], require.resolve('@babel/plugin-transform-modules-commonjs')],
    }).code as string;
    assert.equal(code.match(/\(0, _i18n\.t\)\(/g)?.length, 4, code);
  });
  test('karşılaştırılan, raw ile yazılan ve sözlükte olmayan söz Türkçe kalır', () => {
    assert.doesNotMatch(build("if (s === 'Açık') f();"), /_t/);
    assert.doesNotMatch(build("const s = raw('Açık');"), /_t/);
    assert.doesNotMatch(build("const s = raw(['Açık', 'Odadan çık']);"), /_t/);
    assert.doesNotMatch(build("set('Açık');", { Açık: ['app/deneme.tsx'] }), /_t/);
    assert.doesNotMatch(build('<Text>Bilinmeyen söz</Text>'), /_t/);
  });
});

test('sunucunun okuduğu ürün adları telefonun dilinden Türkçeye tek anlamla döner (lib/i18n turkish)', () => {
  const cut = (file: string, name: string) => {
    const t = readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
    const i = t.indexOf(`export const ${name}`);
    assert.ok(i >= 0, name);
    return t.slice(i, t.indexOf('\n];', i));
  };
  // What store.tsx sends the name of: shop items, sticker packs, entrance animations.
  const names = [cut('src/data/catalog.ts', 'COSMETICS'), cut('src/data/catalog.ts', 'STICKER_PACKS'), readFileSync(join(ROOT, 'src/lib/animations.ts'), 'utf8')]
    .flatMap((t) => [...t.matchAll(/\bname: '([^']+)'/g)].map((m) => m[1]))
    .filter((n) => Object.hasOwn(en, n));
  assert.ok(names.length > 20, `${names.length}`);
  for (const [lang, d] of [['en', en], ['az', az]] as const) {
    const back = new Map<string, string>();
    for (const n of new Set(names)) {
      assert.ok(!back.has(d[n]), `${lang}: ${d[n]} = ${back.get(d[n])} ve ${n}`);
      back.set(d[n], n);
    }
    // The dictionary's first key with those words is the one `turkish` answers with.
    const first = new Map<string, string>();
    for (const k of Object.keys(d)) if (!first.has(d[k])) first.set(d[k], k);
    assert.deepEqual([...back].filter(([v, n]) => first.get(v) !== n).map(([v, n]) => `${lang}: ${v} → ${first.get(v)}, ${n} değil`), []);
  }
});

test('istemci dilini her istekte söyler, Türkçe iken hiç söylemez (eski uygulama gibi)', () => {
  assert.match(readFileSync(join(ROOT, 'src/lib/api.ts'), 'utf8'), /LANG[^\n]*'?X-App-Lang/i);
});
