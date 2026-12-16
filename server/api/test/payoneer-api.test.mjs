// Reading Payoneer's answers (payoneer-api.mjs): the keys and the environment, statuses found by their words (never
// "paid" for an answer not understood), the registration link only on a payoneer.com https address.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { amountText, errorText, linkOf, payeeState, payoneerConfig, payoutState, statusWords } from '../payoneer-api.mjs';

describe('Payoneer cevapları', () => {
  test('anahtarlar: biri eksikse bağlantı yok; live yalnız tam "live" yazılınca', () => {
    const keys = { PAYONEER_PROGRAM_ID: 'p1', PAYONEER_CLIENT_ID: 'c1', PAYONEER_CLIENT_SECRET: 's1' };
    assert.equal(payoneerConfig({}), null);
    assert.equal(payoneerConfig({ ...keys, PAYONEER_CLIENT_SECRET: ' ' }), null);
    const sb = payoneerConfig(keys);
    assert.deepEqual([sb.env, sb.sandbox, sb.apiUrl], ['sandbox', true, 'https://api.sandbox.payoneer.com']);
    assert.equal(payoneerConfig({ ...keys, PAYONEER_ENV: 'Live ' }).env, 'live');
    assert.equal(payoneerConfig({ ...keys, PAYONEER_ENV: 'prod' }).env, 'sandbox', 'yanlış yazım gerçek para demek değildir');
    assert.equal(payoneerConfig({ ...keys, PAYONEER_ENV: 'live' }).apiUrl, 'https://api.payoneer.com');
    assert.equal(payoneerConfig({ ...keys, PAYONEER_API_URL: 'http://127.0.0.1:9/' }).apiUrl, 'http://127.0.0.1:9');
  });

  test('ödeme durumu: kelimesine göre; anlaşılmayan hiçbir zaman ödendi değil', () => {
    assert.equal(payoutState('Transferred'), 'paid');
    assert.equal(payoutState('Completed'), 'paid');
    assert.equal(payoutState('Cancelled'), 'cancelled');
    assert.equal(payoutState('Failed'), 'failed');
    assert.equal(payoutState('Returned to payer'), 'failed');
    assert.equal(payoutState('Declined'), 'failed');
    assert.equal(payoutState('Pending Payee Approval'), 'pending');
    assert.equal(payoutState('In process'), 'pending');
    assert.equal(payoutState(''), 'pending');
    assert.equal(payoutState(null), 'pending');
    assert.equal(statusWords({ result: { status: { type: 4, description: 'Transferred' } } }), 'Transferred');
    assert.equal(statusWords({ status: 'Pending' }), 'Pending Pending');
    assert.equal(statusWords({}), null);
  });

  test('alıcı durumu: etkin, pasif, reddedildi; gerisi bekliyor', () => {
    assert.equal(payeeState('Active'), 'active');
    assert.equal(payeeState('ACTIVE'), 'active');
    assert.equal(payeeState('Inactive'), 'inactive');
    assert.equal(payeeState('Suspended'), 'inactive');
    assert.equal(payeeState('Declined'), 'declined');
    assert.equal(payeeState('Pending approval'), 'pending');
    assert.equal(payeeState(undefined), 'pending');
  });

  test('kayıt bağlantısı yalnız payoneer.com https adresi; tutar iki ondalık; hata metni', () => {
    assert.equal(linkOf({ result: { registration_link: 'https://payouts.payoneer.com/partners/lp.aspx?token=a' } }), 'https://payouts.payoneer.com/partners/lp.aspx?token=a');
    assert.equal(linkOf({ result: 'https://payoneer.com.evil.example/x' }), null);
    assert.equal(linkOf({ result: 'http://payouts.payoneer.com/x' }), null);
    assert.equal(linkOf({}), null);
    assert.equal(amountText(20.2), '20.20');
    assert.equal(amountText('5'), '5.00');
    assert.equal(amountText(0.105), '0.11');
    assert.equal(errorText({ error_description: ' Insufficient balance ' }), 'Insufficient balance');
    assert.equal(errorText({ errors: [{ message: 'Bad payee' }] }), 'Bad payee');
    assert.equal(errorText('x'), null);
  });
});
