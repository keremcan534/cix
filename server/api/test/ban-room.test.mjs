// A banned person's room (owners, 1 Jan 2027; sanctions.mjs takeEffect): a timed account ban rests it and its owner opens
// it again after the ban, with its admins and members; nobody opens it meanwhile, an admin back with an old token
// included. Only a permanent ban closes it for good. Migration 351 brings back the rooms timed bans had closed.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

// LiveKit's rooms: name → identities in it. `lists` counts the looks at them.
const voice = new Map();
let lists = 0;
const LK_PORT = 28000 + (process.pid % 900);
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    const send = (j) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(j));
    if (method === 'ListRooms') return lists++, send({ rooms: [...voice].map(([name, ids]) => ({ name, num_participants: ids.length })) });
    if (method === 'ListParticipants') return send({ participants: (voice.get(b.room) ?? []).map((identity) => ({ identity, attributes: {} })) });
    if (method === 'DeleteRoom') voice.delete(b.room);
    send({});
  });
});
await new Promise((r) => lk.listen(LK_PORT, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}`, ROOM_STAFF_SWEEP_MS: '150', SEAT_SETTLE_MS: '0', ROOM_CLOSE_NOTICE_MS: '30' });
const { call, signUp } = h;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const row = async (id) => (await h.sql.query('SELECT closed_at, paused_at, title FROM rooms WHERE id = $1', [id])).rows[0];
const openRoom = async (who) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, who.session), 'oda')).room.id;
let boss;
async function ban(who, minutes) {
  boss ??= await h.account('Platform Yöneticisi', 'admin');
  const body = { user: who.user.id, type: 'account_ban', minutes, reason: 'harassment', description: 'Kurallara aykırı davranış', evidence: [{ kind: 'note', content: 'Test kanıtı' }] };
  return ok(call('POST', '/api/admin/sanctions', body, boss.session), 'ban');
}
const endBan = (who) =>
  h.sql.query("UPDATE user_sanctions SET start_at = now() - interval '7 hours', expires_at = now() - interval '1 second' WHERE user_id = $1", [who.user.id]);
const back = async (who) => (await ok(call('POST', '/api/auth/dev', { deviceKey: who.deviceKey }), 'yeniden giriş')).session;
/** Two more looks at the voice rooms have started, so at least one has finished. */
async function looked() {
  const from = lists;
  const end = Date.now() + 8000;
  while (lists < from + 6 && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  assert.ok(lists >= from + 6, 'tarama çalışıyor');
}

describe('Banlanan kişinin odası', () => {
  test('süreli ban: oda dinlenir, ban sürerken yönetici açamaz, bitince sahibi yöneticisi ve üyesiyle geri açar', async () => {
    const owner = await signUp('Sahip');
    const adm = await signUp('Yönetici');
    const room = await openRoom(owner);
    await ok(call('POST', '/api/rooms/admin', { room, user: adm.user.id }, owner.session), 'yönetici');
    voice.set(`oda-${room}`, [owner.user.id, adm.user.id]);
    const before = await row(room);
    await ban(owner, 360);
    assert.equal(voice.has(`oda-${room}`), false, 'sesli oda biter');
    let now = await row(room);
    assert.equal(now.closed_at, null, 'kalıcı kapanmaz');
    assert.ok(now.paused_at, 'dinlenir');
    assert.equal((await call('POST', '/api/rooms/open', { room }, adm.session))[0], 403);
    assert.equal((await call('GET', `/token?room=oda-${room}`, null, adm.session))[0], 403);
    assert.equal((await ok(call('GET', '/api/rooms', null, adm.session))).rooms.some((r) => r.id === room), false, 'listede yok');

    // The admin is back with a token from before: the look at the rooms doesn't open it.
    voice.set(`oda-${room}`, [adm.user.id]);
    await looked();
    assert.ok((await row(room)).paused_at, 'eski anahtarla dönen yönetici odayı açmaz');
    voice.delete(`oda-${room}`);

    await endBan(owner);
    const session = await back(owner);
    assert.ok((await ok(call('GET', '/api/rooms', null, session))).rooms.some((r) => r.id === room), 'sahibi odasını görür');
    await ok(call('POST', '/api/rooms/open', { room }, session), 'açar');
    now = await row(room);
    assert.deepEqual([now.closed_at, now.paused_at, now.title], [null, null, before.title]);
    assert.equal((await h.sql.query('SELECT 1 FROM room_admins WHERE room_id = $1 AND user_id = $2', [room, adm.user.id])).rowCount, 1, 'yöneticisi durur');
  });

  test('ömür boyu ban odayı kalıcı kapatır, önceki süreli banla dinlenen odayı da', async () => {
    const u = await signUp('Ömür Boyu');
    const room = await openRoom(u);
    await ban(u, 360);
    assert.equal((await row(room)).closed_at, null);
    await ban(u, null);
    assert.ok((await row(room)).closed_at);
  });

  test('351: süreli banla kapanmış oda dinlenir olarak geri gelir; öbür kapalı odalar kapalı kalır', async () => {
    const shut = async (name, { minutes = 360, late = '2 seconds' } = {}) => {
      const u = await signUp(name);
      const room = await openRoom(u);
      if (minutes !== undefined) await ban(u, minutes);
      await h.sql.query(
        `UPDATE rooms SET paused_at = NULL, closed_at = (SELECT max(start_at) FROM user_sanctions WHERE user_id = $2) + $3::interval WHERE id = $1`,
        [room, u.user.id, late],
      );
      return { u, room };
    };
    const lost = await shut('Kaybeden');
    const forever = await shut('Ömürlük', { minutes: null });
    const own = await shut('Kendi Kapatan', { late: '10 minutes' });
    const gone = await shut('Silinen');
    await h.sql.query('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.u.user.id]);
    const again = await shut('Yeniden Açan');
    await endBan(again.u);
    await h.sql.query("UPDATE rooms SET closed_at = now() - interval '7 hours' + interval '2 seconds' WHERE id = $1", [again.room]);
    const fresh = await openRoom({ session: await back(again.u) });

    const sql = fs.readFileSync(new URL('../migrations/351_ban_rooms_rest.sql', import.meta.url), 'utf8');
    for (let i = 0; i < 2; i++) await h.sql.query(sql);
    const r = await row(lost.room);
    assert.equal(r.closed_at, null);
    assert.ok(r.paused_at);
    for (const x of [forever, own, gone, again]) assert.ok((await row(x.room)).closed_at, x.u.user.name);
    assert.equal((await row(fresh)).closed_at, null);
    await h.sql.query('UPDATE users SET deleted_at = NULL WHERE id = $1', [gone.u.user.id]);
  });
});
