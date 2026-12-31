// "Jetonun hazır" (one-on-one.mjs readyOf, owners 31 Dec 2026) against a real Postgres: a streamer's call the man
// answered without coins ends at once; once he can pay a minute he may tell her "Şimdi müsaitim, arayabilirsin", free,
// once for that call. Nobody else, no other call, never across a block or her message choices, and nothing it writes
// moves money, raises the heart or counts as a message somebody typed.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const pushed = [];
const expo = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c)).on('end', () => {
    const list = [].concat(JSON.parse(b || '[]'));
    pushed.push(...list);
    res.end(JSON.stringify({ data: list.map(() => ({ status: 'ok' })) }));
  });
});
await new Promise((r) => expo.listen(0, '127.0.0.1', r));
after(() => expo.close());

const h = startApi({ AUTO_MUTE_REFUSALS: '0', SPEND_LIMITS: '1', PUSH_ENABLED: '1', PUSH_URL: `http://127.0.0.1:${expo.address().port}/push` });
const { call, signUp } = h;
const q = async (s, p) => (await h.sql.query(s, p)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const topUp = (s, amount = 5000) => ok(call('POST', '/api/wallet/test-topup', { amount, ref: rnd(6) }, s), 'yükleme');
const man = async (name) => {
  const a = await signUp(name);
  await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [a.user.id]);
  return a;
};
/** An approved agency streamer (a woman) with a phone. */
async function streamer(name) {
  const a = await signUp(name);
  await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [a.user.id]);
  const [ag] = await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`K${rnd(3).toUpperCase()}`, `Kıyı ${rnd(3)}`]);
  await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [a.user.id, ag.id]);
  a.token = `ExponentPushToken[${rnd(12)}]`;
  await ok(call('POST', '/api/push/register', { token: a.token, platform: 'android' }, a.session), 'telefon');
  return a;
}
const ring = async (from, to, mode = 'voice') => (await ok(call('POST', '/api/calls', { to: to.user.id, mode, ref: rnd(6) }, from.session), 'arama')).call;
const answer = async (who, id) => (await ok(call('POST', '/api/calls/answer', { id }, who.session), 'cevap')).call;
/** She calls, he answers with no coins: the cut call. */
async function cutCall(star, m, mode = 'voice') {
  const k = await ring(star, m, mode);
  const cut = await answer(m, k.id);
  assert.deepEqual([cut.status, cut.endReason, cut.iPay, cut.minutes], ['ended', 'coins', true, 0]);
  assert.equal(cut.startedAt, cut.endedAt, 'hiç başlamadı');
  return cut;
}
const state = async (who, id) => (await ok(call('GET', `/api/calls/ready?call=${id}`, null, who.session), 'durum')).state;
const tell = (who, id) => call('POST', '/api/calls/ready', { id }, who.session);
const linesOf = (m) => q("SELECT recipient, body, source, ref FROM messages WHERE sender = $1 AND source = 'ready'", [m.user.id]);
const pushesTo = (star) => pushed.filter((p) => [].concat(p.to).includes(star.token) && /Şimdi müsaitim/.test(p.body));
const until = async (fn) => {
  for (let i = 0; i < 80; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('zaman aşımı');
};
const wallets = (...p) => q('SELECT id, coins, diamonds FROM users WHERE id = ANY($1::uuid[]) ORDER BY id', [p.map((x) => x.user.id)]);

describe('Jetonun hazır', () => {
  test('jetonsuz cevaplanan arama: yükleyince bir kez, ücretsiz haber gider; yayıncı yeniden arar', async () => {
    const star = await streamer('Ayşe');
    const m = await man('Can');
    const cut = await cutCall(star, m);
    assert.equal(await state(m, cut.id), 'short', 'jeton yok');
    const [st, j] = await tell(m, cut.id);
    assert.deepEqual([st, j.code], [409, 'insufficient']);
    assert.equal((await linesOf(m)).length, 0);

    await topUp(m.session);
    assert.equal(await state(m, cut.id), 'ready');
    const before = await wallets(star, m);
    const ledger = (await q('SELECT count(*)::int AS n FROM ledger'))[0].n;
    assert.deepEqual(await ok(tell(m, cut.id), 'haber'), { sent: true, replay: false });
    assert.deepEqual(await ok(tell(m, cut.id), 'yeniden'), { sent: true, replay: true });
    assert.equal(await state(m, cut.id), 'sent');
    assert.deepEqual(await linesOf(m), [{ recipient: star.user.id, body: '📞 Şimdi müsaitim, arayabilirsin', source: 'ready', ref: `ready:${cut.id}` }]);
    await until(() => pushesTo(star).length > 0);
    assert.equal(pushesTo(star).length, 1, 'bir bildirim; takipleşmeseler de gelir');
    assert.equal(pushesTo(star)[0].title, 'Can');

    // Nothing moved, nothing earned, no heart, no reply reward.
    assert.deepEqual(await wallets(star, m), before);
    assert.equal((await q('SELECT count(*)::int AS n FROM ledger'))[0].n, ledger);
    assert.equal((await q('SELECT count(*)::int AS n FROM chat_days WHERE lo = $1 OR hi = $1', [m.user.id]))[0].n, 0, 'sıcaklık artmaz');
    assert.equal((await q('SELECT count(*)::int AS n FROM message_holds WHERE payer = $1', [m.user.id]))[0].n, 0);
    // She reads it in the chat, unread, with its source (older apps draw an unknown source as plain text).
    const conv = (await ok(call('GET', '/api/conversations', null, star.session), 'sohbetler')).conversations.find((c) => c.user.id === m.user.id);
    assert.equal(conv.unread, 1);
    const [line] = (await ok(call('GET', `/api/messages?with=${m.user.id}`, null, star.session), 'sohbet')).messages;
    assert.deepEqual([line.source, line.text], ['ready', '📞 Şimdi müsaitim, arayabilirsin']);

    // She calls again and it goes on; that ends the notice for good.
    const again = await answer(m, (await ring(star, m)).id);
    assert.equal(again.status, 'live');
    await ok(call('POST', '/api/calls/end', { id: again.id }, m.session), 'kapat');
  });

  test('aynı anda basılan "Haber ver"ler tek satır yazar', async () => {
    const star = await streamer('Buse');
    const m = await man('Efe');
    const cut = await cutCall(star, m, 'video');
    await topUp(m.session);
    const all = await Promise.all(Array.from({ length: 6 }, () => tell(m, cut.id)));
    assert.deepEqual(all.map(([st]) => st), [200, 200, 200, 200, 200, 200]);
    assert.equal(all.filter(([, j]) => !j.replay).length, 1);
    assert.deepEqual((await linesOf(m)).map((x) => x.body), ['📹 Şimdi müsaitim, arayabilirsin']);
  });

  test('yalnız bu kesilen arama için: yayıncı, yabancı, cevapsız, normal biten, erkeğin kendi araması ve eşleşme olmaz', async () => {
    const star = await streamer('Ceren');
    const m = await man('Ozan');
    const other = await man('Yabancı');
    const cut = await cutCall(star, m);
    await topUp(m.session);
    await topUp(other.session);
    assert.equal(await state(star, cut.id), 'over');
    assert.equal((await tell(star, cut.id))[0], 409);
    assert.equal(await state(other, cut.id), 'over');
    assert.equal((await tell(other, cut.id))[0], 404);
    for (const id of [0, -1, 1.5, 'x', 999999]) assert.equal((await tell(m, id))[0], 404, String(id));
    for (const [what, sql] of [
      ['cevapsız', "UPDATE calls SET status = 'missed', end_reason = 'timeout' WHERE id = $1"],
      ['kapatılan', "UPDATE calls SET status = 'ended', end_reason = 'hangup' WHERE id = $1"],
      ['günlük limit', "UPDATE calls SET end_reason = 'limit' WHERE id = $1"],
      ['eşleşme', "UPDATE calls SET end_reason = 'coins', kind = 'match' WHERE id = $1"],
      ['erkeğin araması', "UPDATE calls SET kind = 'call', caller = callee, callee = caller WHERE id = $1"],
    ]) {
      await q(sql, [cut.id]);
      assert.equal(await state(m, cut.id), 'over', what);
      const [st, j] = await tell(m, cut.id);
      assert.deepEqual([st, j.code], [409, 'ready_over'], what);
    }
    assert.equal((await linesOf(m)).length, 0);
  });

  test('süren aramada jeton bittiyse de olur; bir gün geçtiyse ya da sonra görüştülerse olmaz', async () => {
    const star = await streamer('Derya');
    const m = await man('Kaan');
    const cut = await cutCall(star, m);
    await topUp(m.session);
    // It ran a while before the coins ended.
    await q("UPDATE calls SET started_at = ended_at - interval '3 minutes', minutes = 3 WHERE id = $1", [cut.id]);
    assert.equal(await state(m, cut.id), 'ready');
    await q("UPDATE calls SET created_at = created_at - interval '25 hours', started_at = started_at - interval '25 hours', ended_at = ended_at - interval '25 hours' WHERE id = $1", [cut.id]);
    assert.equal(await state(m, cut.id), 'over', 'bir günden eski');
    await q("UPDATE calls SET created_at = created_at + interval '24 hours', started_at = started_at + interval '24 hours', ended_at = ended_at + interval '24 hours' WHERE id = $1", [cut.id]);
    assert.equal(await state(m, cut.id), 'ready');
    // A call nobody answered since changes nothing; one that was answered does.
    const missed = await ring(star, m);
    await ok(call('POST', '/api/calls/end', { id: missed.id }, star.session), 'vazgeç');
    assert.equal(await state(m, cut.id), 'ready');
    const talk = await answer(m, (await ring(star, m)).id);
    await ok(call('POST', '/api/calls/end', { id: talk.id }, m.session), 'kapat');
    assert.equal(await state(m, cut.id), 'over');
  });

  test('dakikaya bir jeton eksikse ya da günlük limiti yetmiyorsa haber gitmez', async () => {
    const star = await streamer('Elif');
    const m = await man('Mert');
    const cut = await cutCall(star, m, 'video');
    const price = (await q('SELECT price FROM calls WHERE id = $1', [cut.id]))[0].price;
    assert.ok(price > 100, String(price));
    await h.credit(m.user.id, price - 1);
    assert.equal(await state(m, cut.id), 'short', 'bir jeton eksik');
    await h.credit(m.user.id, 1);
    assert.equal(await state(m, cut.id), 'ready');
    // His own daily limit would cut the call again: nothing is said until it lets a minute through.
    await ok(call('POST', '/api/me/spend-limit', { limit: 100 }, m.session), 'limit');
    assert.equal(await state(m, cut.id), 'short', 'günlük limit');
    assert.equal((await tell(m, cut.id))[1].code, 'daily_limit');
    assert.equal((await linesOf(m)).length, 0);
  });

  test('engel, yayıncının mesaj ayarı, erkeğin arama ayarı ve silinen hesap: haber gitmez', async () => {
    const star = await streamer('Figen');
    const m = await man('Tolga');
    const cut = await cutCall(star, m);
    await topUp(m.session);
    const set = (who, patch) => ok(call('PATCH', '/api/me/privacy', patch, who.session), 'gizlilik');
    const closed = async (what) => {
      assert.equal(await state(m, cut.id), 'over', what);
      assert.equal((await tell(m, cut.id))[1].code, 'ready_over', what);
    };
    await q('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [star.user.id, m.user.id]);
    await closed('yayıncı engelledi');
    await q('DELETE FROM blocks');
    await q('INSERT INTO blocks (blocker, blocked) VALUES ($2, $1)', [star.user.id, m.user.id]);
    await closed('erkek engelledi');
    await q('DELETE FROM blocks');
    await set(star, { dmFrom: 'mutual' });
    await closed('yalnız karşılıklı takipten mesaj');
    await set(star, { dmFrom: 'everyone' });
    await set(m, { voiceCalls: false });
    await closed('erkek sesli aramayı kapatmış: arayamaz');
    await set(m, { voiceCalls: true });
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [star.user.id]);
    await closed('silinen hesap');
    await q('UPDATE users SET deleted_at = NULL WHERE id = $1', [star.user.id]);
    assert.equal(await state(m, cut.id), 'ready');

    // "Mesaj bildirimi" kapalı: the line arrives, the phone stays silent.
    await set(star, { messagePush: false });
    await ok(tell(m, cut.id), 'haber');
    assert.equal((await linesOf(m)).length, 1);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(pushesTo(star).length, 0);
  });

  test('uygulamanın dili: bildirim İngilizce telefonda İngilizce', async () => {
    const star = await streamer('Gizem');
    await ok(call('POST', '/api/push/register', { token: star.token, platform: 'android', lang: 'en' }, star.session), 'dil');
    const m = await man('Onur');
    const cut = await cutCall(star, m);
    await topUp(m.session);
    await ok(tell(m, cut.id), 'haber');
    const mine = () => pushed.filter((p) => [].concat(p.to).includes(star.token) && p.title === 'Onur');
    await until(() => mine().length > 0);
    assert.equal(mine()[0].body, "📞 I'm free now, you can call");
  });
});
