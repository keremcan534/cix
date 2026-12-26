// Etkinlik Merkezi for a room's Süper Yönetici (owners, 26 Dec 2026: "oda içerisinde süper yönetici yetkisi verilmiş
// kişiler oda etkinliği girebilsin"): who may enter an event, whose it is, who edits and cancels it, who hears of it,
// and what happens when the rank is taken back. The event stays the owner's (events.owner_id), so their strikes and
// their block hold whoever enters it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

// A storage that takes no file: only the addresses it hands out matter here.
const STORAGE = { S3_ENDPOINT: 'http://127.0.0.1:9', S3_BUCKET: 'foto', S3_KEY: 'k', S3_SECRET: 's', S3_PUBLIC_URL: 'https://dosya.test' };
const h = startApi({ AUTO_MUTE_REFUSALS: '0', EVENT_SWEEP_MS: '3600000', ...STORAGE });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, what) => {
  const [st, j] = await p;
  assert.equal(st, status, `${what}: ${st} ${j.error}`);
  return j.error;
};
const inMinutes = (m) => new Date(Date.now() + m * 60_000).toISOString();
const plan = (room, over = {}) => ({ room, category: 'tanisma', title: 'Akustik Gece', description: 'Gitarla şarkılar', rules: 'Saygılı ol', startsAt: inMinutes(90), minutes: 60, capacity: 3, ...over });
const rankOf = (r, user, rank) => ok(call('POST', '/api/rooms/admin', { room: r.room, user: user.user.id, ...(rank ? { super: rank === 2 } : { admin: false }) }, r.owner.session), 'yetki');
/** A room with its owner, its Süper Yönetici and a Yönetici. */
async function staffed() {
  const owner = await signUp(`Sahip ${rnd(2)}`);
  const room = (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session), 'oda')).room.id;
  const r = { owner, room, sup: await signUp('Süper Selin'), admin: await signUp('Yönetici Yavuz') };
  await rankOf(r, r.sup, 2);
  await rankOf(r, r.admin, 1);
  return r;
}
const apply = async (r, who, over) => (await ok(call('POST', '/api/events', plan(r.room, over), who.session), 'başvuru')).event;
const one = async (id, who) => (await ok(call('GET', `/api/events/one?id=${id}`, null, who.session), 'detay')).event;
const meta = (who) => ok(call('GET', '/api/events/meta', null, who.session), 'meta');
/** What Similar Ekibi told `who` about events, oldest first. */
const notices = async (who) => (await h.sql.query("SELECT title, body, link FROM team_notices WHERE target = $1 AND kind = 'event' ORDER BY id", [who.user.id])).rows;
const review = (admin, id, approve, reason) => ok(call('POST', '/api/admin/events/review', { id, approve, reason }, admin.session), 'inceleme');

describe('Etkinlik: Süper Yönetici', () => {
  test('Süper Yönetici girer; etkinlik oda sahibinin kalır, giren kayıtta durur ve sahibine bildirilir', async () => {
    const r = await staffed();
    const boss = await h.account('Yönetim', 'admin');
    const fan = await signUp('Misafir');

    const e = await apply(r, r.sup);
    assert.deepEqual([e.state, e.host.id, e.room.id], ['review', r.owner.user.id, r.room]);
    assert.deepEqual([e.can.edit, e.can.cancel], [true, true]);
    assert.deepEqual(e.enteredBy, { name: 'Süper Selin', publicNo: String(r.sup.user.publicNo) });
    const row = (await h.sql.query('SELECT owner_id, created_by FROM events WHERE id = $1', [e.id])).rows[0];
    assert.deepEqual([row.owner_id, row.created_by], [r.owner.user.id, r.sup.user.id]);

    const told = await notices(r.owner);
    assert.equal(told.length, 1);
    assert.equal(told[0].title, 'Odana etkinlik girildi');
    assert.match(told[0].body, /^Süper Selin “Akustik Gece” etkinliğini girdi/);
    assert.equal(told[0].link, `/?etkinlik=${e.id}`);
    assert.equal((await notices(r.sup)).length, 0);

    // The owner and the staff see who entered it; the platform's queue too; once it is public, nobody else.
    assert.equal((await one(e.id, r.owner)).enteredBy.name, 'Süper Selin');
    const queue = await ok(call('GET', '/api/admin/events?status=review', null, boss.session), 'kuyruk');
    assert.deepEqual(queue.events.find((x) => x.id === e.id).enteredBy, { name: 'Süper Selin', publicNo: String(r.sup.user.publicNo) });
    assert.equal(queue.events.find((x) => x.id === e.id).host.id, r.owner.user.id);
    await review(boss, e.id, true);
    const seen = await one(e.id, fan);
    assert.deepEqual([seen.host.id, 'enteredBy' in seen], [r.owner.user.id, false]);
    assert.equal('enteredBy' in (await ok(call('GET', '/api/events', null, fan.session), 'liste')).events.find((x) => x.id === e.id), false);

    // The decision reaches both.
    assert.equal((await notices(r.owner)).at(-1).title, 'Etkinliğin onaylandı');
    assert.deepEqual((await notices(r.sup)).map((x) => x.title), ['Etkinliğin onaylandı']);

    // The owner's own event names nobody.
    assert.equal((await apply(r, r.owner, { title: 'Sahibin Gecesi', startsAt: inMinutes(400) })).enteredBy, null);
  });

  test('Yönetici, başka odanın süperi, üye olmayan ve yetkisi alınan giremez; sahibin hesabı askıdaysa süper de giremez', async () => {
    const r = await staffed();
    const other = await staffed();
    const why = 'Etkinlik başvurusunu oda sahibi veya Süper Yönetici yapar';
    assert.equal(await refused(call('POST', '/api/events', plan(r.room), r.admin.session), 403, 'yönetici'), why);
    assert.equal(await refused(call('POST', '/api/events', plan(r.room), other.sup.session), 403, 'başka odanın süperi'), why);
    assert.equal(await refused(call('POST', '/api/events', plan(r.room), (await signUp('Yabancı')).session), 403, 'yabancı'), why);
    await rankOf(r, r.sup, 1);
    assert.equal(await refused(call('POST', '/api/events', plan(r.room), r.sup.session), 403, 'yöneticiliğe inen'), why);
    await rankOf(r, r.sup, 0);
    assert.equal(await refused(call('POST', '/api/events', plan(r.room), r.sup.session), 403, 'yetkisi alınan'), why);
    assert.deepEqual((await meta(r.sup)).rooms, []);

    // Whoever stands in for the owner stops with them.
    await rankOf(r, r.sup, 2);
    assert.equal((await meta(r.sup)).rooms.length, 1);
    await h.sql.query("INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)", [r.owner.user.id, r.sup.user.id]);
    assert.equal(await refused(call('POST', '/api/events', plan(r.room), r.sup.session), 403, 'sahibin engellediği'), 'Bu odaya giremezsin');
    assert.deepEqual((await meta(r.sup)).rooms, []);
    await h.sql.query('DELETE FROM blocks WHERE blocker = $1', [r.owner.user.id]);
    await h.sql.query("INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, expires_at, created_role) VALUES ($1, 'account_ban', 'account', 'spam', 'Spam', now() + interval '1 day', 'moderator')", [r.owner.user.id]);
    assert.equal(await refused(call('POST', '/api/events', plan(r.room), r.sup.session), 403, 'sahibi askıda'), 'Oda sahibinin hesabı askıda; etkinlik başvurusu şu an yapılamaz');
    assert.deepEqual((await meta(r.sup)).rooms, []);
  });

  test('odalar listesi: önce kendi odam, sonra süperi olduğum; her odanın kendi seviyesi ve kısıtı', async () => {
    const r = await staffed();
    const mine = (await ok(call('POST', '/api/rooms', { title: 'Benim Odam' }, r.sup.session), 'oda')).room.id;
    await h.sql.query('UPDATE users SET room_xp = 100000000 WHERE id = $1', [r.owner.user.id]);
    const m = await meta(r.sup);
    assert.deepEqual(m.rooms.map((x) => [x.id, x.mine]), [[mine, true], [r.room, false]]);
    assert.equal(m.rooms[0].level, 1);
    assert.ok(m.rooms[1].level > 1, 'odanın sahibinin seviyesi');
    assert.deepEqual((await meta(r.admin)).rooms, []);
    assert.deepEqual((await meta(r.owner)).rooms.map((x) => [x.id, x.mine]), [[r.room, true]]);
    // A theme the owner's level opened is the Süper Yönetici's too.
    assert.equal((await apply(r, r.sup, { theme: 'altin-gala' })).theme, 'altin-gala');
  });

  test('sahibin başvuru yasağı ve bekleyen etkinlik sınırı süperle dolanılmaz; ihlal sahibine yazılır', async () => {
    const r = await staffed();
    for (let i = 0; i < 3; i++) {
      const e = await apply(r, r.sup, { title: `Kaçan ${i + 1}`, startsAt: inMinutes(90 + i * 120) });
      await h.sql.query("UPDATE events SET status = 'approved', ended_at = now(), end_reason = 'not_started' WHERE id = $1", [e.id]);
    }
    assert.match(await refused(call('POST', '/api/events', plan(r.room), r.owner.session), 403, 'sahip yasaklı'), /tarihine kadar yeni başvuru yapamazsın$/);
    assert.match(await refused(call('POST', '/api/events', plan(r.room), r.sup.session), 403, 'süper de'), /^Zamanında başlatılmayan etkinlikler nedeniyle bu oda .+ tarihine kadar yeni başvuru yapamaz$/);
    // One blocked room blocks only itself: the Süper Yönetici's own room is free, and an older app isn't shut out of it.
    const before = await meta(r.sup);
    assert.ok(before.rooms[0].blockedUntil && before.blockedUntil, 'tek odası yasaklı: eski uygulama da kapalı görür');
    const mine = (await ok(call('POST', '/api/rooms', { title: 'Benim Odam' }, r.sup.session), 'oda')).room.id;
    const after = await meta(r.sup);
    assert.deepEqual(after.rooms.map((x) => !!x.blockedUntil), [false, true]);
    assert.equal(after.blockedUntil, null);
    await ok(call('POST', '/api/events', plan(mine), r.sup.session), 'kendi odası');

    // The room's own limits count everyone's events together.
    const s = await staffed();
    await apply(s, s.owner);
    assert.equal(await refused(call('POST', '/api/events', plan(s.room), s.sup.session), 409, 'aynı saat'), 'Bu saatlerde odanın başka bir etkinliği var');
  });

  test('düzenleme ve iptal: süper yalnız kendi girdiğini, sahip hepsini; yetkisi alınan hiçbirini', async () => {
    const r = await staffed();
    const boss = await h.account('Yönetim', 'admin');
    const owners = await apply(r, r.owner, { title: 'Sahibin Gecesi' });
    const sups = await apply(r, r.sup, { title: 'Süperin Gecesi', startsAt: inMinutes(300) });
    const edit = (id, who, over) => call('POST', '/api/events/edit', { id, ...plan(r.room, over) }, who.session);

    const seen = await one(owners.id, r.sup);
    assert.deepEqual([seen.can.edit, seen.can.cancel], [false, false]);
    assert.equal(await refused(edit(owners.id, r.sup, { title: 'Değişik' }), 403, 'sahibinki'), 'Süper Yönetici yalnız kendi girdiği etkinliği düzenler');
    assert.equal(await refused(call('POST', '/api/events/cancel', { id: owners.id }, r.sup.session), 403, 'sahibinki'), 'Süper Yönetici yalnız kendi girdiği etkinliği iptal eder');
    assert.equal(await refused(edit(sups.id, r.admin, { startsAt: inMinutes(300) }), 403, 'yönetici'), 'Etkinliği oda sahibi veya giren Süper Yönetici düzenler');
    assert.equal(await refused(call('POST', '/api/events/cancel', { id: sups.id }, r.admin.session), 403, 'yönetici'), 'Etkinliği oda sahibi veya giren Süper Yönetici iptal eder');

    // Approved, then changed by the Süper Yönetici: back to review, and the owner is told.
    await review(boss, sups.id, true);
    const before = (await notices(r.owner)).length;
    assert.equal((await ok(edit(sups.id, r.sup, { title: 'Yeni Ad', startsAt: inMinutes(300) }), 'düzenle')).event.state, 'review');
    assert.match((await notices(r.owner)).slice(before).map((x) => x.body).join(), /^Süper Selin “Yeni Ad” etkinliğini değiştirdi/);
    // Changed again while it waits: nothing new to say.
    await ok(edit(sups.id, r.sup, { title: 'Yeni Ad 2', startsAt: inMinutes(300) }), 'düzenle');
    assert.equal((await notices(r.owner)).length, before + 1);
    // The owner edits it too; it stays entered by the Süper Yönetici. A refusal reaches both.
    const mine = (await ok(edit(sups.id, r.owner, { title: 'Sahip Düzeltti', startsAt: inMinutes(300) }), 'sahip düzenler')).event;
    assert.deepEqual([mine.title, mine.enteredBy.name], ['Sahip Düzeltti', 'Süper Selin']);
    await review(boss, sups.id, false, 'Kapak uygun değil.');
    for (const who of [r.owner, r.sup]) assert.equal((await notices(who)).at(-1).title, 'Etkinlik başvurun reddedildi');

    // The rank taken back: the event stays, only the owner runs it, and later news doesn't go to them.
    await ok(edit(sups.id, r.sup, { title: 'Son Hâli', startsAt: inMinutes(300) }), 'yeniden gönder');
    await rankOf(r, r.sup, 1);
    assert.deepEqual([(await one(sups.id, r.sup)).can.edit, (await one(sups.id, r.sup)).can.cancel], [false, false]);
    await refused(edit(sups.id, r.sup, { startsAt: inMinutes(300) }), 403, 'yöneticiliğe inen');
    await refused(call('POST', '/api/events/cancel', { id: sups.id }, r.sup.session), 403, 'yöneticiliğe inen');
    await rankOf(r, r.sup, 0);
    await refused(call('POST', '/api/events/cancel', { id: sups.id }, r.sup.session), 404, 'yetkisi alınan incelemedekini görmez');
    const supTold = (await notices(r.sup)).length;
    await review(boss, sups.id, true);
    assert.equal((await notices(r.sup)).length, supTold);
    await refused(call('POST', '/api/events/cancel', { id: sups.id }, r.sup.session), 403, 'yetkisi alınan');
    assert.equal((await one(sups.id, r.owner)).can.cancel, true);
    // The next Süper Yönetici doesn't inherit it.
    const next = await signUp('Yeni Süper');
    await rankOf(r, r.admin, 0);
    await rankOf(r, next, 2);
    assert.equal((await one(sups.id, next)).can.edit, false);
    assert.equal((await ok(call('POST', '/api/events/cancel', { id: sups.id }, r.owner.session), 'sahip iptal eder')).event.state, 'cancelled');
  });

  test('taslak sessizdir, gönderilince sahibine bildirilir; iptali öbürü duyar, yer ayırtan bir kez', async () => {
    const r = await staffed();
    const boss = await h.account('Yönetim', 'admin');
    const draft = await apply(r, r.sup, { draft: true });
    assert.deepEqual([draft.state, (await notices(r.owner)).length], ['draft', 0]);
    assert.ok((await ok(call('GET', '/api/events/mine', null, r.owner.session), 'odam')).events.some((e) => e.id === draft.id));
    await ok(call('POST', '/api/events/edit', { id: draft.id, ...plan(r.room) }, r.sup.session), 'gönder');
    assert.deepEqual((await notices(r.owner)).map((x) => x.title), ['Odana etkinlik girildi']);

    await review(boss, draft.id, true);
    await ok(call('POST', '/api/events/reserve', { id: draft.id }, r.owner.session), 'sahip de yer ayırtır');
    const n = (await notices(r.owner)).length;
    await ok(call('POST', '/api/events/cancel', { id: draft.id, reason: 'Hastayım' }, r.sup.session), 'süper iptal eder');
    assert.deepEqual((await notices(r.owner)).slice(n).map((x) => x.body), ['Süper Selin “Akustik Gece” etkinliğini iptal etti. Neden: Hastayım']);

    const again = await apply(r, r.sup, { title: 'İkinci' });
    await ok(call('POST', '/api/events/cancel', { id: again.id }, r.owner.session), 'sahip iptal eder');
    assert.equal((await notices(r.sup)).at(-1).body, '“İkinci” iptal edildi.');
    // A room that closes takes its events with it, and the one who entered them hears it.
    await apply(r, r.sup, { title: 'Üçüncü' });
    await ok(call('POST', '/api/rooms/close', { id: r.room }, r.owner.session), 'oda kapanır');
    assert.match((await notices(r.sup)).at(-1).body, /^“Üçüncü” iptal edildi\. Neden: Oda kapatıldı/);
  });

  test('platform yöneticisi süper olarak girdiğini gönderebilir: taslağı taslakta kalmaz', async () => {
    const r = await staffed();
    const boss = await h.account('Yönetim', 'admin');
    await rankOf(r, r.sup, 0);
    await rankOf(r, boss, 2);
    const draft = await apply(r, boss, { draft: true });
    assert.equal((await ok(call('POST', '/api/events/edit', { id: draft.id, ...plan(r.room) }, boss.session), 'gönder')).event.state, 'review');
  });

  test('kapak: açık odanın süperi yükler, yönetici yükleyemez; hesabını silen süperin kapağı etkinlikten kalkar', async () => {
    const r = await staffed();
    const up = (who) => call('POST', '/api/media/upload-url', { kind: 'eventcover', contentType: 'image/jpeg', size: 1000 }, who.session);
    assert.equal(await refused(up(r.admin), 403, 'yönetici'), 'Etkinlik kapağını oda sahibi veya Süper Yönetici yükler');
    const coverUrl = (await ok(up(r.sup), 'süper yükler')).publicUrl;
    const e = await apply(r, r.sup, { coverUrl });
    assert.ok(e.coverUrl);
    // The owner's edit may keep the cover the Süper Yönetici uploaded.
    assert.equal((await ok(call('POST', '/api/events/edit', { id: e.id, ...plan(r.room, { coverUrl: e.coverUrl }) }, r.owner.session), 'sahip düzenler')).event.coverUrl, e.coverUrl);
    await ok(call('DELETE', '/api/me', null, r.sup.session), 'hesap silinir');
    const left = await one(e.id, r.owner);
    assert.deepEqual([left.state, left.coverUrl, left.can.edit], ['review', null, true]);
  });
});
