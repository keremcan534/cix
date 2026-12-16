/// <reference types="node" />
// Payoneer (lib/payoneer-rules, server/api payoneer.mjs): the app reads the server's answers defensively. A missing or
// malformed answer hides Payoneer (never a crash), a status this app doesn't know waits like a link not approved yet,
// only an https page is opened, and a Payoneer withdrawal shows "Payoneer" in the list, never the payee id. Para çek
// sends no holder or account for it; only the agency owner's Gelir card offers to link Payoneer.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ownedPayoutPick, pickPayoutAgencies } from '@/lib/agency-payout-pick';
import {
  PAYONEER_OFF,
  parseLinkAnswer,
  parsePayee,
  parsePayoneer,
  parsePayoneerField,
  payeeStatusText,
  payoneerLinkUrl,
  payoneerReady,
  samePayoneer,
} from '@/lib/payoneer-rules';
import { checkWithdraw, maskAccount } from '@/lib/withdraw-rules';

const ACTIVE = { on: true, sandbox: false, payee: { status: 'active', linkedAt: '2026-12-16T10:00:00.000Z', checkedAt: '2026-12-16T10:05:00.000Z' } };

describe('Payoneer cevabı', () => {
  test('düzgün cevap okunur', () => {
    assert.deepEqual(parsePayoneer(ACTIVE), ACTIVE);
    assert.equal(payoneerReady(parsePayoneer(ACTIVE)), true);
    assert.deepEqual(parsePayoneer({ on: true, sandbox: true, payee: null }), { on: true, sandbox: true, payee: null });
    assert.deepEqual(parsePayoneer({ on: false, sandbox: false, payee: null }), PAYONEER_OFF);
  });

  test('eksik ya da bozuk cevap Payoneer’i gizler, çökertmez', () => {
    for (const raw of [undefined, null, '', 'açık', 1, true, [], [ACTIVE], {}, { on: 'true' }, { on: 1 }, { sandbox: true }])
      assert.deepEqual(parsePayoneer(raw), PAYONEER_OFF, JSON.stringify(raw) ?? 'undefined');
    // Odd fields around a clear `on: true`: Payoneer is offered, the odd parts are left out.
    assert.deepEqual(parsePayoneer({ on: true, sandbox: 'evet', payee: 'active' }), { on: true, sandbox: false, payee: null });
    assert.deepEqual(parsePayoneer({ on: true, payee: { status: 'active', linkedAt: 5, checkedAt: {} } }), {
      on: true,
      sandbox: false,
      payee: { status: 'active', linkedAt: null, checkedAt: null },
    });
    assert.equal(payoneerReady(null), false);
    assert.equal(payoneerReady(undefined), false);
    assert.equal(payoneerReady({ on: false, sandbox: false, payee: { status: 'active', linkedAt: null, checkedAt: null } }), false, 'kapalıyken bağlı hesap da kullanılmaz');
  });

  test('bilinmeyen durum beklemede sayılır; durumsuz bağlantı yok sayılır', () => {
    assert.deepEqual(parsePayee({ status: 'suspended', linkedAt: null, checkedAt: null }), { status: 'pending', linkedAt: null, checkedAt: null });
    assert.equal(payoneerReady(parsePayoneer({ on: true, payee: { status: 'suspended' } })), false);
    for (const raw of [null, {}, { status: '' }, { status: 3 }, ['active'], 'active']) assert.equal(parsePayee(raw), null, JSON.stringify(raw));
  });

  test('durum sözleri', () => {
    const p = (status: string) => parsePayee({ status });
    assert.equal(payeeStatusText(p('pending')), 'Payoneer onayı bekleniyor');
    assert.equal(payeeStatusText(p('declined')), 'Payoneer başvuruyu onaylamadı; destekle görüş');
    assert.equal(payeeStatusText(p('inactive')), 'Payoneer hesabın şu an pasif');
    assert.equal(payeeStatusText(p('active')), null);
    assert.equal(payeeStatusText(null), null);
  });

  test('para çekme listesindeki alan: yoksa (eski sunucu) null', () => {
    assert.equal(parsePayoneerField(undefined), null);
    assert.equal(parsePayoneerField(null), null);
    assert.deepEqual(parsePayoneerField(ACTIVE), ACTIVE);
    assert.deepEqual(parsePayoneerField('bozuk'), PAYONEER_OFF);
  });

  test('yalnız https sayfası açılır', () => {
    assert.equal(payoneerLinkUrl('https://payouts.example/reg?token=A'), 'https://payouts.example/reg?token=A');
    for (const raw of ['http://payouts.example/reg', 'javascript:alert(1)', 'intent://x#Intent;end', 'https://a b', '', null, 42, `https://a/${'x'.repeat(2100)}`])
      assert.equal(payoneerLinkUrl(raw), null, String(raw).slice(0, 40));
    assert.deepEqual(parseLinkAnswer({ url: 'https://payouts.example/reg', payee: { status: 'pending', linkedAt: null, checkedAt: null } }), {
      url: 'https://payouts.example/reg',
      payee: { status: 'pending', linkedAt: null, checkedAt: null },
    });
    assert.deepEqual(parseLinkAnswer(null), { url: null, payee: null });
    assert.deepEqual(parseLinkAnswer({ url: 'ftp://x' }), { url: null, payee: null });
  });

  test('aynı cevap aynı sayılır', () => {
    assert.equal(samePayoneer(parsePayoneer(ACTIVE), parsePayoneer(structuredClone(ACTIVE))), true);
    assert.equal(samePayoneer(parsePayoneer(ACTIVE), parsePayoneer({ ...ACTIVE, payee: { ...ACTIVE.payee, status: 'inactive' } })), false);
    assert.equal(samePayoneer(PAYONEER_OFF, parsePayoneer({ on: true, payee: null })), false);
  });
});

describe('Para çek: Payoneer yöntemi', () => {
  test('listede hesap yerine "Payoneer" yazar (Payoneer kimliği gösterilmez)', () => {
    assert.equal(maskAccount('payoneer', 'Payoneer · 123456789'), 'Payoneer');
    assert.equal(maskAccount('payoneer', ''), 'Payoneer');
    assert.equal(maskAccount('other', 'hesap 12345'), 'hesap 12345', 'diğer yöntem aynı');
  });

  test('ad ve hesap istenmez; elmas kuralları aynı', () => {
    const f = { diamonds: 60_000, withdrawable: 100_000, method: 'payoneer' as const, holder: '', account: '' };
    assert.equal(checkWithdraw(f), null);
    assert.match(checkWithdraw({ ...f, diamonds: 9_999 }) ?? '', /En az 10\.000/);
    assert.match(checkWithdraw({ ...f, diamonds: 100_001 }) ?? '', /yetmiyor/);
  });
});

describe('Gelir › Ajans komisyonu: Payoneer satırı', () => {
  const open = { id: 'a1', name: 'A', status: 'approved', viewer: 'owner', perms: [] };
  const closed = { id: 'c1', name: 'B', status: 'closed', available: 600, calculating: 0, openPayout: false };

  test('yalnız sahibin ilk kartında', () => {
    const me = { agencies: [open], closedAgencies: [closed] };
    assert.equal(ownedPayoutPick(me, pickPayoutAgencies(me))?.id, 'a1');
    // A team member allowed to ask for payouts: the open card isn't theirs; their own closed agency's card is.
    const staff = { ...open, viewer: 'staff', perms: ['payouts.request'] };
    const asStaff = { agencies: [staff], closedAgencies: [closed] };
    assert.equal(ownedPayoutPick(asStaff, pickPayoutAgencies(asStaff))?.id, 'c1');
    const onlyStaff = { agencies: [staff] };
    assert.equal(ownedPayoutPick(onlyStaff, pickPayoutAgencies(onlyStaff)), null);
    assert.equal(ownedPayoutPick(null, []), null);
  });
});
