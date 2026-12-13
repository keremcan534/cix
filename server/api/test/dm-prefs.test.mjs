// Mesajlar: sabitleme ve silme (owners, 13 Dec 2026; messages.mjs, migration 248). Only my own list changes: a pinned
// chat sits on top (at most 5), a deleted one leaves my list and its history until a newer line, and the other
// person keeps everything.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const send = (s, to, text) => ok(call('POST', '/api/messages', { to, ref: rnd(6), text }, s), 'mesaj');
const list = async (s) => (await ok(call('GET', '/api/conversations', null, s), 'liste')).conversations;
const thread = async (s, other) => (await ok(call('GET', `/api/messages?with=${other}`, null, s), 'konuşma')).messages;
const pin = (s, peer, on) => call('POST', '/api/conversations/pin', { with: peer, pin: on }, s);
const del = (s, peers) => call('POST', '/api/conversations/delete', { with: peers }, s);
async function friends(a, ...others) {
  for (const b of others) await q('INSERT INTO follows (follower, followee) VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING', [a.user.id, b.user.id]);
}

describe('Sohbet sabitleme', () => {
  test('sabitlenen en üstte durur, kaldırınca sırasına döner; en çok 5', async () => {
    const me = await signUp('Sabit Ben');
    const people = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => signUp(`Sabit ${i}`)));
    await friends(me, ...people);
    for (const p of people) await send(p.session, me.user.id, `Selam ben ${p.user.id.slice(0, 4)}`);
    // Newest first: people[5] on top; pin the oldest one.
    assert.equal((await list(me.session))[0].user.id, people[5].user.id);
    await ok(pin(me.session, people[0].user.id, true), 'sabitle');
    let l = await list(me.session);
    assert.equal(l[0].user.id, people[0].user.id);
    assert.ok(l[0].pinnedAt, 'pinnedAt');
    assert.equal(l.filter((c) => c.pinnedAt).length, 1);
    // A newer message elsewhere doesn't push the pinned one down.
    await send(people[3].session, me.user.id, 'Yeni bir mesaj daha');
    assert.equal((await list(me.session))[0].user.id, people[0].user.id);
    for (const p of people.slice(1, 5)) await ok(pin(me.session, p.user.id, true), 'sabitle');
    const [st, j] = await pin(me.session, people[5].user.id, true);
    assert.equal(st, 409);
    assert.equal(j.code, 'pin_max');
    // Pinning one already pinned again is fine; unpinning frees a place.
    await ok(pin(me.session, people[0].user.id, true), 'yine sabitle');
    await ok(pin(me.session, people[0].user.id, false), 'kaldır');
    await ok(pin(me.session, people[5].user.id, true), 'yer açıldı');
    l = await list(me.session);
    assert.equal(l.filter((c) => c.pinnedAt).length, 5);
    assert.ok(!l.find((c) => c.user.id === people[0].user.id).pinnedAt);
    // Only mine: the other person sees nothing pinned.
    assert.ok(!(await list(people[5].session)).some((c) => c.pinnedAt));
  });
});

describe('Sohbet silme', () => {
  test('silinen listeden ve geçmişten gider, karşı taraf görmeye devam eder; yeni mesaj sohbeti geri getirir', async () => {
    const [me, a, b] = await Promise.all([signUp('Sil Ben'), signUp('Sil A'), signUp('Sil B')]);
    await friends(me, a, b);
    await send(a.session, me.user.id, 'Eski mesaj bir');
    await send(me.session, a.user.id, 'Eski cevabım');
    await send(b.session, me.user.id, 'B den selam');
    await ok(pin(me.session, a.user.id, true), 'sabitle');
    const before = (await list(me.session)).find((c) => c.user.id === a.user.id);
    assert.equal(before.unread, 1);
    await ok(del(me.session, [a.user.id]), 'sil');
    assert.deepEqual((await list(me.session)).map((c) => c.user.id), [b.user.id]);
    assert.equal((await thread(me.session, a.user.id)).length, 0);
    const raw = await ok(call('GET', '/api/conversations', null, me.session), 'liste');
    assert.ok(raw.deletedUpTo[a.user.id] > 0, 'silinen sohbet bildirilir');
    // The other person keeps it all; their message isn't marked read by my delete.
    assert.equal((await thread(a.session, me.user.id)).length, 2);
    assert.equal((await q('SELECT count(*)::int AS n FROM messages WHERE sender = $1 AND recipient = $2 AND read_at IS NULL', [a.user.id, me.user.id])).rows[0].n, 1);
    // A new line brings the chat back with only what came after, unpinned, with only the new unread.
    await send(a.session, me.user.id, 'Yeni mesaj geldi');
    const back = (await list(me.session)).find((c) => c.user.id === a.user.id);
    assert.ok(back && !back.pinnedAt);
    assert.equal(back.unread, 1);
    assert.deepEqual((await thread(me.session, a.user.id)).map((m) => m.text), ['Yeni mesaj geldi']);
  });

  test('toplu silme: işaretlenenler gider, kalan kalır; sınır ve geçersiz istek', async () => {
    const me = await signUp('Toplu Ben');
    const people = await Promise.all([1, 2, 3].map((i) => signUp(`Toplu ${i}`)));
    await friends(me, ...people);
    for (const p of people) await send(p.session, me.user.id, 'Toplu silme denemesi');
    const r = await ok(del(me.session, [people[0].user.id, people[2].user.id]), 'toplu sil');
    assert.equal(r.deleted, 2);
    assert.deepEqual((await list(me.session)).map((c) => c.user.id), [people[1].user.id]);
    assert.equal((await del(me.session, []))[0], 400);
    assert.equal((await del(me.session, Array.from({ length: 201 }, () => people[1].user.id)))[0], 400);
    // Deleting again (nothing new) is harmless.
    await ok(del(me.session, [people[0].user.id]), 'yine sil');
  });
});
