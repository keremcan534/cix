// Etkinlik Merkezi (events.mjs): the sweep's "not started in time" end meets an owner's change. An unstarted event
// past its start time is still 'upcoming' until the sweep ends it, so its owner may cancel it or edit it (back to
// review) in the meantime. A pass that read it before such a change must not end the changed event afterwards: a
// cancelled event would count as a strike against its owner (blockedUntil), an edited one would be a dead application.
// The sweep runs here every 100 ms; the races are made by hand (event-race.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { holding, lockWaits } from './event-race.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ EVENT_SWEEP_MS: '100' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const inMinutes = (m) => new Date(Date.now() + m * 60_000).toISOString();
const plan = (room, over = {}) => ({ room, category: 'tanisma', title: 'Akustik Gece', description: 'Gitarla şarkılar', rules: 'Saygılı ol', startsAt: inMinutes(90), minutes: 60, capacity: 50, ...over });

/** An approved event of a new room, due 10 minutes ago and not started: inside the default 15-minute grace. */
async function pastDue() {
  const owner = await signUp(`Sahip ${rnd(2)}`);
  const room = (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session), 'oda')).room.id;
  const admin = await h.account('Yönetim', 'admin');
  const { event } = await ok(call('POST', '/api/events', plan(room), owner.session), 'başvuru');
  await ok(call('POST', '/api/admin/events/review', { id: event.id, approve: true }, admin.session), 'onay');
  await h.sql.query("UPDATE events SET starts_at = now() - interval '10 minutes', ends_at = now() + interval '50 minutes' WHERE id = $1", [event.id]);
  return { owner, room, admin, id: event.id };
}
/** Sends `request` with the event's row held, then shortens the grace (Canlı ayarlar) so the sweep's next pass reads the event as late and waits behind it. */
async function sweptDuring(id, request) {
  let shortened = false;
  try {
    const [sent] = await holding(h, id, async () => {
      const p = request();
      await lockWaits(h, 1);
      await h.setLive({ event_grace_minutes: 5 });
      shortened = true;
      await lockWaits(h, 2);
      return [p];
    });
    return await sent;
  } finally {
    if (shortened) await h.setLive({ event_grace_minutes: 15 });
  }
}
/** The event's row, and how many strikes (events ended as not started) its owner has. */
async function outcome(id) {
  const e = (await h.sql.query('SELECT status, ended_at, end_reason, owner_id FROM events WHERE id = $1', [id])).rows[0];
  const strikes = (await h.sql.query("SELECT count(*)::int AS n FROM events WHERE owner_id = $1 AND end_reason = 'not_started'", [e.owner_id])).rows[0].n;
  const logged = (await h.sql.query('SELECT action FROM event_log WHERE event_id = $1 ORDER BY id', [id])).rows.map((x) => x.action);
  return { status: e.status, ended: !!e.ended_at, endReason: e.end_reason, strikes, logged };
}

describe('Etkinlik Merkezi: "zamanında başlatılmadı" taraması sahibin değişikliğiyle aynı anda', () => {
  test('iptal: etkinlik iptal kalır, sahibine ihlal yazılmaz', async () => {
    const { owner, id } = await pastDue();
    const [st, j] = await sweptDuring(id, () => call('POST', '/api/events/cancel', { id }, owner.session));
    assert.equal(st, 200, j.error);
    const x = await outcome(id);
    assert.deepEqual([x.status, x.ended, x.endReason, x.strikes], ['cancelled', false, null, 0]);
    assert.ok(!x.logged.includes('not_started'), x.logged.join());
  });

  test('düzenleme: başvuru incelemeye döner, sona ermez; yeniden onaylanabilir', async () => {
    const { owner, room, admin, id } = await pastDue();
    const [st, j] = await sweptDuring(id, () => call('POST', '/api/events/edit', { id, ...plan(room, { title: 'Yeni Saat' }) }, owner.session));
    assert.equal(st, 200, j.error);
    const x = await outcome(id);
    assert.deepEqual([x.status, x.ended, x.endReason, x.strikes], ['review', false, null, 0]);
    // A live application: approved again, it is one still to come.
    assert.equal((await ok(call('POST', '/api/admin/events/review', { id, approve: true }, admin.session), 'yeniden onay')).event.state, 'upcoming');
  });
});
