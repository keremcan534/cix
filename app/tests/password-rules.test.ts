import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { PASSWORD_MAX, PASSWORD_MIN, afterCode, canTryPassword, newPasswordProblem } from '@/lib/password-rules';

describe('Hesap şifresi: telefondaki kontroller', () => {
  test('sınırlar sunucununkiyle aynı', () => {
    const server = readFileSync(new URL('../../server/api/password.mjs', import.meta.url), 'utf8');
    assert.match(server, new RegExp(`PASSWORD_MIN = ${PASSWORD_MIN};`));
    assert.match(server, new RegExp(`PASSWORD_MAX = ${PASSWORD_MAX};`));
  });

  test('yeni şifre: eksik, kısa, uzun, boşluklu, yalnız rakam ve tutmayan tekrar söylenir', () => {
    const at = (p: string, a = p) => newPasswordProblem(p, a)?.field ?? null;
    assert.equal(at(''), 'password');
    assert.equal(at('kisa1a'), 'password');
    assert.equal(at('a'.repeat(PASSWORD_MAX + 1)), 'password');
    assert.equal(at(' mavi balon '), 'password');
    assert.equal(at('19051998'), 'password');
    assert.equal(at('mavi balon 7', ''), 'again');
    assert.equal(at('mavi balon 7', 'mavi balon 8'), 'again');
    assert.equal(at('mavi balon 7'), null);
    // An emoji is one character here as on the server.
    assert.equal(at('şeker🙂🙂🙂'), null);
  });

  test('şifreyle giriş denenir: ID ya da numara ve bir şifre yazılınca', () => {
    assert.equal(canTryPassword('10109999', 'x'), true);
    assert.equal(canTryPassword('0500 000 00 00', 'x'), true);
    assert.equal(canTryPassword('ID 1010 9999', 'x'), true);
    assert.equal(canTryPassword('1010', 'x'), false);
    assert.equal(canTryPassword('10109999', ''), false);
  });

  test('koddan sonra: şifresi olmayan ya da unutan önce şifresini belirler, sonra profil', () => {
    assert.equal(afterCode({ needsPassword: true, needsProfile: true }, false), 'sifre');
    assert.equal(afterCode({ needsPassword: false, needsProfile: false }, true), 'sifre');
    assert.equal(afterCode({ needsPassword: false, needsProfile: true }, false), 'profil');
    assert.equal(afterCode({ needsPassword: false, needsProfile: false }, false), 'app');
  });
});
