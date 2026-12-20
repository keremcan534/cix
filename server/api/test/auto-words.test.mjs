// What staff write in the panel (auto-words.mjs, docs/DIL.md): written in Turkish only, translated once by a stand-in for
// the Claude API, and read by each phone in its language; an app that names none gets the Turkish as before.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const asked = [];
let spoil = false;
const api = http.createServer(async (req, res) => {
  let raw = '';
  for await (const ch of req) raw += ch;
  const list = JSON.parse(JSON.parse(raw).messages[0].content);
  asked.push(...list.map((x) => x.tr));
  const items = list.map((x) => ({ i: x.i, en: spoil ? 'Wrong 999' : `EN ${x.tr}`, az: `AZ ${x.tr}` }));
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: JSON.stringify({ items }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 100, output_tokens: 50 } }));
});
await new Promise((r) => api.listen(0, '127.0.0.1', r));
after(() => {
  api.closeAllConnections();
  api.close();
});
const h = startApi({ ANTHROPIC_API_KEY: 'test-key', SUPPORT_AI_URL: `http://127.0.0.1:${api.address().port}`, AUTO_WORDS_POLL_MS: '150' });
const { call, signUp } = h;
const until = async (fn) => {
  for (let i = 0; i < 80; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  return assert.fail('beklenen olmadı');
};
/** GET as a phone in `lang` (none: an app before languages). */
const read = async (path, session, lang) => (await fetch(`${h.base}${path}`, { headers: { authorization: `Bearer ${session}`, ...(lang ? { 'x-app-lang': lang } : {}) } })).json();

describe('Panelde yazılanların çevirisi', () => {
  let me;
  let boss;
  before(async () => {
    me = await signUp(`Üye ${rnd()}`);
    boss = await signUp(`Ekip ${rnd()}`);
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [boss.user.id]);
  });
  const notice = (title, body, more = {}) => call('POST', '/api/admin/team', { kind: 'update', title, body, ...more }, boss.session);
  const firstOf = async (lang) => (await read('/api/team', me.session, lang)).notices[0];

  test('herkese duyuru iki dile bir kez çevrilir; eski uygulama Türkçesini okur', async () => {
    assert.equal((await notice('Yeni haber 12', 'Bugün 3 yenilik var:\nhttps://similarclub.online'))[0], 200);
    const n = await until(async () => ((x) => x.title.startsWith('EN') && x.body.startsWith('EN') && x)(await firstOf('en')));
    assert.deepEqual([n.title, n.body], ['EN Yeni haber 12', 'EN Bugün 3 yenilik var:\nhttps://similarclub.online']);
    assert.equal((await firstOf('az')).title, 'AZ Yeni haber 12');
    assert.equal((await firstOf()).title, 'Yeni haber 12');
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(asked.filter((t) => t === 'Yeni haber 12').length, 1);
  });

  test('tek kişiye duyuru hiç gönderilmez', async () => {
    assert.equal((await notice('Sana özel bir not', 'Yalnız senin için', { target: me.user.id }))[0], 200);
    await new Promise((r) => setTimeout(r, 800));
    assert.ok(!asked.some((t) => t.includes('özel bir not') || t.includes('senin için')));
    assert.equal((await firstOf('en')).title, 'Sana özel bir not');
  });

  test('sayısı bozulan çeviri gösterilmez', async () => {
    spoil = true;
    assert.equal((await notice('Sınav 45', ''))[0], 200);
    await until(async () => asked.includes('Sınav 45'));
    await new Promise((r) => setTimeout(r, 400));
    assert.equal((await firstOf('en')).title, 'Sınav 45');
    spoil = false;
  });

  test('yeni hediyenin adı katalogda çevrilir ve sürüm büyür; elle çevrilmiş ad sorulmaz', async () => {
    const v = (await read('/api/catalog?gifts=2', me.session)).v;
    await h.sql.query("INSERT INTO custom_gifts (id, name, price, cat, icon_url) VALUES ('a901', 'Uçan Semaver', 10, 'hot', 'https://x.test/a.png'), ('a902', 'Demli Çay', 10, 'hot', 'https://x.test/b.png')");
    const name = async (id, lang) => (await read('/api/catalog?gifts=2', me.session, lang)).gifts.find((g) => g.id === id)?.name;
    await until(async () => (await name('a901', 'en')) === 'EN Uçan Semaver');
    assert.equal(await name('a901'), 'Uçan Semaver');
    assert.equal(await name('a902', 'en'), 'Strong Tea');
    assert.equal(await name('a902', 'az'), 'Tünd Çay');
    assert.ok(!asked.includes('Demli Çay'));
    assert.ok((await read('/api/catalog?gifts=2', me.session)).v > v);
  });
});
