// Sanctions at their edges (sanctions.mjs): two staff deciding the same pending sanction at once, and a voice mute
// that runs out while the API restarts or while a refresh fails. A fake LiveKit records the permissions the API puts
// on connections and can refuse them for a while.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

// here: who is in which voice room ('room|identity'). Their rooms are the open ones (so the API's presence cleanup
// keeps their room_presence rows), and only they are found in them. failUpdates / failRooms: UpdateParticipant /
// ListRooms answer 503.
const lk = { calls: [], failUpdates: false, failRooms: false, here: new Set() };
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    const ok = !(method === 'UpdateParticipant' && lk.failUpdates) && !(method === 'ListRooms' && lk.failRooms);
    lk.calls.push({ method, body: b, ok });
    const answer = (status, json = {}) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
    if (method === 'ListRooms' && ok) return answer(200, { rooms: [...new Set([...lk.here].map((k) => k.split('|')[0]))].map((name) => ({ name, num_participants: 1 })) });
    if (method === 'GetParticipant') return lk.here.has(`${b.room}|${b.identity}`) ? answer(200, { identity: b.identity }) : answer(404);
    answer(ok ? 200 : 503);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => server.close(r)));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${server.address().port}`, SANCTION_SWEEP_MS: '200' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
// Generous: a passing wait ends as soon as it sees what it waits for.
const until = async (fn, ms = 15_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Onay bekleyen yaptırıma aynı anda iki karar', () => {
  /** A moderator's account ban without evidence: it waits for an Operasyon yöneticisi or a Süper yönetici. */
  const pendingBan = async (name) => {
    const mod = await h.account(`${name} Moderatörü`, 'moderator');
    const target = await signUp(name);
    const [s] = (await ok(call('POST', '/api/admin/sanctions', { user: target.user.id, type: 'account_ban', minutes: 1440, reason: 'harassment', description: 'Tekrarlayan hakaret' }, mod.session), 'öneri')).sanctions;
    assert.equal(s.status, 'pending');
    return { id: s.id, target };
  };
  /**
   * Sends both decisions while the test holds the sanction's row: each reads it pending, both reach their write and
   * wait there; then the row is let go and the two writes run one after the other, as when two staff press at once.
   */
  const together = async (id, decisions) => {
    const c = await h.sql.connect();
    let sent = [];
    let reached = false;
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM user_sanctions WHERE id = $1 FOR NO KEY UPDATE', [id]);
      sent = decisions.map(([who, approve, note]) => call('POST', '/api/admin/sanctions/approve', { id, approve, note }, who.session));
      // From another connection: inside the holding transaction pg_stat_activity stays as it first read it.
      const waiting = () =>
        h.sql.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE 'UPDATE user_sanctions SET status%'");
      reached = await until(async () => (await waiting()).rows[0].n === decisions.length);
    } finally {
      // The row goes free whatever happened, or the decisions would wait for it for good.
      await c.query('ROLLBACK');
      c.release();
    }
    const answers = await Promise.all(sent);
    assert.ok(reached, `iki karar da yazmaya geldi: ${JSON.stringify(answers)}`);
    return answers;
  };
  const decisionsOf = async (id) => (await h.sql.query("SELECT action FROM sanction_audit_logs WHERE sanction_id = $1 AND action IN ('approve', 'reject') ORDER BY id", [id])).rows.map((r) => r.action);

  test('biri onaylar, öbürü reddeder: yalnız ilk karar geçer; ikincisi 409 alır, kayıt ve etki tek', async () => {
    const [a, b] = [await h.account('Süper Bir', 'admin'), await h.account('Süper İki', 'admin')];
    const { id, target } = await pendingBan('Yasak Bekleyen');
    const answers = await together(id, [
      [a, true, 'Kanıtlar yeterli'],
      [b, false, 'Yeterli kanıt yok'],
    ]);
    assert.deepEqual(answers.map(([st]) => st).sort(), [200, 409], JSON.stringify(answers));
    const [, lost] = answers.find(([st]) => st === 409);
    assert.match(lost.error, /başka bir yetkili/);
    const won = answers.findIndex(([st]) => st === 200) === 0 ? 'approve' : 'reject';
    const row = (await h.sql.query('SELECT status FROM user_sanctions WHERE id = $1', [id])).rows[0];
    assert.equal(row.status, won === 'approve' ? 'active' : 'rejected', 'son durum geçen karardır');
    assert.deepEqual(await decisionsOf(id), [won], 'kayıtta tek karar');
    // The ban takes effect only when the approval is the decision that went through.
    assert.equal((await call('GET', '/api/me', null, target.session))[0], won === 'approve' ? 401 : 200);
  });

  test('aynı yetkili iki kez onaylar: bir kez onaylanır, süresi yeniden başlamaz', async () => {
    const a = await h.account('Süper Üç', 'admin');
    const { id } = await pendingBan('Çift Onay');
    const answers = await together(id, [
      [a, true, 'Onaylıyorum'],
      [a, true, 'Onaylıyorum'],
    ]);
    assert.deepEqual(answers.map(([st]) => st).sort(), [200, 409], JSON.stringify(answers));
    const ok200 = answers.find(([st]) => st === 200)[1].sanction;
    const row = (await h.sql.query('SELECT status, start_at FROM user_sanctions WHERE id = $1', [id])).rows[0];
    assert.equal(row.status, 'active');
    assert.equal(new Date(row.start_at).getTime(), new Date(ok200.startAt).getTime(), 'süre onaylandığı andan sayılır, ikinci basış değiştirmez');
    assert.deepEqual(await decisionsOf(id), ['approve']);
  });

  test('karara bağlanmış yaptırım yeniden onaylanamaz', async () => {
    const a = await h.account('Süper Dört', 'admin');
    const { id, target } = await pendingBan('Reddedilen');
    await ok(call('POST', '/api/admin/sanctions/approve', { id, approve: false, note: 'Yeterli kanıt yok' }, a.session), 'ret');
    const [st] = await call('POST', '/api/admin/sanctions/approve', { id, approve: true, note: 'Kanıtlar yeterli' }, a.session);
    assert.equal(st, 404);
    assert.equal((await h.sql.query('SELECT status FROM user_sanctions WHERE id = $1', [id])).rows[0].status, 'rejected');
    assert.equal((await call('GET', '/api/me', null, target.session))[0], 200);
  });
});

describe('Susturmanın bitişi', () => {
  /** Someone in a voice room (room_presence and LiveKit) whose mic the room's owner muted for 15 minutes. */
  const voiceMuted = async (name) => {
    const owner = await signUp(`${name} Sahibi`);
    const member = await signUp(name);
    const room = `oda-${(await ok(call('POST', '/api/rooms', { title: `${name} Odası` }, owner.session), 'oda')).room.id}`;
    lk.here.add(`${room}|${member.user.id}`);
    await h.sql.query('INSERT INTO room_presence (room, identity, sid) VALUES ($1, $2, $3)', [room, member.user.id, `PA_${rnd(4)}`]);
    const body = { room: room.slice(4), user: member.user.id, kind: 'voice', minutes: 15, reason: 'disruption' };
    const mute = (await ok(call('POST', '/api/rooms/mute', body, owner.session), 'susturma')).sanction;
    return { uid: member.user.id, room, mute };
  };
  /** Moves the mute's end to `when` (an SQL interval from now), its start two hours back. */
  const endAt = (id, when) => h.sql.query("UPDATE user_sanctions SET start_at = now() - interval '2 hours', expires_at = now() + $2::interval WHERE id = $1", [id, when]);
  /** LiveKit's permission updates for `uid` in `room` that turn the mic back on, since call number `from`. */
  const micOn = (uid, room, from) =>
    lk.calls.slice(from).filter((c) => c.method === 'UpdateParticipant' && c.body.room === room && c.body.identity === uid && c.body.permission?.canPublish === true);
  const micBack = (uid, room, from) => micOn(uid, room, from).some((c) => c.ok);

  test('API yeniden başlarken biten susturma: yeni süreç mikrofonu geri verir', async () => {
    const { uid, room, mute } = await voiceMuted('Yeniden Başlatma');
    // It ran out half a minute ago, while the API went down for a deploy: no sweep of the old process saw it.
    await endAt(mute.id, '-30 seconds');
    const from = lk.calls.length;
    await h.restart();
    assert.ok(await until(() => micBack(uid, room, from)), 'yeni sürecin ilk taraması mikrofonu açar');
  });

  test('veritabanı hatasıyla yarım kalan tarama sonra yeniden dener', async () => {
    const { uid, room, mute } = await voiceMuted('Veritabanı Hatası');
    const from = lk.calls.length;
    // refreshVoice's first read (room_presence) fails while the mute runs out and for a few sweeps after.
    await h.sql.query('ALTER TABLE room_presence RENAME TO room_presence_off');
    try {
      await endAt(mute.id, '300 milliseconds');
      await sleep(1500);
    } finally {
      await h.sql.query('ALTER TABLE room_presence_off RENAME TO room_presence');
    }
    assert.equal(micBack(uid, room, from), false);
    assert.ok(await until(() => micBack(uid, room, from)), 'okuma düzelince mikrofon açılır');
  });

  test('LiveKit bir süre cevap vermezse mikrofon sonra yine açılır', async () => {
    const { uid, room, mute } = await voiceMuted('LiveKit Hatası');
    lk.failUpdates = true;
    try {
      const tried = lk.calls.length;
      await endAt(mute.id, '300 milliseconds');
      assert.ok(await until(() => micOn(uid, room, tried).some((c) => !c.ok)), 'tarama denedi, LiveKit reddetti');
    } finally {
      lk.failUpdates = false;
    }
    const from = lk.calls.length;
    assert.ok(await until(() => micBack(uid, room, from)), 'bir sonraki taramada mikrofon açılır');
  });

  test('LiveKit oda listesini veremezken biten susturma: webhook kaçırılmış kişinin mikrofonu sonra açılır', async () => {
    const { uid, room, mute } = await voiceMuted('Oda Listesi Hatası');
    // A missed webhook (they joined while the API restarted): LiveKit has them in the room, room_presence doesn't, so
    // only LiveKit's room list leads the sweep to them.
    await h.sql.query('DELETE FROM room_presence WHERE identity = $1', [uid]);
    const from = lk.calls.length;
    lk.failRooms = true;
    try {
      await endAt(mute.id, '300 milliseconds');
      // Several sweeps run into the outage after the mute ran out.
      await sleep(1500);
      assert.ok(lk.calls.slice(from).some((c) => c.method === 'ListRooms' && !c.ok), 'tarama oda listesini istedi, LiveKit reddetti');
    } finally {
      lk.failRooms = false;
    }
    assert.equal(micBack(uid, room, from), false);
    assert.ok(await until(() => micBack(uid, room, from)), 'oda listesi gelince mikrofon açılır');
  });
});
