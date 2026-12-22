// "Şu an canlı" with LiveKit's own room totals (server-load.mjs): the test accounts in a room are taken out by its
// presence rows, a room with nobody else isn't a room with people. test/crew-reports.test.mjs has the way without LiveKit.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

let rooms = [];
const lk = http.createServer((req, res) => {
  req.resume();
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(req.url.endsWith('/ListRooms') ? { rooms } : {}));
});
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
after(() => lk.close());

const KEY = 'c'.repeat(64);
const h = startApi({ PANEL_API_KEY: KEY, LIVEKIT_API_URL: `http://127.0.0.1:${lk.address().port}`, AGENCY_JOBS: '0' });

test('LiveKit sayısından odadaki test hesapları düşülür', async () => {
  const people = [];
  for (let i = 0; i < 3; i++) people.push((await h.call('POST', '/api/auth/dev', { deviceKey: rnd(24), name: `Deneme ${i}` }))[1].user.id);
  const [crew, one, two] = people;
  await h.sql.query("INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, 'member', 'deneme', $2)", [crew, one]);
  const oda = async (owner) => `oda-${(await h.sql.query("INSERT INTO rooms (owner, title) VALUES ($1, 'Deneme odası') RETURNING id", [owner])).rows[0].id}`;
  const [real, test] = [await oda(one), await oda(crew)];
  rooms = [
    { name: real, num_participants: 3 },
    { name: test, num_participants: 1 },
  ];
  for (const [room, who] of [[real, crew], [real, one], [real, two], [test, crew]]) await h.sql.query('INSERT INTO room_presence (room, identity) VALUES ($1, $2)', [room, who]);
  const user = Buffer.from(JSON.stringify({ id: 91, email: 'super@panel.test', name: 'Süper Kişi', role: 'super_admin', perms: ['app.users'] })).toString('base64url');
  // The count LiveKit gave at the start (no rooms) is kept 10 s.
  let now;
  for (const t0 = Date.now(); Date.now() - t0 < 25_000; await new Promise((r) => setTimeout(r, 500))) {
    now = await (await fetch(`${h.base}/api/admin/live-now`, { headers: { 'x-panel-key': KEY, 'x-panel-user': user } })).json();
    if (now.voice > 0) break;
  }
  assert.deepEqual([now.voiceSource, now.rooms, now.voice], ['livekit', 1, 2]);
});
