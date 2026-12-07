// Aile Faz 3 (family-score.mjs) against a real Postgres: off, nothing changes; on, every family gets its starting
// experience once (the level that takes its members), each source gives its points once within its daily cap (chat
// lines that count, a repeated or short one that doesn't, people talked to, the day's visit, family-room minutes from
// the server's records, gift coins), an invited newcomer who becomes active brings the inviter points, tasks give
// their reward once (my own and the family's together), staff correct and take back points with a reason, and the
// level, capacity and personal level are what phones (and older apps) read.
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
const say = (s, body) => call('POST', '/api/family/chat', typeof body === 'string' ? { text: body } : body, s.session);
const growth = (s) => ok(call('GET', '/api/family/growth', null, s.session), 'gelişim');
const earned = (g, id) => g.sources.find((x) => x.id === id).earned;
let easy = null;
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
let staff = null;
const admin = async () => (staff ??= await h.account('Puan Yönetimi', 'admin'));
/** Runs the minute's count now until `done` holds (the timer may be counting at the same moment). */
async function counted(done, what) {
  const a = await admin();
  for (let i = 0; i < 60; i++) {
    await call('POST', '/api/admin/families/recount', {}, a.session);
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail(`sayım olmadı: ${what}`);
}
/** Opens the new levels (once: saving the same value again is "no change"). */
let opened = false;
const growthOn = async () => {
  if (!opened) await h.setLive({ family_growth_on: 1 });
  opened = true;
};
const famRow = async (id) => (await q('SELECT xp, abp, xp_seeded_at FROM families WHERE id = $1', [id])).rows[0];

describe('Aile Faz 3', () => {
  test('kapalıyken hiçbir şey değişmez; açılınca geçiş deneyimi bir kez, seviye ve kapasite yeni tablodan', async () => {
    const { f, lead, members } = await familyWith('Geçiş', 11);
    assert.ok((await ok(say(members[0], 'Merhaba ailem'), 'yaz')).message);
    const off = await growth(lead);
    assert.equal(off.on, false);
    assert.deepEqual(off.tasks, []);
    assert.equal(Number((await famRow(f.id)).xp), 0, 'kapalıyken puan yazılmaz');
    const before = (await ok(call('GET', '/api/family', null, lead.session), 'aile')).family;
    assert.deepEqual([before.level, before.capacity, before.levelName], [1, 50, null], 'bugünkü seviye');
    // Opened with capacities that make 12 people need Lv.2.
    await h.setLive({ family_growth_on: 1, family_level_capacity: '10, 20, 50, 65, 80, 100, 125, 150, 200, 250' });
    opened = true;
    await counted(async () => !!(await famRow(f.id)).xp_seeded_at, 'geçiş');
    assert.equal(Number((await famRow(f.id)).xp), 5000, '12 üye: Lv.2’nin alt sınırı');
    const seed = (await q("SELECT * FROM family_score_events WHERE family_id = $1 AND metric = 'seed'", [f.id])).rows;
    assert.equal(seed.length, 1);
    await counted(async () => true, 'ikinci sayım');
    assert.equal((await q("SELECT count(*)::int AS n FROM family_score_events WHERE family_id = $1 AND metric = 'seed'", [f.id])).rows[0].n, 1, 'bir kez');
    const fam = (await ok(call('GET', '/api/family', null, lead.session), 'aile')).family;
    assert.deepEqual([fam.level, fam.capacity, fam.levelName, fam.xp, fam.xpNext], [2, 20, 'Birlik', 5000, 15000]);
    // An older app's list still reads level and capacity (now the new ones).
    const listed = (await ok(call('GET', '/api/families', null, lead.session), 'liste')).families.find((x) => x.id === f.id);
    assert.deepEqual([listed.level, listed.capacity], [2, 20]);
    await h.setLive({ family_level_capacity: null });
  });

  test('sohbet: geçerli mesaj puan verir, kısa ya da tekrar vermez, günlük sınır; etiketlenen kişi sayılır; ziyaret günde bir', async () => {
    await growthOn();
    const { f, lead, members: [a, b] } = await familyWith('Puan', 2);
    await counted(async () => !!(await famRow(f.id)).xp_seeded_at, 'geçiş');
    await ok(say(a, 'Selam herkese'), 'yaz');
    await ok(say(a, 'selam herkese'), 'tekrar');
    await ok(say(a, 'ok'), 'kısa');
    let g = await growth(a);
    // Opening the growth screen is the day's visit.
    assert.equal(earned(g, 'visit'), 10);
    assert.equal(earned(g, 'chat'), 5, 'tekrar ve kısa mesaj sayılmaz');
    for (const t of ['bir', 'iki üç', 'dört beş', 'altı yedi', 'sekiz dokuz', 'on bir']) await ok(say(a, `Mesaj ${t}`), 'yaz');
    g = await growth(a);
    assert.equal(earned(g, 'chat'), 25, 'günlük sınır');
    await growth(a);
    assert.equal(earned(await growth(a), 'visit'), 10, 'ziyaret günde bir');
    // Talking to someone (an answer or @name) counts each person once a day.
    const line = (await ok(say(b, 'Kim gelecek akşam?'), 'yaz')).message;
    await ok(say(a, { text: 'Ben gelirim', replyTo: line.id }), 'yanıt');
    await ok(say(a, { text: `@${lead.user.name} sen de gel`, mentions: [lead.user.id] }), 'etiket');
    await ok(say(a, { text: `@${lead.user.name} unutma`, mentions: [lead.user.id] }), 'aynı kişi');
    g = await growth(a);
    assert.equal(earned(g, 'peers'), 10, 'iki farklı kişi');
    assert.equal(g.me.akp, 10 + 25 + 10);
    assert.equal(g.me.week, g.me.akp);
    assert.deepEqual([g.me.level, g.me.name, g.me.next], [1, 'Yeni Üye', 250]);
    // The family's experience is the members' points (1:1) on top of its start.
    const xp = Number((await famRow(f.id)).xp);
    const all = (await q('SELECT COALESCE(sum(axp), 0)::int AS n FROM family_score_events WHERE family_id = $1 AND reversed_at IS NULL', [f.id])).rows[0].n;
    assert.equal(xp, all);
    // The profile shows the personal level.
    const prof = await ok(call('GET', `/api/user?id=${a.user.id}`, null, lead.session), 'profil');
    assert.deepEqual([prof.family.memberLevel, prof.family.memberLevelName], [1, 'Yeni Üye']);
  });

  test('oda dakikaları ve hediye dakikalık sayımla; davetle gelen aktifleşince getiren puan alır', async () => {
    await growthOn();
    await h.setLive({ family_newbie_akp: 10 });
    const { f, lead, members: [a] } = await familyWith('Oda', 1);
    const { room } = await ok(call('POST', '/api/rooms', { title: 'Aile Masası' }, lead.session), 'oda');
    // The server's own records: a stay of 25 minutes in the leader's room today (a member for an hour by then).
    await q("UPDATE family_members SET joined_at = now() - interval '1 hour' WHERE user_id = $1", [a.user.id]);
    await q("INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds) VALUES ($1, $2, now() - interval '26 minutes', now() - interval '1 minute', 1500)", [a.user.id, `oda-${room.id}`]);
    await h.credit(a.user.id, 5_000);
    await ok(call('POST', '/api/gifts/send', { to: lead.user.id, giftId: 'g5', count: 5, ref: rnd(6) }, a.session), 'hediye');
    await counted(async () => (await growth(a)).sources.find((x) => x.id === 'gift').earned === 10, 'hediye puanı');
    const g = await growth(a);
    assert.equal(earned(g, 'room'), 20, '25 dakika: iki kez 10');
    assert.equal(earned(g, 'gift'), 10, '2.500 jeton: iki kez 5');
    // An invite link brings a newcomer; at 10 points they count as active and the link's owner gets 50.
    const { code } = await ok(call('POST', '/api/family/link', {}, lead.session), 'bağlantı');
    const c = await signUp('Davetli');
    await ok(call('POST', '/api/family/link/join', { code }, c.session), 'katıl');
    await growth(c);
    assert.equal(earned(await growth(lead), 'newbie'), 50);
    await ok(say(c, 'Teşekkürler aile'), 'yaz');
    assert.equal(earned(await growth(lead), 'newbie'), 50, 'bir kez');
    assert.equal((await q("SELECT count(*)::int AS n FROM family_score_events WHERE user_id = $1 AND metric = 'newbie'", [lead.user.id])).rows[0].n, 1);
    void f;
    await h.setLive({ family_newbie_akp: null });
  });

  test('dakikalık sayım: değişmeyen günlük sayım yeniden yazılmaz; konuşma saniyeleri eklenir', async () => {
    await growthOn();
    const { lead, members: [a] } = await familyWith('Toplu', 1);
    const { room } = await ok(call('POST', '/api/rooms', { title: 'Toplu Oda' }, lead.session), 'oda');
    const name = `oda-${room.id}`;
    await q("UPDATE family_members SET joined_at = now() - interval '1 hour' WHERE user_id = $1", [a.user.id]);
    // 12 minutes in the leader's room earlier today, and a gift: counts that stay the same from minute to minute.
    await q("INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds) VALUES ($1, $2, now() - interval '13 minutes', now() - interval '1 minute', 720)", [a.user.id, name]);
    await h.credit(a.user.id, 2_500);
    await ok(call('POST', '/api/gifts/send', { to: lead.user.id, giftId: 'g5', count: 5, ref: rnd(6) }, a.session), 'hediye');
    const rows = async () => (await q("SELECT metric, n, xmin::text AS v FROM family_day_counts WHERE user_id = $1 AND metric IN ('room_min', 'gift_coins') ORDER BY metric", [a.user.id])).rows;
    await counted(async () => (await rows()).length === 2, 'günlük sayımlar');
    const before = await rows();
    assert.deepEqual(before.map((x) => [x.metric, Number(x.n)]), [['gift_coins', 2500], ['room_min', 12]]);
    // More counts (the server's own every second, staff's twice): the same values, the same row versions.
    await counted(async () => true, 'sayım');
    await new Promise((r) => setTimeout(r, 1500));
    await counted(async () => true, 'sayım');
    assert.deepEqual(await rows(), before, 'değişmeyen sayım yazılmaz');
    // Talking with family: the phones' seconds are added to the day's (250 already), the points go by the total.
    await q(`INSERT INTO family_day_counts (user_id, family_id, day, metric, n) SELECT $1, family_id, (now() AT TIME ZONE 'Europe/Istanbul')::date, 'voice_sec', 250 FROM family_members WHERE user_id = $1`, [a.user.id]);
    await q('INSERT INTO room_presence (room, identity) VALUES ($1, $2), ($1, $3)', [name, a.user.id, lead.user.id]);
    for (const s of [a, lead]) await ok(call('POST', '/api/rooms/activity', { room: room.id, talkSec: 60 }, s.session), 'konuşma');
    const voice = async (u) => Number((await q("SELECT n FROM family_day_counts WHERE user_id = $1 AND metric = 'voice_sec'", [u.user.id])).rows[0]?.n ?? 0);
    await counted(async () => (await voice(a)) === 310 && (await voice(lead)) === 60, 'konuşma saniyeleri');
    assert.equal(earned(await growth(a), 'voice'), 10, '310 saniye: bir kez 10');
    assert.equal(earned(await growth(lead), 'voice'), 0, '60 saniye: henüz yok');
    await q('DELETE FROM room_presence WHERE room = $1', [name]);
  });

  test('dakikalık sayım: yeni günlük satırların kişileri ve aileleri id sırasıyla kilitlenir (iki kişiyi kilitleyen istekle kilitlenmez)', async () => {
    await growthOn();
    const A = await familyWith('Sıra Bir', 3);
    const B = await familyWith('Sıra İki', 3);
    const out = await signUp('Sıra Alıcı');
    const people = [A.lead, ...A.members, B.lead, ...B.members];
    for (const s of people) {
      await h.credit(s.user.id, 10);
      await ok(call('POST', '/api/gifts/send', { to: out.user.id, giftId: 'g1', count: 1, ref: rnd(6) }, s.session), 'hediye');
    }
    // Postgres's own order, as the routes lock in it.
    const ids = (await q('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id', [people.map((s) => s.user.id)])).rows.map((x) => x.id);
    const fams = (await q('SELECT id FROM families WHERE id = ANY($1::bigint[]) ORDER BY id', [[A.f.id, B.f.id]])).rows.map((x) => x.id);
    const written = async () => (await q("SELECT count(*)::int AS n FROM family_day_counts WHERE metric = 'gift_coins' AND user_id = ANY($1::uuid[])", [ids])).rows[0].n;
    await counted(async () => (await written()) === ids.length, 'hediye sayımları');
    /** Whether `sql` could lock its rows now, from a connection of its own (NOWAIT: a row someone holds says no). */
    const free = (sql, args) => q(sql, args).then(() => true, (e) => (e.code === '55P03' ? false : Promise.reject(e)));
    /**
     * Holds a row (`sql`) in a transaction, takes the day's gift rows away so the next minute's count (the server's own,
     * every second here) writes them anew, and once that count waits on the held row asks `check` what it holds.
     */
    async function whileCountWaits(sql, args, check) {
      const hold = await h.sql.connect();
      try {
        await hold.query('BEGIN');
        await hold.query(sql, args);
        const pid = (await hold.query('SELECT pg_backend_pid() AS p')).rows[0].p;
        await q("DELETE FROM family_day_counts WHERE metric = 'gift_coins' AND user_id = ANY($1::uuid[])", [ids]);
        let waiting = false;
        for (let i = 0; i < 200 && !waiting; i++) {
          waiting = (await q('SELECT query FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).rows.some((x) => /family_day_counts|FOR KEY SHARE/.test(x.query));
          if (!waiting) await new Promise((r) => setTimeout(r, 50));
        }
        assert.ok(waiting, 'sayım tutulan satırı bekliyor');
        await check();
      } finally {
        await hold.query('ROLLBACK');
        hold.release();
      }
    }
    // The lowest of these people held (a DM of theirs in progress): the count waits on them having locked no one after
    // them and no family, so a DM between two of the others, or a challenge between the two families, goes on.
    await whileCountWaits('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [ids[0]], async () => {
      assert.ok(await free('SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE NOWAIT', [ids.slice(1)]), 'sonraki kişiler kilitli değil');
      assert.ok(await free('SELECT 1 FROM families WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE NOWAIT', [fams]), 'aileler kilitli değil');
    });
    await counted(async () => (await written()) === ids.length, 'yeniden yazıldı');
    // The lower family held (a challenge locking both, in id order): the count waits on it having left the higher one.
    await whileCountWaits('SELECT 1 FROM families WHERE id = $1 FOR UPDATE', [fams[0]], async () => {
      assert.ok(await free('SELECT 1 FROM families WHERE id = $1 FOR UPDATE NOWAIT', [fams[1]]), 'sonraki aile kilitli değil');
    });
    await counted(async () => (await written()) === ids.length, 'yeniden yazıldı');
    assert.deepEqual((await q("SELECT DISTINCT n::int FROM family_day_counts WHERE metric = 'gift_coins' AND user_id = ANY($1::uuid[])", [ids])).rows, [{ n: 10 }]);
  });

  test('görevler: kişisel ödül bir kez, ortak görev aileye birlik puanı; yönetim görevi değiştirir', async () => {
    await growthOn();
    const a0 = await admin();
    const { f, lead, members: [a, b] } = await familyWith('Görev', 2);
    await counted(async () => !!(await famRow(f.id)).xp_seeded_at, 'geçiş');
    let g = await growth(a);
    let t = g.tasks.find((x) => x.id === 'gunluk-sohbet');
    assert.deepEqual([t.progress, t.done, t.claimable], [0, false, false]);
    await refused(call('POST', '/api/family/tasks/claim', { task: 'gunluk-sohbet' }, a.session), 409, /henüz tamamlanmadı/);
    for (const x of ['Birinci mesaj', 'İkinci mesaj', 'Üçüncü mesaj']) await ok(say(a, x), 'yaz');
    const claimed = await ok(call('POST', '/api/family/tasks/claim', { task: 'gunluk-sohbet' }, a.session), 'ödül');
    assert.deepEqual([claimed.akp, claimed.abp], [20, 0]);
    await refused(call('POST', '/api/family/tasks/claim', { task: 'gunluk-sohbet' }, a.session), 409, /ödülünü aldın/);
    await refused(call('POST', '/api/family/tasks/claim', { task: 'yok-boyle' }, a.session), 404);
    // Staff make the family chat task reachable: 2 members writing today, no member minimum.
    const listed = await ok(call('GET', '/api/admin/families/tasks', null, a0.session), 'görevler');
    assert.ok(listed.tasks.some((x) => x.id === 'ortak-sohbet') && listed.metrics.includes('members_chat'));
    await refused(call('POST', '/api/admin/families/tasks', { id: 'ortak-sohbet', name: 'X', scope: 'family', metric: 'members_chat', goal: 2, akp: 10 }, a0.session), 400, /Görev adı|katkı puanı vermez/);
    await ok(call('POST', '/api/admin/families/tasks', { id: 'ortak-sohbet', name: 'Kalabalık sohbet', scope: 'family', metric: 'members_chat', goal: 2, abp: 40, minMembers: 0 }, a0.session), 'değiştir');
    await refused(call('GET', '/api/admin/families/tasks', null, a.session), 403);
    await ok(say(b, 'Ben de buradayım'), 'yaz');
    g = await growth(b);
    t = g.tasks.find((x) => x.id === 'ortak-sohbet');
    assert.deepEqual([t.progress, t.claimable, t.scope], [2, true, 'family']);
    assert.deepEqual((await ok(call('POST', '/api/family/tasks/claim', { task: 'ortak-sohbet' }, b.session), 'ortak')).abp, 40);
    await refused(call('POST', '/api/family/tasks/claim', { task: 'ortak-sohbet' }, lead.session), 409, /ortak görevin ödülü alındı/);
    assert.equal(Number((await famRow(f.id)).abp), 40);
    // Switched off, it isn't offered.
    await ok(call('POST', '/api/admin/families/tasks', { id: 'haftalik-oda', name: 'Haftanın odası', scope: 'weekly', metric: 'room_min', goal: 120, akp: 60, active: false }, a0.session), 'kapat');
    assert.equal((await growth(a)).tasks.some((x) => x.id === 'haftalik-oda'), false);
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action = 'family.task_edit'")).rowCount >= 2);
  });

  test('yönetim: gerekçeyle düzeltme ve geri alma; puan hareketleri 12 haneli ID ile', async () => {
    await growthOn();
    const a0 = await admin();
    const { f, members: [a] } = await familyWith('Düzeltme', 1);
    await counted(async () => !!(await famRow(f.id)).xp_seeded_at, 'geçiş');
    await ok(say(a, 'Puanlı bir mesaj'), 'yaz');
    const no = (await q('SELECT public_no FROM users WHERE id = $1', [a.user.id])).rows[0].public_no;
    await refused(call('POST', '/api/admin/families/score', { id: f.id, axp: 100, reason: 'x' }, a0.session), 400, /Gerekçe/);
    await refused(call('POST', '/api/admin/families/score', { id: f.id, akp: 5, reason: 'Kişisiz katkı' }, a0.session), 400, /kişiyi seç/);
    await ok(call('POST', '/api/admin/families/score', { id: f.id, axp: 1000, abp: 30, reason: 'Etkinlik ödülü' }, a0.session), 'düzelt');
    await ok(call('POST', '/api/admin/families/score', { id: f.id, user: String(no), akp: 7, reason: 'Kaybolan puan' }, a0.session), 'kişi');
    const view = await ok(call('GET', `/api/admin/families/score?id=${f.id}`, null, a0.session), 'hareketler');
    assert.equal(view.family.xp, Number((await famRow(f.id)).xp));
    const chatEv = view.events.find((e) => e.metric === 'chat');
    assert.deepEqual(chatEv.person, { name: a.user.name, no: String(no) });
    assert.ok(!JSON.stringify(view).includes(a.user.id), 'hesap kimliği yok');
    const xpBefore = Number((await famRow(f.id)).xp);
    await ok(call('POST', '/api/admin/families/score/reverse', { event: chatEv.id, reason: 'Hileli mesaj' }, a0.session), 'geri al');
    await refused(call('POST', '/api/admin/families/score/reverse', { event: chatEv.id, reason: 'Hileli mesaj' }, a0.session), 409, /zaten geri/);
    assert.equal(Number((await famRow(f.id)).xp), xpBefore - chatEv.axp);
    assert.equal(Number((await q('SELECT akp FROM family_members WHERE user_id = $1', [a.user.id])).rows[0].akp), 7);
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action IN ('family.score_adjust', 'family.score_reverse')")).rowCount >= 3);
    await refused(call('POST', '/api/admin/families/score', { id: f.id, axp: 1, reason: 'Yetkisiz' }, a.session), 403);
  });

  test('geri alma: geçen haftanın puanı bu haftanın katkısından düşülmez', async () => {
    await growthOn();
    const a0 = await admin();
    const { f, members: [a] } = await familyWith('Hafta', 1);
    await counted(async () => !!(await famRow(f.id)).xp_seeded_at, 'geçiş');
    const no = String((await q('SELECT public_no FROM users WHERE id = $1', [a.user.id])).rows[0].public_no);
    const give = async (akp) => (await ok(call('POST', '/api/admin/families/score', { id: f.id, user: no, akp, reason: 'Hafta denemesi' }, a0.session), 'düzelt')).event;
    const week = async () => {
      const g = await growth(a);
      return [g.me.akp, g.me.week];
    };
    // Today's visit first (10), so the numbers below are only staff's.
    assert.deepEqual(await week(), [10, 10]);
    // 120 earned last week: the event a week back, the member's week as this week's first point found it.
    const last = await give(120);
    await q("UPDATE family_score_events SET day = day - 7, created_at = created_at - interval '7 days' WHERE id = $1", [last]);
    await q('UPDATE family_members SET akp_week = akp_week - 120 WHERE user_id = $1', [a.user.id]);
    await give(40);
    const now = await give(30);
    assert.deepEqual(await week(), [200, 80]);
    // Last week's taken back: the total drops, this week's contribution stays.
    await ok(call('POST', '/api/admin/families/score/reverse', { event: last, reason: 'Geçen haftanın hatası' }, a0.session), 'geri al');
    assert.deepEqual(await week(), [80, 80], 'bu haftanın katkısı kalır');
    // This week's taken back: both drop.
    await ok(call('POST', '/api/admin/families/score/reverse', { event: now, reason: 'Bu haftanın hatası' }, a0.session), 'geri al');
    assert.deepEqual(await week(), [50, 50]);
  });
});
