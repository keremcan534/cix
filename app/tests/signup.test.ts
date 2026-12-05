/// <reference types="node" />
// Sign-up rules (lib/signup): the birth date picked whole (day, month, year; owners, 4 Dec 2026), the 18+ gate on
// the real birthday, Devam naming the first missing field (giris-12), the welcome text without test coins outside a
// demo build (mantik-15) and the step counter numbering only the screens really shown (gorsel-22 f, giris-14).
// "Today" is fixed.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { MIN_AGE, ageOfBirth, birthError, birthIsoOf, firstSignupProblem, nameLength, signupScreens, signupStep, welcomeText } from '@/lib/signup';

/** 6 Kasım 2026 at noon in Türkiye, whose calendar ageFrom counts on (the same day wherever this runs). */
const TODAY = new Date('2026-11-06T12:00:00+03:00');
const UNDER = `Uygulamayı kullanmak için en az ${MIN_AGE} yaşında olmalısın.`;

describe('Doğum tarihi', () => {
  test('gün, ay ve yıl seçilince sunucunun tarihi olur; yaş gerçek doğum gününden sayılır', () => {
    assert.equal(birthIsoOf('14.03.2002'), '2002-03-14');
    assert.equal(birthIsoOf(''), null);
    assert.equal(ageOfBirth('14.03.2002', TODAY), 24);
    assert.equal(ageOfBirth('', TODAY), 0);
  });

  test('18 yaş doğum gününde dolar: bir gün önce henüz değil', () => {
    assert.equal(birthError('06.11.2008', TODAY), null);
    assert.equal(birthError('07.11.2008', TODAY), UNDER);
    assert.equal(birthError('01.01.2015', TODAY), UNDER);
    assert.equal(birthError('01.01.1900', TODAY), 'Geçerli bir doğum tarihi seç.');
    assert.equal(birthError('', TODAY), null, 'seçilmeden yargılanmaz');
  });
});

describe('Devam ilk eksiği söyler', () => {
  const ok = { name: 'Elif', gender: 'Kadın', birth: '14.03.1998' };
  test('ekrandaki sırayla: ad, cinsiyet, doğum tarihi', () => {
    assert.equal(firstSignupProblem({ name: '  ', gender: null, birth: '' }, TODAY), 'Adını yaz.');
    assert.equal(firstSignupProblem({ ...ok, name: 'E' }, TODAY), 'Adın en az 2 karakter olmalı.');
    assert.equal(firstSignupProblem({ ...ok, gender: null, birth: '' }, TODAY), 'Cinsiyet seç.');
    assert.equal(firstSignupProblem({ ...ok, birth: '' }, TODAY), 'Doğum tarihini gün, ay ve yıl olarak seç.');
    assert.equal(firstSignupProblem({ ...ok, birth: '01.01.2010' }, TODAY), UNDER);
    assert.equal(firstSignupProblem(ok, TODAY), null);
  });

  test('ad uzunluğu görünen harfle sayılır (emoji tek harf)', () => {
    assert.equal(nameLength(' Ali '), 3);
    assert.equal(nameLength('😀'), 1);
    assert.equal(firstSignupProblem({ ...ok, name: '😀' }, TODAY), 'Adın en az 2 karakter olmalı.');
  });
});

describe('Hoş geldin sözü', () => {
  test('test jetonundan yalnızca demo derlemede söz edilir; demo prototip kendi 100 jetonunu söyler', () => {
    assert.equal(welcomeText(true, false), 'Hesabın açıldı.');
    assert.match(welcomeText(true, true), /test jetonu/);
    assert.match(welcomeText(false, true), /100 jeton/);
    assert.doesNotMatch(welcomeText(true, false), /jeton/);
  });

  test('canlıda sunucunun verdiği hoş geldin jetonu söylenir; vermediyse söz edilmez', () => {
    assert.equal(welcomeText(true, false, 100), "Hoş geldin hediyesi olarak 100 jeton hesabına eklendi; Mağaza'da kullanabilirsin.");
    assert.match(welcomeText(true, true, 1000), /1\.000 jeton hesabına eklendi.*test jetonu da/);
    assert.equal(welcomeText(true, false, 0), 'Hesabın açıldı.');
  });
});

describe('Kayıt adım sayacı', () => {
  test('canlı derlemede tek adım (profil): sayılacak bir şey yok, toplam 1', () => {
    assert.deepEqual(signupScreens(true), ['profil']);
    assert.deepEqual(signupStep('profil', true), { step: 1, total: 1 });
  });

  test('demo dört ekranı sırayla sayar', () => {
    assert.deepEqual(signupStep('telefon', false), { step: 1, total: 4 });
    assert.deepEqual(signupStep('kod', false), { step: 2, total: 4 });
    assert.deepEqual(signupStep('profil', false), { step: 3, total: 4 });
    assert.deepEqual(signupStep('dogrulama', false), { step: 4, total: 4 });
  });
});
