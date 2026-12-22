// Odalar (GET /api/rooms) sends at most 100 rooms. The cut came before the Dinamik oda sıralaması: the SQL kept the 100
// fullest rooms and only then put the pins and the scores first, so once more than 100 rooms had people in them a pinned
// room with nobody in it, a small room with the top score, and the viewer's own room and the rooms they run fell out
// of the list (the doc promises all three). The cut now keeps the list's own order: pins, then mine, then the score.
// Since 22 Dec 2026 a room the viewer runs is listed only as for everyone else (someone in it); its place is Odalarım.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call } = h;
const q = (sql, args = []) => h.sql.query(sql, args);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error ?? ''}`);
  return j;
};
/** A room of `owner` straight in the table (a hundred of them through the API would only be slower). */
const room = async (owner, title) => (await q('INSERT INTO rooms (owner, title) VALUES ($1, $2) RETURNING id', [owner.user.id, title])).rows[0].id;
/** Someone in a room's voice since `minAgo` minutes, as LiveKit's webhooks write room_presence. */
const enter = (id, who, minAgo) => q('INSERT INTO room_presence (room, identity, joined_at) VALUES ($1, $2, now() - make_interval(mins => $3))', [`oda-${id}`, who.user.id, minAgo]);

// A signed LiveKit webhook (the harness's LIVEKIT_KEYS): once one came, the list leaves out rooms nobody is in, as in
// production, so the pinned room is let in only by its pin.
const sign = (body) => {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const hp = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'testkey', nbf: now - 5, exp: now + 300, sha256: crypto.createHash('sha256').update(body).digest('base64') })}`;
  return `${hp}.${crypto.createHmac('sha256', 'testsecret').update(hp).digest('base64url')}`;
};
const hook = async (event, extra) => {
  const body = JSON.stringify({ event, id: `EV_${rnd(4)}`, createdAt: String(Math.floor(Date.now() / 1000)), ...extra });
  const [st, j] = await call('POST', '/api/livekit/webhook', body, null, { authorization: sign(body), 'content-type': 'application/webhook+json' });
  assert.equal(st, 200, j.error);
};

describe('Oda listesinin ilk 100 odası', () => {
  test('sabitlenen boş oda, küçük ama puanı yüksek oda, kendi odam ve yönettiğim dolu oda listeden düşmez; yönettiğim boş oda listede yok', async () => {
    const admin = await h.account(`Sıralama Yöneticisi ${rnd(3)}`, 'admin');
    const crowd = await Promise.all(['Ada', 'Bora', 'Cem'].map((n) => h.account(n)));
    // 103 rooms with 3 people each, there 2 minutes: 3 people + 2 minutes' stay = 5 points.
    const busy = [];
    for (let i = 0; i < 103; i++) {
      const id = await room(await h.account(`Kalabalık Sahip ${i}`), `Kalabalık ${i}`);
      for (const p of crowd) await enter(id, p, 2);
      busy.push(id);
    }
    // One person for 25 minutes: 1 + 20 (the stay's cap) = 21 points, with fewer people than any busy room.
    const small = await room(await h.account('Küçük Sahip'), 'Küçük ama canlı');
    await enter(small, crowd[0], 25);
    // Pinned by staff to the top, nobody in it.
    const pinOwner = await h.account('Sabit Sahip');
    const pinned = await room(pinOwner, 'Sabit');
    await ok(call('POST', '/api/admin/room-rank/pin', { owner: pinOwner.user.id, position: 1 }, admin.session), 'sabitle');
    // The viewer's own room and a room they run, both empty.
    const viewer = await h.account('Bakan');
    const mine = await room(viewer, 'Benim');
    const run = await room(await h.account('Yönettiğim Oda Sahibi'), 'Yönettiğim');
    await q('INSERT INTO room_admins (room_id, user_id) VALUES ($1, $2)', [run, viewer.user.id]);
    // Another room they run, with one person in it for a moment: the lowest score of all, so only the run rooms' place
    // in the cut keeps it.
    const runBusy = await room(await h.account('Dolu Oda Sahibi'), 'Yönettiğim dolu');
    await enter(runBusy, crowd[1], 0);
    await q('INSERT INTO room_admins (room_id, user_id) VALUES ($1, $2)', [runBusy, viewer.user.id]);
    const other = await h.account('Başka Bakan');

    await hook('participant_joined', { room: { name: `oda-${busy[0]}` }, participant: { identity: crowd[0].user.id, sid: 'PA_x' } });
    await ok(call('POST', '/api/admin/room-rank/recompute', null, admin.session), 'hesapla');

    const list = (await ok(call('GET', '/api/rooms', null, viewer.session), 'liste')).rooms;
    assert.equal(list.length, 100, 'en çok 100 oda');
    assert.equal(list[0].id, pinned, 'sabitlenen boş oda en başta');
    assert.equal(list[0].pinned, true);
    assert.equal(list[0].listeners, 0);
    assert.equal(list[1].id, small, 'puanı en yüksek oda sabitten sonra, kişi sayısı az olsa da');
    assert.equal(list[1].rankScore, 21);
    assert.equal(list[1].listeners, 1);
    assert.ok(list.some((r) => r.id === mine), 'kendi odam listede');
    assert.ok(list.some((r) => r.id === runBusy), 'yönettiğim dolu oda listede');
    assert.ok(!list.some((r) => r.id === run), 'yönettiğim boş oda genel listede değil');
    assert.ok((await ok(call('GET', '/api/rooms/managed', null, viewer.session), 'yönettiklerim')).rooms.some((r) => r.id === run), "yönettiğim boş oda Odalarım'da");
    // The rest are the busy rooms, in the list's order: the score, then the people, then the newer room.
    const rest = list.filter((r) => ![pinned, small, mine, runBusy].includes(r.id));
    assert.equal(rest.length, 96);
    assert.ok(rest.every((r) => busy.includes(r.id) && r.rankScore === 5 && r.listeners === 3 && r.pinned === false));
    assert.ok(list.findIndex((r) => r.id === mine) > list.findIndex((r) => r.id === rest.at(-1).id), 'boş odam puan sırasında, en sonda');

    // Someone else: the pin and the score as well, but not the viewer's empty rooms, which nobody is in.
    const theirs = (await ok(call('GET', '/api/rooms', null, other.session), 'öbür liste')).rooms;
    assert.equal(theirs.length, 100);
    assert.deepEqual([theirs[0].id, theirs[1].id], [pinned, small]);
    assert.ok(!theirs.some((r) => r.id === mine || r.id === run), 'başkasının boş odaları listede değil');
  });
});
