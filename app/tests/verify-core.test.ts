/// <reference types="node" />
// Kimlik ve yüz doğrulaması (lib/verify-core): the server's answer read defensively (a malformed one is no state, a
// check of another shape none, only an https page opens) and what the screen says and offers.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { GENDER_TEXT, kindDone, kindText, canStart, canWithdraw, parseCheck, parseConsent, parseVerifyState, statusText, verifyCard, verifyUrl, womanStrip, type VerifyState } from '@/lib/verify-core';

const consent = { version: 'id-2026-11-26', title: 'Kimlik', lines: ['Bir', 'İki'], accept: 'Onaylıyorum' };
const base = {
  on: { id: true, face: true },
  id: null,
  face: null,
  verified: false,
  idVerified: false,
  payoutNeedsId: false,
  consent: { id: consent, face: { ...consent, version: 'face-2026-11-26' } },
};

test('durum: bozuk cevap durum değildir, eksik alanlar kapalı sayılır', () => {
  assert.equal(parseVerifyState(null), null);
  assert.equal(parseVerifyState([]), null);
  assert.equal(parseVerifyState('x'), null);
  const s = parseVerifyState({})!;
  assert.deepEqual([s.on, s.id, s.face, s.verified, s.idVerified, s.payoutNeedsId, s.consent], [{ id: false, face: false }, null, null, false, false, false, { id: null, face: null }]);
  const full = parseVerifyState({ ...base, verified: 'true', idVerified: true })!;
  assert.deepEqual([full.verified, full.idVerified, full.consent.id?.version], [false, true, 'id-2026-11-26']);
});

test('doğrulama kaydı: tür, durum, kimlik; sayfa yalnız bekleyende ve https ise', () => {
  assert.equal(parseCheck({ id: 1, kind: 'pasaport', status: 'pending' }), null);
  assert.equal(parseCheck({ id: 1, kind: 'id', status: 'bitti' }), null);
  assert.equal(parseCheck({ id: '1', kind: 'id', status: 'pending' }), null);
  const c = parseCheck({ id: 4, kind: 'id', status: 'pending', url: 'https://verify.didit.me/session/abc', reasons: ['provider_review', 3] })!;
  assert.deepEqual([c.url, c.reasons], ['https://verify.didit.me/session/abc', ['provider_review']]);
  assert.equal(parseCheck({ id: 4, kind: 'id', status: 'approved', url: 'https://verify.didit.me/x' })!.url, null);
  assert.equal(verifyUrl('javascript:alert(1)'), null);
  assert.equal(verifyUrl('http://verify.didit.me/x'), null);
  assert.equal(verifyUrl('similarclub://x'), null);
  assert.equal(verifyUrl('https://verify.didit.me/x y'), null);
});

test('rıza metni: sürüm, başlık, satırlar, onay cümlesi şart', () => {
  assert.deepEqual(parseConsent(consent), consent);
  assert.equal(parseConsent({ ...consent, lines: [] }), null);
  assert.equal(parseConsent({ ...consent, version: '' }), null);
  assert.deepEqual(parseConsent({ ...consent, lines: ['Bir', 2, ''] })!.lines, ['Bir']);
});

test('ekranın söyledikleri ve sunduklarından', () => {
  const s = parseVerifyState(base) as VerifyState;
  assert.equal(statusText('id', null, false), null);
  assert.match(statusText('id', null, true)!, /Kimliğin doğrulandı/);
  const review = parseCheck({ id: 1, kind: 'id', status: 'review', reasons: ['provider_review'] });
  assert.match(statusText('id', review, false)!, /inceleniyor/);
  assert.match(statusText('id', parseCheck({ id: 1, kind: 'id', status: 'declined', reasons: ['staff_reset'] }), false)!, /sıfırlandı/);
  assert.match(statusText('face', parseCheck({ id: 1, kind: 'face', status: 'approved' }), false)!, /fotoğrafını değiştirdin/);
  assert.equal(canStart('id', s), true);
  assert.equal(canStart('id', { ...s, id: review }), false);
  assert.equal(canStart('id', { ...s, idVerified: true }), false);
  assert.equal(canStart('face', { ...s, on: { id: true, face: false } }), false);
  assert.equal(canWithdraw('face', s), false);
  assert.equal(canWithdraw('id', { ...s, id: review }), true);
});

// Kadın yüz doğrulaması (owners, 30 Nov 2026): the server says which checks to show, whether my face check showed a
// woman, from which day it is needed, and why a check waits for the team.
test('kadın doğrulaması: gösterilecek türler, kadın durumu, gün; eksik ya da bozuk alanlar güvenli', () => {
  const old = parseVerifyState(base)!;
  assert.deepEqual(old.kinds, ['id', 'face']);
  assert.deepEqual([old.womanVerified, old.womanNeeded, old.womanVerifyFrom], [false, false, null]);
  const s = parseVerifyState({ ...base, kinds: ['face'], womanVerified: true, womanNeeded: false, womanVerifyFrom: '2027-01-15' })!;
  assert.deepEqual([s.kinds, s.womanVerified, s.womanVerifyFrom], [['face'], true, '2027-01-15']);
  assert.deepEqual(parseVerifyState({ ...base, kinds: ['pasaport', 3] })!.kinds, ['id', 'face']);
  assert.equal(parseVerifyState({ ...base, womanVerifyFrom: '15 Ocak' })!.womanVerifyFrom, null);
});

test('kadın doğrulaması: ekip incelemesindeki sebepler tek cümle; rozeti olsa da kadın doğrulaması gereken başlatabilir', () => {
  for (const r of ['gender_unsure', 'staff_only', 'possible_duplicate_face']) {
    assert.equal(statusText('face', parseCheck({ id: 1, kind: 'face', status: 'review', reasons: [r] }), false), 'Ekibimiz inceliyor; sonuç burada yazacak.');
  }
  const badgeOnly: VerifyState = { ...parseVerifyState(base)!, verified: true, womanNeeded: true };
  assert.equal(canStart('face', badgeOnly), true);
  assert.equal(canStart('face', { ...badgeOnly, womanNeeded: false }), false);
});

test('Ben şeridi: yalnız doğrulamamış kadın ve gün ayarlıyken; günden önce tarih, sonra uyarı', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  assert.equal(womanStrip('Kadın', false, null, now), null);
  assert.equal(womanStrip('Erkek', false, '2027-01-15', now), null);
  assert.equal(womanStrip('Kadın', true, '2027-01-15', now), null);
  assert.equal(womanStrip('Kadın', false, '2027-01-15', now), '15 Ocak 2027 tarihine kadar yüzünü doğrula, yoksa profilinde kadın görünmez.');
  assert.equal(womanStrip('Kadın', false, '2026-11-15', now), 'Profilinde kadın görünmüyor: yüzünü doğrula.');
});

// Cinsiyet doğrulaması (owners, 13 Dec 2026): the face card is the gender check while the server says so.
{
  const base = { on: { face: true }, kinds: ['face'], verified: false, womanNeeded: true };
  test('Cinsiyet doğrulaması: sunucu cinsiyet kontrolü derse kart onun sözleriyle; doğrulanınca biter', () => {
    const s = parseVerifyState({ ...base, genderCheck: true, genderVerified: false })!;
    assert.equal(kindText('face', s), GENDER_TEXT);
    assert.equal(kindDone('face', s), false);
    const done = parseVerifyState({ ...base, genderCheck: true, genderVerified: true })!;
    assert.equal(kindDone('face', done), true);
    assert.equal(statusText('face', null, true, true), 'Cinsiyetin doğrulandı.');
  });
  test('Cinsiyet doğrulaması: eski sunucu: fotoğraf eşleşmesi ve rozet eskisi gibi', () => {
    const s = parseVerifyState({ ...base, verified: true, womanNeeded: false })!;
    assert.equal(s.genderCheck, false);
    assert.notEqual(kindText('face', s), GENDER_TEXT);
    assert.equal(kindDone('face', s), true);
  });
}

test('cinsiyeti doğrulanmış kadın: eski yarım kayıt "yarıda kaldı" demez, yeniden başlatma yok', () => {
  const expired = { id: 7, kind: 'face', status: 'expired', at: '2026-12-01T10:00:00Z', decidedAt: null, reasons: [] };
  // The account the owners saw: the woman check passed, no photo match, an older session left expired.
  for (const extra of [{ genderVerified: true }, { genderVerified: null }]) {
    const s = parseVerifyState({ ...base, kinds: ['face'], face: expired, genderCheck: true, womanVerified: true, womanNeeded: false, ...extra })!;
    const done = kindDone('face', s);
    assert.equal(done, true);
    assert.equal(statusText('face', s.face, done, s.genderCheck), GENDER_TEXT.done);
    assert.equal(canStart('face', s), false, 'Devam et / rıza bölümü yok');
    assert.equal(canWithdraw('face', s), true, 'rızayı geri alma kalır');
  }
  // Not verified yet: the old session may still be restarted.
  const not = parseVerifyState({ ...base, kinds: ['face'], face: expired, genderCheck: true, genderVerified: false, womanNeeded: true })!;
  assert.equal(kindDone('face', not), false);
  assert.equal(statusText('face', not.face, false, true), 'Önceki doğrulama yarıda kaldı. Yeniden başlatabilirsin.');
  assert.equal(canStart('face', not), true);
});

test('profil Doğrulama kartı: rozet, cinsiyet doğrulaması, henüz değil', () => {
  assert.deepEqual(verifyCard({ verified: false, genderVerified: true, gender: 'Kadın', isMe: false }), { done: true, text: 'Kadın hesabı doğrulandı' });
  assert.deepEqual(verifyCard({ verified: false, genderVerified: true, gender: 'Erkek', isMe: false }), { done: true, text: 'Erkek hesabı doğrulandı' });
  assert.equal(verifyCard({ verified: false, genderVerified: true, gender: null, isMe: false }).text, 'Cinsiyeti doğrulandı');
  assert.deepEqual(verifyCard({ verified: false, genderVerified: true, gender: 'Kadın', isMe: true }), { done: true, text: 'Cinsiyetin doğrulandı' });
  assert.deepEqual(verifyCard({ verified: false, genderVerified: false, gender: 'Kadın', isMe: false }), { done: false, text: 'Bu kullanıcı henüz doğrulanmadı.' });
  assert.equal(verifyCard({ verified: false, genderVerified: false, gender: 'Erkek', isMe: true }).text, 'Kısa bir selfie ile cinsiyetini doğrula');
  // The blue badge still says itself; an older server (no genderVerified) as before.
  assert.equal(verifyCard({ verified: true, genderVerified: false, isMe: false }).text, 'Gerçek kişi doğrulandı · mavi rozet aktif');
  assert.deepEqual(verifyCard({ verified: false, isMe: false }), { done: false, text: 'Bu kullanıcı henüz doğrulanmadı.' });
  assert.equal(verifyCard({ verified: false, isMe: true }).text, 'Selfie ile doğrula, mavi rozet al');
});
