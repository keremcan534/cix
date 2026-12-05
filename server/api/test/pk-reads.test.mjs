// GET /api/rooms/pk under load (audit, Dec 2026): every phone in a room reads it every 10 s while a PK is open, after
// gifts and all at once when one starts or ends, and the answer is the same for all of them. A read writes nothing
// unless a PK is over (it used to close ended PKs with four UPDATEs on every call); one room's read is kept a moment
// for everyone (pk-cache.mjs). A gift, a start, a join, a cancel, an invite, an answer or an early end shows at the
// next read all the same, in both rooms of an Odalar arası PK; the end of a PK or of an invite's answer time too;
// blocks still hide what each viewer may not see. PK_CACHE_MS is long here, so a kept read that should have been
// dropped fails the test instead of passing by luck.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ PK_PREP_MS: '300', PK_CACHE_MS: '60000' });
const { call, signUp } = h;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const read = (s, room) => ok(call('GET', `/api/rooms/pk?room=${room}`, null, s), 'okuma');
const gift = (s, to, room) => ok(call('POST', '/api/gifts/send', { to, giftId: 'g4', count: 1, room, ref: rnd(6) }, s), 'hediye');
/** `p`'s answer, or 'bekledi' when it takes longer than `ms` (a lock held its statement). */
const within = (ms, p) => Promise.race([p, wait(ms).then(() => 'bekledi')]);

/**
 * Runs `fn` while a transaction of the test holds `mode` locks on `tables`, then lets them go (and waits for what
 * was held up, so nothing is left running).
 */
async function whileLocked(tables, mode, fn) {
  const c = await h.sql.connect();
  const held = [];
  try {
    await c.query('BEGIN');
    await c.query(`LOCK TABLE ${tables.join(', ')} IN ${mode} MODE`);
    await fn((p) => (held.push(p), p));
  } finally {
    await c.query('ROLLBACK');
    c.release();
    await Promise.allSettled(held);
  }
}

async function roomOf(name) {
  const owner = await signUp(`${name} Sahibi`);
  const [, j] = await call('POST', '/api/rooms', { title: `${name} Odası` }, owner.session);
  return { owner, id: j.room.id };
}
async function setUp() {
  const fan = await signUp('Destekçi');
  await ok(call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(6) }, fan.session), 'yükleme');
  const viewer = await signUp('İzleyen');
  return { fan, viewer };
}
/** An Oda içi PK of `people`, past its countdown. */
async function inRoom(room, people) {
  const r = await ok(call('POST', '/api/rooms/pk', { room: room.id, mode: 'solo', durationMin: 15, participants: people.map((p) => p.user.id), ref: rnd(6) }, room.owner.session), 'PK');
  await wait(400);
  return r.pk;
}
/** An Odalar arası PK of a (red) against b (blue), past its countdown. */
async function cross(a, b) {
  const inv = await ok(call('POST', '/api/rooms/pk/cross', { room: a.id, to: b.id, durationMin: 15, ref: rnd(6) }, a.owner.session), 'davet');
  const acc = await ok(call('POST', '/api/rooms/pk/cross/answer', { room: b.id, id: inv.cross.id, accept: true }, b.owner.session), 'kabul');
  await wait(400);
  return acc.cross;
}

describe('PK okuması', () => {
  test('okuma bir şey yazmaz: süren PK’lar ve PK’sız oda, PK tabloları yazmaya kapalıyken de okunur', async () => {
    const { fan, viewer } = await setUp();
    const idle = await roomOf('Boş');
    const solo = await roomOf('Tek');
    const racer = await signUp('Yarışan');
    const pk = await inRoom(solo, [racer]);
    await gift(fan.session, racer.user.id, solo.id);
    const a = await roomOf('Kırmızı');
    const b = await roomOf('Mavi');
    const x = await cross(a, b);
    await gift(fan.session, a.owner.user.id, a.id);
    // SHARE lets reads through and holds up every UPDATE (ROW EXCLUSIVE) on these tables.
    await whileLocked(['room_pks', 'room_cross_pks'], 'SHARE', async (hold) => {
      for (const [room, what] of [
        [idle.id, 'PK’sız oda'],
        [solo.id, 'Oda içi PK'],
        [b.id, 'Odalar arası PK'],
      ]) {
        const r = await within(3000, hold(call('GET', `/api/rooms/pk?room=${room}`, null, viewer.session)));
        assert.notEqual(r, 'bekledi', `${what}: okuma bir yazmayı bekledi`);
        assert.equal(r[0], 200, r[1].error);
      }
    });
    const seen = await read(viewer.session, solo.id);
    assert.equal(seen.pk.id, pk.id);
    assert.deepEqual(seen.pk.pairs.map((p) => p.points), [200]);
    const other = await read(viewer.session, b.id);
    assert.equal(other.cross.id, x.id);
    assert.equal(other.cross.red.score, 200);
  });

  test('bir odanın okuması bir an herkese ortak: ikinci kişinin okuması PK tablolarına gitmez', async () => {
    const { fan, viewer } = await setUp();
    const solo = await roomOf('Ortak');
    const racer = await signUp('Yarışan');
    await inRoom(solo, [racer]);
    await gift(fan.session, racer.user.id, solo.id);
    const a = await roomOf('Kırmızı');
    const b = await roomOf('Mavi');
    // No gift in the Odalar arası PK here: a scored one nudges the other room NUDGE_MS (1 s) later (pk-cross.mjs
    // nudgeSoon), which drops both rooms' kept reads, so whether the read below is still kept would depend on how
    // long the steps take. The cross gift's drop is the next tests' job; nothing else is pending once `cross` returns.
    await cross(a, b);
    const first = await read(fan.session, solo.id);
    const firstX = await read(fan.session, a.id);
    await whileLocked(['room_pks', 'room_pk_gifts', 'room_cross_pks', 'room_cross_pk_gifts'], 'ACCESS EXCLUSIVE', async (hold) => {
      for (const [room, was] of [
        [solo.id, first],
        [a.id, firstX],
      ]) {
        const r = await within(3000, hold(call('GET', `/api/rooms/pk?room=${room}`, null, viewer.session)));
        assert.notEqual(r, 'bekledi', 'ikinci okuma PK tablolarını bekledi');
        assert.equal(r[0], 200, r[1].error);
        assert.deepEqual(r[1].pk, was.pk);
        assert.deepEqual(r[1].cross, was.cross);
      }
    });
  });

  test('Oda içi PK: başlatma, hediye, katılma ve iptal bir sonraki okumada görünür', async () => {
    const { fan, viewer } = await setUp();
    const room = await roomOf('Değişen');
    const [racer, late] = await Promise.all([signUp('Yarışan'), signUp('Geç Gelen')]);
    assert.equal((await read(viewer.session, room.id)).pk, null);
    const pk = await inRoom(room, [racer]);
    assert.equal((await read(viewer.session, room.id)).pk.id, pk.id, 'başlayan PK');
    await gift(fan.session, racer.user.id, room.id);
    assert.deepEqual((await read(viewer.session, room.id)).pk.pairs.map((p) => p.points), [200], 'hediye');
    await gift(fan.session, racer.user.id, `oda-${room.id}`);
    assert.deepEqual((await read(viewer.session, room.id)).pk.pairs.map((p) => p.points), [400], 'oda adıyla gelen hediye');
    await ok(call('POST', '/api/rooms/pk/join', { room: room.id }, late.session), 'katılma');
    assert.deepEqual((await read(viewer.session, room.id)).pk.participants, [racer.user.id, late.user.id], 'katılan');
    await ok(call('POST', '/api/rooms/pk/cancel', { room: room.id }, room.owner.session), 'iptal');
    assert.equal((await read(viewer.session, room.id)).pk.status, 'cancelled', 'iptal');
  });

  test('Odalar arası PK: bir odanın hediyesi öbür odada da hemen; davet, kabul ve bitirme iki odada; engel izleyene göre', async () => {
    const { fan, viewer } = await setUp();
    const a = await roomOf('Kırmızı');
    const b = await roomOf('Mavi');
    assert.equal((await read(viewer.session, b.id)).cross, null);
    const inv = await ok(call('POST', '/api/rooms/pk/cross', { room: a.id, to: b.id, durationMin: 15, ref: rnd(6) }, a.owner.session), 'davet');
    assert.equal((await read(viewer.session, b.id)).cross.status, 'invite', 'davet edilen oda görür');
    assert.equal((await read(viewer.session, a.id)).cross.status, 'invite');
    await ok(call('POST', '/api/rooms/pk/cross/answer', { room: b.id, id: inv.cross.id, accept: true }, b.owner.session), 'kabul');
    assert.equal((await read(viewer.session, a.id)).cross.status, 'active', 'davet eden oda kabulü görür');
    await wait(400);
    assert.equal((await read(viewer.session, b.id)).cross.red.score, 0);
    await gift(fan.session, a.owner.user.id, a.id);
    assert.equal((await read(viewer.session, b.id)).cross.red.score, 200, 'öbür odanın hediyesi hemen');
    assert.equal((await read(viewer.session, a.id)).cross.red.score, 200);
    await ok(call('POST', '/api/block', { to: fan.user.id }, viewer.session), 'engel');
    const hidden = (await read(viewer.session, b.id)).cross;
    assert.equal(hidden.red.score, 200, 'skor sayar');
    assert.deepEqual([hidden.pairs, hidden.people], [[], []], 'engellediğinin hediyesi görünmez');
    const shown = (await read(b.owner.session, b.id)).cross;
    assert.equal(shown.pairs.length, 1, 'başkaları görür');
    assert.ok(shown.people.some((p) => p.id === fan.user.id));
    await ok(call('POST', '/api/rooms/pk/cross/end', { room: b.id }, b.owner.session), 'bitir');
    assert.equal((await read(viewer.session, a.id)).cross.status, 'cancelled', 'öbür oda bitişi görür');
  });

  test('süre dolunca: tutulan okuma o andan sonra kullanılmaz; ilk okuma PK’yı ve daveti kapatır', async () => {
    const { viewer } = await setUp();
    const room = await roomOf('Biten');
    const racer = await signUp('Yarışan');
    const pk = await inRoom(room, [racer]);
    await h.sql.query("UPDATE room_pks SET end_at = now() + interval '1500 milliseconds' WHERE id = $1", [pk.id]);
    assert.equal((await read(viewer.session, room.id)).pk.status, 'active');
    await wait(1700);
    assert.equal((await read(viewer.session, room.id)).pk.status, 'done', 'süresi bitince sonuçlanır');
    assert.equal((await h.sql.query('SELECT status FROM room_pks WHERE id = $1', [pk.id])).rows[0].status, 'done');

    const a = await roomOf('Kırmızı');
    const b = await roomOf('Mavi');
    const inv = await ok(call('POST', '/api/rooms/pk/cross', { room: a.id, to: b.id, durationMin: 15, ref: rnd(6) }, a.owner.session), 'davet');
    await h.sql.query("UPDATE room_cross_pks SET invite_expires_at = now() + interval '1500 milliseconds' WHERE id = $1", [inv.cross.id]);
    assert.equal((await read(viewer.session, a.id)).cross.status, 'invite');
    await wait(1700);
    assert.equal((await read(viewer.session, a.id)).cross.status, 'expired', 'yanıt süresi bitince');
    assert.equal((await h.sql.query('SELECT status FROM room_cross_pks WHERE id = $1', [inv.cross.id])).rows[0].status, 'expired');
  });
});
