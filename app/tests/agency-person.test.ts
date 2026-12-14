/// <reference types="node" />
// Ajans merkezi: a streamer's row opens her profile (owners, 14 Dec 2026).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { personHref } from '@/lib/agency-person';

const office = readFileSync(resolve(import.meta.dirname, '../src/app/ajans/ofis.tsx'), 'utf8');
const perf = readFileSync(resolve(import.meta.dirname, '../src/components/agency-message-perf.tsx'), 'utf8');

describe('Ajans merkezi › kişiye dokununca profil', () => {
  test('adres: başkası /kullanici, kendisi Profil, örnek ve kimliksiz hiçbir yer', () => {
    assert.equal(personHref('A', 'B', false), '/kullanici/A');
    assert.equal(personHref('B', 'B', false), '/(tabs)/profil');
    assert.equal(personHref('A', null, false), '/kullanici/A');
    assert.equal(personHref('A', 'B', true), null);
    assert.equal(personHref('', 'B', false), null);
    assert.equal(personHref(null, 'B', false), null);
  });
  test('Özet listesi satırı profili açar', () => {
    const week = office.slice(office.indexOf('function WeekStreamers'), office.indexOf('function Mono'));
    assert.match(week, /onPress=\{profile\(c, r\.id\)\}/);
    assert.match(week, /profili aç/);
  });
  test('Yayıncılar: satır kayıt defterini açmaya devam eder, defterde Profili aç var', () => {
    assert.match(office, /onPress=\{\(\) => setOpen\(\(o\) => \(o\?\.id === r\.id \? null : r\)\)\}/);
    assert.match(office, /title="Profili aç"/);
  });
  test('Talepler ve Ekip kişileri profile gider', () => {
    assert.ok((office.match(/profile\(c, r\.user\.id\)/g) ?? []).length >= 2);
    assert.match(office, /profile\(c, m\.user\.id\)/);
  });
  test('Mesaj performansı: yayıncı adı profile gider', () => {
    assert.match(perf, /personHref\(x\.id, myServerId\(\), false\)/);
    assert.match(perf, /profili aç/);
  });
});
