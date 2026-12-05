// Anlar › Önerilen under load (moments.mjs popularIds): the week's posts are ranked by likes and comments once for
// everyone and kept RANKINGS_CACHE_MS, as Sıralama's boards; each reader's page then leaves out at once what that
// reader may not see (a block either way, a post taken down, a writer banned since). Kept 10 s here, so a busy test
// machine still finishes the steps inside it; moments.test.mjs reads it fresh.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const KEEP_MS = 10_000;
const h = startApi({ RANKINGS_CACHE_MS: String(KEEP_MS), MOMENT_CHARM: '0', AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const popular = async (who, topic) => (await ok(call('GET', `/api/moments?tab=popular${topic ? `&topic=${topic}` : ''}`, null, who.session), 'Önerilen')).moments;
const texts = (list) => list.map((m) => m.text);
/** The posts on a page whatever their order. */
const shown = async (who, topic) => texts(await popular(who, topic)).sort();

describe('Anlar › Önerilen', () => {
  test('herkes için bir kez sıralanır; engel, silinen an ve banlı yazar o okuyana hemen düşer', async () => {
    const names = ['Yazar Bir', 'Yazar İki', 'Yazar Üç', 'Yazar Dört', 'Beğenen 1', 'Beğenen 2', 'Beğenen 3', 'Okuyan'];
    const [w1, w2, w3, w4, f1, f2, f3, reader] = await Promise.all(names.map((n) => signUp(n)));
    const mod = await h.account('Anlar Moderatörü', 'moderator');
    const post = async (w, text, topic) => (await ok(call('POST', '/api/moments', { text, ref: rnd(10), ...(topic && { topic }) }, w.session), 'paylaş')).moment.id;
    const like = (who, id) => ok(call('POST', '/api/moments/like', { id, like: true }, who.session), 'beğen');
    const comment = (who, id) => ok(call('POST', '/api/moments/comment', { id, text: 'Harika', ref: rnd(10) }, who.session), 'yorum');
    const p1 = await post(w1, 'Bir', 'music');
    const p2 = await post(w2, 'İki');
    const p3 = await post(w3, 'Üç', 'music');
    const p4 = await post(w4, 'Dört');
    // A like counts 1, a comment 2: Üç 3 likes, İki one comment, Bir one like, Dört none.
    for (const f of [f1, f2, f3]) await like(f, p3);
    await comment(f1, p2);
    await like(f2, p1);

    const start = Date.now();
    const first = await popular(reader);
    assert.deepEqual(texts(first), ['Üç', 'İki', 'Bir', 'Dört']);
    assert.deepEqual(first.map((m) => [m.likes, m.comments]), [[3, 0], [0, 1], [1, 0], [0, 0]]);

    // A comment would put Dört before İki (2 points each, the newer first); within the kept time the order stays and
    // the counts on the cards are current.
    await comment(f1, p4);
    const kept = await popular(reader);
    assert.ok(Date.now() - start < KEEP_MS, 'bu adımlar saklama süresinde bitmeli');
    assert.deepEqual(texts(kept), ['Üç', 'İki', 'Bir', 'Dört'], 'sıra herkes için bir kez hesaplanır');
    assert.equal(kept[3].comments, 1, 'sayılar güncel');

    // A block, a post its writer took down and a banned writer leave the page at once.
    for (const f of [f2, reader]) await like(f, p4);
    await ok(call('POST', '/api/block', { to: w3.user.id, block: true }, reader.session), 'engelle');
    assert.deepEqual(await shown(reader), ['Bir', 'Dört', 'İki'], 'engellediğimin anı yok');
    assert.deepEqual(await shown(f1), ['Bir', 'Dört', 'Üç', 'İki'], 'engel yalnız engelleyene');
    await ok(call('POST', '/api/moments/delete', { id: p2 }, w2.session), 'kendi anını siler');
    const ban = { user: w1.user.id, type: 'account_ban', minutes: 1440, reason: 'harassment', description: 'Kurallara aykırı davranış', evidence: [{ kind: 'note', content: 'Test kanıtı' }] };
    await ok(call('POST', '/api/admin/sanctions', ban, mod.session), 'banla');
    assert.deepEqual(await shown(f1), ['Dört', 'Üç'], 'silinen an ve banlı yazarın anı hemen düşer');

    // Ranked again once the kept time is over: Dört's comment and likes (4 points) count now.
    await sleep(Math.max(0, start + KEEP_MS + 1000 - Date.now()));
    assert.deepEqual(texts(await popular(f1)), ['Dört', 'Üç']);
    const mine = await popular(reader);
    assert.deepEqual(texts(mine), ['Dört']);
    assert.deepEqual([mine[0].likes, mine[0].comments, mine[0].liked], [2, 1, true]);
    // A topic is ranked on its own: the music posts only (Bir's writer is banned).
    assert.deepEqual(texts(await popular(f1, 'music')), ['Üç']);
    assert.deepEqual(texts(await popular(reader, 'music')), []);
  });

  test('okuyanın gizledikleri ilk sayfayı boşaltsa da sıranın devamından dolar', async () => {
    const top = await signUp('Çok Beğenilen');
    const next = await signUp('Sıradaki');
    const fan = await signUp('Hayran');
    const reader = await signUp('Engelleyen Okuyan');
    // More of top's posts than a page, each liked once; next's posts after them, liked by nobody.
    await h.sql.query(
      `WITH p AS (INSERT INTO moments (author, body, topic, ref) SELECT $1, 'Üstte ' || g, 'travel', 'top-' || g FROM generate_series(1, 60) g RETURNING id)
       INSERT INTO moment_likes (moment, user_id) SELECT id, $2 FROM p`,
      [top.user.id, fan.user.id],
    );
    await h.sql.query(`INSERT INTO moments (author, body, topic, ref) SELECT $1, 'Sonra ' || g, 'travel', 'next-' || g FROM generate_series(1, 5) g`, [next.user.id]);
    await ok(call('POST', '/api/block', { to: top.user.id, block: true }, reader.session), 'engelle');
    assert.deepEqual(texts(await popular(reader, 'travel')), ['Sonra 5', 'Sonra 4', 'Sonra 3', 'Sonra 2', 'Sonra 1'], 'engellediğinin altındakiler gelir');
    const all = await popular(fan, 'travel');
    assert.equal(all.length, 50, 'bir sayfa');
    assert.ok(all.every((m) => m.text.startsWith('Üstte ')), 'beğenilenler önce');
  });
});
