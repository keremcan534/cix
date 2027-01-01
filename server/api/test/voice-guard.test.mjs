// Who may speak, write and stay in a voice room, against a fake LiveKit that keeps its rooms and people (live.mjs,
// rooms.mjs, sanctions.mjs): seat-bound tokens (GET /token?seats=1) speak only on a mic the server gave; a held token
// can't undo a mute, a private room's membership or a family room's gate; bans and closed rooms reach LiveKit without
// webhooks; a room's mic rule reaches only that room's people; room staff lift only what they could have given; and
// many accounts can't share out the guessing of a room password.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi, tokenOf } from './harness.mjs';

const lkCalls = [];
// LiveKit's rooms: name → Map(identity → { identity, attributes, permission }).
const voice = new Map();
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    lkCalls.push({ method, body: b });
    const send = (status, j) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(j));
    const people = voice.get(b.room);
    const p = people?.get(b.identity);
    switch (method) {
      case 'ListRooms':
        return send(200, { rooms: [...voice].map(([name, x]) => ({ name, num_participants: x.size })) });
      case 'ListParticipants':
        return send(200, { participants: [...(people?.values() ?? [])] });
      case 'GetParticipant':
        return p ? send(200, p) : send(404, { code: 'not_found' });
      case 'UpdateParticipant':
        if (!p) return send(404, { code: 'not_found' });
        // LiveKit merges attributes; an empty value deletes one. A permission replaces the whole permission.
        for (const [k, v] of Object.entries(b.attributes ?? {})) if (v === '') delete p.attributes[k];
        else p.attributes[k] = v;
        if (b.permission) p.permission = b.permission;
        return send(200, p);
      case 'RemoveParticipant':
        return people?.delete(b.identity) ? send(200, {}) : send(404, { code: 'not_found' });
      case 'DeleteRoom':
        voice.delete(b.room);
        return send(200, {});
      default:
        return send(200, {});
    }
  });
});
// A port the system gives: a fixed one above 32768 may be an outgoing connection's on Linux.
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
const LK_PORT = lk.address().port;
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}`, VOICE_SWEEP_MS: '200', SEAT_SETTLE_MS: '200', MIC_GUEST_OFF_MS: '300' });
const { call, signUp } = h;

const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, re) => {
  const [st, j] = await p;
  assert.equal(st, status, JSON.stringify(j));
  if (re) assert.match(j.error, re);
  return j;
};
const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
};
const openRoom = async (owner, extra = {}) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}`, ...extra }, owner.session), 'oda')).room.id;
/** Someone connected to a LiveKit room with what their token gave them (no webhook: room_presence knows nothing). */
const enter = (room, who, attributes = {}, permission = { canSubscribe: true, canPublish: true, canPublishData: true, canUpdateMetadata: true }) => {
  if (!voice.has(room)) voice.set(room, new Map());
  voice.get(room).set(who.user.id, { identity: who.user.id, name: who.user.name, attributes: { ...attributes }, permission });
};
const peer = (room, who) => voice.get(room)?.get(who.user.id);
const updatesOf = (from, who) => lkCalls.slice(from).filter((c) => c.method === 'UpdateParticipant' && c.body.identity === who.user.id);

// LiveKit's signed webhook (as room-autoclose.test.mjs).
const sign = (body) => {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const hp = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'testkey', nbf: now - 5, exp: now + 300, sha256: crypto.createHash('sha256').update(body).digest('base64') })}`;
  return `${hp}.${crypto.createHmac('sha256', 'testsecret').update(hp).digest('base64url')}`;
};
/** LiveKit's participant_joined; `info`: what else it says of them (their permission, attributes). */
const joined = (room, who, info = {}) => {
  const body = JSON.stringify({ event: 'participant_joined', id: `EV_${rnd(4)}`, room: { name: room }, participant: { identity: who.user.id, sid: `PA_${rnd(4)}`, ...info } });
  return ok(call('POST', '/api/livekit/webhook', body, null, { authorization: sign(body), 'content-type': 'application/webhook+json' }), 'webhook');
};

describe('Ses hakları', () => {
  test('oda yetkilisi yalnız kendi verebileceğini kaldırır: kendi yasağını ve susturmasını, üstünün verdiğini kaldıramaz', async () => {
    const owner = await signUp('Sahip');
    const admin = await signUp('Yönetici');
    const harasser = await signUp('Rahatsız Eden');
    const member = await signUp('Dinleyici');
    const room = await openRoom(owner);
    await ok(call('POST', '/api/rooms/admin', { room, user: admin.user.id }, owner.session), 'yönetici');

    // The owner's blacklist stays whatever a Yönetici does.
    await ok(call('POST', '/api/rooms/ban', { room, user: harasser.user.id, minutes: null }, owner.session), 'kara liste');
    await refused(call('POST', '/api/rooms/unban', { room, user: harasser.user.id }, admin.session), 403, /senden yetkili biri/);
    await refused(call('GET', `/token?room=oda-${room}`, null, harasser.session), 403);
    // A Yönetici's own kick: they lift it.
    await ok(call('POST', '/api/rooms/ban', { room, user: member.user.id, minutes: 10 }, admin.session), 'yönetici çıkarır');
    await ok(call('POST', '/api/rooms/unban', { room, user: member.user.id }, admin.session), 'kendi çıkarmasını kaldırır');

    // The owner kicks the Yönetici (still a Yönetici): no unban on themself.
    await ok(call('POST', '/api/rooms/ban', { room, user: admin.user.id, minutes: 30 }, owner.session), 'sahip yöneticiyi çıkarır');
    await refused(call('POST', '/api/rooms/unban', { room, user: admin.user.id }, admin.session), 403, /Kendi çıkarılmanı/);
    await refused(call('GET', `/token?room=oda-${room}`, null, admin.session), 403, /geçici olarak çıkarıldın/);
    await ok(call('POST', '/api/rooms/unban', { room, user: admin.user.id }, owner.session), 'sahip kaldırır');

    // The owner mutes the Yönetici: no unmute on themself (the id is in GET /api/rooms/mutes).
    const m = await ok(call('POST', '/api/rooms/mute', { room, user: admin.user.id, kind: 'voice', minutes: 30, reason: 'disruption' }, owner.session), 'sustur');
    assert.ok((await ok(call('GET', `/api/rooms/mutes?room=${room}`, null, admin.session), 'liste')).mutes.some((x) => x.id === m.sanction.id));
    await refused(call('POST', '/api/rooms/unmute', { sanction: m.sanction.id }, admin.session), 403, /Kendi susturmanı/);
    // Nor the owner's mute on a member; their own one they lift.
    const m2 = await ok(call('POST', '/api/rooms/mute', { room, user: member.user.id, kind: 'text', minutes: 30, reason: 'spam' }, owner.session), 'sahip üyeyi susturur');
    await refused(call('POST', '/api/rooms/unmute', { sanction: m2.sanction.id }, admin.session), 403, /senden yetkili biri/);
    await ok(call('POST', '/api/rooms/unmute', { sanction: m2.sanction.id }, owner.session), 'sahip kaldırır');
    const m3 = await ok(call('POST', '/api/rooms/mute', { room, user: member.user.id, kind: 'text', minutes: 30, reason: 'spam' }, admin.session), 'yönetici susturur');
    await ok(call('POST', '/api/rooms/unmute', { sanction: m3.sanction.id }, admin.session), 'kendi verdiğini kaldırır');
    await ok(call('POST', '/api/rooms/unmute', { sanction: m.sanction.id }, owner.session), 'sahip her şeyi kaldırır');
  });

  test('oda şifresi: çok hesaptan toplu yanlış deneme odanın şifre girişini kapatır, sahibi girer', async () => {
    const owner = await signUp('Kilitli Oda Sahibi');
    await h.sql.query('UPDATE users SET room_xp = 62500 WHERE id = $1', [owner.user.id]);
    const room = await openRoom(owner, { password: '4826' });
    const name = `oda-${room}`;
    const guessers = [];
    for (let i = 0; i < 4; i++) guessers.push(await signUp(`Tahminci ${i}`));
    // 8 each: under the per-person limit (10 a minute), 32 for the room.
    const answers = [];
    for (const [i, g] of guessers.entries()) for (let j = 0; j < 8; j++) {
      const [st, res] = await call('GET', `/token?room=${name}&password=${i}${j}00`, null, g.session);
      answers.push(`${st} ${res.error}`);
    }
    assert.deepEqual(answers.slice(0, 30), Array(30).fill('403 Oda şifresi yanlış'), 'ilk 30 yanlış şifre');
    assert.deepEqual(answers.slice(30), Array(2).fill('403 Bu odaya çok fazla yanlış şifre denendi; 15 dakika sonra tekrar dene'), 'sonra şifre girişi kapanır');
    // Even the right password waits now, for anyone but the room's staff (a 403 with these words: no app retries it).
    const late = await signUp('Şifreyi Bilen');
    await refused(call('GET', `/token?room=${name}&password=4826`, null, late.session), 403, /çok fazla yanlış şifre denendi; \d+ dakika sonra/);
    await ok(call('GET', `/token?room=${name}`, null, owner.session), 'sahip girer');
    assert.ok(await h.waitLog(/room password entry closed/), 'sahibine haber gider');
  });

  test('tutulan anahtarla yeniden bağlanan: susturma, özel oda üyeliği ve aile odası kapısı yeniden uygulanır', async () => {
    const owner = await signUp('Sahip');
    const talker = await signUp('Susturulan');
    const listener = await signUp('Dinleyen');
    const room = await openRoom(owner);
    const name = `oda-${room}`;
    // Muted while away: nothing to update then.
    await ok(call('POST', '/api/rooms/mute', { room, user: talker.user.id, kind: 'voice', minutes: 30, reason: 'disruption' }, owner.session), 'sustur');
    // Back with a token from before the mute: LiveKit gave them the mic from it.
    enter(name, talker);
    enter(name, listener, {}, { canSubscribe: true, canPublish: true, canPublishData: true, canUpdateMetadata: true, canPublishSources: ['MICROPHONE'] });
    const from = lkCalls.length;
    // The talker's webhook says how they are connected (LiveKit isn't asked); the listener's doesn't.
    await joined(name, talker, { permission: peer(name, talker).permission, attributes: {} });
    await joined(name, listener);
    assert.equal(peer(name, talker).permission.canPublish, false, 'mikrofon izni bağlantıda kalkar');
    assert.equal(lkCalls.slice(from).filter((x) => x.method === 'GetParticipant' && x.body.identity === talker.user.id).length, 0);
    assert.equal(peer(name, talker).permission.canPublishData, true);
    assert.equal(updatesOf(from, listener).length, 0, 'fazlası olmayan bağlantıya dokunulmaz');

    // A private room without a password: a stranger's token doesn't keep them in; a removed member goes at once.
    const priv = await openRoom(listener, { roomType: 'private' });
    const pname = `oda-${priv}`;
    const member = await signUp('Oda Üyesi');
    const stranger = await signUp('Yabancı');
    // An Özel oda takes members by application: the owner lets them in (rooms.mjs joinModeOf).
    assert.deepEqual(await ok(call('POST', '/api/rooms/members/join', { room: priv }, member.session), 'başvurur'), { status: 'pending' });
    await ok(call('POST', '/api/rooms/members/answer', { room: priv, user: member.user.id, accept: true }, listener.session), 'üye olur');
    enter(pname, member);
    enter(pname, stranger);
    await joined(pname, member);
    await joined(pname, stranger);
    assert.ok(peer(pname, member), 'üye kalır');
    assert.equal(peer(pname, stranger), undefined, 'üye olmayan çıkarılır');
    await ok(call('POST', '/api/rooms/members/remove', { room: priv, user: member.user.id }, listener.session), 'üyelikten çıkar');
    assert.equal(peer(pname, member), undefined, 'üyelikten çıkan sesten de çıkar');

    // A family's members-only room.
    await h.setLive({ family_found_min_level: 0, family_found_min_days: 0 });
    const lead = await signUp('Reis');
    await h.credit(lead.user.id, 10_000);
    await ok(call('POST', '/api/families', { name: `Aile ${rnd(3)}`, ref: rnd(6), price: 5000, access: 'open' }, lead.session), 'aile');
    const famRoom = await openRoom(lead);
    await ok(call('POST', '/api/family/rooms/link', { room: famRoom, kind: 'uyeler' }, lead.session), 'bağla');
    const fname = `oda-${famRoom}`;
    enter(fname, lead);
    enter(fname, stranger);
    await joined(fname, lead);
    await joined(fname, stranger);
    assert.ok(peer(fname, lead), 'aile üyesi kalır');
    assert.equal(peer(fname, stranger), undefined, 'aileden olmayan çıkarılır');
  });

  test('webhook gelmese de: hesap yasağı LiveKit’in açık odalarından çıkarır; kapanmış oda ve biten arama yeniden açılırsa kapanır', async () => {
    const owner = await signUp('Sahip');
    const bad = await signUp('Yasaklanacak');
    const room = await openRoom(owner);
    const name = `oda-${room}`;
    enter(name, owner);
    enter(name, bad);
    const admin = await h.account('Platform Yöneticisi', 'admin');
    await ok(
      call('POST', '/api/admin/sanctions', { user: bad.user.id, type: 'account_ban', minutes: 1440, reason: 'harassment', description: 'Kurallara aykırı davranış', evidence: [{ kind: 'note', content: 'Test kanıtı' }] }, admin.session),
      'hesap yasağı',
    );
    assert.equal(peer(name, bad), undefined, 'yasaklı kişi odadan çıkarılır');
    assert.ok(peer(name, owner), 'başkası kalır');
    // Back with the token they still hold: taken out again.
    enter(name, bad);
    assert.ok(await until(() => !peer(name, bad)), 'tutulan anahtarla dönen yasaklı yine çıkarılır');
    // The same for someone kicked from the room.
    const kicked = await signUp('Çıkarılan');
    enter(name, kicked);
    await ok(call('POST', '/api/rooms/ban', { room, user: kicked.user.id, minutes: 30 }, owner.session), 'çıkar');
    assert.equal(peer(name, kicked), undefined);
    enter(name, kicked);
    assert.ok(await until(() => !peer(name, kicked)), 'tutulan anahtarla dönen çıkarılmış yine çıkarılır');
    assert.ok(peer(name, owner), 'sahip kalır');

    await ok(call('POST', '/api/rooms/close', { id: room }, owner.session), 'kapat');
    assert.equal(voice.has(name), false);
    // Someone with a token from before starts it again: the sweep ends it.
    enter(name, owner);
    assert.ok(await until(() => !voice.has(name)), 'kapanmış oda yeniden açılınca kapanır');
    enter('call-424242', owner);
    assert.ok(await until(() => !voice.has('call-424242')), 'canlı olmayan aramanın odası kapanır');
    // The ban is old now (a token from before it has run out): the sweep stops listing every open room for it, so the
    // next tests' rooms see none of its calls.
    await h.sql.query("UPDATE user_sanctions SET start_at = now() - interval '1 day' WHERE user_id = $1", [bad.user.id]);
  });

  test('mikrofon izni değişince yalnız o odadakiler, LiveKit’in listesinden', async () => {
    const owner = await signUp('Sahip');
    await h.sql.query('UPDATE users SET room_xp = 62500 WHERE id = $1', [owner.user.id]);
    const member = await signUp('Üye');
    const guest = await signUp('Misafir');
    const other = await signUp('Başka Oda');
    const room = await openRoom(owner);
    const name = `oda-${room}`;
    await ok(call('POST', '/api/rooms/members/join', { room }, member.session), 'üye');
    const elsewhere = `oda-${await openRoom(other)}`;
    enter(name, owner);
    enter(name, member);
    enter(name, guest);
    enter(elsewhere, other);
    const from = lkCalls.length;
    await ok(call('POST', '/api/rooms/update', { id: room, rules: { micPermission: 'members' } }, owner.session), 'yalnız üyeler');
    assert.ok(await until(() => peer(name, guest).permission.canPublish === false), 'üye olmayanın mikrofonu kapanır');
    assert.ok(await until(() => updatesOf(from, member).length === 1));
    assert.equal(peer(name, member).permission.canPublish, true, 'üye konuşur');
    assert.equal(peer(name, owner).permission.canPublish, true, 'sahip konuşur');
    assert.deepEqual(
      lkCalls.slice(from).filter((c) => c.body.room === elsewhere),
      [],
      'başka odaya sorulmaz',
    );
  });

  test('mikrofon yalnız üyelere açıkken: yetkilinin mikrofona aldığı (davet, taşıma, sıra) üye olmadan konuşur; inince, susturulunca konuşamaz', async () => {
    const owner = await signUp('Sahip');
    await h.sql.query('UPDATE users SET room_xp = 62500 WHERE id = $1', [owner.user.id]);
    const [davetli, tasinan, sirada, susturulan, davetsiz] = [await signUp('Davetli'), await signUp('Taşınan'), await signUp('Sırada'), await signUp('Susturulan'), await signUp('Davetsiz')];
    const guests = [davetli, tasinan, sirada, susturulan, davetsiz];
    const room = await openRoom(owner);
    const name = `oda-${room}`;
    await ok(call('POST', '/api/rooms/update', { id: room, rules: { micPermission: 'members' } }, owner.session), 'yalnız üyeler');
    enter(name, owner);
    // Everyone else comes in with what the token gives them: no right to speak.
    const token = async (who, seats = '') => tokenOf((await ok(call('GET', `/token?room=${name}${seats}`, null, who.session), 'anahtar')).token).video.canPublish;
    for (const g of guests) {
      assert.equal(await token(g), false, 'üye olmayan konuşma izni almadan girer');
      enter(name, g, {}, { canSubscribe: true, canPublish: false, canPublishData: true, canUpdateMetadata: true });
    }
    const speaks = (who) => peer(name, who).permission.canPublish;
    const invited = async (who, seat) => {
      const { invite } = await ok(call('POST', '/api/rooms/invite', { room, user: who.user.id, seat }, owner.session), 'davet');
      await ok(call('POST', '/api/rooms/invite/answer', { id: invite.id, accept: true }, who.session), 'kabul');
    };

    // An invite, a move by staff and the mic queue: on the mic and speaking, in one write.
    const from = lkCalls.length;
    await invited(davetli, 2);
    assert.deepEqual([peer(name, davetli).attributes.seat, speaks(davetli)], ['2', true], 'davetli konuşur');
    assert.equal(updatesOf(from, davetli).length, 1, 'koltuk ve izin tek yazıda');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'move', user: tasinan.user.id, seat: 3 }, owner.session), 'taşı');
    assert.equal(speaks(tasinan), true, 'taşınan konuşur');
    await ok(call('POST', '/api/rooms/update', { id: room, micQueue: true }, owner.session), 'sıra açık');
    await ok(call('POST', '/api/rooms/queue', { room, action: 'join' }, sirada.session), 'el kaldır');
    await ok(call('POST', '/api/rooms/queue', { room, action: 'approve', user: sirada.user.id, seat: 4 }, owner.session), 'sıradan al');
    assert.equal(speaks(sirada), true, 'sıradan alınan konuşur');
    await ok(call('POST', '/api/rooms/update', { id: room, micQueue: false }, owner.session), 'sıra kapalı');

    // Nobody took this one up: still refused, still silent.
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 6 }, davetsiz.session), 403, /oda üyelerine/);
    assert.equal(speaks(davetsiz), false, 'davetsiz konuşamaz');

    // A connection that drops and comes back while they are on the mic keeps the right.
    assert.equal(await token(davetli), true, 'kopup gelen davetli konuşur');
    await joined(name, davetli, { attributes: { seat: '2' }, permission: { canSubscribe: true, canPublish: true, canPublishData: true, canUpdateMetadata: true } });
    assert.equal(speaks(davetli), true);

    // A mute counts for them as for anyone; when it ends they speak again.
    const mute = await ok(call('POST', '/api/rooms/mute', { room, user: tasinan.user.id, kind: 'voice', minutes: 10, reason: 'other' }, owner.session), 'sustur');
    assert.ok(await until(() => speaks(tasinan) === false), 'susturulan davetli konuşamaz');
    assert.ok(mute);

    // A muted person taken up sits, silent.
    await ok(call('POST', '/api/rooms/mute', { room, user: susturulan.user.id, kind: 'voice', minutes: 10, reason: 'other' }, owner.session), 'sustur');
    await invited(susturulan, 5);
    assert.deepEqual([peer(name, susturulan).attributes.seat, speaks(susturulan)], ['5', false], 'susturulmuş kişi davetle de konuşamaz');

    // Taken off by staff: the right goes with the mic.
    await ok(call('POST', '/api/rooms/seat', { room, action: 'remove', user: sirada.user.id }, owner.session), 'indir');
    assert.equal(speaks(sirada), false, 'indirilen konuşamaz');
    assert.equal(await token(sirada), false);
    // Off by themself (their phone clears its own seat, the server isn't asked): the sweep takes it back.
    delete peer(name, davetli).attributes.seat;
    assert.ok(await until(() => speaks(davetli) === false, 6000), 'kendi inen konuşamaz');
    assert.equal(await token(davetli), false);
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 2 }, davetli.session), 403, /oda üyelerine/);
  });

  test('mikrofon izni sonradan üyelere çevrilince: kendi oturan susar, yetkilinin aldığı konuşmayı sürdürür', async () => {
    const owner = await signUp('Sahip');
    await h.sql.query('UPDATE users SET room_xp = 62500 WHERE id = $1', [owner.user.id]);
    const [kendi, davetli] = [await signUp('Kendi Oturan'), await signUp('Alınan')];
    const room = await openRoom(owner);
    const name = `oda-${room}`;
    enter(name, owner);
    enter(name, kendi);
    enter(name, davetli);
    await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 2 }, kendi.session), 'otur');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'move', user: davetli.user.id, seat: 3 }, owner.session), 'al');
    await ok(call('POST', '/api/rooms/update', { id: room, rules: { micPermission: 'members' } }, owner.session), 'yalnız üyeler');
    assert.ok(await until(() => peer(name, kendi).permission.canPublish === false), 'kendi oturan susar');
    assert.equal(peer(name, davetli).permission.canPublish, true, 'alınan konuşur');
  });

  test('koltuğa bağlı anahtar (seats=1): konuşma hakkı sunucunun verdiği mikrofonla gelir ve gider; eski uygulama eskisi gibi', async () => {
    const owner = await signUp('Sahip');
    const a = await signUp('Yeni Uygulama A');
    const b = await signUp('Yeni Uygulama B');
    const c = await signUp('Eski Uygulama');
    const room = await openRoom(owner);
    const name = `oda-${room}`;

    // An older app's token: as before (mic, its own attributes), but no camera outside a Video layout.
    const old = tokenOf((await ok(call('GET', `/token?room=${name}`, null, c.session), 'eski')).token);
    assert.deepEqual([old.video.canPublish, old.video.canUpdateOwnMetadata, old.video.canPublishSources, old.attributes], [true, true, ['microphone'], undefined]);
    // A seat-bound one: no mic and no attributes of its own until the server seats it.
    const t = await ok(call('GET', `/token?room=${name}&seats=1`, null, a.session), 'yeni');
    const st = tokenOf(t.token);
    assert.deepEqual([st.video.canPublish, st.video.canUpdateOwnMetadata, st.attributes, t.seats, t.canPublish], [false, false, { seats: '1' }, true, true]);
    const bound = { canSubscribe: true, canPublish: false, canPublishData: true, canPublishSources: ['MICROPHONE'], canUpdateMetadata: false };
    enter(name, a, { seats: '1' }, bound);
    enter(name, b, { seats: '1' }, bound);
    enter(name, c);

    const from = lkCalls.length;
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 3 }, a.session), 'otur')).seat, 3);
    assert.deepEqual([peer(name, a).attributes.seat, peer(name, a).permission.canPublish, peer(name, a).permission.canUpdateMetadata, peer(name, a).permission.canPublishSources], ['3', true, false, ['MICROPHONE']]);
    // Someone else's mic, a locked one, the owner's, or without a voice connection: refused, nothing written.
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 3 }, b.session), 409, /dolu/);
    await ok(call('POST', '/api/rooms/seat', { room, action: 'lock', seat: 5 }, owner.session), 'kilitle');
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 5 }, b.session), 409, /kilitli/);
    await ok(call('POST', '/api/rooms/update', { id: room, rules: { ownerSeatOnly: true } }, owner.session), '1. koltuk yalnız bana');
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 0 }, b.session), 400, /oda sahibine/);
    await ok(call('POST', '/api/rooms/update', { id: room, rules: { ownerSeatOnly: false } }, owner.session), 'herkese açık');
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 2 }, owner.session), 409, /bağlan/);
    assert.equal(updatesOf(from, b).length, 0);

    // Leaving and being taken off take the right to speak with the mic.
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room, action: 'leave' }, a.session), 'in')).seat, null);
    assert.deepEqual([peer(name, a).attributes.seat, peer(name, a).permission.canPublish], [undefined, false]);
    await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 3 }, a.session), 'yine otur');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'remove', user: a.user.id }, owner.session), 'indir');
    assert.deepEqual([peer(name, a).attributes.seat, peer(name, a).permission.canPublish], [undefined, false]);
    // An older app's connection keeps its permission when taken off (it seats itself again by its attribute).
    peer(name, c).attributes.seat = '4';
    const before = lkCalls.length;
    await ok(call('POST', '/api/rooms/seat', { room, action: 'remove', user: c.user.id }, owner.session), 'eskiyi indir');
    assert.deepEqual(updatesOf(before, c).map((x) => x.body), [{ room: name, identity: c.user.id, attributes: { seat: '' } }]);

    // A mute takes the mic from someone sitting; lifting it gives it back while they sit.
    await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 3 }, a.session), 'otur');
    const m = await ok(call('POST', '/api/rooms/mute', { room, user: a.user.id, kind: 'voice', minutes: 30, reason: 'disruption' }, owner.session), 'sustur');
    assert.deepEqual([peer(name, a).permission.canPublish, peer(name, a).permission.canUpdateMetadata], [false, false]);
    await ok(call('POST', '/api/rooms/unmute', { sanction: m.sanction.id }, owner.session), 'kaldır');
    assert.equal(peer(name, a).permission.canPublish, true);

    // The mic queue on: a member off the mics asks there; moving between mics needs no ask.
    await ok(call('POST', '/api/rooms/update', { id: room, micQueue: true }, owner.session), 'kuyruk');
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 6 }, b.session), 409, /sırayla/);
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 6 }, a.session), 'yer değiştir')).seat, 6);

    // Görüntülü mikrofonlar off (room_video_on 0, the default): no Video layout, no camera.
    await refused(call('POST', '/api/rooms/update', { id: room, layoutId: 'video-5' }, owner.session), 403, /yakında/);
    assert.equal((await ok(call('GET', '/api/config', null), 'config')).videoSeats, false);
    const admin = await h.account('Platform Yöneticisi', 'admin');
    const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
    await ok(call('POST', '/api/admin/live-settings', { changes: { room_video_on: 1 }, reason: 'Görüntülü mikrofon testi', baseV: view.v, confirm: true }, admin.session), 'aç');
    assert.equal((await ok(call('GET', '/api/config', null), 'config')).videoSeats, true);
    // Its level (Oda seviyeleri, Lv.4 by default) is the server's rule too, as the app's own list has it.
    await refused(call('POST', '/api/rooms/update', { id: room, layoutId: 'video-5' }, owner.session), 403, /Lv\.4 odada açılır/);
    await h.sql.query('UPDATE users SET room_xp = 25000 WHERE id = $1', [owner.user.id]);
    // On: a Video layout brings the camera, for everyone connected now and in new tokens.
    await ok(call('POST', '/api/rooms/update', { id: room, layoutId: 'video-5' }, owner.session), 'video düzeni');
    assert.ok(await until(() => peer(name, a).permission.canPublishSources.includes('CAMERA') && peer(name, c).permission?.canPublishSources?.includes('CAMERA')), 'kamera izni gelir');
    assert.deepEqual([peer(name, a).permission.canPublish, peer(name, b).permission.canPublish, peer(name, c).permission.canPublish], [true, false, true], 'koltuktaki konuşur, oturmayan yeni uygulama konuşmaz, eski uygulama eskisi gibi');
    assert.deepEqual(tokenOf((await ok(call('GET', `/token?room=${name}`, null, c.session), 'eski')).token).video.canPublishSources, ['microphone', 'camera']);
  });

  test('eski anahtarla da koltuk önce sunucudan alınır: başkasının oturduğu mikrofon reddedilir (12 Ara: konuşan görünmüyordu)', async () => {
    const owner = await signUp('Sahip');
    const sitting = await signUp('Oturan');
    const late = await signUp('Sonradan Gelen');
    const room = await openRoom(owner);
    const name = `oda-${room}`;
    // Both phones hold an older app's token: their own mic and attributes.
    enter(name, sitting, { seat: '11' });
    enter(name, late);

    const from = lkCalls.length;
    // The mic someone already sits on (their own attribute): refused, nothing written for the newcomer.
    await refused(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 11 }, late.session), 409, /dolu/);
    assert.equal(updatesOf(from, late).length, 0);
    // A free one: the server writes the seat; the connection's own permission stays as it was.
    assert.equal((await ok(call('POST', '/api/rooms/seat', { room, action: 'take', seat: 4 }, late.session), 'boş koltuk')).seat, 4);
    assert.deepEqual(
      updatesOf(from, late).map((x) => x.body),
      [{ room: name, identity: late.user.id, attributes: { seat: '4' } }],
    );
    assert.deepEqual([peer(name, late).attributes.seat, peer(name, late).permission.canPublish], ['4', true]);
  });
});
