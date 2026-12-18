// Destek'te yapay zekâ (support-ai.mjs, support.mjs) against a real Postgres and a stand-in for the Claude API: off by
// default, only for an app that says so, what is sent and what is never sent, answers with the AI's mark, hand-over to
// staff, races with staff and the person, and the money: the total, the day's and the 190 dollar limits hold with calls
// at once, a call that never answered stays counted, one the API refused doesn't.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';
import { HOLD_REPLY, NANO, costNano, worstNano } from '../support-ai-rules.mjs';

const USAGE = { input_tokens: 4_000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const COST = costNano(USAGE);
const GOOD = 'Ben > Yükleme ekranında bir paket seçip ödemeyi tamamla.';
const answerOf = (o) => ({ stop_reason: 'end_turn', text: JSON.stringify({ karar: 'yanitla', neden: 'genel_soru', yanit: GOOD, ...o }) });

// The Claude API stand-in. `reply(body)` gives { stop_reason, text, usage } or { status, error } or 'hang'; `gate`, when
// set, is waited for before answering.
const seen = [];
let reply = () => answerOf();
let gate = null;
let at = 0;
let most = 0;
const api = http.createServer(async (req, res) => {
  let raw = '';
  for await (const ch of req) raw += ch;
  const body = JSON.parse(raw || '{}');
  seen.push({ method: req.method, url: req.url, headers: req.headers, body });
  at += 1;
  most = Math.max(most, at);
  const a = reply(body);
  if (gate) await gate;
  at -= 1;
  if (a === 'hang') return; // Never answered: the server's own timeout ends it.
  res.setHeader('content-type', 'application/json');
  if (a.status) return res.writeHead(a.status).end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: a.error ?? 'x' } }));
  res.end(
    JSON.stringify({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-haiku-5-5',
      content: [{ type: 'thinking', thinking: 'düşünce', signature: 's' }, { type: 'text', text: a.text ?? '' }],
      stop_reason: a.stop_reason,
      stop_sequence: null,
      usage: a.usage ?? USAGE,
    }),
  );
});
await new Promise((r) => api.listen(0, '127.0.0.1', r));
after(() => {
  api.closeAllConnections();
  api.close();
});

const h = startApi({ ANTHROPIC_API_KEY: 'test-key', SUPPORT_AI_URL: `http://127.0.0.1:${api.address().port}`, SUPPORT_AI_TIMEOUT_MS: '700', ALERT_CACHE_S: '0' });
const { call } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Until `fn` gives something true. */
async function until(fn, what, ms = 5_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`olmadı: ${what}`);
    await wait(25);
  }
}
const person = (name = 'Soran') => h.account(`${name} ${rnd(3)}`);
const open = async (u, body = {}) => (await ok(call('POST', '/api/support/tickets', { category: 'Teknik', text: 'Jeton nasıl yüklenir acaba?', ai: true, ref: rnd(8), ...body }, u.session), 'talep')).ticket;
const mine = async (u, id) => (await ok(call('GET', '/api/support/tickets', null, u.session), 'taleplerim')).tickets.find((t) => t.id === id);
const callsOf = async (id) => (await q('SELECT * FROM support_ai_calls WHERE ticket_id = $1 ORDER BY id', [id])).rows;
/** The calls made on a ticket, once none is running. */
const doneCalls = (id, n = 1) => until(async () => { const r = await callsOf(id); return r.length >= n && r.every((x) => x.outcome) ? r : null; }, `talep ${id} çağrısı`);
const budgetRow = async () => (await q('SELECT spent_nano::bigint AS spent, day_nano::bigint AS day_nano, day FROM support_ai_budget')).rows[0];
const setBudget = (spent, day = 0) => q("UPDATE support_ai_budget SET spent_nano = $1, day_nano = $2, day = (now() AT TIME ZONE 'Europe/Istanbul')::date", [spent, day]);
const answered = (u, id) => until(async () => { const t = await mine(u, id); return t.status === 'answered' ? t : null; }, 'yanıt');
const quiet = async (n) => {
  await wait(250);
  assert.equal(seen.length, n, 'yapay zekâya istek gitmemeli');
};
let staff;
const clean = async () => {
  // A call of the test before may still be settling: its price would land in the budget set here (older ones never answer).
  await until(async () => !(await q("SELECT 1 FROM support_ai_calls WHERE outcome IS NULL AND created_at > now() - interval '2 seconds' LIMIT 1")).rowCount, 'önceki çağrılar bitti');
  reply = () => answerOf();
  gate = null;
  seen.length = 0;
  most = 0;
  await setBudget(0);
};

describe('Destek yapay zekâsı', () => {
  before(async () => {
    staff = await h.account('Destek Personeli', 'moderator');
  });

  test('kapalı gelir: anahtar olsa da talep personelde kalır', async () => {
    const u = await person();
    assert.equal((await ok(call('GET', '/api/support/tickets', null, u.session), 'liste')).ai, false);
    const t = await open(u);
    await quiet(0);
    assert.deepEqual([t.status, t.ai, t.human], ['open', true, false]);
  });

  test('genel soru yanıtlanır: etiketli satır, bildirim, kuyruk, harcama', async () => {
    await h.setLive({ support_ai_on: 1 });
    await clean();
    const u = await person('Ayşe Gizliad');
    assert.equal((await ok(call('GET', '/api/support/tickets', null, u.session), 'liste')).ai, true);
    const t = await open(u, { category: 'Ödeme' });
    const v = await answered(u, t.id);
    assert.deepEqual(v.messages.map((m) => [m.from, m.ai, m.text]), [['support', true, `Yapay zekâ yanıtı: ${GOOD}`]]);
    assert.deepEqual([v.ai, v.human], [true, false]);
    // What was sent: the model, no tools, no sampling fields, the question and nothing about the person.
    assert.equal(seen.length, 1);
    const { body, headers, url } = seen[0];
    assert.equal(url.split('?')[0], '/v1/messages');
    assert.ok(JSON.stringify(headers).includes('test-key'));
    assert.deepEqual([body.model, body.max_tokens, body.output_config.effort, body.tools, body.temperature, body.thinking], ['claude-haiku-5-5', 2_000, 'low', undefined, undefined, undefined]);
    const sent = JSON.stringify(body);
    for (const x of ['Gizliad', u.user.id, t.number, t.id.length > 3 ? t.id : 'yok-yok']) assert.ok(!sent.includes(x), x);
    assert.deepEqual(JSON.parse(body.messages[0].content), { kategori: 'Ödeme', yazisma: [{ kim: 'kullanici', metin: 'Jeton nasıl yüklenir acaba?' }] });
    // Staff see who answered; the queue's 'ai' has it, 'waiting' doesn't.
    const s = (await ok(call('GET', `/api/admin/support/ticket?id=${t.id}`, null, staff.session), 'personel')).ticket;
    assert.deepEqual([s.messages[0].text, s.messages[0].by, s.messages[0].ai], [GOOD, { id: null, name: 'Yapay zekâ' }, true]);
    const list = async (status) => (await ok(call('GET', `/api/admin/support?status=${status}`, null, staff.session), status)).tickets.find((x) => x.id === t.id);
    assert.deepEqual((await list('ai')).last.ai, true);
    assert.ok(await list('answered'));
    assert.equal(await list('waiting'), undefined);
    // The notice says it was the AI, without the text.
    const n = (await q('SELECT * FROM team_notices WHERE target = $1', [u.user.id])).rows;
    assert.equal(n.length, 1);
    assert.equal(n[0].created_by, null);
    assert.ok(n[0].body.includes('yapay zekâdan') && !n[0].body.includes('paket'));
    // The money: exactly what the API says it used.
    const c = (await doneCalls(t.id))[0];
    assert.deepEqual([c.outcome, Number(c.cost_nano), c.tokens_in, c.tokens_out], ['answer', COST, 4_000, 200]);
    const b = await budgetRow();
    assert.deepEqual([Number(b.spent), Number(b.day_nano)], [COST, COST]);
    // The data copy and an older app say it too.
    assert.ok(JSON.stringify(v).includes('Yapay zekâ yanıtı: '));
  });

  test('eski uygulamanın talebi (ai işareti yok) hiç gönderilmez', async () => {
    await clean();
    const u = await person();
    for (const ai of [undefined, false, 'true', 1]) assert.equal((await open(await person(), { ai })).ai, false);
    const t = await open(u, { ai: undefined });
    await ok(call('POST', '/api/support/reply', { id: t.id, text: 'Jeton nasıl yüklenir?' }, u.session), 'yaz');
    await quiet(0);
  });

  test('para sorunu, ceza, fotoğraf, öneri ve yasak kategoriler gönderilmez; talep personele işaretlenir', async () => {
    await clean();
    for (const body of [{ text: 'Ödemem bakiyeme yansımadı, yardım edin' }, { text: 'Neden banlandım anlamadım' }, { category: 'Şikâyet' }, { category: 'Güvenlik' }, { category: 'Moderasyon kararı' }, { feedback: true }]) {
      const u = await person();
      const t = await open(u, body);
      await until(async () => (await mine(u, t.id)).human, JSON.stringify(body));
      assert.equal((await mine(u, t.id)).status, 'open');
      assert.equal((await callsOf(t.id)).length, 0);
    }
    await quiet(0);
  });

  test('telefon, e-posta ve IBAN silinip gönderilir; kayıtta olduğu gibi kalır', async () => {
    await clean();
    const u = await person();
    const text = 'Bana 0532 123 45 67 ya da ali@ornek.com yazın. IBAN TR33 0006 1005 1978 6457 8413 26 nereye girilir?';
    const t = await open(u, { text });
    await answered(u, t.id);
    const sent = JSON.parse(seen[0].body.messages[0].content).yazisma[0].metin;
    for (const x of ['0532', 'ornek.com', 'TR33', '8413']) assert.ok(!sent.includes(x), sent);
    assert.ok(sent.includes('[IBAN]') && sent.includes('[e-posta]') && sent.includes('[numara]'));
    assert.equal((await mine(u, t.id)).text, text);
  });

  test('model personele bırakırsa ya da yanıtı gösterilemezse talep personelde kalır, parası yazılır; genel soruda sessiz kalınmaz', async () => {
    await clean();
    const cases = [
      [answerOf({ karar: 'personele', neden: 'hesaba_ozel', yanit: '' }), 'staff', 'hesaba_ozel'],
      [answerOf({ karar: 'personele', neden: 'bilgide_yok', yanit: '' }), 'staff', 'bilgide_yok'],
      [answerOf({ karar: 'personele', neden: 'para', yanit: '' }), 'staff', 'para'],
      [answerOf({ yanit: 'En az 50.000 elmas gerekir.' }), 'refused', 'number'],
      [answerOf({ yanit: 'Hesabını kontrol ettik, sorun yok.' }), 'refused', 'promise'],
      [answerOf({ yanit: 'https://ornek.com adresine bak' }), 'refused', 'contact'],
      [answerOf({ yanit: '' }), 'refused', 'empty'],
      [{ stop_reason: 'end_turn', text: 'düz yazı' }, 'refused', 'shape'],
      [{ stop_reason: 'refusal', text: '' }, 'refused', 'stop refusal'],
      [{ stop_reason: 'max_tokens', text: '{"karar":"yanitla"' }, 'refused', 'stop max_tokens'],
    ];
    for (const [a, outcome, detail] of cases) {
      reply = () => a;
      const u = await person();
      const t = await open(u);
      const c = (await doneCalls(t.id))[0];
      assert.deepEqual([c.outcome, c.detail, Number(c.cost_nano)], [outcome, detail, COST], detail);
      const v = await until(async () => { const x = await mine(u, t.id); return x.human ? x : null; }, detail);
      // Money, punishment, safety and the account get no word from the AI; the rest a fixed "we'll be back" (HOLD_REPLY).
      const held = !['hesaba_ozel', 'para'].includes(detail);
      assert.deepEqual([v.status, v.messages.map((m) => [m.ai, m.text])], ['open', held ? [[true, `Yapay zekâ yanıtı: ${HOLD_REPLY}`]] : []], detail);
      // It is staff's: writing again asks nothing.
      const n = seen.length;
      await ok(call('POST', '/api/support/reply', { id: t.id, text: 'Jeton nasıl yüklenir?' }, u.session), 'yaz');
      await quiet(n);
    }
    assert.equal(Number((await budgetRow()).spent), COST * cases.length);
  });

  test('personel, kişi ya da kapatma araya girerse yapay zekânın yanıtı yazılmaz', async () => {
    for (const how of ['personel', 'kapat', 'yetkili', 'yeni yazı']) {
      await clean();
      let go;
      gate = new Promise((r) => (go = r));
      const u = await person();
      const t = await open(u);
      await until(() => seen.length === 1, 'istek');
      if (how === 'personel') await ok(call('POST', '/api/admin/support/reply', { id: t.id, text: 'Merhaba, ben bakıyorum' }, staff.session), how);
      if (how === 'kapat') await ok(call('POST', '/api/support/close', { id: t.id }, u.session), how);
      if (how === 'yetkili') await ok(call('POST', '/api/support/human', { id: t.id }, u.session), how);
      if (how === 'yeni yazı') await ok(call('POST', '/api/support/reply', { id: t.id, text: 'Bir de çıkış nasıl yapılır?' }, u.session), how);
      const g = go;
      gate = null;
      g();
      const c = await doneCalls(t.id, how === 'yeni yazı' ? 2 : 1);
      assert.deepEqual([c[0].outcome, Number(c[0].cost_nano)], ['late', COST], how);
      const v = await mine(u, t.id);
      if (how === 'yeni yazı') {
        // Answered once, after reading both.
        assert.deepEqual([c.length, c[1].outcome], [2, 'answer']);
        assert.equal(JSON.parse(seen[1].body.messages[0].content).yazisma.length, 2);
        assert.equal(v.messages.filter((m) => m.ai).length, 1);
      } else assert.ok(v.messages.every((m) => !m.ai), how);
    }
  });

  test('"Yetkiliye aktar": talep kuyruğa döner, yapay zekâ bir daha yazmaz', async () => {
    await clean();
    const u = await person();
    const t = await open(u);
    await answered(u, t.id);
    const [st] = await call('POST', '/api/support/human', { id: t.id }, (await person()).session);
    assert.equal(st, 404);
    for (let i = 0; i < 2; i++) {
      const v = (await ok(call('POST', '/api/support/human', { id: t.id }, u.session), 'aktar')).ticket;
      assert.deepEqual([v.status, v.human], ['reopened', true]);
    }
    const n = seen.length;
    await ok(call('POST', '/api/support/reply', { id: t.id, text: 'Jeton nasıl yüklenir?' }, u.session), 'yaz');
    await quiet(n);
    // Staff's own answer isn't reopened by it, and a closed ticket says what to do.
    await ok(call('POST', '/api/admin/support/reply', { id: t.id, text: 'Buyurun' }, staff.session), 'personel');
    assert.equal((await ok(call('POST', '/api/support/human', { id: t.id }, u.session), 'yine')).ticket.status, 'answered');
    await ok(call('POST', '/api/support/close', { id: t.id }, u.session), 'kapat');
    assert.equal((await call('POST', '/api/support/human', { id: t.id }, u.session))[0], 409);
  });

  test('bir talepte en çok 3 yanıt, bir kişiye günde en çok 10 çağrı', async () => {
    await clean();
    const u = await person();
    const t = await open(u);
    for (let i = 1; i <= 3; i++) {
      await until(async () => (await mine(u, t.id)).messages.filter((m) => m.ai).length === i, `yanıt ${i}`);
      await ok(call('POST', '/api/support/reply', { id: t.id, text: 'Peki çıkış nasıl yapılır?' }, u.session), 'yaz');
    }
    const v = await until(async () => { const x = await mine(u, t.id); return x.human ? x : null; }, 'personele');
    assert.deepEqual([v.status, seen.length], ['reopened', 3]);
    // 7 more calls today on other tickets: the 10th is made, the 11th isn't.
    await q("INSERT INTO support_ai_calls (ticket_id, reserved_nano, cost_nano, outcome) SELECT $1, 1, 1, 'answer' FROM generate_series(1, 6)", [t.id]);
    const t2 = await open(u);
    await answered(u, t2.id);
    const n = seen.length;
    const t3 = await open(u);
    await until(async () => (await mine(u, t3.id)).human, 'günlük sınır');
    await quiet(n);
    // Not counted against someone else.
    const w = await person();
    await answered(w, (await open(w)).id);
  });
});

describe('190 dolar sınırı', () => {
  const total = 190 * NANO;
  test('toplam sınırda talepler aynı anda gelse de harcama sınırı geçmez', async () => {
    await clean();
    // Room for one more call at the dearest price, not for two.
    await setBudget(total - worstNano(60_000) - 1, 0);
    let go;
    gate = new Promise((r) => (go = r));
    const people = await Promise.all(Array.from({ length: 8 }, () => person()));
    await Promise.all(people.map((u) => open(u)));
    await wait(300);
    const held = Number((await budgetRow()).spent);
    assert.ok(held <= total, `${held} > ${total}`);
    gate = null;
    go();
    await until(async () => at === 0, 'bitti');
    await wait(300);
    assert.ok(Number((await budgetRow()).spent) <= total);
    // A total already at the limit: nothing is asked, the app isn't told there is an AI, and the alarm says it.
    await clean();
    await setBudget(total - 1);
    const u = await person();
    const t = await open(u);
    await quiet(0);
    const v = await mine(u, t.id);
    assert.deepEqual([v.status, v.human], ['open', false]);
    assert.equal((await ok(call('GET', '/api/support/tickets', null, u.session), 'liste')).ai, false);
    const admin = await h.account('Yönetici', 'admin');
    const w = (await ok(call('GET', '/api/admin/alerts', null, admin.session), 'alarm')).warnings;
    assert.ok(w.some((x) => x.code === 'support_ai_limit'));
    const s = await ok(call('GET', '/api/admin/support/ai', null, staff.session), 'durum');
    assert.deepEqual([s.on, s.key, s.ready, s.totalFull, s.totalUsd, s.spentUsd], [true, true, false, true, 190, 190]);
  });

  test('ayar 190 doları aşamaz; düşük sınır hemen geçerlidir ve kendiliğinden sıfırlanmaz', async () => {
    await clean();
    const admin = await h.account('Yönetici', 'admin');
    const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
    for (const v of [191, 1000, 0, -1]) {
      const [st] = await call('POST', '/api/admin/live-settings', { changes: { support_ai_total_usd: v }, reason: 'Deneme', baseV: view.v, confirm: true }, admin.session);
      assert.equal(st, 400, String(v));
    }
    await h.setLive({ support_ai_total_usd: 2 });
    await setBudget(2 * NANO - 1, 0);
    const u = await person();
    await open(u);
    await quiet(0);
    // Another day changes nothing about the total.
    await q("UPDATE support_ai_budget SET day = day - 1");
    await open(u);
    await quiet(0);
    await h.setLive({ support_ai_total_usd: null });
    await open(u);
    await until(() => seen.length === 1, 'sınır yükselince');
  });

  test('günlük sınır dolunca durur, ertesi gün (Türkiye saati) sürer', async () => {
    await clean();
    await setBudget(10 * NANO, 5 * NANO - 1);
    const u = await person();
    await open(u);
    await quiet(0);
    await q('UPDATE support_ai_budget SET day = day - 1');
    const t = await open(u);
    await answered(u, t.id);
    await doneCalls(t.id);
    const b = await budgetRow();
    assert.deepEqual([Number(b.spent), Number(b.day_nano)], [10 * NANO + COST, COST]);
  });

  test('yanıtı gelmeyen çağrı en pahalı fiyatıyla harcanmış sayılır', async () => {
    await clean();
    reply = () => 'hang';
    const u = await person();
    const t = await open(u);
    const c = (await doneCalls(t.id))[0];
    assert.deepEqual([c.outcome, c.cost_nano, c.detail], ['unknown', null, 'connection']);
    assert.ok(Number(c.reserved_nano) >= COST);
    assert.equal(Number((await budgetRow()).spent), Number(c.reserved_nano));
    assert.deepEqual([(await mine(u, t.id)).status, seen.length], ['open', 1], 'tekrar denenmez');
  });

  test('okunamayan kullanım da en pahalı fiyatıyla sayılır', async () => {
    await clean();
    reply = () => ({ ...answerOf(), usage: {} });
    const u = await person();
    const t = await open(u);
    const c = (await doneCalls(t.id))[0];
    assert.equal(Number((await budgetRow()).spent), Number(c.reserved_nano));
  });

  test('sunucu hatası (5xx) sayılır; reddedilen istek (4xx) sayılmaz; tekrar denenmez', async () => {
    for (const [status, outcome, counted] of [[500, 'unknown', true], [400, 'error', false], [413, 'error', false]]) {
      await clean();
      reply = () => ({ status });
      const t = await open(await person());
      const c = (await doneCalls(t.id))[0];
      assert.deepEqual([c.outcome, c.detail], [outcome, `status ${status}`]);
      assert.equal(Number((await budgetRow()).spent), counted ? Number(c.reserved_nano) : 0);
      assert.equal(seen.length, 1);
    }
  });

  test('anahtar reddedilir ya da kredi biterse bir saat susar ve alarm verir', async () => {
    for (const a of [{ status: 401 }, { status: 402 }, { status: 400, error: 'Your credit balance is too low to access the API' }]) {
      await clean();
      reply = () => a;
      const u = await person();
      const t = await open(u);
      assert.equal((await doneCalls(t.id))[0].outcome, 'error');
      assert.equal(Number((await budgetRow()).spent), 0);
      await open(u);
      await quiet(1);
      assert.equal((await ok(call('GET', '/api/support/tickets', null, u.session), 'liste')).ai, false);
      const admin = await h.account('Yönetici', 'admin');
      assert.ok((await ok(call('GET', '/api/admin/alerts', null, admin.session), 'alarm')).warnings.some((x) => x.code === 'support_ai_failing'));
      await h.restart();
    }
  });

  test('yoğunluk (429) bir dakika susar, alarm vermez', async () => {
    await clean();
    reply = () => ({ status: 429 });
    const u = await person();
    const t = await open(u);
    await doneCalls(t.id);
    await open(u);
    await quiet(1);
    const admin = await h.account('Yönetici', 'admin');
    assert.ok(!(await ok(call('GET', '/api/admin/alerts', null, admin.session), 'alarm')).warnings.some((x) => x.code === 'support_ai_failing'));
    await h.restart();
  });

  test('yüzlerce ayırma aynı anda: sınır tam tutar, kapananlar geri gelir', async () => {
    await clean();
    // The same functions on the same database, from here, with 200 at once.
    Object.assign(process.env, { ...h.env, POSTGRES_DB: h.env.POSTGRES_DB });
    const { budget, settle } = await import('../support-ai.mjs');
    const { db } = await import('../core.mjs');
    try {
      const u = await person();
      const t = (await q("INSERT INTO support_tickets (user_id, category, body, photos, ref) VALUES ($1, 'Teknik', 'Deneme talebi', '{}', 'deneme-ref') RETURNING id", [u.user.id])).rows[0].id;
      const one = worstNano(20_000);
      // The day's limit (5 dollars) is far; the total has room for exactly 37.
      await setBudget(total - one * 37, 0);
      const held = (await Promise.all(Array.from({ length: 200 }, () => budget(t, one)))).filter(Boolean);
      assert.equal(held.length, 37);
      assert.equal(Number((await budgetRow()).spent), total);
      assert.equal(await budget(t, 1), null);
      // Settled once each, however often it is asked.
      await Promise.all(held.flatMap((id) => [settle(id, COST, { outcome: 'answer' }), settle(id, COST, { outcome: 'answer' })]));
      assert.equal(Number((await budgetRow()).spent), total - one * 37 + COST * 37);
      assert.equal(Number((await budgetRow()).day_nano), COST * 37);
      // The day's limit holds the same way: 5 dollars.
      await setBudget(0, 5 * NANO - one * 5);
      assert.equal((await Promise.all(Array.from({ length: 60 }, () => budget(t, one)))).filter(Boolean).length, 5);
    } finally {
      await db.end();
    }
  });
});

describe('yetki, silinen hesap, anahtar', () => {
  test('harcama ekranını yalnız personel görür', async () => {
    await clean();
    assert.equal((await call('GET', '/api/admin/support/ai', null, (await person()).session))[0], 403);
    assert.equal((await call('GET', '/api/admin/support/ai'))[0], 401);
    const s = await ok(call('GET', '/api/admin/support/ai', null, staff.session), 'durum');
    assert.deepEqual([s.model, s.dailyUsd, s.spentUsd, s.ready], ['claude-haiku-5-5', 5, 0, true]);
    assert.ok(!JSON.stringify(s).includes('test-key'));
  });

  test('aynı anda en çok 2 çağrı', async () => {
    await clean();
    let go;
    gate = new Promise((r) => (go = r));
    const people = await Promise.all(Array.from({ length: 6 }, () => person()));
    const tickets = await Promise.all(people.map((u) => open(u)));
    await wait(300);
    assert.equal(seen.length, 2);
    gate = null;
    go();
    for (const [i, u] of people.entries()) await answered(u, tickets[i].id);
    assert.equal(most, 2);
  });

  test('hesap silinince talep ve yanıtlar gider, harcama kalır; yarıdaki yanıt hiçbir yere yazılmaz', async () => {
    await clean();
    const u = await h.signUp('Silinecek');
    const t = await open({ session: u.session });
    await until(async () => (await callsOf(t.id))[0]?.outcome === 'answer', 'yanıt');
    const spent = Number((await budgetRow()).spent);
    let go;
    gate = new Promise((r) => (go = r));
    await open({ session: u.session });
    await until(() => seen.length === 2, 'ikinci istek');
    await ok(call('DELETE', '/api/me', null, u.session), 'hesabı sil');
    gate = null;
    go();
    await until(async () => Number((await budgetRow()).spent) === spent + COST, 'harcama');
    assert.equal((await q('SELECT 1 FROM support_tickets WHERE user_id = $1', [u.user.id])).rowCount, 0);
    assert.equal((await q('SELECT 1 FROM support_messages WHERE ticket_id = $1', [t.id])).rowCount, 0);
    assert.ok((await q('SELECT count(*)::int AS n FROM support_ai_calls WHERE ticket_id IS NULL')).rows[0].n >= 2);
  });

  test('ajans açmak: istem niyeti ayırır, doğru giriş gider, düğme izin listesinden saklanır', async () => {
    await clean();
    const OPEN = 'Kendi ajansını açmak için Odalar sekmesinin üstündeki Ajans Başvurusu afişine dokun, bilgileri yazıp Başvuruyu gönder de.';
    reply = () => answerOf({ yanit: OPEN, baglanti: 'agency_apply' });
    const u = await person();
    const t = await open(u, { category: 'Ajans', text: 'Ajans açmak istiyorum' });
    const v = await answered(u, t.id);
    assert.deepEqual(v.messages.map((m) => [m.ai, m.action, m.text]), [[true, 'agency_apply', `Yapay zekâ yanıtı: ${OPEN}`]]);
    // The prompt: the opening entry, the joining entry that says it is not opening, the intent rule and the buttons.
    const { body } = seen[0];
    const sys = String(body.system);
    for (const x of ['Ajans nasıl açılır', 'Ajans Başvurusu afişine', 'Bu, kendi ajansını açmak değildir', 'Niyeti karıştırma', 'agency_apply ("Ajans başvurusu yap")'])
      assert.ok(sys.includes(x), x);
    const enumOf = body.output_config.format.schema.properties.baglanti.enum;
    assert.ok(enumOf.includes('yok') && enumOf.includes('agency_apply'));
    assert.ok(enumOf.every((k) => /^[a-z_]+$/.test(k)), 'yalnız anahtar, bağlantı yok');
    assert.ok(body.output_config.format.schema.required.includes('baglanti'));
    // Staff see the button and the list the panel's reply form offers.
    const s = await ok(call('GET', `/api/admin/support/ticket?id=${t.id}`, null, staff.session), 'personel');
    assert.equal(s.ticket.messages[0].action, 'agency_apply');
    assert.deepEqual(s.actions.find((a) => a.key === 'agency_apply'), { key: 'agency_apply', label: 'Ajans başvurusu yap' });
    assert.equal((await q('SELECT action FROM support_messages WHERE ticket_id = $1', [t.id])).rows[0].action, 'agency_apply');
  });

  test('listede olmayan düğme (bağlantı, uydurma anahtar) atılır, yanıt düğmesiz gider', async () => {
    for (const bad of ['https://kotu.example/ajans', '__proto__', 'toString', 'yok', 42]) {
      await clean();
      reply = () => answerOf({ baglanti: bad });
      const u = await person();
      const t = await open(u);
      const v = await answered(u, t.id);
      assert.equal(v.messages[0].action, undefined, String(bad));
      assert.equal((await q('SELECT action FROM support_messages WHERE ticket_id = $1', [t.id])).rows[0].action, null);
    }
  });

  test('yetkili yanıtına izin listesinden düğme ekler; listede olmayan reddedilir', async () => {
    await clean();
    const u = await person();
    const t = await open(u, { ai: false });
    const send = (action, text = 'Ben > Ailem ekranından aileni kurabilirsin.') => call('POST', '/api/admin/support/reply', { id: t.id, text, action }, staff.session);
    for (const bad of ['javascript:alert(1)', 'https://kotu.example', '__proto__', 'AGENCY_APPLY', 7, ['family'], { key: 'family' }]) {
      const [st, j] = await send(bad);
      assert.equal(st, 400, JSON.stringify(bad));
      assert.match(j.error, /düğme/);
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM support_messages WHERE ticket_id = $1', [t.id])).rows[0].n, 0, 'reddedilen yanıt yazılmaz');
    await ok(send('family'), 'düğmeli yanıt');
    await ok(send(null, 'Başka bir sorun olursa yaz.'), 'düğmesiz yanıt');
    await ok(send('', 'Boş düğme düğmesiz sayılır.'), 'boş düğme');
    const v = await mine(u, t.id);
    assert.deepEqual(v.messages.map((m) => m.action ?? null), ['family', null, null]);
  });

  test("8 haneli kendi ID'siyle sorulan genel soru yanıtlanır; ID [ID] olarak gider", async () => {
    await clean();
    reply = () => answerOf({ yanit: 'Kazancın Ben > Gelir ekranındadır.', baglanti: 'income' });
    const u = await person();
    const t = await open(u, { category: 'Kazanç', text: '12345678 benim ID, uygulama hakkında bilgi almak istiyorum yardımcı olur musunuz' });
    const v = await answered(u, t.id);
    assert.deepEqual(v.messages.map((m) => [m.ai, m.action]), [[true, 'income']]);
    const sent = JSON.parse(seen[0].body.messages[0].content).yazisma[0].metin;
    assert.ok(sent.startsWith('[ID] benim ID') && !sent.includes('12345678'), sent);
    assert.ok(String(seen[0].body.system).includes('"[ID]" kişinin kendi kullanıcı ID'));
  });

  test('anahtar yoksa açık olsa da çalışmaz', async () => {
    await clean();
    delete h.env.ANTHROPIC_API_KEY;
    await h.restart();
    const u = await person();
    assert.equal((await ok(call('GET', '/api/support/tickets', null, u.session), 'liste')).ai, false);
    await open(u);
    await quiet(0);
    const s = await ok(call('GET', '/api/admin/support/ai', null, staff.session), 'durum');
    assert.deepEqual([s.on, s.key, s.ready], [true, false, false]);
  });
});
