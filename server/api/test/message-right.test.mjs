// Mesaj izni (dm-right.mjs): an account a Süper yönetici gave it to writes free and may share a phone number in private
// messages, as a Coins Bank does, and nothing else of a Coins Bank's: no other contact detail, no room, no money tool.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const KEY = 'k'.repeat(64);
const h = startApi({ PANEL_API_KEY: KEY, AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = async (s, p) => (await h.sql.query(s, p)).rows;
const got = async (p, code, what = '') => {
  const [st, j] = await p;
  assert.equal(st, code, `${what}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
};
const SUPER = { id: 71, email: 'super@panel.test', name: 'Süper Kişi', role: 'super_admin', perms: ['app.users'] };
const OPS = { id: 72, email: 'ops@panel.test', name: 'Operasyon', role: 'operations_manager', perms: ['app.users'] };
async function panel(method, path, body, who = SUPER) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify(who)).toString('base64url') },
    body: body ? JSON.stringify(body) : undefined,
  });
  return [r.status, await r.json()];
}
const PATH = '/api/admin/users/message-right';
const give = (u, on, who) => panel('POST', PATH, { user: u.user.id, on, reason: 'Ajans sahibi, sahiplerin isteği' }, who);
const dm = (from, to, text) => call('POST', '/api/messages', { to: to.user.id, text, ref: rnd(6) }, from.session);
const coins = async (u) => Number((await q('SELECT coins FROM users WHERE id = $1', [u.user.id]))[0].coins);
const price = async (from, to) => (await got(call('GET', `/api/one-on-one?with=${to.user.id}`, null, from.session), 200)).pair.dmPrice;
const PHONE = 'Ara: 0532 123 45 67';

describe('Mesaj izni', () => {
  let owner;
  let star;
  let other;
  test('izinden önce: mesaj ücretli, numara engelli', async () => {
    [owner, star, other] = await Promise.all(['İzinli', 'Yayıncı', 'Üye'].map((n) => signUp(n)));
    const [ag] = await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`M${rnd(3).toUpperCase()}`, `İzin ${rnd(3)}`]);
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [star.user.id, ag.id]);
    assert.ok((await price(owner, star)) > 0);
    await got(dm(owner, other, PHONE), 400, 'numara');
    assert.equal((await got(call('GET', '/api/me', null, owner.session), 200)).user.messageRight, false);
  });

  test('yalnız Süper yönetici, gerekçeyle verir', async () => {
    await got(give(owner, true, OPS), 403, 'operasyon');
    await got(call('POST', PATH, { user: owner.user.id, on: true, reason: 'Kendime' }, owner.session), 403, 'kişinin kendisi');
    await got(panel('POST', PATH, { user: owner.user.id, on: true, reason: '' }), 400, 'gerekçesiz');
    await got(give(owner, true), 200, 'izin');
    await got(give(owner, true), 409, 'ikinci kez');
    const d = await got(panel('GET', `${PATH}?id=${owner.user.id}`), 200);
    assert.deepEqual([d.on, d.by, d.note], [true, 'Süper Kişi', 'Ajans sahibi, sahiplerin isteği']);
    assert.deepEqual(d.holders.map((x) => x.name), ['İzinli']);
    assert.equal((await got(panel('GET', `${PATH}?id=${other.user.id}`), 200)).on, false);
  });

  test('izinle: yayıncıya da ücretsiz yazar, numara paylaşır, numarası istenebilir', async () => {
    assert.equal((await got(call('GET', '/api/me', null, owner.session), 200)).user.messageRight, true);
    const before = await coins(owner);
    assert.equal(await price(owner, star), 0);
    assert.equal((await got(dm(owner, star, PHONE), 200)).message.text, PHONE);
    for (const part of ['0532', '123', '45', '67']) await got(dm(owner, other, part), 200, 'parça parça');
    await got(dm(other, owner, 'telefon numaranı yazar mısın'), 200, 'ondan istemek');
    assert.equal(await coins(owner), before, 'jeton düşmedi');
  });

  test('başka hiçbir şey açılmaz: IBAN, bağlantı, takipsiz fotoğraf, jeton satışı; karşı taraf numara yazamaz', async () => {
    await got(dm(owner, other, 'IBAN TR33 0006 1005 1978 6457 8413 26'), 400, 'IBAN');
    await got(dm(owner, other, 'www.ornek.com'), 400, 'bağlantı');
    await got(dm(other, owner, PHONE), 400, 'karşı taraf');
    assert.equal((await got(call('GET', `/api/one-on-one?with=${other.user.id}`, null, owner.session), 200)).pair.photo.open, false);
    await got(call('GET', '/api/coins-bank/pay', null, owner.session), 403, 'Coins Bank');
    assert.equal((await got(call('GET', '/api/me', null, owner.session), 200)).user.role, 'user');
  });

  test('geri alınınca eski hâline döner; ikisi de kayda geçer', async () => {
    await got(give(owner, false), 200, 'geri al');
    assert.ok((await price(owner, star)) > 0);
    await got(dm(owner, other, PHONE), 400, 'numara');
    assert.deepEqual((await got(panel('GET', `${PATH}?id=${owner.user.id}`), 200)).holders, []);
    const log = await q("SELECT action FROM sanction_audit_logs WHERE action LIKE 'message_right%' ORDER BY id");
    assert.deepEqual(log.map((x) => x.action), ['message_right_on', 'message_right_off']);
  });
});
