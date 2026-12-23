// Görüntülü mikrofonlar › Kendiliğinden açılma günü (Canlı ayarlar room_video_from; owners, 24 Dec 2026) against a real
// Postgres: before the day nothing opens; at 00:00 Istanbul of the day the server turns room_video_on on by itself,
// once, and clears the day, so the switch is the only thing left to close it with.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

import { istanbulDay } from '../live-registry.mjs';
import { startApi } from './harness.mjs';

const h = startApi({ LIVE_POLL_MS: '100' });
const { call } = h;
const q = (text, values) => h.sql.query(text, values).then((r) => r.rows);
const DAY = 86_400_000;
const today = () => istanbulDay();
const tomorrow = () => istanbulDay(Date.now() + DAY);

const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};
const videoSeats = async () => (await (await fetch(`${h.base}/api/config`)).json()).videoSeats;
const settings = async (s) => {
  const [st, j] = await call('GET', '/api/admin/live-settings', null, s);
  assert.equal(st, 200, j.error);
  return { v: j.v, ...Object.fromEntries(j.settings.map((x) => [x.key, x.effective])) };
};
const save = async (s, changes) => call('POST', '/api/admin/live-settings', { changes, reason: 'Görüntülü mikrofon testi', baseV: (await settings(s)).v, confirm: true }, s);
/** A day saved earlier that has come by now: the panel itself only takes a day ahead, so the row is written by hand. */
const dayCame = (by, day = today()) => q("INSERT INTO live_settings (batch, key, value, reason, set_by) VALUES (gen_random_uuid(), 'room_video_from', $1, 'Test', $2)", [JSON.stringify(day), by.user.id]);
const newest = async (key) => (await q('SELECT value, reason, set_by, batch FROM live_settings WHERE key = $1 ORDER BY id DESC LIMIT 1', [key]))[0];
const count = async (key) => Number((await q('SELECT count(*) AS n FROM live_settings WHERE key = $1', [key]))[0].n);

let admin;
let other;

describe('Görüntülü mikrofonlar: kendiliğinden açılma günü', () => {
  test('gün gelmeden bir şey açılmaz; Video düzeni hâlâ Yakında', async () => {
    admin = await h.account('Ayşe Yönetici', 'admin');
    other = await h.account('Bora Yönetici', 'admin');
    const [st, j] = await save(admin.session, { room_video_from: tomorrow() });
    assert.equal(st, 200, j.error);
    await new Promise((r) => setTimeout(r, 400));
    const s = await settings(admin.session);
    assert.deepEqual([s.room_video_from, s.room_video_on, await videoSeats()], [tomorrow(), 0, false]);
    const [bad, no] = await save(admin.session, { room_video_from: today() });
    assert.equal(bad, 400);
    assert.match(no.error, /en erken/);
  });

  test('gün gelince kendiliğinden açılır, gün silinir; kayıtta günü yazan kişi ve nedeni durur', async () => {
    await dayCame(other);
    assert.ok(await until(videoSeats), 'telefonların okuduğu ayar açıldı');
    const s = await settings(admin.session);
    assert.deepEqual([s.room_video_on, s.room_video_from], [1, null]);
    const on = await newest('room_video_on');
    const day = await newest('room_video_from');
    assert.deepEqual([on.value, day.value, on.set_by, on.batch === day.batch], [1, '', other.user.id, true]);
    assert.match(on.reason, /açılma günü geldi/);
    const log = await q("SELECT detail FROM audit_events WHERE action = 'live_settings.set' AND detail->>'batch' = $1", [on.batch]);
    assert.equal(log.length, 1);
    assert.equal(log[0].detail.auto, true);
  });

  test('sonradan kapatılınca kapalı kalır', async () => {
    const [st, j] = await save(admin.session, { room_video_on: 0 });
    assert.equal(st, 200, j.error);
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual([(await settings(admin.session)).room_video_on, await videoSeats()], [0, false]);
  });

  test('aynı anda birkaç sunucu denese de bir kez açılır', async () => {
    const before = await count('room_video_on');
    const days = await count('room_video_from');
    // Another process on the same database. It holds the table against writes until every call (and the API's own poll)
    // stands at the door, so without the lock in openVideoOnDay each of them would have read the day and opened.
    const script = `
      import { db } from './core.mjs';
      import { openVideoOnDay, refreshLive } from './live-settings.mjs';
      const hold = await db.connect();
      await db.query("INSERT INTO live_settings (batch, key, value, reason, set_by) VALUES (gen_random_uuid(), 'room_video_from', $1, 'Test', $2)", [JSON.stringify('${istanbulDay(Date.now() - 2 * DAY)}'), '${other.user.id}']);
      await hold.query('BEGIN');
      await hold.query('LOCK TABLE live_settings IN SHARE MODE');
      await refreshLive();
      const calls = Array.from({ length: 5 }, () => openVideoOnDay());
      await new Promise((r) => setTimeout(r, 400));
      await hold.query('COMMIT');
      const done = await Promise.all(calls);
      console.log('opened=' + done.filter(Boolean).length);
      process.exit(0);`;
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { env: h.env, cwd: path.join(import.meta.dirname, '..') });
    assert.ok(Number(/opened=(\d)/.exec(stdout)?.[1]) <= 1, stdout);
    assert.ok(await until(videoSeats));
    assert.deepEqual([await count('room_video_on'), await count('room_video_from')], [before + 1, days + 2], 'bir açılış; gün bir kez yazıldı, bir kez silindi');
  });

  test('gün gelmeden elle açıldıysa gün yalnız silinir', async () => {
    const before = await count('room_video_on');
    await dayCame(other);
    assert.ok(await until(async () => (await settings(admin.session)).room_video_from === null));
    assert.deepEqual([await count('room_video_on'), await videoSeats()], [before, true]);
  });
});
