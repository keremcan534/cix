// The voice sweep (live.mjs voiceSweep: what LiveKit's webhooks enforce, done without them) against a real Postgres and
// a fake LiveKit that keeps its rooms and people. Someone banned from the app in the last minutes who comes back with a
// token they still hold is taken out again: one list of people per open room, matched against all the recent bans,
// not a removal for every ban in every room every minute; a room LiveKit can't list gets the removals as before. And a
// sweep never starts while the last one still runs (LiveKit slow to answer). voice-guard.test.mjs has the rest.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const lkCalls = [];
// LiveKit's rooms: name → Map(identity → { identity, attributes, permission }).
const voice = new Map();
// slowDelete: a room whose DeleteRoom answers after a second and leaves it open (only the sweep ends a voice room whose
// server room isn't open), with how many such calls wait at once; failList: rooms ListParticipants fails for.
const lkState = { slowDelete: null, inFlight: 0, maxInFlight: 0, failList: new Set() };
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    lkCalls.push({ method, body: b });
    const send = (status, j) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(j));
    const people = voice.get(b.room);
    switch (method) {
      case 'ListRooms':
        return send(200, { rooms: [...voice].map(([name, x]) => ({ name, num_participants: x.size })) });
      case 'ListParticipants':
        if (lkState.failList.has(b.room)) return send(500, { code: 'internal' });
        return send(200, { participants: [...(people?.values() ?? [])] });
      case 'GetParticipant':
        return people?.get(b.identity) ? send(200, people.get(b.identity)) : send(404, { code: 'not_found' });
      case 'RemoveParticipant':
        return people?.delete(b.identity) ? send(200, {}) : send(404, { code: 'not_found' });
      case 'DeleteRoom':
        if (b.room === lkState.slowDelete) {
          lkState.inFlight++;
          lkState.maxInFlight = Math.max(lkState.maxInFlight, lkState.inFlight);
          return setTimeout(() => (lkState.inFlight--, send(200, {})), 1000);
        }
        voice.delete(b.room);
        return send(200, {});
      default:
        return send(200, {});
    }
  });
});
// A port the system gives: a fixed one above 32768 may be an outgoing connection's on Linux.
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${lk.address().port}`, VOICE_SWEEP_MS: '200' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(20);
  }
  return false;
};
/** Someone connected to a LiveKit room with a token they hold (no webhook: room_presence knows nothing). */
const enter = (room, who) => {
  if (!voice.has(room)) voice.set(room, new Map());
  voice.get(room).set(who.user.id, { identity: who.user.id, name: who.user.name, attributes: {}, permission: { canSubscribe: true, canPublish: true, canPublishData: true } });
};
const peer = (room, who) => voice.get(room)?.get(who.user.id);
const callsOf = (method, from) => lkCalls.slice(from).filter((c) => c.method === method);

describe('Ses taraması (webhook gelmese de)', () => {
  test('LiveKit yavaş cevap verirken bir tarama bitmeden yenisi başlamaz', async () => {
    // A voice room whose server room isn't open (none of ours): every sweep ends it, and LiveKit takes a second.
    const zombie = `oda-${crypto.randomUUID()}`;
    voice.set(zombie, new Map());
    lkState.slowDelete = zombie;
    lkState.maxInFlight = 0;
    const from = lkCalls.length;
    // Every 200 ms a sweep is due.
    await sleep(2600);
    voice.delete(zombie);
    assert.ok(await until(() => lkState.inFlight === 0));
    lkState.slowDelete = null;
    assert.ok(callsOf('DeleteRoom', from).length >= 2, 'taramalar sürer');
    assert.equal(lkState.maxInFlight, 1, `aynı anda tek tarama: ${lkState.maxInFlight}`);
  });

  test('hesap yasağı: her taramada oda başına bir liste; çıkarma yalnız kişinin olduğu odada, listelenemeyen odada eskisi gibi', async () => {
    const owners = [];
    const names = [];
    for (let i = 0; i < 4; i++) {
      const o = await signUp(`Oda Sahibi ${i}`);
      const id = (await ok(call('POST', '/api/rooms', { title: `Tarama ${rnd(2)}` }, o.session), 'oda')).room.id;
      owners.push(o);
      names.push(`oda-${id}`);
      enter(names[i], o);
    }
    const admin = await h.account('Platform Yöneticisi', 'admin');
    const banned = [];
    for (let i = 0; i < 3; i++) {
      const b = await signUp(`Yasaklı ${i}`);
      await ok(
        call('POST', '/api/admin/sanctions', { user: b.user.id, type: 'account_ban', minutes: 1440, reason: 'harassment', description: 'Kurallara aykırı davranış', evidence: [{ kind: 'note', content: 'Test kanıtı' }] }, admin.session),
        'hesap yasağı',
      );
      banned.push(b);
    }
    // LiveKit can't list the fourth room right now.
    lkState.failList.add(names[3]);
    const from = lkCalls.length;
    // Back with tokens they still hold: two in rooms LiveKit lists, one in the one it can't.
    enter(names[1], banned[0]);
    enter(names[2], banned[1]);
    enter(names[3], banned[2]);
    assert.ok(await until(() => !peer(names[1], banned[0]) && !peer(names[2], banned[1]) && !peer(names[3], banned[2])), 'tutulan anahtarla dönen yasaklılar yine çıkarılır');
    // A few more sweeps with nobody banned in a listed room.
    const sweeps = callsOf('ListRooms', from).length;
    assert.ok(await until(() => callsOf('ListRooms', from).length >= sweeps + 3));
    await sleep(300);

    const removals = (room) => callsOf('RemoveParticipant', from).filter((c) => c.body.room === room).map((c) => c.body.identity);
    assert.deepEqual(removals(names[0]), [], 'yasaklının olmadığı odaya çıkarma gitmez');
    assert.deepEqual(removals(names[1]), [banned[0].user.id], 'yalnız odadaki yasaklı, bir kez');
    assert.deepEqual(removals(names[2]), [banned[1].user.id]);
    // The room LiveKit didn't list: every recent ban, as before, each sweep.
    const blind = removals(names[3]);
    assert.ok(blind.length >= 3 && blind.every((id) => banned.some((b) => b.user.id === id)), 'listelenemeyen odada her yasaklıya çıkarma');
    assert.ok(owners.every((o, i) => peer(names[i], o)), 'oda sahipleri kalır');
    const listed = callsOf('ListParticipants', from);
    assert.ok(names.every((n) => listed.some((c) => c.body.room === n)), 'her açık oda listelenir');
    lkState.failList.clear();
  });
});
