// Mesajlar's online status from the server (Dec 2026; messages.mjs, privacy.mjs presenceOf): each conversation's
// `user` and the newest page of a thread (`peer`) say whether that person is online and since when they were away, as
// far as they (and I) show it, never across a block. Older apps read neither field.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
async function friends(a, b) {
  await q('INSERT INTO follows (follower, followee) VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING', [a.user.id, b.user.id]);
}
const send = (s, to, text) => ok(call('POST', '/api/messages', { to, text, ref: `p${Math.random().toString(36).slice(2, 10)}` }, s), 'mesaj');
const convOf = async (s, peer) => (await ok(call('GET', '/api/conversations', null, s), 'sohbetler')).conversations.find((c) => c.user.id === peer);
const page = (s, peer, before) => ok(call('GET', `/api/messages?with=${peer}${before ? `&before=${before}` : ''}`, null, s), 'konuşma');
/** Moves every session of `u` back in time: away for `minutes`. */
const away = (u, minutes) => q(`UPDATE sessions SET last_seen_at = now() - make_interval(mins => $2) WHERE user_id = $1`, [u.user.id, minutes]);
const privacy = (u, body) => ok(call('PATCH', '/api/me/privacy', body, u.session), 'gizlilik');

describe('Mesajlar: çevrimiçi durumu sunucudan', () => {
  test('sohbet listesi ve sohbetin son sayfası çevrimiçi ve son görülmeyi taşır', async () => {
    const [a, b] = await Promise.all([signUp('Durum A'), signUp('Durum B')]);
    await friends(a, b);
    const m = await send(b.session, a.user.id, 'Merhaba, odada mısın?');
    let c = await convOf(a.session, b.user.id);
    assert.equal(c.user.online, true);
    assert.equal(c.user.lastSeenAt, null);
    assert.deepEqual((await page(a.session, b.user.id)).peer, { online: true, lastSeenAt: null });

    await away(b, 30);
    c = await convOf(a.session, b.user.id);
    assert.equal(c.user.online, false);
    assert.ok(c.user.lastSeenAt && Date.now() - new Date(c.user.lastSeenAt).getTime() > 25 * 60_000, 'son görülme');
    // Existing fields stay as older apps read them.
    assert.equal(c.user.name, 'Durum B');
    assert.equal(c.last.id, m.message.id);
    const p = await page(a.session, b.user.id);
    assert.equal(p.peer.online, false);
    assert.ok(p.peer.lastSeenAt);
    // An older page (scrolling back) doesn't ask again.
    assert.equal('peer' in (await page(a.session, b.user.id, m.message.id + 1)), false);
  });

  test('"Çevrimiçi durumumu göster" kapalıysa ne çevrimiçi ne son görülme görünür; son görülme iki taraflı', async () => {
    const [a, b] = await Promise.all([signUp('Gizli A'), signUp('Gizli B')]);
    await friends(a, b);
    await send(b.session, a.user.id, 'Selam, nasılsın bugün?');
    await privacy(b, { showOnline: false });
    assert.deepEqual(pick((await convOf(a.session, b.user.id)).user), { online: false, lastSeenAt: null });
    assert.deepEqual((await page(a.session, b.user.id)).peer, { online: false, lastSeenAt: null });

    await privacy(b, { showOnline: true });
    await away(b, 30);
    assert.ok((await convOf(a.session, b.user.id)).user.lastSeenAt);
    // I hide my last seen: I don't see theirs either.
    await privacy(a, { showLastSeen: false });
    assert.deepEqual(pick((await convOf(a.session, b.user.id)).user), { online: false, lastSeenAt: null });
  });

  test('engel varsa iki taraf da diğerini çevrimiçi görmez', async () => {
    const [a, b] = await Promise.all([signUp('Engel A'), signUp('Engel B')]);
    await friends(a, b);
    await send(b.session, a.user.id, 'Bu sohbet engelden önce');
    await send(a.session, b.user.id, 'Ben de yazdım buraya');
    await ok(call('POST', '/api/block', { to: b.user.id }, a.session), 'engelle');
    assert.deepEqual(pick((await convOf(a.session, b.user.id)).user), { online: false, lastSeenAt: null });
    assert.deepEqual(pick((await convOf(b.session, a.user.id)).user), { online: false, lastSeenAt: null });
    assert.deepEqual((await page(b.session, a.user.id)).peer, { online: false, lastSeenAt: null });
    await ok(call('POST', '/api/block', { to: b.user.id, block: false }, a.session), 'engeli kaldır');
    assert.equal((await convOf(b.session, a.user.id)).user.online, true);
  });

  test('profil (GET /api/user) de çevrimiçi ve son görülmeyi taşır; gizleyen ve kendi profilim hariç', async () => {
    const [a, b] = await Promise.all([signUp('Profil A'), signUp('Profil B')]);
    const prof = async (s, id) => (await ok(call('GET', `/api/user?id=${id}`, null, s), 'profil')).user;
    assert.deepEqual(pick(await prof(a.session, b.user.id)), { online: true, lastSeenAt: null });
    await away(b, 120);
    const seen = await prof(a.session, b.user.id);
    assert.equal(seen.online, false);
    assert.ok(Date.now() - Date.parse(seen.lastSeenAt) > 119 * 60_000, 'son görülme 2 saat önce');
    await privacy(b, { showOnline: false });
    assert.deepEqual(pick(await prof(a.session, b.user.id)), { online: false, lastSeenAt: null }, 'gizleyen görünmez');
    const mine = await prof(a.session, a.user.id);
    assert.ok(!('lastSeenAt' in mine), 'kendi profilimde yok');
  });

  test('liste tek sorguyla okunur: 30 kişilik sohbet listesi de her kişinin durumunu taşır', async () => {
    const a = await signUp('Kalabalık A');
    const others = await Promise.all(Array.from({ length: 30 }, (_, i) => signUp(`Kalabalık ${i}`)));
    for (const o of others) await friends(a, o);
    await Promise.all(others.map((o) => send(o.session, a.user.id, 'Merhaba, tanışalım mı?')));
    await away(others[0], 60);
    await privacy(others[1], { showOnline: false });
    const list = (await ok(call('GET', '/api/conversations', null, a.session), 'sohbetler')).conversations;
    const by = new Map(list.map((c) => [c.user.id, c.user]));
    assert.equal(by.get(others[0].user.id).online, false);
    assert.equal(by.get(others[1].user.id).online, false);
    assert.equal(others.slice(2).every((o) => by.get(o.user.id).online === true), true);
  });
});

const pick = (u) => ({ online: u.online, lastSeenAt: u.lastSeenAt });
