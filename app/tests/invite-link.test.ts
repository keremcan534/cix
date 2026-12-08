/// <reference types="node" />
// Davet bağlantısı (lib/invite-link): the codes a web link, a Google Play referrer or an app address carry, how long one
// is kept, and what an agency join's refusal does with it.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { inviteOfCode, inviteOfPath, inviteOfReferrer, inviteWebLink, joinOutcome, pendingOf } from '@/lib/invite-link';

describe('davet bağlantısı', () => {
  test('a code is a friend’s SIMI code or an agency code', () => {
    assert.deepEqual(inviteOfCode('ab12'), { kind: 'agency', code: 'AB12' });
    assert.deepEqual(inviteOfCode(' K7Q9X2 '), { kind: 'agency', code: 'K7Q9X2' });
    assert.deepEqual(inviteOfCode('simi-ab2c3d'), { kind: 'friend', code: 'SIMI-AB2C3D' });
    assert.equal(inviteOfCode('SIMI-AB'), null);
    assert.equal(inviteOfCode('A1'), null);
    assert.equal(inviteOfCode('AB-12'), null);
    assert.equal(inviteOfCode('ABCDEFGHIJK'), null);
    assert.equal(inviteOfCode(null), null);
  });

  test('the web link round-trips through every address that opens the app', () => {
    assert.equal(inviteWebLink('AB12'), 'https://similarclub.online/k/?kod=AB12');
    assert.deepEqual(inviteOfPath(inviteWebLink('AB12')), { kind: 'agency', code: 'AB12' });
    assert.deepEqual(inviteOfPath(inviteWebLink('SIMI-AB2C3D')), { kind: 'friend', code: 'SIMI-AB2C3D' });
    for (const url of ['https://similarclub.online/k/AB12', 'https://similarclub.online/k/ab12/', 'similarclub://k/AB12', '/k/AB12', 'k/AB12?x=1', 'similarclub://ajans/katil?kod=AB12'])
      assert.deepEqual(inviteOfPath(url), { kind: 'agency', code: 'AB12' }, url);
    assert.deepEqual(inviteOfPath('similarclub://k/SIMI-AB2C3D'), { kind: 'friend', code: 'SIMI-AB2C3D' });
    for (const url of ['similarclub://?etkinlik=12', '/arama/x', 'https://similarclub.online/', 'similarclub://k/', 'similarclub://k/AB12/x', 'https://evil.com/x/k'])
      assert.equal(inviteOfPath(url), null, url);
  });

  test('Google Play’s referrer: only its kod', () => {
    assert.deepEqual(inviteOfReferrer('kod=AB12'), { kind: 'agency', code: 'AB12' });
    assert.deepEqual(inviteOfReferrer('kod%3DAB12%26utm_source%3Dsite'), { kind: 'agency', code: 'AB12' });
    assert.deepEqual(inviteOfReferrer('utm_source=site&kod=SIMI-AB2C3D'), { kind: 'friend', code: 'SIMI-AB2C3D' });
    assert.equal(inviteOfReferrer('utm_source=google-play&utm_medium=organic'), null);
    assert.equal(inviteOfReferrer(''), null);
  });

  test('a kept code lasts a month', () => {
    const now = Date.UTC(2026, 11, 8);
    const raw = (o: object) => JSON.stringify(o);
    assert.deepEqual(pendingOf(raw({ kind: 'agency', code: 'AB12', at: now - 86400e3 }), now), { kind: 'agency', code: 'AB12', at: now - 86400e3 });
    assert.equal(pendingOf(raw({ kind: 'agency', code: 'AB12', at: now - 31 * 86400e3 }), now), null);
    assert.equal(pendingOf(raw({ kind: 'friend', code: 'AB12', at: now }), now), null);
    assert.equal(pendingOf('{', now), null);
    assert.equal(pendingOf(null, now), null);
  });

  test('a refused join keeps, drops or tells', () => {
    assert.equal(joinOutcome(null, 'Kadın'), 'keep');
    assert.equal(joinOutcome({ status: 503 }, 'Kadın'), 'keep');
    assert.equal(joinOutcome({ status: 403, code: 'woman_verify_needed' }, 'Kadın'), 'keep');
    assert.equal(joinOutcome({ status: 403, message: 'Ajanslarda yalnız kadın hesaplar…' }, 'Erkek'), 'drop');
    assert.equal(joinOutcome({ status: 409, message: 'Zaten bu ajanstasın' }, 'Kadın'), 'drop');
    assert.equal(joinOutcome({ status: 409, message: 'Zaten bir ajansa bağlısın; …' }, 'Kadın'), 'tell');
    assert.equal(joinOutcome({ status: 404, message: 'Bu kodla bir ajans yok' }, 'Kadın'), 'tell');
  });
});
