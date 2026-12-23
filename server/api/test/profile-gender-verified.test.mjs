// Cinsiyet doğrulaması on someone's profile (GET /api/user, social.mjs): `genderVerified` says yes or no for any
// account whose gender check passed (a woman's or a man's, verify.mjs genderChecked), never the day, and no when the
// gender is hidden.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
async function person(name, gender, extra = '') {
  const s = await signUp(name);
  if (gender) await q(`UPDATE users SET gender = $2 ${extra} WHERE id = $1`, [s.user.id, gender]);
  return s;
}
/** An approved face check whose selfie showed `estimate` (and `reasons`), as verify.mjs records one. */
const faceCheck = (s, estimate, reasons = []) =>
  q("INSERT INTO identity_checks (user_id, kind, status, consent_version, gender_estimate, reasons, decided_at) VALUES ($1, 'face', 'approved', 'test', $2, $3, now())", [s.user.id, estimate, reasons]);
const profile = async (viewer, target) => {
  const [st, j] = await call('GET', `/api/user?id=${target.user.id}`, null, viewer.session);
  assert.equal(st, 200, j?.error ?? '');
  return j.user;
};

describe('profil: cinsiyet doğrulaması', () => {
  test('doğrulanmış kadın ve erkek evet; doğrulanmamış, uyuşmayan, geri alınan ve gizli cinsiyet hayır; tarih yok', async () => {
    const viewer = await person('Bakan A', 'Erkek');
    const woman = await person('Kadın A', 'Kadın', ', woman_verified_at = now()');
    const womanNot = await person('Kadın B', 'Kadın');
    const hidden = await person('Kadın C', 'Kadın', ', woman_verified_at = now(), gender_hidden = true');
    const man = await person('Erkek B', 'Erkek');
    await faceCheck(man, 'male');
    const manNot = await person('Erkek C', 'Erkek');
    const manOther = await person('Erkek D', 'Erkek');
    await faceCheck(manOther, 'female');
    const manWithdrawn = await person('Erkek E', 'Erkek');
    await faceCheck(manWithdrawn, 'male', ['withdrawn']);

    const a = await profile(viewer, woman);
    assert.equal(a.gender, 'Kadın');
    assert.equal(a.genderVerified, true);
    // Yes or no only: no day of the check in the answer.
    assert.ok(!('womanVerifiedAt' in a) && !('woman_verified_at' in a));

    assert.equal((await profile(viewer, womanNot)).genderVerified, false);
    const c = await profile(viewer, hidden);
    assert.equal(c.gender, null);
    assert.equal(c.genderVerified, false, 'gizli cinsiyet doğrulamayla belli olmaz');

    assert.equal((await profile(viewer, man)).genderVerified, true);
    assert.equal((await profile(viewer, manNot)).genderVerified, false);
    assert.equal((await profile(viewer, manOther)).genderVerified, false, 'selfie başka cinsiyet gösterdi');
    assert.equal((await profile(viewer, manWithdrawn)).genderVerified, false, 'rıza geri alındı');
    // Their own profile says it too.
    assert.equal((await profile(woman, woman)).genderVerified, true);
    // Hidden from others, never from themselves: the dot on Ben › Kimlik Doğrulamam reads it (23 Dec 2026).
    assert.equal((await profile(hidden, hidden)).genderVerified, true, 'cinsiyetini gizleyen de kendi doğrulamasını görür');
    assert.equal((await profile(womanNot, womanNot)).genderVerified, false);
    assert.equal((await profile(man, man)).genderVerified, true);
    assert.equal((await profile(manNot, manNot)).genderVerified, false);
  });
});
