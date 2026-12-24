// A closed agency's room opens for nobody (owners, 20 Dec 2026; agency-room-hold.mjs): its owner, its Yöneticiler (the
// button and, for older apps, coming in), platform staff, the panel, the sweep that opens a room its staff are in. The
// room rests with everything it has, and opens again once it is another agency's, its owner owns an open agency, or the
// centre takes it off the closed one. A suspended agency's room works as before.
import http from 'node:http';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

// LiveKit's API, as room-autoclose.test.mjs fakes it: `voice` is who is in which voice room.
const voice = new Map();
const lkCalls = [];
/** A room whose people the sweep is still waiting to hear: { room, asked, go }. */
let slow = null;
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', async () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    lkCalls.push({ method, body: b });
    const people = voice.get(b.room) ?? [];
    if (method === 'ListParticipants' && slow?.room === b.room) {
      slow.asked = true;
      await slow.go;
    }
    const send = (j) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(j));
    if (method === 'ListRooms') return send({ rooms: [...voice].map(([name, ids]) => ({ name, num_participants: ids.length })) });
    if (method === 'ListParticipants') return send({ participants: people.map((identity) => ({ identity, attributes: {} })) });
    if (method === 'DeleteRoom') voice.delete(b.room);
    send({});
  });
});
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

// SEAT_SETTLE_MS 0: that timer lists the voice rooms too, and `sweeps` counts those lists as the staff sweep's.
const h = startApi({ AGENCY_JOBS: '0', LIVEKIT_API_URL: `http://127.0.0.1:${lk.address().port}`, ROOM_STAFF_SWEEP_MS: '150', SEAT_SETTLE_MS: '0', ROOM_CLOSE_NOTICE_MS: '30' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, re) => {
  const [st, j] = await p;
  assert.equal(st, status, JSON.stringify(j));
  assert.match(j.error, re);
};
const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};
/** Waits for two whole sweeps after now. */
const sweeps = async () => {
  const count = () => lkCalls.filter((c) => c.method === 'ListRooms').length;
  const n = count();
  assert.ok(await until(() => count() >= n + 3), 'tarama dönmüyor');
};
const SHUT = /ajansı kapandı; oda açılamaz/;
const NO_NEW = /ajans kapandı; yeni oda açamazsın/;
const noOf = async (u) => (await q('SELECT public_no::text AS no FROM users WHERE id = $1', [u.user.id]))[0].no;
const token = (who, room) => call('GET', `/token?room=oda-${room}`, null, who.session);
const open = (who, room) => call('POST', '/api/rooms/open', { room }, who.session);
const pausedOf = async (room) => (await q('SELECT paused_at FROM rooms WHERE id = $1', [room]))[0].paused_at;
const opened = async (room) => (await q("SELECT count(*)::int AS n FROM sanction_audit_logs WHERE action = 'room_open' AND detail->>'room' = $1", [room]))[0].n;

let centre;
const asCentre = async (path, body) => {
  centre ??= await h.account('Merkez', 'admin');
  return call('POST', `/api/admin/agency/${path}`, body, centre.session);
};
const status = async (id, to) => ok(asCentre('status', { id, status: to, reason: 'deneme sebebi' }), to);
/** An agency with its room, owned by `owner` (who owns the agency too), and the room's Yönetici. */
async function setup(tag) {
  const owner = await signUp(`${tag} Sahip`);
  const adm = await signUp(`${tag} Yönetici`);
  const agency = (await ok(asCentre('create', { name: `${tag} ${rnd(4)}` }), 'ajans')).agency;
  await q('UPDATE agencies SET owner_id = $2 WHERE id = $1', [agency.id, owner.user.id]);
  const room = (await ok(asCentre('room/create', { agencyId: agency.id }), 'oda')).room.id;
  await ok(call('POST', '/api/rooms/admin', { room, user: adm.user.id }, owner.session), 'yönetici');
  return { owner, adm, agency, room };
}

describe('Kapanan ajansın odası', () => {
  test('ajans kapanınca açık oda hemen kapanır, içeridekiler çıkar ve nedenini okur', async () => {
    const { owner, adm, agency, room } = await setup('Canlı');
    voice.set(`oda-${room}`, [owner.user.id, adm.user.id]);
    await status(agency.id, 'closed');
    assert.ok(await pausedOf(room), 'oda kapandı');
    assert.ok(await until(() => !voice.has(`oda-${room}`)), 'ses odası bitti');
    const said = lkCalls.filter((c) => c.method === 'SendData' && c.body.room === `oda-${room}`).map((c) => JSON.parse(Buffer.from(c.body.data, 'base64').toString()));
    assert.ok(said.some((p) => p.type === 'closed' && p.reason === 'agency_closed'), JSON.stringify(said));
    assert.equal((await q('SELECT count(*)::int AS n FROM room_admins WHERE room_id = $1', [room]))[0].n, 1, 'yöneticileri durur');
  });

  test('tarama sürerken kapanan ajansın odasını o tarama geri açmaz', async () => {
    const { owner, agency, room } = await setup('Yarış');
    let release;
    slow = { room: `oda-${room}`, asked: false, go: new Promise((done) => (release = done)) };
    voice.set(`oda-${room}`, [owner.user.id]);
    try {
      // The sweep has read which rooms are held (this one isn't yet) and waits to hear who is in it.
      assert.ok(await until(() => slow.asked), 'tarama odaya bakıyor');
      await status(agency.id, 'closed');
    } finally {
      slow = null;
      release();
    }
    await sweeps();
    assert.ok(await pausedOf(room));
    const shut = lkCalls.filter((c) => c.method === 'SendData' && c.body.room === `oda-${room}`).map((c) => JSON.parse(Buffer.from(c.body.data, 'base64').toString())).filter((p) => p.type === 'closed');
    assert.equal(shut.length, 1, 'bir kez kapandı, arada açılmadı');
  });

  test('oda yöneticisi açamaz: ne düğmeyle ne girerek; listede nedeni yazar', async () => {
    const { adm, agency, room } = await setup('Yönetici');
    await status(agency.id, 'closed');
    await refused(open(adm, room), 403, SHUT);
    await refused(token(adm, room), 410, SHUT);
    const row = (await ok(call('GET', '/api/rooms/managed', null, adm.session))).rooms.find((r) => r.id === room);
    assert.deepEqual([row.paused, row.canOpen], [true, false]);
    assert.match(row.why, SHUT);
    assert.ok(await pausedOf(room));
    assert.equal(await opened(room), 0);
  });

  test('oda sahibi açamaz; odayı kapatıp yenisini de açamaz', async () => {
    const { owner, agency, room } = await setup('Sahip');
    await status(agency.id, 'closed');
    await refused(open(owner, room), 403, SHUT);
    await refused(token(owner, room), 410, SHUT);
    await refused(call('POST', '/api/rooms', { title: 'Yeni' }, owner.session), 403, NO_NEW);
    await ok(call('POST', '/api/rooms/close', { id: room }, owner.session), 'kapat');
    await refused(call('POST', '/api/rooms', { title: 'Yeni' }, owner.session), 403, NO_NEW);
    // The centre lets them go: they open one as anyone does.
    await ok(asCentre('room', { agencyId: agency.id, roomNo: null }), 'ayır');
    await ok(call('POST', '/api/rooms', { title: 'Yeni' }, owner.session), 'ayrılınca');
  });

  test('platform yöneticisi de açamaz ve giremez; başkası da aynı nedeni okur', async () => {
    const { agency, room } = await setup('Platform');
    await status(agency.id, 'closed');
    const other = await signUp('Dışarıdan');
    for (const who of [centre, other]) {
      await refused(open(who, room), 403, SHUT);
      await refused(token(who, room), 410, SHUT);
    }
    // Staff of the platform who are the room's Yönetici as well.
    await q('INSERT INTO room_admins (room_id, user_id) VALUES ($1, $2)', [room, centre.user.id]);
    await refused(open(centre, room), 403, SHUT);
    assert.ok(await pausedOf(room));
  });

  test('panel: kapanan ajansa oda bağlanmaz, oda oluşturulmaz', async () => {
    const { agency, owner } = await setup('Panel');
    const free = await signUp('Odalı');
    await ok(call('POST', '/api/rooms', { title: 'Kendi odası' }, free.session), 'oda');
    const newcomer = await signUp('Odasız');
    await status(agency.id, 'closed');
    await refused(asCentre('room', { agencyId: agency.id, roomNo: await noOf(free) }), 409, /Kapalı ya da reddedilmiş ajansa oda bağlanmaz/);
    await refused(asCentre('room/create', { agencyId: agency.id, ownerNo: await noOf(newcomer) }), 409, /Kapalı ya da reddedilmiş ajansa oda bağlanmaz/);
    // The panel still sees the room it holds.
    const list = (await ok(call('GET', '/api/admin/agency/list?status=closed', null, centre.session), 'liste')).agencies;
    assert.equal(list.find((a) => a.id === agency.id).room.no, await noOf(owner));
  });

  test('otomatik açılış yok: yetkilisi ses odasında görünse de tarama açmaz; açık kalmış oda taramada kapanır', async () => {
    const { owner, adm, agency, room } = await setup('Tarama');
    await status(agency.id, 'closed');
    voice.set(`oda-${room}`, [owner.user.id, adm.user.id]);
    await sweeps();
    assert.ok(await pausedOf(room), 'tarama açmadı');
    // Open as it was before this rule (a room live on the day it ships).
    await q('UPDATE rooms SET paused_at = NULL WHERE id = $1', [room]);
    assert.ok(await until(async () => (await pausedOf(room)) !== null), 'tarama kapattı');
    assert.ok(await until(() => !voice.has(`oda-${room}`)), 'ses odası bitti');
    // Awake for a moment, still nobody gets a token.
    await refused(token(adm, room), 410, SHUT);
  });

  test('oda başka ajansa bağlanınca yöneticileriyle yeniden açılır', async () => {
    const { owner, adm, agency, room } = await setup('Devir');
    await status(agency.id, 'closed');
    const next = (await ok(asCentre('create', { name: `Yeni ${rnd(4)}` }), 'ajans')).agency;
    assert.equal((await ok(asCentre('room', { agencyId: next.id, roomNo: await noOf(owner) }), 'bağla')).room.id, room);
    assert.equal((await q('SELECT room_id FROM agencies WHERE id = $1', [agency.id]))[0].room_id, null, 'kapanan ajanstan çıkar');
    assert.equal((await ok(open(adm, room), 'yönetici açar')).opened, true);
    await ok(token(owner, room), 'sahip girer');
  });

  test('sahibinin açık bir ajansı varsa oda onun odasıdır: açılır', async () => {
    const { owner, adm, agency, room } = await setup('İki ajans');
    await status(agency.id, 'closed');
    await refused(open(adm, room), 403, SHUT);
    const next = (await ok(asCentre('create', { name: `Öbür ${rnd(4)}` }), 'ajans')).agency;
    await q('UPDATE agencies SET owner_id = $2 WHERE id = $1', [next.id, owner.user.id]);
    assert.equal((await ok(open(adm, room), 'açar')).opened, true);
    await sweeps();
    await ok(token(owner, room), 'sahip girer');
  });

  test('askıdaki ajansın odası eskisi gibi; yeniden açılan ajansınki de; ajanssız oda etkilenmez', async () => {
    const { owner, adm, agency, room } = await setup('Askı');
    await status(agency.id, 'suspended');
    await ok(token(owner, room), 'askıda');
    await q('UPDATE rooms SET paused_at = now() WHERE id = $1', [room]);
    assert.equal((await ok(open(adm, room), 'askıda yönetici')).opened, true);
    await status(agency.id, 'approved');
    await ok(token(adm, room), 'yeniden açık');
    const free = await signUp('Ajanssız');
    const own = (await ok(call('POST', '/api/rooms', { title: 'Benim' }, free.session), 'oda')).room.id;
    await ok(token(free, own), 'kendi odası');
  });
});

// The same close also ends the owner's family at once and makes the agency's chat passive (owners, 20 Dec 2026).
describe('Kapanan ajansın ailesi ve sohbeti', () => {
  const familyOf = async (u) => (await ok(call('GET', '/api/family', null, u.session), 'ailem')).family;
  const found = async (leader, name) => {
    const id = (await ok(asCentre2('/api/admin/families/create', { name, founder: leader.user.id }), 'aile')).family.id;
    await q("UPDATE families SET join_mode = 'open' WHERE id = $1", [id]);
    return id;
  };
  const asCentre2 = async (path, body) => {
    centre ??= await h.account('Merkez', 'admin');
    return call('POST', path, body, centre.session);
  };
  const join = (who, id) => call('POST', '/api/family/join', { id }, who.session);

  test('aile hemen dağılır; içindeki herkes ve o aileden ayrılmış olan beklemeden başka aileye geçer', async () => {
    const { owner, agency } = await setup('Aileli');
    const [streamer, gone, other, away] = [await signUp('Yayıncı'), await signUp('Ayrılan'), await signUp('Öbür Reis'), await signUp('Başka Ayrılan')];
    const fam = await found(owner, `Dağılan ${rnd(4)}`);
    const next = await found(other, `Kalan ${rnd(4)}`);
    await ok(join(streamer, fam), 'yayıncı katılır');
    await ok(join(gone, fam), 'katılır');
    await ok(call('POST', '/api/family/leave', {}, gone.session), 'ayrılır');
    await refused(join(gone, next), 409, /katılamazsın/);
    // She still had a wait from a family before this one.
    const wait = (u, f) =>
      q("INSERT INTO family_cooldowns (user_id, family_id, until, any_until) VALUES ($1, $2, now() + interval '7 days', now() + interval '1 day') ON CONFLICT (user_id) DO UPDATE SET family_id = $2", [u.user.id, f]);
    await wait(streamer, 999999);
    await wait(away, 999999);
    await status(agency.id, 'closed');
    assert.equal(await familyOf(owner), null);
    assert.equal(await familyOf(streamer), null);
    assert.ok((await q('SELECT closed_at FROM families WHERE id = $1', [fam]))[0].closed_at);
    await ok(join(streamer, next), 'yayıncı beklemeden geçer');
    await ok(join(gone, next), 'ayrılan da');
    await refused(join(away, next), 409, /katılamazsın/);
  });

  test('yalnız reisi olduğu aile dağılır; ajans askıdayken aile durur', async () => {
    const a = await setup('Üye');
    const boss = await signUp('Reis');
    const fam = await found(boss, `Başkasının ${rnd(4)}`);
    await ok(join(a.owner, fam), 'üye olur');
    await status(a.agency.id, 'closed');
    assert.equal((await familyOf(a.owner)).id, String(fam), 'üyesi olduğu aile başkasınındır');
    const b = await setup('Askılı');
    const own = await found(b.owner, `Askılı ${rnd(4)}`);
    await status(b.agency.id, 'suspended');
    assert.equal((await familyOf(b.owner)).id, String(own));
    await status(b.agency.id, 'closed');
    assert.equal(await familyOf(b.owner), null);
  });

  test('sohbet pasif: kapanırken içinde olanlar okur, kimse yazamaz; kapanmadan ayrılan ve yabancı göremez', async () => {
    const { owner, agency } = await setup('Sohbetli');
    const [streamer, left, outsider] = [await signUp('Sohbet Yayıncı'), await signUp('Önce Ayrılan'), await signUp('Yabancı')];
    for (const u of [streamer, left]) await q("INSERT INTO agency_streamers (agency_id, streamer_id, method) VALUES ($1, $2, 'code')", [agency.id, u.user.id]);
    await ok(call('POST', '/api/agency/chat', { id: agency.id, text: 'Merhaba' }, streamer.session), 'yazar');
    await q("UPDATE agency_streamers SET ended_at = now(), end_reason = 'leave' WHERE streamer_id = $1", [left.user.id]);
    await status(agency.id, 'closed');
    for (const u of [owner, streamer]) {
      const g = (await ok(call('GET', '/api/agency/chat/groups', null, u.session), 'gruplar')).groups.find((x) => x.id === agency.id);
      assert.equal(g.passive, true);
      assert.deepEqual((await ok(call('GET', `/api/agency/chat?id=${agency.id}`, null, u.session), 'okur')).messages.map((m) => m.text), ['Merhaba']);
      await refused(call('POST', '/api/agency/chat', { id: agency.id, text: 'Hâlâ buradayım' }, u.session), 409, /Ajans kapandı/);
      assert.deepEqual((await ok(call('GET', `/api/agency/chat/members?id=${agency.id}`, null, u.session), 'üyeler')).members, []);
    }
    for (const u of [left, outsider]) assert.equal((await call('GET', `/api/agency/chat?id=${agency.id}`, null, u.session))[0], 403);
  });
});
