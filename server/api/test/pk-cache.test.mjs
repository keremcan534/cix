// pk-cache.mjs on its own (no API, no database): a room's PK read is shared while it is read and kept for a moment,
// and a change in a room it shows drops it. pk-reads.test.mjs runs the same through the API; here the test decides
// when a read answers, so a change that lands while a read is under way (a few ms in the API) is checked every time.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

// Long, so a kept read that should have been dropped fails the test instead of running out by luck.
process.env.PK_CACHE_MS = '60000';
const { forgetRoomPk, keptRoomPk } = await import('../pk-cache.mjs');

let n = 0;
/** A room id of its own (the cache is one map for the whole file); a change may name it oda-<id>, as gifts do. */
const roomId = () => `r${++n}`;

/** A read the test answers when it chooses: `reads` counts the calls, `answer` ends the oldest open one. */
function reader() {
  const r = { reads: 0, open: [] };
  r.read = () => {
    r.reads++;
    return new Promise((resolve, reject) => r.open.push({ resolve, reject }));
  };
  r.answer = (value, rooms = [], until = Infinity) => r.open.shift().resolve({ value, rooms, until });
  r.fail = (e) => r.open.shift().reject(e);
  return r;
}

describe('PK okuma önbelleği', () => {
  test('okunurken gelenler aynı okumayı bekler; sonra saklanan döner', async () => {
    const b = roomId();
    const r = reader();
    const p1 = keptRoomPk(b, r.read);
    const p2 = keptRoomPk(b, r.read);
    r.answer('v1', ['diger']);
    assert.deepEqual(await Promise.all([p1, p2]), ['v1', 'v1']);
    assert.equal(await keptRoomPk(b, r.read), 'v1');
    assert.equal(r.reads, 1);
  });

  test('okunduktan sonra kendi odasında ya da gösterdiği öbür odada değişiklik: yeniden okunur', async () => {
    const [b, a] = [roomId(), roomId()];
    const r = reader();
    const first = keptRoomPk(b, r.read);
    r.answer('v1', [a]);
    await first;
    forgetRoomPk(`oda-${a}`);
    const again = keptRoomPk(b, r.read);
    assert.equal(r.reads, 2, 'öbür odanın değişikliği');
    r.answer('v2', [a]);
    assert.equal(await again, 'v2');
    forgetRoomPk(b);
    const third = keptRoomPk(b, r.read);
    assert.equal(r.reads, 3, 'kendi odasının değişikliği');
    r.answer('v3', [a]);
    assert.equal(await third, 'v3');
  });

  test('okunurken gösterdiği öbür odada değişiklik: bekleyenlere gider, saklanmaz', async () => {
    const [b, a] = [roomId(), roomId()];
    const r = reader();
    const p = keptRoomPk(b, r.read);
    // A gift in the other room of the Odalar arası PK commits while b's read is under way: which rooms that read
    // shows is not known yet, so the drop can't find it by its rooms.
    forgetRoomPk(`oda-${a}`);
    r.answer('eski', [a]);
    assert.equal(await p, 'eski', 'okumayı bekleyen yine cevap alır');
    const next = keptRoomPk(b, r.read);
    assert.equal(r.reads, 2, 'değişiklikten önceki okuma saklanmadı');
    r.answer('yeni', [a]);
    assert.equal(await next, 'yeni');
    assert.equal(await keptRoomPk(b, r.read), 'yeni');
    assert.equal(r.reads, 2, 'yeni okuma saklanır');
  });

  test('okunurken ilgisiz bir odada ya da kendi odasında değişiklik', async () => {
    const [b, a, other] = [roomId(), roomId(), roomId()];
    const r = reader();
    const p = keptRoomPk(b, r.read);
    forgetRoomPk(other);
    r.answer('v1', [a]);
    await p;
    assert.equal(await keptRoomPk(b, r.read), 'v1', 'göstermediği odanın değişikliği saklananı silmez');
    assert.equal(r.reads, 1);

    const c = roomId();
    const q = keptRoomPk(c, r.read);
    forgetRoomPk(c);
    const after = keptRoomPk(c, r.read);
    assert.equal(r.reads, 3, 'kendi odasının değişikliğinden sonra gelen yeniden okur');
    r.answer('önce', []);
    r.answer('sonra', []);
    assert.deepEqual(await Promise.all([q, after]), ['önce', 'sonra']);
    assert.equal(await keptRoomPk(c, r.read), 'sonra');
    assert.equal(r.reads, 3);
  });

  test('kendiliğinden değiştiği andan sonra ve hata veren okuma saklanmaz', async () => {
    const b = roomId();
    const r = reader();
    const p = keptRoomPk(b, r.read);
    r.answer('süren', [], Date.now() + 40);
    assert.equal(await p, 'süren');
    assert.equal(await keptRoomPk(b, r.read), 'süren');
    await new Promise((res) => setTimeout(res, 60));
    const ended = keptRoomPk(b, r.read);
    assert.equal(r.reads, 2, 'bitiş anından sonra yeniden okunur');
    r.fail(new Error('veritabanı'));
    await assert.rejects(ended);
    const retry = keptRoomPk(b, r.read);
    assert.equal(r.reads, 3, 'hata saklanmaz');
    r.answer('bitti', []);
    assert.equal(await retry, 'bitti');
  });
});
