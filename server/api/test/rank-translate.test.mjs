// Oda mesaj çevirisi (rank-translate.mjs): a Kont and above translates a room message with "Çevir"; each translation
// uses one of the day's Rütbe quota once per operation; a cached one, a failed one and a refused one use none; all of
// a day's translations stop at the panel's ceiling; a Vikont has no right. Against a stand-in for Google Cloud
// Translation (without the key: rank-translate-off.test.mjs).
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

// The provider stand-in: answers "[tr] <text>", or 500 while `down`.
const seen = [];
let down = false;
const google = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  const j = JSON.parse(body);
  seen.push({ key: new URL(req.url, 'http://x').searchParams.get('key'), ...j });
  if (down) return res.writeHead(500).end('{}');
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ data: { translations: [{ translatedText: `[tr] ${j.q}`, detectedSourceLanguage: 'en' }] } }));
});
await new Promise((r) => google.listen(0, '127.0.0.1', r));
after(() => google.close());

const h = startApi({ GOOGLE_TRANSLATE_KEY: 'test-key', GOOGLE_TRANSLATE_URL: `http://127.0.0.1:${google.address().port}/v2` });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];
async function member(name, tier) {
  const u = await signUp(name);
  if (tier) {
    await h.credit(u.user.id, PRICE[tier - 1]);
    await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
  }
  return u;
}
const tr = (u, text, opId = `tr-${rnd(8)}`) => call('POST', '/api/translate', { text, place: 'room', opId }, u.session);
const remaining = async (u) => (await ok(call('GET', '/api/ranks/me/privileges', null, u.session), 'haklar')).privileges.find((p) => p.key === 'RANK_ROOM_TRANSLATION').remainingQuota;
let admin;
async function setRule(change) {
  admin ??= await h.account(`Çeviri Yöneticisi ${rnd(3)}`, 'admin');
  const { rev, doc } = await ok(call('GET', '/api/admin/ranks/privileges', null, admin.session), 'matris');
  const d = structuredClone(doc);
  change(d.privileges.RANK_ROOM_TRANSLATION);
  await ok(call('POST', '/api/admin/ranks/privileges/save', { doc: d, rev }, admin.session), 'kaydet');
}

describe('Oda mesaj çevirisi', () => {
  test('Kont çevirir, hak bir azalır; aynı metin önbellekten, hak yemez; aynı işlem iki kez sayılmaz; sağlayıcıya yalnız metin gider', async () => {
    const u = await member('Çeviren Kont', 3);
    assert.equal((await ok(call('GET', '/api/ranks/privilege-matrix', null, u.session), 'matris')).privileges.find((p) => p.key === 'RANK_ROOM_TRANSLATION').soon, false, 'anahtar varken açık');
    assert.equal(await remaining(u), 50);
    const text = `Hello everyone ${rnd(4)}`;
    const a = await ok(tr(u, text, 'op-aaaaaaaa'), 'çevir');
    assert.deepEqual([a.text, a.from, a.cached, a.remaining], [`[tr] ${text}`, 'en', false, 49]);
    assert.deepEqual(Object.keys(seen.at(-1)).sort(), ['format', 'key', 'q', 'target'], 'ad ya da kimlik gitmez');
    assert.deepEqual([seen.at(-1).key, seen.at(-1).target], ['test-key', 'tr']);
    const b = await ok(tr(u, text), 'önbellek');
    assert.deepEqual([b.cached, await remaining(u)], [true, 49]);
    const calls = seen.length;
    const again = `${text} again`;
    await ok(tr(u, again, 'op-bbbbbbbb'), 'ikinci');
    // The same operation again: its own text comes from the cache; another text under it is refused, uses nothing and
    // asks the provider nothing (one operation id is one translation, not a free pass).
    assert.equal((await ok(tr(u, again, 'op-bbbbbbbb'), 'aynı işlem, aynı metin')).cached, true);
    for (let i = 0; i < 3; i++) {
      const [st, j] = await tr(u, `${text} again ${i}!`, 'op-bbbbbbbb');
      assert.deepEqual([st, j.code], [409, 'op_conflict'], 'aynı işlem kimliğiyle başka metin');
      assert.match(j.error, /yeniden dokun/);
    }
    assert.equal(await remaining(u), 48, 'aynı işlem kimliği bir kez');
    assert.equal(seen.length, calls + 1, 'sağlayıcıya yalnız bir kez gider');
  });

  test('sağlayıcı hata verirse hak gitmez; Vikont ve rütbesiz çeviremez; geçersiz istek; kota dolunca durur', async () => {
    const u = await member('Hatalı Kont', 3);
    down = true;
    const failedOp = `tr-${rnd(8)}`;
    try {
      const [st, j] = await tr(u, `Broken ${rnd(4)}`, failedOp);
      assert.deepEqual([st, j.code], [502, 'translate_failed']);
      assert.equal(await remaining(u), 50, 'başarısız çeviri hak yemez');
    } finally {
      down = false;
    }
    // The failed operation's id given back is not a free pass either: another text under it asks no one.
    const before = seen.length;
    const [st0, j0] = await tr(u, `Mended ${rnd(4)}`, failedOp);
    assert.deepEqual([st0, j0.code, seen.length, await remaining(u)], [409, 'op_conflict', before, 50]);
    for (const [who, label] of [[await member('Çevirisiz Vikont', 2), 'Vikont'], [await member('Rütbesiz', 0), 'rütbesiz']]) {
      const [st, j] = await tr(who, 'Hi there');
      assert.deepEqual([st, j.code], [403, 'rank_required'], label);
    }
    assert.equal((await tr(u, ''))[0], 400);
    assert.equal((await tr(u, 'x'.repeat(501)))[0], 400);
    assert.equal((await call('POST', '/api/translate', { text: 'Hi', place: 'family', opId: `tr-${rnd(8)}` }, u.session))[0], 400, 'aile çevirisi metni değil mesajın kimliğini alır (rank-family.test.mjs)');
    assert.equal((await call('POST', '/api/translate', { text: 'Hi', place: 'dm', opId: `tr-${rnd(8)}` }, u.session))[0], 400, 'bilinmeyen yer');
    assert.equal((await call('POST', '/api/translate', { text: 'Hi', place: 'room', opId: 'x' }, u.session))[0], 400);

    await setRule((r) => (r.tiers[2].quota = 2));
    try {
      const k = await member('Az Haklı Kont', 3);
      await ok(tr(k, `One ${rnd(4)}`), 'bir');
      await ok(tr(k, `Two ${rnd(4)}`), 'iki');
      const [st, j] = await tr(k, `Three ${rnd(4)}`);
      assert.deepEqual([st, j.code], [409, 'quota_exhausted']);
      assert.match(j.error, /00:00/);
    } finally {
      await setRule((r) => (r.tiers[2].quota = 50));
    }
  });

  test('aynı anda birçok istek: kota sağlayıcıya sorulmadan önce alınır, fazlası ne sağlayıcıya gider ne günün sınırından yer', async () => {
    await setRule((r) => (r.tiers[2].quota = 1));
    try {
      const k = await member('Yarışan Kont', 3);
      const charsOf = async () => (await h.sql.query('SELECT coalesce(sum(chars), 0)::int AS n FROM translation_daily')).rows[0].n;
      const [calls, chars] = [seen.length, await charsOf()];
      const texts = Array.from({ length: 5 }, (_, i) => `Race ${i} ${rnd(6)}`);
      const out = await Promise.all(texts.map((t) => tr(k, t)));
      assert.deepEqual(out.map(([st]) => st).sort(), [200, 409, 409, 409, 409], JSON.stringify(out.map(([, j]) => j.code)));
      assert.ok(out.filter(([st]) => st === 409).every(([, j]) => j.code === 'quota_exhausted'));
      assert.equal(seen.length, calls + 1, 'sağlayıcıya bir kez');
      assert.equal(await charsOf(), chars + texts[0].length, 'günün sınırından yalnız biri');
      assert.equal(await remaining(k), 0);
    } finally {
      await setRule((r) => (r.tiers[2].quota = 50));
    }
  });

  test('günün toplam sınırı dolunca herkes için durur, hak yemez', async () => {
    const u = await member('Sınırlı Kont', 3);
    await setRule((r) => (r.params.dailyChars = 20));
    try {
      const [st, j] = await tr(u, `This sentence is far too long ${rnd(6)}`);
      assert.deepEqual([st, j.code], [503, 'translate_daily_limit']);
      assert.equal(await remaining(u), 50);
    } finally {
      await setRule((r) => (r.params.dailyChars = 200000));
    }
  });
});

