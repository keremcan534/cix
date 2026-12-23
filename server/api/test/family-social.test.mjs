// Aile Faz 2 (family-chat.mjs, family-assistant.mjs, family-rooms.mjs) against a real Postgres: answers, pins and
// deletes by rank, announcements, mentions and the unread count, a manager's mute, what an older app still reads,
// Aile Asistanı's lines and their switches, notification choices and the profile's family, linked rooms and the
// members-only gate, staff's view of the chat and its delete.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = (sql, args) => h.sql.query(sql, args);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, re, what = '') => {
  const [st, j] = await p;
  assert.equal(st, status, `${what}: ${st} ${j.error}`);
  if (re) assert.match(j.error, re, what);
  return j;
};
const chat = (s, qs = '') => ok(call('GET', `/api/family/chat?v=2${qs}`, null, s.session), 'sohbet');
const say = (s, body) => call('POST', '/api/family/chat', typeof body === 'string' ? { text: body } : body, s.session);
let easy = null;
/** A family with its leader and `n` members (open join), the founding conditions off. */
async function familyWith(name, n = 0) {
  await (easy ??= h.setLive({ family_found_min_level: 0, family_found_min_days: 0 }));
  const lead = await signUp(`${name} Reis`);
  await h.credit(lead.user.id, 10_000);
  const { family: f } = await ok(call('POST', '/api/families', { name: `${name} ${rnd(3)}`, ref: rnd(6), price: 5000, access: 'open' }, lead.session), 'kur');
  const members = [];
  for (let i = 0; i < n; i++) {
    const m = await signUp(`${name} Üye ${i + 1}`);
    await ok(call('POST', '/api/family/join', { id: f.id }, m.session), 'katıl');
    members.push(m);
  }
  return { f, lead, members };
}

describe('Aile Faz 2', () => {
  test('sohbet: yanıt, etiket, okunmamış, eski uygulama ne görür; asistan karşılar', async () => {
    const { f, lead, members: [a, b] } = await familyWith('Sohbet', 2);
    const first = (await ok(say(lead, 'Herkese merhaba'), 'yaz')).message;
    assert.equal(first.kind, 'text');
    const reply = (await ok(say(a, { text: 'Merhaba Reis!', replyTo: first.id, mentions: [lead.user.id, 'yabancı'] }), 'yanıt')).message;
    assert.deepEqual(reply.replyTo, { id: first.id, name: lead.user.name, text: 'Herkese merhaba' });
    assert.deepEqual(reply.mentions, [lead.user.id], 'yalnız ailedekiler etiketlenir');
    // "@Name" of a member isn't a social media handle for the contact filter; "@hesap" of nobody in the family still is.
    const tagged = (await ok(say(a, { text: `@${lead.user.name} bakar mısın`, mentions: [lead.user.id] }), '@isim')).message;
    assert.equal(tagged.text, `@${lead.user.name} bakar mısın`, 'satır @ ile kalır');
    await refused(say(a, '@ayse.insta yaz bana'), 400, /sosyal medya/, 'aile dışı @hesap');
    const v2 = await chat(b);
    // Aile Asistanı greeted both newcomers (not the founder): its lines have no author.
    const welcomes = v2.messages.filter((m) => m.kind === 'assistant' && m.about === 'welcome');
    assert.equal(welcomes.length, 2);
    assert.equal(welcomes[0].author, null);
    assert.match(welcomes[0].text, /aileye katıldı/);
    assert.equal(v2.unread, v2.messages.length, 'b hiçbirini okumadı');
    // Mesajlar's Aile sohbeti row asks only for the count (app lib/live/family chatUnread): no lines come with it.
    const count = await ok(call('GET', `/api/family/chat?v=2&after=${Number.MAX_SAFE_INTEGER}`, null, b.session), 'yalnız sayı');
    assert.deepEqual([count.messages, count.unread], [[], v2.unread]);
    assert.equal((await ok(call('POST', '/api/family/chat/read', { id: tagged.id }, b.session), 'oku')).unread, 0);
    // An older app: only lines with an author, its own fields.
    const old = await ok(call('GET', '/api/family/chat', null, b.session), 'eski');
    assert.deepEqual(old.messages.map((m) => m.text), ['Herkese merhaba', 'Merhaba Reis!', `@${lead.user.name} bakar mısın`]);
    assert.deepEqual(Object.keys(old.messages[0]).sort(), ['author', 'createdAt', 'id', 'text']);
    await refused(say(a, { replyTo: 999999999, text: 'x' }), 404, /Yanıtlanan mesaj/);
    await refused(say(a, ''), 400, /boş olamaz/);
    const outsider = await signUp('Dışarıdaki');
    await refused(call('GET', '/api/family/chat?v=2', null, outsider.session), 403, /Bir ailede değilsin/);
    assert.equal((await ok(call('GET', '/api/family', null, lead.session), 'aile')).unread >= 0, true);
    void f;
  });

  test('duyuru ve sabitleme yetkiyle; en eski sabit iner; silme rütbeyle', async () => {
    const { f, lead, members: [a, b, c] } = await familyWith('Duyuru', 3);
    await ok(call('POST', '/api/family/rank', { userId: a.user.id, rank: 'yonetici' }, lead.session), 'yönetici');
    await refused(say(b, { text: 'Benim duyurum', announce: true }), 403, /Duyuru yazmaya/);
    const ann = (await ok(say(a, { text: 'Cuma 21:00 karaoke', announce: true }), 'duyuru')).message;
    assert.equal(ann.kind, 'announcement');
    assert.equal(ann.pinned, true);
    assert.equal((await ok(call('GET', `/api/family?id=${f.id}`, null, b.session), 'aile')).family.announcement, 'Cuma 21:00 karaoke', 'eski uygulamalar da görür');
    // Four pins with a limit of three: the oldest steps down.
    const lines = [];
    for (const t of ['Bir', 'İki', 'Üç']) lines.push((await ok(say(b, t), 'yaz')).message);
    for (const m of lines) await ok(call('POST', '/api/family/chat/pin', { id: m.id, pin: true }, a.session), 'sabitle');
    const pins = (await chat(b)).pins.map((m) => m.text);
    assert.deepEqual(pins, ['Üç', 'İki', 'Bir'], 'en eski (duyuru) indi');
    await refused(call('POST', '/api/family/chat/pin', { id: lines[0].id, pin: false }, c.session), 403, /Duyuru yazmaya/);
    // Deleting: my own any time; a manager a lower rank's; nobody an equal or higher one's.
    const mine = (await ok(say(c, 'Yanlış yazdım'), 'yaz')).message;
    await ok(call('POST', '/api/family/chat/delete', { id: mine.id }, c.session), 'kendi mesajı');
    const del = (await chat(b)).messages.find((m) => m.id === mine.id);
    assert.deepEqual([del.deleted, del.text], [true, '']);
    assert.equal((await ok(call('GET', '/api/family/chat', null, b.session), 'eski')).messages.some((m) => m.id === mine.id), false, 'eski uygulamada silinen yok');
    await refused(call('POST', '/api/family/chat/delete', { id: ann.id }, b.session), 403, /susturma ve silme için rütben yetmiyor/);
    await ok(call('POST', '/api/family/chat/delete', { id: lines[1].id }, a.session), 'yönetici üyenin mesajını siler');
    const leadLine = (await ok(say(lead, 'Reisin sözü'), 'yaz')).message;
    await refused(call('POST', '/api/family/chat/delete', { id: leadLine.id }, a.session), 403, /rütbesi seninkinden aşağıda değil/);
    const manage = await ok(call('GET', '/api/family/log?scope=manage', null, a.session), 'yönetim kaydı');
    assert.ok(manage.entries.some((e) => e.kind === 'chat_deleted'));
  });

  test('aile içi susturma: süre, rütbe, kaldırma', async () => {
    const { lead, members: [a, b] } = await familyWith('Sustur', 2);
    await ok(call('POST', '/api/family/rank', { userId: a.user.id, rank: 'yonetici' }, lead.session), 'yönetici');
    await refused(call('POST', '/api/family/mute', { userId: lead.user.id, hours: 2 }, a.session), 403, /susturamazsın/);
    await refused(call('POST', '/api/family/mute', { userId: b.user.id, hours: 9999 }, a.session), 400, /1 ile 168 saat/);
    const m = await ok(call('POST', '/api/family/mute', { userId: b.user.id, hours: 2, reason: 'Spam' }, a.session), 'sustur');
    assert.ok(new Date(m.until) > new Date(Date.now() + 3600_000));
    const r = await refused(say(b, 'Sesim çıkmıyor'), 403, /susturuldun/);
    assert.equal(r.code, 'family_muted');
    assert.ok((await chat(b)).mutedUntil);
    await ok(call('POST', '/api/family/unmute', { userId: b.user.id }, a.session), 'kaldır');
    await ok(say(b, 'Geri döndüm'), 'yazar');
  });

  test('susturma kaldırma: kimse kendi susturmasını, üstünün verdiğini ya da üstündekinin susturmasını kaldıramaz', async () => {
    const { lead, members: [a, b, c] } = await familyWith('Kaldır', 3);
    await ok(call('POST', '/api/family/rank', { userId: a.user.id, rank: 'yonetici' }, lead.session), 'yönetici');
    await ok(call('POST', '/api/family/rank', { userId: c.user.id, rank: 'yonetici' }, lead.session), 'ikinci yönetici');
    // The Reis mutes a manager: the manager can't lift it on themself.
    await ok(call('POST', '/api/family/mute', { userId: a.user.id, hours: 2 }, lead.session), 'reis susturur');
    await refused(call('POST', '/api/family/unmute', { userId: a.user.id }, a.session), 403, /Kendi susturmanı/);
    await refused(say(a, 'Hâlâ susturulmuşum'), 403, /susturuldun/);
    // Nor can another manager (same rank as the muted one).
    await refused(call('POST', '/api/family/unmute', { userId: a.user.id }, c.session), 403, /rütbesi seninkinden aşağıda değil/);
    // The Reis mutes a plain member: a manager can't undo the Reis's mute.
    await ok(call('POST', '/api/family/mute', { userId: b.user.id, hours: 2 }, lead.session), 'reis üyeyi susturur');
    await refused(call('POST', '/api/family/unmute', { userId: b.user.id }, c.session), 403, /senden yetkili biri/);
    // The Reis lifts anything; a manager lifts their own mute on a member.
    await ok(call('POST', '/api/family/unmute', { userId: b.user.id }, lead.session), 'reis kaldırır');
    await ok(call('POST', '/api/family/mute', { userId: b.user.id, hours: 2 }, c.session), 'yönetici susturur');
    await ok(call('POST', '/api/family/unmute', { userId: b.user.id }, c.session), 'kendi verdiğini kaldırır');
    await ok(call('POST', '/api/family/unmute', { userId: a.user.id }, lead.session), 'reis yöneticinin susturmasını kaldırır');
    await ok(say(a, 'Geri döndüm'), 'yazar');
  });

  test('asistan: rütbe ve reis mesajları, kapatılabilir; seviye ve dağıtma satırları', async () => {
    const { f, lead, members: [a, b] } = await familyWith('Asistan', 2);
    await ok(call('POST', '/api/family/rank', { userId: a.user.id, rank: 'yardimci' }, lead.session), 'yardımcı');
    let lines = (await chat(b)).messages.filter((m) => m.kind === 'assistant');
    assert.ok(lines.some((m) => m.about === 'rank' && /artık Reis Yardımcısı/.test(m.text)), JSON.stringify(lines));
    await ok(call('POST', '/api/family/rank', { userId: a.user.id, rank: 'uye' }, lead.session), 'indir');
    assert.equal((await chat(b)).messages.filter((m) => m.about === 'rank').length, 1, 'rütbe indirmek duyurulmaz');
    // Switched off and words changed in Canlı ayarlar.
    await h.setLive({ family_assistant_off: ['rank'], family_assistant_leader: '🌟 {ad} artık başımızda!' });
    await ok(call('POST', '/api/family/rank', { userId: b.user.id, rank: 'kidemli' }, lead.session), 'kıdemli');
    assert.equal((await chat(b)).messages.filter((m) => m.about === 'rank').length, 1, 'kapalı tür yazılmaz');
    await ok(call('POST', '/api/family/transfer', { userId: a.user.id }, lead.session), 'devir');
    await ok(call('POST', '/api/family/transfer/answer', { accept: true }, a.session), 'kabul');
    lines = (await chat(b)).messages.filter((m) => m.about === 'leader');
    assert.equal(lines.at(-1).text, `🌟 ${a.user.name} artık başımızda!`);
    await h.setLive({ family_assistant_off: null, family_assistant_leader: null });
    const staff = await h.account('Ayarcı', 'admin');
    await refused(h.call('POST', '/api/admin/live-settings', { changes: { family_assistant_level: 'Lv.{seviye} {bilinmeyen}' }, reason: 'x', baseV: 0, confirm: true }, staff.session), 400);
    // A level reached: one line from the minute's count (the first count only remembers it). The family is counted
    // first (its row and level), then the gift makes it Lv.2 at a later count.
    for (let i = 0; i < 50 && !(await q('SELECT level FROM family_stats WHERE family_id = $1 AND level = 1', [f.id])).rowCount; i++) {
      await call('POST', '/api/admin/families/recount', {}, staff.session);
      await new Promise((r) => setTimeout(r, 100));
    }
    await h.credit(b.user.id, 5_000);
    await ok(call('POST', '/api/gifts/send', { to: a.user.id, giftId: 'g5', count: 5, ref: rnd(6) }, b.session), 'hediye');
    let level = [];
    for (let i = 0; i < 50 && !level.length; i++) {
      await new Promise((r) => setTimeout(r, 200));
      level = (await chat(b)).messages.filter((m) => m.about === 'level');
    }
    assert.match(level[0]?.text ?? '', /Ailemiz Lv\.2 oldu/);
    // Disbanding writes a system line, taking it back another.
    await ok(call('POST', '/api/family/disband', { name: f.name }, a.session), 'dağıt');
    await ok(call('POST', '/api/family/disband/cancel', {}, a.session), 'vazgeç');
    assert.deepEqual((await chat(b)).messages.filter((m) => m.kind === 'system').map((m) => m.about), ['disband', 'disband']);
  });

  test('bildirim tercihleri ve profilde aile', async () => {
    const { f, lead, members: [a] } = await familyWith('Tercih', 1);
    assert.deepEqual((await ok(call('GET', '/api/family/prefs', null, a.session), 'tercih')).prefs, { chat: 'mentions', announcements: true, assistant: true, showOnProfile: true });
    await refused(call('POST', '/api/family/prefs', { chat: 'hepsi' }, a.session), 400);
    const p = await ok(call('POST', '/api/family/prefs', { chat: 'off', showOnProfile: false }, a.session), 'kaydet');
    assert.deepEqual(p.prefs, { chat: 'off', announcements: true, assistant: true, showOnProfile: false });
    assert.equal((await ok(call('GET', `/api/user?id=${a.user.id}`, null, lead.session), 'profil')).family, null, 'gizli');
    assert.equal((await ok(call('GET', `/api/user?id=${a.user.id}`, null, a.session), 'kendi profili')).family.id, f.id, 'kendisi görür');
    const shown = (await ok(call('GET', `/api/user?id=${lead.user.id}`, null, a.session), 'reisin profili')).family;
    assert.deepEqual([shown.rank, shown.level, typeof shown.since], ['reis', 1, 'string']);
  });

  test('aile odaları: bağlama, yalnız üyelere giriş, oda çipi, çözme', async () => {
    const { f, lead, members: [a] } = await familyWith('Oda', 1);
    const outsider = await signUp('Misafir');
    const { room } = await ok(call('POST', '/api/rooms', { title: 'Aile Masası' }, a.session), 'oda');
    const { room: other } = await ok(call('POST', '/api/rooms', { title: 'Yabancı Oda' }, outsider.session), 'başka oda');
    await refused(call('POST', '/api/family/rooms/link', { room: room.id, kind: 'uyeler' }, a.session), 403, /Aile odası bağlamaya/, 'üye rütbesi yetmez');
    await ok(call('POST', '/api/family/rank', { userId: a.user.id, rank: 'yonetici' }, lead.session), 'yönetici');
    await refused(call('POST', '/api/family/rooms/link', { room: other.id }, a.session), 403, /kendi odanı/);
    await refused(call('POST', '/api/family/rooms/link', { room: room.id, kind: 'gizli' }, a.session), 400);
    const linked = await ok(call('POST', '/api/family/rooms/link', { room: room.id, kind: 'uyeler' }, a.session), 'bağla');
    assert.deepEqual(linked.rooms.map((r) => [r.title, r.kind, r.linked]), [['Aile Masası', 'uyeler', true]]);
    assert.deepEqual((await ok(call('GET', '/api/family/rooms', null, a.session), 'odalar')).mine, { id: room.id, title: 'Aile Masası', linked: 'here' }, 'kendi odam');
    assert.equal((await ok(call('GET', '/api/family/rooms', null, lead.session), 'reis')).mine, null, 'odası olmayan');
    await refused(call('GET', `/token?room=oda-${room.id}`, null, outsider.session), 403, /yalnız .* ailesinin üyelerine açık/);
    await ok(call('GET', `/token?room=oda-${room.id}`, null, lead.session), 'üye girer');
    const list = await ok(call('GET', '/api/rooms', null, outsider.session), 'odalar');
    const card = list.rooms.find((r) => r.id === room.id);
    assert.deepEqual([card.family.id, card.family.membersOnly], [f.id, true]);
    await ok(call('POST', '/api/family/rooms/unlink', { room: room.id }, lead.session), 'reis çözer');
    await ok(call('GET', `/token?room=oda-${room.id}`, null, outsider.session), 'artık herkes');
  });

  test('aile odası sahibinin üyeliğiyle biter: çıkarılınca, ayrılınca, aile kapanınca; sahibi kendi odasını her yerden çözer', async () => {
    const A = await familyWith('Eski Ev', 1);
    const [o] = A.members;
    const guest = await signUp('Kapıdaki');
    await ok(call('POST', '/api/family/rank', { userId: o.user.id, rank: 'yonetici' }, A.lead.session), 'yönetici');
    const { room } = await ok(call('POST', '/api/rooms', { title: 'Taşınan Oda' }, o.session), 'oda');
    const gate = (what) => refused(call('GET', `/token?room=oda-${room.id}`, null, guest.session), 403, /yalnız .* ailesinin üyelerine açık/, what);
    const open = (what) => ok(call('GET', `/token?room=oda-${room.id}`, null, guest.session), what);
    const links = async (id = room.id) => (await q('SELECT family_id FROM family_rooms WHERE room_id = $1', [id])).rows.map((x) => Number(x.family_id));
    await ok(call('POST', '/api/family/rooms/link', { room: room.id, kind: 'uyeler' }, o.session), 'bağla');
    await gate('bağlıyken');
    // Put out of the family: the link and its gate go with them; the family no longer lists the room.
    await ok(call('POST', '/api/family/kick', { userId: o.user.id }, A.lead.session), 'çıkar');
    await open('çıkarılınca kapı açık');
    assert.deepEqual(await links(), []);
    assert.equal((await ok(call('GET', '/api/family/rooms', null, A.lead.session), 'liste')).rooms.some((r) => r.id === room.id), false);
    // In a new family they link it there.
    const B = await familyWith('Yeni Ev');
    await ok(call('POST', '/api/family/join', { id: B.f.id }, o.session), 'katıl');
    await ok(call('POST', '/api/family/rank', { userId: o.user.id, rank: 'yonetici' }, B.lead.session), 'yönetici');
    await ok(call('POST', '/api/family/rooms/link', { room: room.id, kind: 'uyeler' }, o.session), 'yeni aileye bağla');
    // A link left behind by an older server, to a family they are no longer in: theirs to take off from anywhere.
    await q('UPDATE family_rooms SET family_id = $1 WHERE room_id = $2', [A.f.id, room.id]);
    const un = await ok(call('POST', '/api/family/rooms/unlink', { room: room.id }, o.session), 'sahibi çözer');
    assert.ok(Array.isArray(un.rooms), 'eski uygulamanın okuduğu liste');
    assert.deepEqual(await links(), []);
    await open('çözülünce');
    // Leaving: the same.
    await ok(call('POST', '/api/family/rooms/link', { room: room.id, kind: 'uyeler' }, o.session), 'yeniden bağla');
    await gate('yeniden bağlı');
    await ok(call('POST', '/api/family/leave', {}, o.session), 'ayrıl');
    assert.deepEqual(await links(), []);
    await open('ayrılınca');
    // The family closes (disbanded): its members' rooms are free to be linked elsewhere.
    const C = await familyWith('Kapanan Ev', 1);
    const [m] = C.members;
    await ok(call('POST', '/api/family/rank', { userId: m.user.id, rank: 'yonetici' }, C.lead.session), 'yönetici');
    const { room: mRoom } = await ok(call('POST', '/api/rooms', { title: 'Kapanan Oda' }, m.session), 'oda');
    await ok(call('POST', '/api/family/rooms/link', { room: mRoom.id }, m.session), 'bağla');
    await ok(call('POST', '/api/family/disband', { name: C.f.name }, C.lead.session), 'dağıt');
    await q("UPDATE families SET disband_at = now() - interval '1 second' WHERE id = $1", [C.f.id]);
    const admin = await h.account('Dağıtım Yöneticisi', 'admin');
    for (let i = 0; i < 50 && !(await q('SELECT closed_at FROM families WHERE id = $1', [C.f.id])).rows[0].closed_at; i++) {
      await call('POST', '/api/admin/families/recount', {}, admin.session);
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok((await q('SELECT closed_at FROM families WHERE id = $1', [C.f.id])).rows[0].closed_at, 'aile kapandı');
    assert.deepEqual(await links(mRoom.id), [], 'kapanan ailenin bağı');
    // With no family at all, the owner still takes off a link left to a closed family; anyone else is told they have none.
    await q("INSERT INTO family_rooms (room_id, family_id, kind, linked_by) VALUES ($1, $2, 'uyeler', $3)", [room.id, C.f.id, o.user.id]);
    await refused(call('POST', '/api/family/rooms/unlink', { room: room.id }, guest.session), 403, /Bir ailede değilsin/);
    await ok(call('POST', '/api/family/rooms/unlink', { room: room.id }, o.session), 'ailesiz sahibi çözer');
    assert.deepEqual(await links(), []);
  });

  test('yönetim: sohbeti okur (silinenler de), gerekçeyle siler, denetim', async () => {
    const { f, lead, members: [a] } = await familyWith('Panel', 1);
    const m = (await ok(say(a, 'Uygunsuz söz'), 'yaz')).message;
    const admin = await h.account('Sohbet Yöneticisi', 'admin');
    await refused(call('GET', `/api/admin/families/chat?id=${f.id}`, null, lead.session), 403);
    await refused(call('POST', '/api/admin/families/chat/delete', { id: f.id, message: m.id, reason: '' }, admin.session), 400);
    await ok(call('POST', '/api/admin/families/chat/delete', { id: f.id, message: m.id, reason: 'Hakaret' }, admin.session), 'sil');
    const seen = (await ok(call('GET', `/api/admin/families/chat?id=${f.id}`, null, admin.session), 'oku')).messages.find((x) => x.id === m.id);
    assert.equal(seen.text, 'Uygunsuz söz', 'yönetim silinen metni görür');
    assert.equal(seen.deleted.by.name, 'Sohbet Yöneticisi');
    assert.equal((await chat(lead)).messages.find((x) => x.id === m.id).deleted, true);
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'family.chat_delete' AND detail->>'family' = $1", [f.id])).rows[0].n, 1);
  });
});
