// The swear filter where people write for others (core.mjs assertClean), against a real server: a swearing DM, name,
// bio and room title are refused with 400 text_blocked, nothing is stored or counted (no automatic mute), everyday
// text goes through, and a mute's reason may quote what was said.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SWEAR_MESSAGE } from '../swear-filter.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const refused = async (p, field) => {
  const [st, j] = await p;
  assert.equal(st, 400, JSON.stringify(j));
  assert.deepEqual([j.code, j.category, j.field, j.error], ['text_blocked', 'swear', field, SWEAR_MESSAGE]);
};

describe('küfür filtresi: uçlar', () => {
  let a, b;
  const dm = (text) => call('POST', '/api/messages', { to: b.user.id, text, ref: `s${rnd(8)}` }, a.session);
  test('hazırlık', async () => {
    [a, b] = await Promise.all(['Ayşe', 'Burak'].map((n) => signUp(n)));
  });

  test('özel mesaj: küfür gitmez, kaydedilmez, sayılmaz; normal mesaj gider', async () => {
    const stored = async () => (await q('SELECT count(*)::int AS n FROM messages WHERE sender = $1', [a.user.id]))[0].n;
    for (const t of ['am', 'yarak', 'a.m.k', 's1kt1r', 'orospu çocuğu', 'piç', 'amına koyim']) await refused(dm(t), 'text');
    assert.equal(await stored(), 0);
    const [st, j] = await dm('Akşam çok sıkıldım, odaya gelsene');
    assert.equal(st, 200, JSON.stringify(j));
    assert.equal((await q('SELECT count(*)::int AS n FROM contact_refusals WHERE user_id = $1', [a.user.id]))[0].n, 0, 'sayılmaz');
    assert.equal((await q('SELECT count(*)::int AS n FROM user_sanctions WHERE user_id = $1', [a.user.id]))[0].n, 0, 'susturma yok');
  });

  test('profil: ad ve hakkında', async () => {
    await refused(call('PATCH', '/api/me', { name: 'yarak' }, a.session), 'name');
    await refused(call('PATCH', '/api/me', { bio: 'hepiniz orospusunuz' }, a.session), 'bio');
    const [st] = await call('PATCH', '/api/me', { bio: 'Müzik ve kitap, akşamları odadayım.' }, a.session);
    assert.equal(st, 200);
  });

  test('girişteki ad "Yeni üye" olur', async () => {
    const [st, j] = await call('POST', '/api/auth/dev', { deviceKey: rnd(24), name: 'siktir git' });
    assert.equal(st, 200, j.error);
    assert.equal(j.user.name, 'Yeni üye');
  });

  test('oda adı ve duyuru; susturma gerekçesi söyleneni yazabilir', async () => {
    await refused(call('POST', '/api/rooms', { title: 'Yarrak odası' }, a.session), 'title');
    const [st, j] = await call('POST', '/api/rooms', { title: 'Gece Sohbeti', announcement: 'Hoş geldiniz' }, a.session);
    assert.equal(st, 200, JSON.stringify(j));
    await refused(call('POST', '/api/rooms/update', { id: j.room.id, announcement: 'amk' }, a.session), 'announcement');
    const [mute, m] = await call('POST', '/api/rooms/mute', { room: j.room.id, user: b.user.id, kind: 'text', minutes: 10, description: 'Odada siktir yazdı' }, a.session);
    assert.equal(mute, 200, JSON.stringify(m));
  });
});
