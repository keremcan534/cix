// Bildirimler on the server (notices.mjs, migration 181): what notify() sends is kept per person (a follow, a gift, a
// missed call), listed newest first in pages, marked read one by one or all at once; nobody reads or marks anyone
// else's; the kinds that aren't kept (a message, a ringing call) never are; muted types and blocked people are left out
// of the page and the count; a sweep keeps 200 a person and 90 days; a deleted account takes its notices with it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { noticeKept } from '../notices.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', NOTICE_SWEEP_MS: '200', CALL_SWEEP_MS: '200' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const page = (s, query = '') => ok(call('GET', `/api/notices${query}`, null, s.session), 'bildirimler');
/** Waits until `fn` is true (the notice is written right after the request that made it). */
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 30));
  }
  return false;
}
const countOf = async (uid, type) => (await q('SELECT count(*)::int AS n FROM notices WHERE user_id = $1 AND ($2::text IS NULL OR type = $2)', [uid, type ?? null])).rows[0].n;
/** `n` notices for `uid` straight in the table, oldest first (`daysAgo` back), for paging and the sweep. */
const seed = (uid, n, { daysAgo = 0, type = 'event' } = {}) =>
  q(
    `INSERT INTO notices (user_id, type, title, body, data, created_at)
     SELECT $1, $3, 'Etkinlik ' || i, 'Metin', '{}', now() - make_interval(days => $4) + make_interval(secs => i) FROM generate_series(1, $2) i`,
    [uid, n, type, daysAgo],
  );

describe('Bildirimler sunucuda', () => {
  test('hangi türler saklanır', () => {
    for (const type of ['follow', 'gift', 'visit', 'room_invite', 'pk_invite', 'bond', 'family_joined', 'withdrawal', 'support', 'event', 'team', 'invite', 'rocket', 'guard', 'moment', 'level_drop', 'agency_assistant'])
      assert.equal(noticeKept({ type }), true, type);
    assert.equal(noticeKept({ type: 'message', from: 'x' }), false, 'mesajlar Mesajlar’da');
    assert.equal(noticeKept({ type: 'call', call: 1 }), false, 'çalan arama');
    assert.equal(noticeKept({ type: 'call', call: 1, missed: true }), true, 'cevapsız arama kalır');
    assert.equal(noticeKept({ type: 'family_chat' }), false, 'aile sohbeti satırı');
    assert.equal(noticeKept({ type: 'family_chat' }, true), true, 'susturma bildirimi keep ile kalır');
    assert.equal(noticeKept({ type: 'bag' }), false, 'çanta bildirimi yeni uygulamaya gitmez');
    assert.equal(noticeKept({ type: 'follow' }, false), false);
  });

  test('takip ve oda dışı hediye listeye düşer; okundu sayılır', async () => {
    const me = await signUp('Liste Sahibi');
    const fan = await signUp('Hayran');
    await ok(call('POST', '/api/follow', { to: me.user.id }, fan.session), 'takip');
    await h.credit(fan.user.id, 1000);
    await ok(call('POST', '/api/gifts/send', { to: me.user.id, giftId: 'g4', count: 1, ref: rnd(6) }, fan.session), 'hediye');
    assert.ok(await until(async () => (await countOf(me.user.id)) === 2), 'iki bildirim yazıldı');

    const p = await page(me);
    assert.equal(p.unread, 2);
    assert.equal(p.more, false);
    assert.deepEqual(p.notices.map((n) => n.type), ['gift', 'follow'], 'en yenisi önce');
    const [gift, follow] = p.notices;
    assert.equal(follow.title, 'Yeni takipçi');
    assert.equal(follow.body, 'Hayran seni takip etmeye başladı');
    assert.deepEqual(follow.data, { type: 'follow', from: fan.user.id });
    assert.equal(follow.read, false);
    assert.ok(Number.isSafeInteger(follow.id) && follow.id > 0);
    assert.ok(Date.parse(follow.at) > Date.now() - 60_000, 'ne zaman');
    assert.equal(gift.title, 'Hediye geldi');
    assert.equal(gift.data.from, fan.user.id);

    // The sender's own list stays empty: nothing was told to them.
    assert.deepEqual((await page(fan)).notices, []);

    const one = await ok(call('POST', '/api/notices/read', { ids: [follow.id] }, me.session), 'biri okundu');
    assert.equal(one.unread, 1);
    const again = await page(me);
    assert.deepEqual(again.notices.map((n) => n.read), [false, true]);
    // Marking it again changes nothing; a string id works as well.
    assert.equal((await ok(call('POST', '/api/notices/read', { ids: [String(follow.id)] }, me.session), 'yine')).unread, 1);
    assert.equal((await ok(call('POST', '/api/notices/read', { all: true }, me.session), 'hepsi')).unread, 0);
    assert.ok((await page(me)).notices.every((n) => n.read));
  });

  test('mesaj ve çalan arama saklanmaz; cevapsız arama saklanır', async () => {
    const me = await signUp('Arayan Bekleyen');
    const other = await signUp('Yazan');
    // A call needs a mutual follow: the two follows are one notice each.
    await ok(call('POST', '/api/follow', { to: me.user.id }, other.session), 'takip');
    await ok(call('POST', '/api/follow', { to: other.user.id }, me.session), 'geri takip');
    assert.ok(await until(async () => (await countOf(me.user.id)) === 1));
    await ok(call('POST', '/api/messages', { to: me.user.id, text: 'Selam', ref: rnd(6) }, other.session), 'mesaj');
    const { call: k } = await ok(call('POST', '/api/calls', { to: me.user.id, mode: 'voice', ref: rnd(6) }, other.session), 'ara');
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(await countOf(me.user.id), 1, 'mesaj ve çalan arama listede yok');
    // The ring runs out (40 s, here made old): the missed call is a notice.
    await q("UPDATE calls SET created_at = now() - interval '1 minute' WHERE id = $1", [k.id]);
    assert.ok(await until(async () => (await countOf(me.user.id, 'call')) === 1), 'cevapsız arama yazıldı');
    const [n] = (await page(me)).notices;
    assert.equal(n.type, 'call');
    assert.equal(n.title, 'Yazan');
    assert.match(n.body, /^Cevapsız sesli arama/);
    assert.equal(n.data.missed, true);
    assert.deepEqual((await page(me)).notices.map((x) => x.type), ['call', 'follow']);
  });

  test('sayfalar: before ile geriye, limit 1–50', async () => {
    const me = await signUp('Sayfalı');
    await seed(me.user.id, 5);
    const first = await page(me, '?limit=2');
    assert.deepEqual(first.notices.map((n) => n.title), ['Etkinlik 5', 'Etkinlik 4']);
    assert.equal(first.more, true);
    assert.equal(first.unread, 5);
    const second = await page(me, `?limit=2&before=${first.notices[1].id}`);
    assert.deepEqual(second.notices.map((n) => n.title), ['Etkinlik 3', 'Etkinlik 2']);
    assert.equal(second.more, true);
    const last = await page(me, `?limit=2&before=${second.notices[1].id}`);
    assert.deepEqual(last.notices.map((n) => n.title), ['Etkinlik 1']);
    assert.equal(last.more, false);
    assert.equal((await page(me)).notices.length, 5, 'varsayılan sayfa hepsini alır');

    for (const bad of ['?limit=0', '?limit=51', '?limit=abc', '?before=abc', '?before=-1']) {
      const [st] = await call('GET', `/api/notices${bad}`, null, me.session);
      assert.equal(st, 400, bad);
    }
    for (const body of [{}, { ids: [] }, { ids: ['x'] }, { ids: [0] }, { ids: Array.from({ length: 101 }, (_, i) => i + 1) }, { all: 'yes' }]) {
      const [st] = await call('POST', '/api/notices/read', body, me.session);
      assert.equal(st, 400, JSON.stringify(body).slice(0, 40));
    }
    assert.equal((await call('GET', '/api/notices'))[0], 401, 'girişsiz okunmaz');
    assert.equal((await call('POST', '/api/notices/read', { all: true }))[0], 401, 'girişsiz işaretlenmez');
  });

  test('başkasının bildirimini kimse okuyamaz, işaretleyemez', async () => {
    const me = await signUp('Kendi Listesi');
    const other = await signUp('Meraklı');
    const fan = await signUp('Takipçi Biri');
    await ok(call('POST', '/api/follow', { to: me.user.id }, fan.session), 'takip');
    assert.ok(await until(async () => (await countOf(me.user.id)) === 1));
    const [mine] = (await page(me)).notices;
    assert.deepEqual((await page(other)).notices, [], 'başkasının listesi boş');
    assert.deepEqual((await page(other, `?before=${mine.id + 1}`)).notices, [], 'kimliğiyle de gelmez');
    assert.equal((await ok(call('POST', '/api/notices/read', { ids: [mine.id] }, other.session), 'başkasınınki')).unread, 0);
    await ok(call('POST', '/api/notices/read', { all: true }, other.session), 'başkasının hepsi');
    const after = await page(me);
    assert.equal(after.unread, 1, 'benimki hâlâ okunmadı');
    assert.equal(after.notices[0].read, false);
  });

  test('kapatılan türler ve engelli kişi listede ve sayıda yok', async () => {
    const me = await signUp('Seçici');
    const fan = await signUp('Engellenecek');
    const friend = await signUp('Kalan Takipçi');
    await ok(call('POST', '/api/follow', { to: me.user.id }, fan.session), 'takip 1');
    await ok(call('POST', '/api/follow', { to: me.user.id }, friend.session), 'takip 2');
    await seed(me.user.id, 1);
    assert.ok(await until(async () => (await countOf(me.user.id)) === 3));
    assert.equal((await page(me)).unread, 3);

    const muted = await page(me, '?hide=follow,visit');
    assert.deepEqual(muted.notices.map((n) => n.type), ['event']);
    assert.equal(muted.unread, 1);
    assert.equal((await ok(call('POST', '/api/notices/read', { ids: [muted.notices[0].id], hide: ['follow'] }, me.session), 'okundu')).unread, 0);

    await ok(call('POST', '/api/block', { to: fan.user.id, block: true }, me.session), 'engel');
    const p = await page(me);
    assert.deepEqual(p.notices.filter((n) => n.type === 'follow').map((n) => n.data.from), [friend.user.id], 'engellenenin bildirimi gizli');
    assert.equal(p.unread, 1);
    // Blocked the other way round (they blocked me): the same.
    await ok(call('POST', '/api/block', { to: me.user.id, block: true }, friend.session), 'beni engelledi');
    assert.equal((await page(me)).unread, 0);
    const x = await ok(call('GET', '/api/me/export', null, me.session), 'veri kopyası');
    assert.deepEqual(x.notifications.map((n) => n.type), ['event'], 'kopyada da engelli kişininki yok');
  });

  test('en çok 200 bildirim ve 90 gün kalır', async () => {
    const me = await signUp('Kalabalık Liste');
    const other = await signUp('Az Liste');
    await seed(me.user.id, 3, { daysAgo: 100 });
    await seed(me.user.id, 210);
    await seed(other.user.id, 2, { daysAgo: 91 });
    await seed(other.user.id, 1);
    assert.ok(await until(async () => (await countOf(me.user.id)) === 200 && (await countOf(other.user.id)) === 1, 5000), 'süpürme');
    const titles = (await q('SELECT title FROM notices WHERE user_id = $1 ORDER BY id DESC', [me.user.id])).rows.map((x) => x.title);
    assert.equal(titles[0], 'Etkinlik 210', 'en yenileri kalır');
    assert.equal(titles.at(-1), 'Etkinlik 11');
    assert.equal((await page(me, '?limit=50')).unread, 200);
  });

  test('hesabı silinen kişinin listesi ve başkalarına bıraktığı bildirimler gider', async () => {
    const me = await signUp('Kalan Hesap');
    const gone = await signUp('Silinecek Hesap');
    await ok(call('POST', '/api/follow', { to: me.user.id }, gone.session), 'takip');
    await ok(call('POST', '/api/follow', { to: gone.user.id }, me.session), 'geri takip');
    assert.ok(await until(async () => (await countOf(me.user.id)) === 1 && (await countOf(gone.user.id)) === 1));
    await ok(call('DELETE', '/api/me', null, gone.session), 'hesabı sil');
    assert.equal(await countOf(gone.user.id), 0, 'kendi listesi');
    assert.equal(await countOf(me.user.id), 0, 'bıraktığı takip bildirimi');
    // A deleted account gets none any more.
    const third = await signUp('Geç Gelen');
    const [st] = await call('POST', '/api/follow', { to: gone.user.id }, third.session);
    assert.notEqual(st, 200, 'silinmiş hesap takip edilemez');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await countOf(gone.user.id), 0);
  });
});
