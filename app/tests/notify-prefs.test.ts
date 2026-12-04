/// <reference types="node" />
// Ayarlar › Bildirimler from the server (lib/notify-prefs) and my level drops in the Bildirimler list
// (lib/level-drop-notices): malformed answers change nothing and never throw.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { noticeMuted, parseNotify } from '@/lib/notify-prefs';
import { roomInviteNotices } from '@/lib/room-social';
import { FIRST_LOOK_MS, dropNotice, dropNotices, parseDrops } from '@/lib/level-drop-notices';

const NOW = Date.parse('2026-12-04T12:00:00Z');

describe('Bildirim tercihleri', () => {
  test('sunucunun cevabı okunur', () => {
    const until = '2026-12-04T20:00:00.000Z';
    assert.deepEqual(parseNotify({ social: false, live: true, invites: false, agency: true, snoozeUntil: until }, NOW), {
      social: false,
      live: true,
      invites: false,
      agency: true,
      snoozeUntil: Date.parse(until),
    });
    // A snooze that is over, or none.
    assert.equal(parseNotify({ social: true, snoozeUntil: '2026-12-04T11:00:00Z' }, NOW)?.snoozeUntil, 0);
    assert.equal(parseNotify({ social: true, snoozeUntil: null }, NOW)?.snoozeUntil, 0);
  });

  test('bozuk cevap hiçbir şeyi değiştirmez', () => {
    for (const raw of [undefined, null, 'x', 5, [], {}, { social: 'no' }, { foo: true }]) assert.equal(parseNotify(raw, NOW), null, JSON.stringify(raw));
    // A missing or wrong switch reads as on (never mutes by mistake).
    assert.deepEqual(parseNotify({ social: false, live: 'x', snoozeUntil: 'yarın' }, NOW), { social: false, live: true, invites: true, agency: true, snoozeUntil: 0 });
  });
});

describe('Bildirimler listesi sunucunun anahtarlarını izler', () => {
  const on = { snoozeUntil: 0, notifySocial: true, notifyFinance: true, notifyTypes: { live: true, invite: true, agency: true } };
  const notices = roomInviteNotices(
    [
      { id: 1, kind: 'open', room: { id: 'r1', title: 'Açılan' }, host: { id: 'h1', name: 'Ada' }, at: new Date(NOW - 60_000).toISOString() },
      { id: 2, room: { id: 'r2', title: 'Davet' }, host: { id: 'h2', name: 'Bora' }, at: new Date(NOW - 120_000).toISOString() },
    ],
    null,
    NOW,
  ).notices;
  const open = notices.find((n) => n.href === '/oda/r1')!;
  const invite = notices.find((n) => n.href === '/oda/r2')!;
  const muted = (n: { kind: string; type: string }, s: Partial<typeof on>) => noticeMuted({ ...on, ...s }, n.kind, { type: n.type }, NOW);

  test('oda açıldı "Takip ettiğin odalar", davet "Davetler" anahtarına bağlı; Sosyal onları gizlemez', () => {
    assert.equal(open.type, 'live');
    assert.equal(invite.type, 'invite');
    assert.equal(muted(open, {}), false);
    assert.equal(muted(open, { notifyTypes: { ...on.notifyTypes, live: false } }), true);
    assert.equal(muted(open, { notifyTypes: { ...on.notifyTypes, invite: false } }), false, 'Davetler kapalı: oda açıldı yine gelir');
    assert.equal(muted(invite, { notifyTypes: { ...on.notifyTypes, invite: false } }), true);
    assert.equal(muted(invite, { notifyTypes: { ...on.notifyTypes, live: false } }), false);
    assert.equal(muted(open, { notifySocial: false }), false, 'Sosyal kapalı: oda bildirimleri yine gelir');
    assert.equal(muted(invite, { notifySocial: false }), false);
    assert.equal(muted(invite, { snoozeUntil: NOW + 60_000 }), true, 'ertelemede susar');
  });

  test('türü olmayan bildirimler eskisi gibi', () => {
    assert.equal(noticeMuted({ ...on, notifySocial: false }, 'social', undefined, NOW), true);
    assert.equal(noticeMuted({ ...on, notifyFinance: false }, 'finance', undefined, NOW), true);
    assert.equal(noticeMuted({ ...on, snoozeUntil: NOW + 1 }, 'security', undefined, NOW), false);
    assert.equal(noticeMuted({ ...on, snoozeUntil: NOW + 1 }, 'system', undefined, NOW), true);
    assert.equal(noticeMuted({ ...on, snoozeUntil: NOW + 1, notifySocial: false }, 'system', { always: true }, NOW), false);
  });
});

describe('Seviye düşüşü bildirimleri', () => {
  const drop = (system: string, hoursAgo: number, from = 5, to = 4) => ({ system, from, to, idleDays: 30, at: new Date(NOW - hoursAgo * 3_600_000).toISOString() });

  test('bozuk satırlar atlanır', () => {
    assert.deepEqual(parseDrops(undefined), []);
    assert.deepEqual(parseDrops({ drops: [] }), []);
    const got = parseDrops([drop('vip', 1), null, 'x', { system: 'baska', from: 1, to: 0, at: '2026-12-01' }, { system: 'vip', from: '5', to: 4, at: '2026-12-01' }, { system: 'charm', from: 3, to: 2, at: 'dün' }, { system: 'wealth', from: 3, to: 2, at: '2026-12-01T00:00:00Z' }]);
    assert.deepEqual(got.map((d) => d.system), ['vip', 'wealth']);
    assert.equal(got[1].idleDays, 0, 'gün yoksa 0');
  });

  test('metinler ve sayfalar', () => {
    const vip = dropNotice({ system: 'vip', from: 5, to: 4, idleDays: 30, at: NOW });
    assert.equal(vip.title, 'VIP seviyen düştü');
    assert.equal(vip.body, 'VIP 5 → VIP 4: 30 gündür jeton yüklemedin. Yükleme yaptıkça puanın yeniden artar.');
    assert.equal(vip.href, '/vip');
    assert.equal(dropNotice({ system: 'wealth', from: 9, to: 8, idleDays: 0, at: NOW }).body, 'Lv.9 → Lv.8: harcama yapmadın. Harcadıkça puanın yeniden artar.');
    assert.equal(dropNotice({ system: 'charm', from: 9, to: 8, idleDays: 3, at: NOW }).href, '/seviye?tab=charm');
  });

  test('ilk okumada son 7 gün, sonra yalnızca yeniler; eskiden yeniye', () => {
    const list = parseDrops([drop('vip', 1), drop('charm', 30), drop('wealth', 24 * 10)]);
    const first = dropNotices(list, null, NOW);
    assert.deepEqual(first.notices.map((n) => n.title), ['Yankı seviyen düştü', 'VIP seviyen düştü']);
    assert.equal(first.mark, NOW - 3_600_000);
    // Read again: nothing new.
    assert.deepEqual(dropNotices(list, first.mark, NOW).notices, []);
    // A new drop later.
    const more = parseDrops([drop('wealth', 0.5), ...list.map((d) => ({ ...d, at: new Date(d.at).toISOString() }))]);
    const next = dropNotices(more, first.mark, NOW);
    assert.deepEqual(next.notices.map((n) => n.title), ['Cömertlik seviyen düştü']);
    // No drops at all on a first read: the mark still moves, so an old drop that shows up later isn't told.
    assert.equal(dropNotices([], null, NOW).mark, NOW - FIRST_LOOK_MS);
  });
});
