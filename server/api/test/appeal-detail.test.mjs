// Owners, 16 Dec 2026, on the panel's İtirazlar: "burada neye göre karar vereceğiz, sebep sonuç ilişkisini anlayamıyorum".
// GET /api/admin/appeals/detail?id= gives the decision everything in one answer: the person (public ID, account age),
// the sanction (who gave it, by their ID; a room by its owner's ID), its policy (steps, window, earlier violations),
// what triggered it (the contact filter's lines with what today's filter catches in them, the reports behind it, the
// room) and the person's last 90 days. The list names the person by public ID too.
//   POSTGRES_PASSWORD=… node --test test/appeal-detail.test.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '5', AUTO_MUTE_MINUTES: '60', AUTO_MUTE_WINDOW: '60' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, msg = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${msg} ${JSON.stringify(j)}`);
  return j;
};
const noOf = async (who) => String((await q('SELECT public_no FROM users WHERE id = $1', [who.user.id]))[0].public_no);
const appeal = (who, sanction, text) => ok(call('POST', '/api/sanctions/appeal', { sanction, text }, who.session), 'itiraz');
const detail = (id, who) => ok(call('GET', `/api/admin/appeals/detail?id=${id}`, null, who.session), 'ayrıntı');

let admin, mod, writer, other, owner, room;

describe('itiraz ayrıntısı: karar neye dayanıyor', () => {
  test('hazırlık', async () => {
    [admin, mod, writer, other, owner] = await Promise.all(['Yönetici', 'Moderatör', 'Yazan', 'Diğer', 'Oda Sahibi'].map((n) => signUp(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    await q("UPDATE users SET role = 'moderator' WHERE id = $1", [mod.user.id]);
    room = (await ok(call('POST', '/api/rooms', { title: 'Akşam Sohbeti' }, owner.session))).room.id;
  });

  test('iletişim filtresi susturması: yakalanan metin, bugünkü filtrenin eşleştirdiği kısım, kural', async () => {
    // An old refusal kept without its text, then four with text (one the server's filter wouldn't refuse today).
    await q("INSERT INTO contact_refusals (user_id, category, place, created_at) VALUES ($1, 'phone', 'room.chat', now() - interval '10 minutes')", [writer.user.id]);
    const refuse = (body) => ok(call('POST', '/api/contact/refusals', body, writer.session));
    await refuse({ category: 'phone', place: 'dm', text: 'beni ara 0532 123 45 67 akşam' });
    await refuse({ category: 'social', place: 'room.chat', text: 'insta: ayse_99 yaz bana', room });
    await refuse({ category: 'phone', place: 'dm.sequence', text: '0532\n123\n45\n67' });
    const last = await refuse({ category: 'phone', place: 'room.chat', text: 'her yazdığıma hata veriyor', room });
    assert.equal(last.muted, true, JSON.stringify(last));
    const [s] = await q("SELECT id FROM user_sanctions WHERE user_id = $1 AND reason_code = 'contact_sharing'", [writer.user.id]);
    const a = await appeal(writer, Number(s.id), 'Her yazdığıma hata veriyor, iletişim bilgisi vermiyorum.');

    const list = await ok(call('GET', '/api/admin/appeals', null, mod.session));
    const row = list.appeals.find((x) => x.id === a.appeal.id);
    assert.equal(row.userNo, await noOf(writer), 'liste kişiyi ID ile verir');
    assert.equal(row.sanction.createdBy.name, 'Otomatik sistem');

    const d = await detail(a.appeal.id, mod);
    assert.equal(d.appeal.text, 'Her yazdığıma hata veriyor, iletişim bilgisi vermiyorum.');
    assert.equal(d.user.publicNo, await noOf(writer));
    assert.ok(d.user.createdAt);
    assert.equal(d.sanction.type, 'mute_global_text');
    assert.equal(d.sanction.source, 'auto');
    assert.equal(d.trigger.kind, 'contact_filter');
    assert.deepEqual(d.policy.contactRule, { refusals: 5, windowMinutes: 60, minutes: 60 });
    const lines = d.trigger.contact;
    assert.equal(lines.length, 5);
    // Old line: no text, nothing to check again.
    assert.deepEqual([lines[0].text, lines[0].match, lines[0].stillRefused], [null, null, null]);
    // The number is what is caught; "beni ara" and "akşam" are not part of it.
    const dm = lines[1];
    assert.deepEqual([dm.place, dm.kind, dm.category, dm.stillRefused], ['Özel mesaj', 'Telefon numarası', 'phone', true]);
    assert.equal(dm.text.slice(dm.match.start, dm.match.end).includes('0532 123 45 67'), true, JSON.stringify(dm));
    assert.ok(!dm.text.slice(dm.match.start, dm.match.end).includes('akşam'));
    assert.equal(lines[2].room, await noOf(owner), 'oda sahibinin ID’si');
    assert.equal(lines[3].stillRefused, true, 'parça parça numara');
    // What the app's own filter refused but the server's lets through today: shown as such (likely a false positive).
    assert.deepEqual([lines[4].text, lines[4].stillRefused, lines[4].match], ['her yazdığıma hata veriyor', false, null]);
    // The person's 90 days and appeals.
    assert.equal(d.history.sanctions[0].id, Number(s.id));
    assert.equal(d.history.sanctions[0].appealStatus, 'open');
    assert.deepEqual(d.history.appeals.map((x) => x.status), ['open']);
    // Nobody's server id but the person's own (the panel never shows it either).
    const json = JSON.stringify(d);
    assert.ok(!json.includes(room) && !json.includes(owner.user.id) && !json.includes(mod.user.id));
  });

  test('kanıt satırı yazılmamış eski susturma: o saatteki engeller contact_refusals’tan okunur', async () => {
    const old = await signUp('Eski Kayıt');
    // A mute given before refusalEvidence (evidence is never deleted, so it is written as it was then: no lines), and
    // an older app's room chat refusals with no text before it, the last one with text.
    for (let i = 0; i < 4; i++) await q("INSERT INTO contact_refusals (user_id, category, place, room_id, created_at) VALUES ($1, 'social', 'room.chat', $2, now() - interval '5 minutes')", [old.user.id, room]);
    await q("INSERT INTO contact_refusals (user_id, category, place, excerpt, room_id, created_at) VALUES ($1, 'social', 'room.chat', 'dc oldum yine', $2, now() - interval '1 minute')", [old.user.id, room]);
    const [s] = await q(
      `INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, internal_note, expires_at, is_permanent, status, created_role, source)
       VALUES ($1, 'mute_global_text', 'global', 'contact_sharing', 'İletişim bilgisi', '1 saatte 5 kez', now() + interval '1 hour', false, 'active', 'system', 'auto') RETURNING id`,
      [old.user.id],
    );
    // A refusal from two hours before is outside the rule's window.
    await q("INSERT INTO contact_refusals (user_id, category, place, excerpt, created_at) VALUES ($1, 'phone', 'dm', 'eski satır', now() - interval '2 hours')", [old.user.id]);
    const a = await appeal(old, Number(s.id), 'Her yazdığıma hata veriyor.');
    const d = await detail(a.appeal.id, admin);
    const lines = d.trigger.contact;
    assert.equal(lines.length, 5);
    assert.ok(lines.every((l) => l.fromRefusals && l.place === 'Oda sohbeti' && l.kind === 'Sosyal medya'));
    assert.equal(lines[0].room, await noOf(owner));
    assert.deepEqual(lines.slice(0, 4).map((l) => l.text), [null, null, null, null], 'eski uygulama metni göndermemiş');
    assert.deepEqual([lines[4].text, lines[4].stillRefused], ['dc oldum yine', false], 'bugünkü filtre geçiriyor');
    assert.ok(!lines.some((l) => l.text === 'eski satır'));
  });

  test('oda susturması: oda sahibinin ID’siyle oda, veren, gerekçe; oda sohbeti saklanmaz', async () => {
    const [, r] = await call('POST', '/api/rooms/mute', { room, user: other.user.id, kind: 'text', minutes: 30, reason: 'disruption', description: 'Sohbeti bölüyor' }, owner.session);
    assert.ok(r.sanction, JSON.stringify(r));
    const a = await appeal(other, r.sanction.id, 'Hiçbir şey yazmadım, yanlışlıkla susturuldum.');
    const d = await detail(a.appeal.id, mod);
    assert.equal(d.trigger.kind, 'room');
    assert.equal(d.trigger.roomChatKept, false);
    assert.deepEqual([d.sanction.room.title, d.sanction.room.ownerNo, d.sanction.room.ownerName], ['Akşam Sohbeti', await noOf(owner), 'Oda Sahibi']);
    assert.deepEqual([d.sanction.createdBy.role, d.sanction.createdBy.publicNo], ['room_owner', await noOf(owner)]);
    assert.equal(d.sanction.reasonText, 'Sohbeti bölüyor');
  });

  test('şikâyetlerden gelen: şikâyetler, şikâyet edenlerin ID’si, kademe ve önceki ihlal', async () => {
    const u = await signUp('Şikâyetli');
    const reporters = [];
    for (let i = 0; i < 3; i++) {
      const r = await signUp(`Şikâyetçi ${i}`);
      reporters.push(await noOf(r));
      assert.equal((await call('POST', '/api/report', { type: 'user', id: u.user.id, reason: 'Taciz / hakaret', note: i === 0 ? 'Bana küfretti' : '', lines: [{ text: 'merhaba' }, { text: 'kötü söz', picked: true }] }, r.session))[0], 200);
    }
    const [s] = await q("SELECT id FROM user_sanctions WHERE user_id = $1 AND source = 'auto'", [u.user.id]);
    assert.ok(s, 'otomatik susturma');
    const a = await appeal(u, Number(s.id), 'Ben kimseye küfretmedim, toplu şikâyet ettiler.');
    const d = await detail(a.appeal.id, admin);
    assert.equal(d.trigger.kind, 'reports');
    assert.deepEqual(d.trigger.reports.map((x) => x.reporterNo).sort(), [...reporters].sort());
    assert.equal(d.trigger.reports.find((x) => x.note)?.note, 'Bana küfretti');
    assert.equal(d.trigger.reports[0].reason, 'Taciz / hakaret');
    assert.deepEqual(d.trigger.reports[0].lines.map((l) => [l.place, l.text]), [['room', 'kötü söz']], 'yalnız şikâyet edilen satır');
    assert.equal(d.policy.step, 1);
    assert.equal(d.policy.violationsBefore, 0);
    assert.ok(d.policy.steps.length >= 1 && d.policy.windowDays > 0);
  });

  test('yetki: itiraz inceleme yetkisi olmayan göremez; olmayan itiraz 404', async () => {
    const [, list] = await call('GET', '/api/admin/appeals', null, admin.session);
    const id = list.appeals[0].id;
    assert.equal((await call('GET', `/api/admin/appeals/detail?id=${id}`, null, other.session))[0], 403);
    assert.equal((await call('GET', '/api/admin/appeals/detail?id=999999', null, admin.session))[0], 404);
    assert.equal((await call('GET', '/api/admin/appeals/detail?id=x', null, admin.session))[0], 400);
  });
});
