/// <reference types="node" />
// Para çekme: the phone's checks (lib/withdraw-rules) match the server's (server/api withdraw.mjs, catalog.mjs),
// so a request the screen lets through is not refused for a rule the phone didn't know.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { RULES } from '@/data/rules';
import { checkPayAccount, checkWithdraw, formatIban, maskAccount, validAnyIban, withdrawUsd } from '@/lib/withdraw-rules';
// Plain JavaScript modules of the server; TypeScript reads them through allowJs.
import * as catalog from '../../server/api/catalog.mjs';

const ok = { diamonds: 60_000, withdrawable: 100_000, method: 'iban' as const, holder: 'Ada Yılmaz', account: 'GB82 WEST 1234 5698 7654 32' };

describe('Para çekme kuralları', () => {
  test('sınırlar ve elmasın değeri sunucuyla aynı', () => {
    const w = catalog.WITHDRAW as { minDiamonds: number; maxDiamonds: number; weeklyDiamonds: number };
    assert.deepEqual([w.minDiamonds, w.maxDiamonds, w.weeklyDiamonds], [RULES.minWithdrawDiamonds, RULES.maxWithdrawDiamonds, RULES.weeklyWithdrawLimitDiamonds]);
    for (const n of [10_000, 54_321, 99_995, 1_000_000]) assert.equal(withdrawUsd(n), (catalog.diamondValueUsd as (d: number) => number)(n), String(n));
    assert.equal(withdrawUsd(99_995), 99.99, 'kuruş aşağı yuvarlanır (1.000 elmas = 1 USD)');
    assert.equal(withdrawUsd(99_995, 5_000), 19.99, 'panelden başka değer');
    assert.deepEqual([RULES.minWithdrawDiamonds, RULES.maxWithdrawDiamonds, RULES.weeklyWithdrawLimitDiamonds], [10_000, 1_000_000, 10_000_000], '10 USD, 1.000 USD, haftada 10.000 USD');
  });

  test('IBAN: her ülkeden, kontrol basamağıyla', () => {
    for (const iban of ['GB82 WEST 1234 5698 7654 32', 'DE89370400440532013000', 'tr330006100519786457841326', 'NL91ABNA0417164300']) assert.ok(validAnyIban(iban), iban);
    for (const iban of ['GB82 WEST 1234 5698 7654 33', 'DE00370400440532013000', 'GB82', '1234567890123456', '']) assert.ok(!validAnyIban(iban), iban);
    assert.equal(formatIban('gb82west12345698765432'), 'GB82 WEST 1234 5698 7654 32');
    assert.equal(maskAccount('iban', 'GB82 WEST 1234 5698 7654 32'), 'GB82 •••• 5432');
  });

  test('talep denetimi: ilk sorun söylenir', () => {
    assert.equal(checkWithdraw(ok), null);
    assert.match(checkWithdraw({ ...ok, diamonds: 9_999 }) ?? '', /En az 10\.000/);
    assert.match(checkWithdraw({ ...ok, diamonds: 1_000_001, withdrawable: 9_000_000 }) ?? '', /en çok 1\.000\.000/);
    assert.match(checkWithdraw({ ...ok, diamonds: 100_001 }) ?? '', /yetmiyor/);
    assert.match(checkWithdraw({ ...ok, holder: ' A ' }) ?? '', /adını/);
    assert.match(checkWithdraw({ ...ok, account: 'GB00 WEST 1234 5698 7654 32' }) ?? '', /IBAN geçersiz/);
    assert.equal(checkWithdraw({ ...ok, method: 'other', account: 'hesap 12345' }), null, 'diğer yöntem serbest metin');
    assert.match(checkWithdraw({ ...ok, method: 'other', account: 'ab' }) ?? '', /5–120/);
  });
});

// Ajans ödeme talebi (components/payout-account-fields, 21 Dec 2026): the holder and the account alone, as a
// withdrawal's (server withdraw.mjs payoutDetails checks it again).
describe('Ajans ödeme talebinin hesabı', () => {
  test('IBAN ya da başka hesap, hesap sahibiyle', () => {
    assert.equal(checkPayAccount({ method: 'iban', holder: 'Ada Yılmaz', account: 'GB82 WEST 1234 5698 7654 32' }), null);
    assert.equal(checkPayAccount({ method: 'iban', holder: 'Ada Yılmaz', account: 'GB82 WEST 1234 5698 7654 33' }), 'IBAN geçersiz. Harfleri ve rakamları tek tek kontrol et.');
    assert.equal(checkPayAccount({ method: 'iban', holder: ' A ', account: 'GB82 WEST 1234 5698 7654 32' }), 'Hesap sahibinin adını gir.');
    assert.equal(checkPayAccount({ method: 'other', holder: 'Ada Yılmaz', account: 'Wise: ada@example.com' }), null);
    assert.equal(checkPayAccount({ method: 'other', holder: 'Ada Yılmaz', account: 'abc' }), 'Hesap bilgisini yaz (5–120 karakter).');
  });
});
