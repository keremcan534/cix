/// <reference types="node" />
// Gelir's "Ajans komisyonu" card (lib/agency-payout-pick): which agency it shows, and a closed agency's last payout
// (server agency.mjs: its owner asks for what is left, with no minimum). Older servers send no closedAgencies.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { canAskPayout, parseClosedAgencies, pickPayoutAgencies, pickPayoutAgency } from '@/lib/agency-payout-pick';

const open = { id: 'a1', name: 'Açık', status: 'approved', viewer: 'owner', perms: [] };
const closed = { id: 'c1', name: 'Kapanan', status: 'closed', closedAt: null, available: 600, calculating: 0, openPayout: false };

describe('Ajans komisyonu kartı', () => {
  test('açık ajans önce; yoksa kapatılan ajansın kalanı', () => {
    assert.deepEqual(pickPayoutAgency({ agencies: [open], closedAgencies: [closed] }), { id: 'a1', name: 'Açık', status: 'approved', closed: false });
    assert.deepEqual(pickPayoutAgency({ agencies: [], closedAgencies: [closed] }), { id: 'c1', name: 'Kapanan', status: 'closed', closed: true });
    assert.equal(pickPayoutAgency({ agencies: [] }), null, 'eski sunucu');
    assert.equal(pickPayoutAgency(null), null);
    // A team member without the right sees nothing.
    assert.equal(pickPayoutAgency({ agencies: [{ ...open, viewer: 'staff', perms: ['streamers.view'] }] }), null);
  });

  test('açık ajansı olan sahip kapatılan ajanslarının kalanını da görür', () => {
    const closed2 = { ...closed, id: 'c2', name: 'Kapanan 2', available: 0, calculating: 300 };
    assert.deepEqual(pickPayoutAgencies({ agencies: [open], closedAgencies: [closed, closed2] }), [
      { id: 'a1', name: 'Açık', status: 'approved', closed: false },
      { id: 'c1', name: 'Kapanan', status: 'closed', closed: true },
      { id: 'c2', name: 'Kapanan 2', status: 'closed', closed: true },
    ]);
    // A team member of another agency who owns a closed one: both cards.
    const staff = { ...open, id: 'b1', name: 'Başka', viewer: 'staff', perms: ['payouts.request'] };
    assert.deepEqual(pickPayoutAgencies({ agencies: [staff], closedAgencies: [closed] }).map((p) => p.id), ['b1', 'c1']);
    // Repeated entries are shown once.
    assert.deepEqual(pickPayoutAgencies({ agencies: [], closedAgencies: [closed, closed] }).map((p) => p.id), ['c1']);
    assert.deepEqual(pickPayoutAgencies(null), []);
    assert.deepEqual(pickPayoutAgencies({ agencies: [open] }).map((p) => p.id), ['a1'], 'eski sunucu');
  });

  test('bozuk cevap çökertmez', () => {
    assert.deepEqual(parseClosedAgencies('bozuk'), []);
    assert.deepEqual(parseClosedAgencies([null, 5, { id: 1 }, { id: 'x', name: 'X', available: 'çok' }]), [{ id: 'x', name: 'X', status: 'closed', available: 0, calculating: 0, openPayout: false }]);
  });

  test('kapatılan ajansın alt limiti yok; açık ajansın var', () => {
    const c = { id: 'c1', name: 'K', status: 'closed', closed: true };
    const a = { id: 'a1', name: 'A', status: 'approved', closed: false };
    assert.equal(canAskPayout(c, 600, 1000), true);
    assert.equal(canAskPayout(c, 0, 1000), false);
    assert.equal(canAskPayout(a, 600, 1000), false);
    assert.equal(canAskPayout(a, 1000, 1000), true);
    assert.equal(canAskPayout({ ...a, status: 'suspended' }, 5000, 1000), false, 'askıdaki');
  });
});
