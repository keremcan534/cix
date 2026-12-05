// Etkinlik Merkezi (events.mjs): what a change checks again when it writes. An edit keeps the theme the event already
// has though the room's level fell since (new thresholds, Seviye ayarları › Oda); a cancel, an edit, a review or a
// removal that meets a start (the start button or the sweep) or a cancel in between never leaves a cancelled or
// 'review' event running, nor approves one its owner cancelled; a removal that ends a running event doesn't deadlock
// with an edit holding its room; the application block's end reads in Turkey's time on a server that runs in UTC (the
// production image sets no TZ). The sweep's own race with a cancel or an edit: event-sweep-guard.test.mjs.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { holding, lockWaits } from './event-race.mjs';
import { rnd, startApi } from './harness.mjs';

// Each race is made by hand below (event-race.mjs): the sweep stays out of the way.
const h = startApi({ EVENT_SWEEP_MS: '3600000', TZ: 'UTC' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const inMinutes = (m) => new Date(Date.now() + m * 60_000).toISOString();
const plan = (room, over = {}) => ({ room, category: 'tanisma', title: 'Akustik Gece', description: 'Gitarla şarkılar', rules: 'Saygılı ol', startsAt: inMinutes(90), minutes: 60, capacity: 50, ...over });

async function owned(name = 'Sahip') {
  const owner = await signUp(`${name} ${rnd(2)}`);
  const room = (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session), 'oda')).room.id;
  return { owner, room };
}
/** An approved event of `room`, due in 5 minutes (its start button is open from 10 minutes before). */
async function dueSoon(owner, room, admin) {
  const { event } = await ok(call('POST', '/api/events', plan(room), owner.session), 'başvuru');
  await ok(call('POST', '/api/admin/events/review', { id: event.id, approve: true }, admin.session), 'onay');
  await h.sql.query("UPDATE events SET starts_at = now() + interval '5 minutes', ends_at = now() + interval '65 minutes' WHERE id = $1", [event.id]);
  return event;
}
/** The row of event `id`: a started event that hasn't ended is an approved one (it runs), never cancelled or in review. */
async function rowOf(id) {
  const e = (await h.sql.query('SELECT status, started_at, ended_at, end_reason, theme, title FROM events WHERE id = $1', [id])).rows[0];
  if (e.started_at && !e.ended_at) assert.equal(e.status, 'approved', 'süren etkinlik onaylı olmalı');
  return e;
}

describe('Etkinlik Merkezi: yazarken yeniden bakılanlar', () => {
  test('düzenleme, oda seviyesi sonradan düşse de etkinliğin kendi temasını korur; yeni kilitli tema yine açılmaz', async () => {
    const { owner, room } = await owned();
    const admin = await h.account('Yönetim', 'admin');
    // A room high enough for Altın Gala (Lv.5): the level is its owner's room XP.
    await h.sql.query('UPDATE users SET room_xp = 1000000000 WHERE id = $1', [owner.user.id]);
    assert.ok((await ok(call('GET', '/api/events/meta', null, owner.session), 'meta')).rooms[0].level >= 5);
    const { event } = await ok(call('POST', '/api/events', plan(room, { theme: 'altin-gala' }), owner.session), 'başvuru');
    await ok(call('POST', '/api/admin/events/review', { id: event.id, approve: true }, admin.session), 'onay');

    // The levels move under the room (new thresholds, or Seviye ayarları in the panel): it is Lv.1 now.
    await h.sql.query('UPDATE users SET room_xp = 0 WHERE id = $1', [owner.user.id]);
    // The app sends the event's own theme back with every edit: changing only the title works and keeps it.
    const edited = (await ok(call('POST', '/api/events/edit', { id: event.id, ...plan(room, { title: 'Altın Gece', theme: 'altin-gala' }) }, owner.session), 'düzenle')).event;
    assert.deepEqual([edited.title, edited.theme, edited.state], ['Altın Gece', 'altin-gala', 'review']);
    // An admin's edit too (the status stays).
    const byAdmin = (await ok(call('POST', '/api/events/edit', { id: event.id, ...plan(room, { title: 'Altın Gece 2', theme: 'altin-gala' }) }, admin.session), 'yönetim düzenler')).event;
    assert.deepEqual([byAdmin.title, byAdmin.theme], ['Altın Gece 2', 'altin-gala']);

    // Another theme above the room's level is refused as before, and the event keeps its own.
    const [st, j] = await call('POST', '/api/events/edit', { id: event.id, ...plan(room, { theme: 'ocak' }) }, owner.session);
    assert.deepEqual([st, j.error], [403, 'Ocak Başı teması Lv.4 odada açılır']);
    // Once given up for a theme the room has, it can't be taken back.
    await ok(call('POST', '/api/events/edit', { id: event.id, ...plan(room, { theme: 'pasta' }) }, owner.session), 'açık tema');
    assert.equal((await call('POST', '/api/events/edit', { id: event.id, ...plan(room, { theme: 'altin-gala' }) }, owner.session))[0], 403);
    // A new application can't take a theme above its room's level either.
    assert.equal((await call('POST', '/api/events', plan(room, { theme: 'altin-gala', startsAt: inMinutes(400) }), owner.session))[0], 403);
    assert.equal((await rowOf(event.id)).theme, 'pasta');
  });

  test('iptal, başlatmayla aynı anda: ya başlamadan iptal olur ya da sürer, ikisi birden değil', async () => {
    const { owner, room } = await owned();
    const admin = await h.account('Yönetim', 'admin');
    const e = await dueSoon(owner, room, admin);
    // The start takes the row first; the cancel read it before the start was written.
    const sent = await holding(h, e.id, async () => {
      const start = call('POST', '/api/events/start', { id: e.id }, owner.session);
      await lockWaits(h, 1);
      const cancel = call('POST', '/api/events/cancel', { id: e.id }, owner.session);
      await lockWaits(h, 2);
      return [start, cancel];
    });
    const [[s1, j1], [s2, j2]] = await Promise.all(sent);
    assert.equal(s1, 200, j1.error);
    assert.deepEqual([s2, j2.error], [409, 'Süren etkinlik iptal edilemez; bitirebilirsin']);
    assert.equal((await rowOf(e.id)).status, 'approved');
    // It runs, so it can be ended.
    assert.equal((await ok(call('POST', '/api/events/end', { id: e.id }, owner.session), 'bitir')).event.state, 'ended');
  });

  test('düzenleme, başlatmayla aynı anda: süren etkinlik incelemeye dönmez', async () => {
    const { owner, room } = await owned();
    const admin = await h.account('Yönetim', 'admin');
    const e = await dueSoon(owner, room, admin);
    const sent = await holding(h, e.id, async () => {
      const start = call('POST', '/api/events/start', { id: e.id }, owner.session);
      await lockWaits(h, 1);
      const edit = call('POST', '/api/events/edit', { id: e.id, ...plan(room, { title: 'Yeni Ad' }) }, owner.session);
      await lockWaits(h, 2);
      return [start, edit];
    });
    const [[s1, j1], [s2, j2]] = await Promise.all(sent);
    assert.equal(s1, 200, j1.error);
    assert.deepEqual([s2, j2.error], [409, 'Başlamış, bitmiş ya da iptal edilmiş etkinlik düzenlenemez']);
    const row = await rowOf(e.id);
    assert.deepEqual([row.status, row.title], ['approved', 'Akustik Gece']);
    await ok(call('POST', '/api/events/end', { id: e.id }, owner.session), 'bitir');
  });

  test('inceleme, sahibin iptaliyle aynı anda: iptal edilen başvuru onaylanmaz', async () => {
    const { owner, room } = await owned();
    const admin = await h.account('Yönetim', 'admin');
    const { event } = await ok(call('POST', '/api/events', plan(room), owner.session), 'başvuru');
    const sent = await holding(h, event.id, async () => {
      const cancel = call('POST', '/api/events/cancel', { id: event.id }, owner.session);
      await lockWaits(h, 1);
      const review = call('POST', '/api/admin/events/review', { id: event.id, approve: true }, admin.session);
      await lockWaits(h, 2);
      return [cancel, review];
    });
    const [[s1, j1], [s2, j2]] = await Promise.all(sent);
    assert.equal(s1, 200, j1.error);
    assert.deepEqual([s2, j2.error], [409, 'Bu başvuru incelemede değil']);
    assert.equal((await rowOf(event.id)).status, 'cancelled');
    // The owner wasn't told it was approved.
    const told = await h.sql.query("SELECT title FROM team_notices WHERE target = $1 AND kind = 'event'", [owner.user.id]);
    assert.deepEqual(told.rows, []);
  });

  test('yayından kaldırma, başlatmayla aynı anda: başlamışsa bitirilip kaldırılır, oda boşalır', async () => {
    const { owner, room } = await owned();
    const admin = await h.account('Yönetim', 'admin');
    const fan = await signUp('Gelen');
    const e = await dueSoon(owner, room, admin);
    await ok(call('POST', '/api/events/reserve', { id: e.id }, fan.session), 'yer');
    const sent = await holding(h, e.id, async () => {
      const start = call('POST', '/api/events/start', { id: e.id }, owner.session);
      await lockWaits(h, 1);
      const remove = call('POST', '/api/admin/events/remove', { id: e.id, reason: 'Kurallara aykırı içerik' }, admin.session);
      await lockWaits(h, 2);
      return [start, remove];
    });
    const [[s1, j1], [s2, j2]] = await Promise.all(sent);
    assert.equal(s1, 200, j1.error);
    assert.equal(s2, 200, j2.error);
    const row = await rowOf(e.id);
    assert.deepEqual([row.status, !!row.started_at, !!row.ended_at, row.end_reason], ['cancelled', true, true, 'admin']);
    // Nothing runs in the room any more (events_one_running), and the place was settled as at any end.
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM events WHERE room_id = $1 AND started_at IS NOT NULL AND ended_at IS NULL', [room])).rows[0].n, 0);
    assert.equal((await h.sql.query('SELECT status FROM event_reservations WHERE event_id = $1 AND user_id = $2', [e.id, fan.user.id])).rows[0].status, 'missed');
  });

  test('yayından kaldırma, odayı tutup bekleyen düzenlemeyle kilitlenmez', async () => {
    const { owner, room } = await owned();
    const admin = await h.account('Yönetim', 'admin');
    const e = await dueSoon(owner, room, admin);
    // The start takes the row first and the removal next, so the removal finds the event running and ends it. The edit
    // read it before the start, holds the room (rooms, then the event, as edit and review always lock) and waits for
    // the row. A removal that wrote the row twice made Postgres check its room again, behind the edit: a deadlock.
    const sent = await holding(h, e.id, async () => {
      const start = call('POST', '/api/events/start', { id: e.id }, owner.session);
      await lockWaits(h, 1);
      const remove = call('POST', '/api/admin/events/remove', { id: e.id, reason: 'Kurallara aykırı içerik' }, admin.session);
      await lockWaits(h, 2);
      const edit = call('POST', '/api/events/edit', { id: e.id, ...plan(room, { title: 'Yeni Ad' }) }, owner.session);
      await lockWaits(h, 3);
      return [start, remove, edit];
    });
    const [[s1, j1], [s2, j2], [s3, j3]] = await Promise.all(sent);
    assert.equal(s1, 200, j1.error);
    assert.equal(s2, 200, j2.error);
    assert.deepEqual([s3, j3.error], [409, 'Başlamış, bitmiş ya da iptal edilmiş etkinlik düzenlenemez']);
    const row = await rowOf(e.id);
    assert.deepEqual([row.status, !!row.ended_at, row.end_reason, row.title], ['cancelled', true, 'admin', 'Akustik Gece']);
    // One end and one removal on record, as before.
    const logged = await h.sql.query('SELECT action FROM event_log WHERE event_id = $1 ORDER BY id', [e.id]);
    assert.deepEqual(logged.rows.map((x) => x.action).slice(-3), ['start', 'end', 'remove']);
  });

  test('başvuru kısıtının bitişi Türkiye saatiyle yazılır (sunucu UTC’de)', async () => {
    const { owner, room } = await owned('İhmalci');
    // Three events left unstarted (strikes); the last ended two days ago at 22:15 UTC, 01:15 the next day in Turkey.
    const last = new Date();
    last.setUTCDate(last.getUTCDate() - 2);
    last.setUTCHours(22, 15, 0, 0);
    for (let i = 0; i < 3; i++) {
      const end = new Date(last.getTime() - i * 3_600_000);
      await h.sql.query(
        `INSERT INTO events (room_id, owner_id, created_by, category, title, starts_at, ends_at, status, ended_at, end_reason)
         VALUES ($1, $2, $2, 'tanisma', $3, $4, $5, 'approved', $6, 'not_started')`,
        [room, owner.user.id, `Gece ${i + 1}`, new Date(end.getTime() - 15 * 60_000), new Date(end.getTime() + 45 * 60_000), end],
      );
    }
    // Canlı ayarlar › Etkinlikler's default: no applications for 14 days after the last strike.
    const until = new Date(last.getTime() + 14 * 86_400_000);
    const tr = until.toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    assert.match(tr, / 01:15$/);
    const [st, j] = await call('POST', '/api/events', plan(room, { startsAt: inMinutes(600) }), owner.session);
    assert.deepEqual([st, j.error], [403, `Zamanında başlatılmayan etkinlikler nedeniyle ${tr} tarihine kadar yeni başvuru yapamazsın`]);
    // The form's choices carry the exact moment, as before (the app writes it in the phone's own time).
    assert.equal((await ok(call('GET', '/api/events/meta', null, owner.session), 'meta')).blockedUntil, until.toISOString());
  });
});
