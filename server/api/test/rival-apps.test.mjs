// Rakip uygulama adları (owners, 28 Dec 2026): which app a text names, the default list, and the warning staff get in
// Yaptırımlar › Reklam uyarıları when a message, a room line or any other shown text names one. Made-up people only.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { checkText } from '../contact-filter.mjs';
import { RIVAL_APPS, rivalListOf, rivalsIn } from '../rival-apps.mjs';
import { startApi } from './harness.mjs';

const corpus = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'contact-filter-corpus.json'), 'utf8'));
const inDefault = (s, o) => rivalsIn(s, RIVAL_APPS, o);

describe('hangi uygulama', () => {
  test('adı söyler: eklerle, aralıklı, rakamla ve iki kelimeyle yazılsa da', () => {
    assert.deepEqual(inDefault('ben sugoda yayındayım'), ['Sugo']);
    assert.deepEqual(inDefault('S u g o gel'), ['Sugo']);
    assert.deepEqual(inDefault('sug0 ya gelsene'), ['Sugo']);
    assert.deepEqual(inDefault('süper live de konuşalım'), ['SuperLive']);
    assert.deepEqual(inDefault('4party daha güzel'), ['4Party']);
    assert.deepEqual(inDefault('bigo mu poppo mu'), ['Bigo', 'Poppo']);
  });
  test('gündelik sözcük olan ad yalnız uygulama sözüyle sayılır', () => {
    for (const s of ['okul zili çaldı', 'Layla hoş geldin', 'lama gördüm', 'tango dansı kursu', 'fıstık gibisin', 'yarı yarıya', 'taka tuka', 'hapı yuttuk', 'mira nasılsın', 'monkey d luffy', 'yalla gidelim', 'e çift misiniz', 'you now have it', "haftada ilk 3'e girdik"])
      assert.deepEqual([inDefault(s), checkText(s).ok], [[], true], s);
    assert.deepEqual(inDefault('lama uygulamasını indir'), ['Lama']);
    assert.deepEqual(inDefault('Layla uygulamasına gel'), ['Layla']);
    assert.deepEqual(inDefault("tango'da yayın açıyorum"), ['Tango']);
    assert.deepEqual(inDefault('Zili'), []);
    assert.deepEqual(inDefault('Zili', { appTalk: true }), ['Zili']);
  });
  test('sosyal medya adı rakip değildir', () => {
    for (const s of ['instagramdan yaz', 'whatsapp var mı', 'tiktokta gördüm', 'telegrama gel']) assert.deepEqual(inDefault(s), [], s);
  });
  test('kendi listesi: ekledikleri yakalanır, çıkardıkları yakalanmaz; boş liste kapalıdır', () => {
    assert.deepEqual(rivalsIn('örnek sohbete gelin', 'Örnek Sohbet, Kuşlar*'), ['Örnek Sohbet']);
    assert.deepEqual(rivalsIn('kuşlar uçtu', 'Örnek Sohbet, Kuşlar*'), []);
    assert.deepEqual(rivalsIn('kuşlar uygulamasını indir', 'Örnek Sohbet, Kuşlar*'), ['Kuşlar']);
    assert.deepEqual(rivalsIn('sugoya gel', 'Örnek Sohbet'), []);
    assert.deepEqual(rivalsIn('sugoya gel', ''), []);
  });
});

describe('varsayılan liste', () => {
  const { map } = rivalListOf(RIVAL_APPS);
  test('hepsi okunur, tekrar yok', () => {
    const written = RIVAL_APPS.split(',').map((x) => x.trim());
    assert.equal(map.size, written.length, 'tekrar eden ya da okunamayan ad');
    assert.ok(map.size > 250, String(map.size));
  });
  test('her ad uygulama sözüyle tanınır ve filtre de onu geçirmez', () => {
    const lost = [];
    const passed = [];
    for (const name of map.values()) {
      const s = `${name} uygulamasını indir`;
      if (!inDefault(s).includes(name)) lost.push(name);
      const r = checkText(s);
      if (r.ok) passed.push(name);
    }
    assert.deepEqual([lost, passed], [[], []]);
  });
  test('sıradan metinlerde uyarı çıkmaz', () => {
    const wrong = corpus.allow.map((c) => [c.text, inDefault(c.text)]).filter(([, r]) => r.length);
    assert.deepEqual(wrong, []);
  });
});

const h = startApi();
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, msg = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${msg} ${JSON.stringify(j)}`);
  return j;
};

describe('uyarı', () => {
  let boss;
  before(async () => {
    boss = await signUp('Yönetici Rakip');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [boss.user.id]);
  });
  const rnd = () => `r${Math.random().toString(36).slice(2, 14)}`;
  const say = (from, to, text) => call('POST', '/api/messages', { to: to.user.id, text, ref: rnd() }, from.session);
  const noOf = async (who) => String((await q('SELECT public_no FROM users WHERE id = $1', [who.user.id]))[0].public_no);
  /** The rival warnings about someone, waiting for `n` of them (they are written after the answer). */
  const rivals = async (who, n = 1) => {
    const no = await noOf(who);
    let mine = [];
    for (let i = 0; i < 60; i++) {
      mine = (await ok(call('GET', '/api/admin/ad-alerts?limit=200', null, boss.session), 'uyarılar')).alerts.filter((a) => a.hit.source === 'rival' && String(a.sender.publicNo) === no);
      if (mine.length >= n) break;
      await wait(50);
    }
    return mine;
  };
  const roomOf = async (who, title) => (await ok(call('POST', '/api/rooms', { title }, who.session), 'oda')).room.id;
  const refuse = (who, place, text, extra = {}) => ok(call('POST', '/api/contact/refusals', { category: 'social', place, text, ...extra }, who.session), 'uygulamanın durdurduğu');

  test('gitmeyen özel mesaj: ad, metin, kime ve "gitmedi"; kimse susturulmaz', async () => {
    const [a, b] = await Promise.all([signUp('Yazan Bir'), signUp('Alan Bir')]);
    const [st] = await say(a, b, 'sugoda daha çok kazanıyorum');
    assert.equal(st, 400);
    const [x] = await rivals(a);
    assert.deepEqual([x.place, x.text, x.hit.word, x.hit.label, x.refused, x.reporterNo, x.sanction, x.waitingFor], ['dm', 'sugoda daha çok kazanıyorum', 'Sugo', 'rakip uygulama: Sugo', true, null, null, 0]);
    assert.equal(String(x.recipient.publicNo), await noOf(b));
    assert.equal((await q('SELECT 1 FROM user_sanctions WHERE user_id = $1', [a.user.id])).length, 0);
  });
  // Panel, 30 Dec 2026: "nasıl bilinmiyor?" — the phone stopped the message itself and said nothing of its recipient.
  test('uygulamanın kendi durdurduğu özel mesajda da alıcı yazılır; bozuk ve odadaki alıcı yok sayılır', async () => {
    const [a, b, c, d, e] = await Promise.all(['Yazan Tel', 'Alan Tel', 'Yazan Eski', 'Yazan Bozuk', 'Yazan Oda'].map((n) => signUp(n)));
    await refuse(a, 'dm', 'sugoda haftalık kazanıyordum', { to: b.user.id });
    const [x] = await rivals(a);
    assert.equal(String(x.recipient.publicNo), await noOf(b));
    assert.equal(x.refused, true);
    await refuse(c, 'dm', 'sugoda haftalık kazanıyordum');
    await refuse(d, 'dm', 'sugoda haftalık kazanıyordum', { to: 'u1' });
    await refuse(e, 'room.chat', 'sugoda haftalık kazanıyordum', { to: b.user.id });
    for (const w of [c, d, e]) assert.equal((await rivals(w))[0].recipient ?? null, null);
  });
  test('aynı kişi aynı uygulama için günde bir uyarı; başka uygulama ayrı', async () => {
    const [a, b] = await Promise.all([signUp('Yazan İki'), signUp('Alan İki')]);
    await say(a, b, 'bigoya gel');
    await rivals(a);
    await say(a, b, 'bigo çok güzel');
    await say(a, b, 'poppo da olur');
    const list = await rivals(a, 2);
    assert.deepEqual(list.map((x) => x.hit.word).sort(), ['Bigo', 'Poppo']);
    await wait(200);
    assert.equal((await rivals(a, 2)).length, 2);
  });
  test('oda sohbeti: uygulamanın durdurduğu satır odasıyla gelir; şikâyet sayısına karışmaz', async () => {
    const a = await signUp('Odada Yazan');
    const room = await roomOf(a, 'Deneme Odası');
    await refuse(a, 'room.chat', 'herkes tango uygulamasına gelsin', { room });
    const [x] = await rivals(a);
    assert.deepEqual([x.place, x.hit.word, x.room.title, x.waitingFor, x.refused], ['room', 'Tango', 'Deneme Odası', 0, true]);
    assert.ok(!JSON.stringify(x).includes(room), 'oda UUID ile verilmez');
    await refuse(a, 'room.music', 'Sugo - Akşam Şarkısı', { room });
    await wait(300);
    assert.equal((await rivals(a)).length, 1, 'şarkı adı uyarı olmaz');
  });
  test('arka arkaya "Uygulama" … "Zili"', async () => {
    const [a, b] = await Promise.all([signUp('Yazan Üç'), signUp('Alan Üç')]);
    await ok(say(a, b, 'başka uygulama biliyorum'), 'uygulama');
    const [st] = await say(a, b, 'Zili');
    assert.equal(st, 400);
    const [x] = await rivals(a);
    assert.deepEqual([x.hit.word, String(x.recipient.publicNo)], ['Zili', await noOf(b)]);
  });
  test('panelden eklenen ad: mesaj gider, uyarı gelir; profil yazısında da', async () => {
    const view = await ok(call('GET', '/api/admin/live-settings', null, boss.session), 'ayarlar');
    await ok(call('POST', '/api/admin/live-settings', { changes: { rival_apps: `${RIVAL_APPS}, Örneksohbet` }, reason: 'Test', baseV: view.v, confirm: true }, boss.session), 'kaydet');
    const [a, b, c] = await Promise.all([signUp('Yazan Dört'), signUp('Alan Dört'), signUp('Profil Yazan')]);
    await ok(say(a, b, 'örneksohbette buluşalım'), 'gider');
    const [x] = await rivals(a);
    assert.deepEqual([x.place, x.hit.word, x.refused, String(x.recipient.publicNo)], ['dm', 'Örneksohbet', false, await noOf(b)]);
    await ok(call('PATCH', '/api/me', { bio: 'Örneksohbet çok güzel' }, c.session), 'hakkında');
    assert.deepEqual((await rivals(c)).map((y) => [y.place, y.refused]), [['profile', false]]);
  });
  test('sosyal medya adı, sıradan mesaj ve yetkilinin yazdığı uyarı düşürmez', async () => {
    const [a, b, staff] = await Promise.all([signUp('Yazan Beş'), signUp('Alan Beş'), signUp('Yetkili Beş')]);
    await q("UPDATE users SET role = 'moderator' WHERE id = $1", [staff.user.id]);
    await say(a, b, 'instagramdan yaz');
    await say(a, b, 'selam nasılsın');
    await say(staff, b, 'sugo yazmayın');
    await wait(400);
    assert.deepEqual([(await q("SELECT 1 FROM ad_alerts WHERE sender = ANY($1::uuid[])", [[a.user.id, staff.user.id]])).length], [0]);
  });
  test('rakip uyarısı oda şikâyetinin iki kişisinden biri sayılmaz', async () => {
    const [bad, r1] = await Promise.all([signUp('Odada Reklamcı'), signUp('Şikâyet Eden')]);
    const room = await roomOf(r1, 'Başka Oda');
    await refuse(bad, 'room.chat', 'sugoya gelin', { room });
    await rivals(bad);
    await ok(call('POST', '/api/report', { type: 'user', id: bad.user.id, reason: 'Başka uygulama reklamı', line: { text: 'uygulamaya gel davet kodu 11', room, at: new Date().toISOString() } }, r1.session), 'şikâyet');
    await wait(300);
    assert.equal((await q('SELECT 1 FROM user_sanctions WHERE user_id = $1', [bad.user.id])).length, 0);
  });
});
