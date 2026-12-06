/// <reference types="node" />
// Ajans hak edişi → Coins Bank (lib/agency-bank-sale; server agency.mjs payouts/bank): the button shows for the owner
// only and when the centre has it on; an older server's answer (no bankSale) or a malformed one shows nothing.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { bankSaleDiamonds, bankSaleOf, bankSaleState } from '@/lib/agency-bank-sale';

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
    const open = bankSaleState(owner, 5000, true);
    assert.equal(open.ready, false);
    assert.match(open.why ?? '', /Bekleyen ödeme talebin/);
    const owed = bankSaleState({ ...owner, debt: 300 }, 5000, false);
    assert.equal(owed.ready, false);
    assert.match(owed.why ?? '', /Geri alınan 300 elmaslık/);
  });
});
