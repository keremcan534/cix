// Reklam şikâyeti (owners, 16 Dec 2026; ad-reports.mjs): a reported chat line that is another app's ad gives staff a
// warning (GET /api/admin/ad-alerts) and mutes the sender: a direct message at once (the server's own copy), a room
// line once two different people reported the sender inside 10 minutes (room chat isn't stored here). Fake people only.
//   POSTGRES_PASSWORD=… node --test test/ad-reports.test.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { adHit, adInvite, adTermsOf } from '../ad-check.mjs';
import { AD_TERMS } from '../live-registry.mjs';
import { startApi } from './harness.mjs';

const AD = 'Başka uygulama reklamı';

describe('reklam satırı: neye reklam denir', () => {
  const terms = adTermsOf('uygulamaya gel, davet kodu, Örnekapp, apk');
  test('listedeki kelime: ek alsa da, büyük harf ve Türkçe harfle, araya boşluk ve nokta konsa da', () => {
    assert.deepEqual(adHit('Bizim UYGULAMAYA GELİN, daha çok kişi var', terms), { source: 'list', hit: 'uygulamaya gel' });
    assert.deepEqual(adHit('davet kodum 4411 olan yere gelin', terms), { source: 'list', hit: 'davet kodu' });
    assert.deepEqual(adHit('herkes ö r n e k a p p a gelsin', terms), { source: 'list', hit: 'Örnekapp' });
    assert.deepEqual(adHit('o.r.n.e.k.a.p.p indirin', terms), { source: 'list', hit: 'Örnekapp' });
    assert.deepEqual(adHit('apkyı indir', terms), { source: 'list', hit: 'apk' });
  });
  test('iletişim filtresinin yakaladığı da reklam sayılır (kategorisiyle)', () => {
    assert.deepEqual(adHit('wp ye gel 0532 123 45 67', terms), { source: 'filter', hit: 'phone' });
  });
  test('sıradan sohbet, emoji ve adlar reklam değildir; kısa kelime kelimenin ortasında aranmaz', () => {
    for (const s of ['Merhaba nasılsın', 'bugün çok güzel bir gün 🌸🌸', 'Ayşe hanım hoş geldin', 'kapkara bir gece', 'uygulama çok güzel olmuş', '']) assert.equal(adHit(s, terms), null, s);
  });
  test('davet cümlesi: başka uygulamaya çağırır; başka yer, oda ya da telefondaki uygulama değil', () => {
    for (const s of ['Başka bir yer kullanmak istermisin', 'başka uygulamada konuşalım mı', 'bu uygulama dışında görüşelim', 'uygulamayı indirsene', 'başka uygulama var mı kullandığın']) assert.equal(adInvite(s), true, s);
    for (const s of ['başka yere gidelim', 'başka bir yerde mi çalışıyorsun', 'başka odaya geçelim', 'uygulamayı yeni indirdim', 'uygulama dondu', 'başka zaman konuşalım', '']) assert.equal(adInvite(s), false, s);
  });
  test('varsayılan liste hiçbir uygulamanın adını taşımaz, yalnız davet kalıplarını', () => {
    const d = adTermsOf(AD_TERMS);
    assert.ok(d.length >= 5);
    assert.deepEqual(adHit('uygulamayı indir orada buluşalım', d), { source: 'list', hit: 'uygulamayı indir' });
    assert.equal(adHit('odaya gel sohbet edelim', d), null);
  });
});

const h = startApi({ AD_ROOM_REPORTERS: '2', AD_ROOM_WINDOW: '10', AD_MUTE_MINUTES: '60' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, msg = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${msg} ${JSON.stringify(j)}`);
  return j;
};
const rnd = (n) => Math.random().toString(36).slice(2, 2 + n);
const noOf = async (who) => String((await q('SELECT public_no FROM users WHERE id = $1', [who.user.id]))[0].public_no);
const mutes = (who) => q("SELECT s.*, m.include_dm FROM user_sanctions s JOIN user_mute_records m ON m.sanction_id = s.id WHERE s.user_id = $1 AND s.reason_code = 'advertising'", [who.user.id]);
const alerts = (who) => ok(call('GET', '/api/admin/ad-alerts', null, who.session), 'uyarılar');
const reportLine = (who, sender, text, room, reason = AD) => call('POST', '/api/report', { type: 'user', id: sender.user.id, reason, line: { text, room, at: new Date().toISOString() } }, who.session);

let admin, mod, owner, room, dmAd, dmFine, roomAd, r1, r2, r3, staffer;

describe('reklam şikâyeti: uyarı ve otomatik susturma', () => {
  test('hazırlık', async () => {
    [admin, mod, owner, dmAd, dmFine, roomAd, r1, r2, r3, staffer] = await Promise.all(
      ['Yönetici', 'Moderatör', 'Oda Sahibi', 'Yazan Bir', 'Yazan İki', 'Yazan Üç', 'Bildiren Bir', 'Bildiren İki', 'Bildiren Üç', 'Ekip'].map((n) => signUp(n)),
    );
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    await q("UPDATE users SET role = 'moderator' WHERE id = ANY($1)", [[mod.user.id, staffer.user.id]]);
    room = (await ok(call('POST', '/api/rooms', { title: 'Akşam Sohbeti' }, owner.session))).room.id;
  });

  test('özel mesajda reklam: tek şikâyet sunucudaki kopyayla denetlenir, gönderen hemen susturulur', async () => {
    const m = (await ok(call('POST', '/api/messages', { to: r1.user.id, text: 'bizim uygulamaya gel orada daha çok kişi var', ref: rnd(10) }, dmAd.session), 'mesaj')).message;
    await ok(call('POST', '/api/report', { type: 'message', id: String(m.id), reason: AD }, r1.session), 'şikâyet');
    const [s] = await mutes(dmAd);
    assert.ok(s, 'susturuldu');
    assert.equal(s.sanction_type, 'mute_global_text');
    assert.equal(s.include_dm, true);
    assert.equal(s.source, 'auto');
    assert.equal(s.created_role, 'system');
    const ev = await q('SELECT content FROM moderation_evidence WHERE sanction_id = $1', [s.id]);
    assert.equal(ev.length, 1);
    assert.match(ev[0].content, /^Reklam şikâyeti · .* · Özel mesaj · Şikâyet eden \d{8} · "uygulamaya gel"\nbizim uygulamaya gel orada daha çok kişi var$/);
    // Muted: no more direct messages.
    const [st] = await call('POST', '/api/messages', { to: r1.user.id, text: 'merhaba', ref: rnd(10) }, dmAd.session);
    assert.equal(st, 403);

    const a = (await alerts(mod)).alerts.find((x) => x.place === 'dm');
    assert.equal(a.sender.publicNo, await noOf(dmAd));
    assert.equal(a.reporterNo, await noOf(r1));
    assert.deepEqual(a.recipient, { name: 'Bildiren Bir', publicNo: a.reporterNo, deleted: false }, 'kime yazıldığı');
    assert.equal(a.text, 'bizim uygulamaya gel orada daha çok kişi var');
    assert.deepEqual(a.hit, { source: 'list', word: 'uygulamaya gel', label: '"uygulamaya gel"' });
    assert.equal(a.sanction.id, Number(s.id));
    assert.equal(a.waitingFor, 0);
    assert.ok(!JSON.stringify(a).includes(dmAd.user.id), 'kişiler UUID ile verilmez');
  });

  test('özel mesajda reklam yoksa ne uyarı ne susturma', async () => {
    const m = (await ok(call('POST', '/api/messages', { to: r1.user.id, text: 'akşam odaya gelecek misin', ref: rnd(10) }, dmFine.session))).message;
    await ok(call('POST', '/api/report', { type: 'message', id: String(m.id), reason: AD }, r1.session));
    assert.equal((await mutes(dmFine)).length, 0);
    assert.equal((await q('SELECT 1 FROM ad_alerts WHERE sender = $1', [dmFine.user.id])).length, 0);
  });

  test('oda satırı: tek şikâyet yalnız uyarıdır, ikinci farklı kişi şikâyet edince susturulur', async () => {
    await ok(reportLine(r1, roomAd, 'Arkadaşlar davet kodu ile gelin 4411', room), 'ilk');
    // The same reporter again is still one person.
    await ok(reportLine(r1, roomAd, 'Arkadaşlar davet kodu ile gelin 4411', room), 'tekrar');
    assert.equal((await mutes(roomAd)).length, 0, 'tek kişinin sözüyle susturulmaz');
    const roomAdNo = await noOf(roomAd);
    let a = (await alerts(admin)).alerts.filter((x) => x.sender.publicNo === roomAdNo);
    assert.equal(a.length, 1, 'açık şikâyetin tekrarı aynı uyarıdır');
    assert.equal(a[0].waitingFor, 1, 'bir kişi daha şikâyet ederse susturulur');
    assert.equal(a[0].room.title, 'Akşam Sohbeti');
    assert.equal(a[0].recipient, null, 'oda satırının alıcısı odadır');
    assert.equal(a[0].room.ownerNo, await noOf(owner));
    assert.equal(a[0].sanction, null);

    await ok(reportLine(r2, roomAd, 'davet kodu ile gelin 4411', room, 'Spam'), 'ikinci kişi');
    const [s] = await mutes(roomAd);
    assert.ok(s, 'iki farklı kişi: susturuldu');
    assert.equal(s.include_dm, true);
    assert.match(s.internal_note, /10 dakikada 2 farklı kişi/);
    const ev = await q('SELECT content FROM moderation_evidence WHERE sanction_id = $1 ORDER BY id', [s.id]);
    assert.equal(ev.length, 2);
    assert.match(ev[0].content, new RegExp(`Oda sohbeti · Oda ${await noOf(owner)} · Şikâyet eden ${await noOf(r1)} · "davet kodu"`));
    a = (await alerts(admin)).alerts.filter((x) => x.place === 'room' && x.sanction?.id === Number(s.id));
    assert.equal(a.length, 2, 'iki uyarı da susturmaya bağlandı');
    assert.ok(a.every((x) => x.waitingFor === 0));

    // A third report while muted: a warning, no second mute.
    await ok(reportLine(r3, roomAd, 'davet kodu 4411', room));
    assert.equal((await mutes(roomAd)).length, 1);
  });

  test('yönetim şikâyet kuyruğu satırı ve reklam bulgusunu gösterir', async () => {
    const list = await ok(call('GET', '/api/admin/reports?status=open', null, admin.session));
    const r = list.reports.find((x) => x.target.id === roomAd.user.id && x.reporter.id === r2.user.id);
    assert.equal(r.target.line.text, 'davet kodu ile gelin 4411');
    assert.equal(r.target.line.room.title, 'Akşam Sohbeti');
    assert.deepEqual({ ...r.ad, sanctionId: typeof r.ad.sanctionId }, { source: 'list', word: 'davet kodu', sanctionId: 'number' });
  });

  test('yetkili hesap otomatik susturulmaz, uyarı yine düşer', async () => {
    await ok(reportLine(r1, staffer, 'uygulamayı indir', room));
    await ok(reportLine(r2, staffer, 'uygulamayı indir', room));
    assert.equal((await mutes(staffer)).length, 0);
    assert.equal((await q('SELECT 1 FROM ad_alerts WHERE sender = $1', [staffer.user.id])).length, 2);
  });

  test('satır yalnız kişi şikâyetinde, 500 karaktere kadar; kendini şikâyet satır yazmaz', async () => {
    let [st] = await call('POST', '/api/report', { type: 'room', id: room, reason: 'Spam', line: { text: 'x' } }, r1.session);
    assert.equal(st, 400);
    [st] = await call('POST', '/api/report', { type: 'user', id: dmFine.user.id, reason: 'Spam', line: { text: 'a'.repeat(501) } }, r1.session);
    assert.equal(st, 400);
    [st] = await call('POST', '/api/report', { type: 'user', id: dmFine.user.id, reason: 'Spam', line: { text: 'merhaba', room: 'oda' } }, r1.session);
    assert.equal(st, 400);
    await call('POST', '/api/report', { type: 'user', id: r3.user.id, reason: AD, line: { text: 'davet kodu' } }, r3.session);
    assert.equal((await q('SELECT 1 FROM report_lines WHERE sender = $1', [r3.user.id])).length, 0);
  });

  test('panelden eklenen kelime hemen geçerli olur', async () => {
    const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session));
    await ok(call('POST', '/api/admin/live-settings', { changes: { ad_terms: `${AD_TERMS}, Örnekapp` }, reason: 'Test', baseV: view.v, confirm: true }, admin.session), 'kaydet');
    const m = (await ok(call('POST', '/api/messages', { to: r2.user.id, text: 'ornekapp a bekliyorum', ref: rnd(10) }, dmFine.session))).message;
    await ok(call('POST', '/api/report', { type: 'message', id: String(m.id), reason: 'Spam' }, r2.session));
    const [s] = await mutes(dmFine);
    assert.ok(s, 'yeni kelimeyle susturuldu');
  });

  test('uyarılar: panelin sorduğu ?limit=50 ile gelir, sınır dışı sayı 400', async () => {
    const j = await ok(call('GET', '/api/admin/ad-alerts?limit=50', null, admin.session), 'limit=50');
    assert.ok(Array.isArray(j.alerts), JSON.stringify(j).slice(0, 200));
    for (const bad of ['0', '201', 'abc']) assert.equal((await call('GET', `/api/admin/ad-alerts?limit=${bad}`, null, admin.session))[0], 400, bad);
  });

  test('uyarılar yalnız yaptırım görebilene açık', async () => {
    const [st] = await call('GET', '/api/admin/ad-alerts', null, r1.session);
    assert.equal(st, 403);
  });
});

describe('başka uygulamaya davet ve parça parça reklam (19 Dec 2026)', () => {
  let boss, sender, host;
  const say = (from, to, text) => call('POST', '/api/messages', { to: to.user.id, text, ref: rnd(10) }, from.session);
  test('davet cümlesi gider, kimse susturulmaz, yöneticiye bir uyarı düşer; günde bir', async () => {
    [boss, sender, host] = await Promise.all(['Yönetici İki', 'Davet Eden', 'Davet Alan'].map((n) => signUp(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [boss.user.id]);
    await ok(say(sender, host, 'Başka bir yer kullanmak istermisin'), 'davet');
    await ok(say(sender, host, 'başka uygulamada konuşalım mı'), 'ikinci davet');
    const no = await noOf(sender);
    let mine = [];
    for (let i = 0; i < 40 && !mine.length; i++) {
      mine = (await alerts(boss)).alerts.filter((a) => a.hit.source === 'invite' && String(a.sender.publicNo) === no);
      if (!mine.length) await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(mine.length, 1);
    assert.equal(mine[0].text, 'Başka bir yer kullanmak istermisin');
    assert.deepEqual([mine[0].reporterNo, mine[0].sanction, mine[0].place, mine[0].hit.label], [null, null, 'dm', 'başka uygulamaya davet']);
    assert.deepEqual([mine[0].recipient.name, String(mine[0].recipient.publicNo)], ['Davet Alan', await noOf(host)], 'kime yazıldığı');
    assert.ok(!JSON.stringify(mine[0]).includes(host.user.id), 'alıcı UUID ile verilmez');
    assert.equal((await mutes(sender)).length, 0);
  });
  test('sütundan önceki uyarılar: alıcı mesaj kaydından bulunur, mesaj yoksa boş kalır (305)', async () => {
    const [old, gone, other] = await Promise.all(['Eski Davet', 'Mesajı Yok', 'Öteki'].map((n) => signUp(n)));
    const line = 'başka uygulamada konuşalım mı';
    // The same words to someone else the day before and right after: neither is the warning's message.
    const add = (to, at) => q(`INSERT INTO messages (sender, recipient, body, ref, created_at) VALUES ($1,$2,$3,$4, now() - $5::interval)`, [old.user.id, to.user.id, line, rnd(10), at]);
    await add(other, '1 day');
    await add(host, '2 hours');
    await add(other, '1 hour');
    await q(`INSERT INTO ad_alerts (sender, place, hit_source, hit, body, created_at) VALUES ($1,'dm','invite','invite',$3, now() - interval '2 hours'), ($2,'dm','invite','invite',$3, now())`, [old.user.id, gone.user.id, line]);
    const sql = readFileSync(new URL('../migrations/305_ad_alert_recipient.sql', import.meta.url), 'utf8');
    // A reported direct message from before the column, too.
    await q("UPDATE ad_alerts SET recipient = NULL WHERE place = 'dm' AND hit_source = 'list'");
    await h.sql.query(sql);
    await h.sql.query(sql);
    const list = (await alerts(boss)).alerts;
    const of = async (who) => { const no = await noOf(who); return list.find((a) => String(a.sender.publicNo) === no); };
    assert.equal((await of(old)).recipient.name, 'Davet Alan');
    assert.equal((await of(gone)).recipient, null);
    const reported = list.filter((a) => a.place === 'dm' && a.hit.source === 'list');
    assert.ok(reported.length && reported.every((a) => a.recipient.publicNo === a.reporterNo));
    assert.ok(list.filter((a) => a.place === 'room').every((a) => a.recipient === null));
  });
  test('ardından gelen ad engellenir, karşı taraf yazsa da; sıradan mesaj gider', async () => {
    await ok(say(sender, host, 'Uygulama'), 'uygulama');
    for (const [from, to] of [[sender, host], [host, sender]]) {
      const [st, j] = await say(from, to, 'Zili');
      assert.equal(st, 400);
      assert.deepEqual([j.code, j.category], ['contact_blocked', 'social']);
    }
    await ok(say(sender, host, 'peki canım'), 'sıradan');
    const kept = await q("SELECT excerpt FROM contact_refusals WHERE user_id = $1 AND place = 'dm.rival'", [host.user.id]);
    assert.deepEqual(kept.map((x) => x.excerpt), ['Zili'], 'başkasının satırı kaydedilmez');
    const other = await signUp('Başka Biri');
    await ok(say(other, host, 'Zili'), 'uygulama konuşulmamış');
  });
});
