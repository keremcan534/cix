/// <reference types="node" />
// Ajans hak edişi → Coins Bank (lib/agency-bank-sale; server agency.mjs payouts/bank): the button shows for the owner
// only and when the centre has it on; an older server's answer (no bankSale) or a malformed one shows nothing.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { bankSaleDiamonds, bankSaleMinShort, bankSaleOf, bankSaleState, selfTransferOf } from '@/lib/agency-bank-sale';

describe("Ajans hak edişi Coins Bank'a", () => {
  test('sunucunun cevabı: eksik ya da bozuksa yok', () => {
    assert.equal(bankSaleOf(undefined), null);
    assert.equal(bankSaleOf(null), null);
    assert.equal(bankSaleOf('x'), null);
    assert.equal(bankSaleOf({ on: 'true', owner: true, min: 100 }), null);
    assert.equal(bankSaleOf({ on: true, owner: true, min: Number.NaN }), null);
    assert.equal(bankSaleOf({ on: true, owner: true, min: 0 }), null);
    assert.deepEqual(bankSaleOf({ on: true, owner: false, min: 100, usdTry: 50 }), { on: true, owner: false, min: 100, debt: 0 });
    assert.equal(bankSaleOf({ on: true, owner: true, min: 100, debt: 25.5 })?.debt, 25.5);
    assert.equal(bankSaleOf({ on: true, owner: true, min: 100, debt: 'x' })?.debt, 0);
  });

  test('tam elmas: küsurat ve eksi bakiye gitmez', () => {
    assert.equal(bankSaleDiamonds(3999.9), 3999);
    assert.equal(bankSaleDiamonds(-200), 0);
    assert.equal(bankSaleDiamonds(Number.NaN), 0);
  });

  test('düğme: yalnız sahibe ve açıkken; alt sınır ve bekleyen talep', () => {
    const owner = { on: true, owner: true, min: 100, debt: 0 };
    assert.deepEqual(bankSaleState(null, 5000, false), { show: false, ready: false, why: null });
    assert.equal(bankSaleState({ ...owner, owner: false }, 5000, false).show, false);
    assert.equal(bankSaleState({ ...owner, on: false }, 5000, false).show, false);
    assert.deepEqual(bankSaleState(owner, 5000, false), { show: true, ready: true, why: null });
    const low = bankSaleState(owner, 99.5, false);
    assert.equal(low.ready, false);
    assert.match(low.why ?? '', /En az 100 elmas/);
    // Elmas bozdurma alt sınırı (sell_min_usd, 18 Ara 2026): the server's USD minimum is said too.
    const usd = bankSaleOf({ on: true, owner: true, min: 10_000, minUsd: 10, debt: 0 });
    assert.deepEqual(usd, { on: true, owner: true, min: 10_000, minUsd: 10, debt: 0 });
    assert.equal(bankSaleState(usd, 9_999.5, false).why, 'En az 10 USD (10.000 elmas) aktarılabilir. Dönem kapanınca kazanç eklenir.');
    assert.equal(bankSaleState(usd, 10_000, false).ready, true);
    assert.equal(bankSaleMinShort(usd!), 'En az 10 USD');
    const open = bankSaleState(owner, 5000, true);
    assert.equal(open.ready, false);
    assert.match(open.why ?? '', /Bekleyen ödeme talebin/);
    const owed = bankSaleState({ ...owner, debt: 300 }, 5000, false);
    assert.equal(owed.ready, false);
    assert.match(owed.why ?? '', /Geri alınan 300 elmaslık/);
  });
});

test('Hesabıma aktar: sunucunun selfTransfer bilgisi; alt sınır yok, açık talep ve geri alınan kayıt bekletir', () => {
  assert.equal(selfTransferOf(undefined), null);
  assert.equal(selfTransferOf({ on: true }), null);
  const s = selfTransferOf({ on: true, owner: true, debt: 0 });
  assert.deepEqual(bankSaleState(s, 0.9, false), { show: true, ready: false, why: 'En az 1 elmas aktarılabilir. Dönem kapanınca kazanç eklenir.' });
  assert.deepEqual(bankSaleState(s, 5.5, false), { show: true, ready: true, why: null });
  assert.equal(bankSaleState(s, 5000, true).ready, false);
  assert.equal(bankSaleState(selfTransferOf({ on: true, owner: true, debt: 12 }), 5000, false).ready, false);
  assert.equal(bankSaleState(selfTransferOf({ on: true, owner: false }), 5000, false).show, false);
  assert.equal(bankSaleState(selfTransferOf({ on: false, owner: true }), 5000, false).show, false);
});
