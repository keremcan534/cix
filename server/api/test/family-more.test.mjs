// Aile, the rest (family-more.mjs) against a real Postgres: daily tasks from what members really did, the check-in,
// gifts from the family chat, the weekly chests (coins once per person and week), the leader's tag and theme.
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const me = async (s) => (await call('GET', '/api/me', null, s))[1].user;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const topUp = (s, amount = 1000) => ok(call('POST', '/api/wallet/test-topup', { amount, ref: rnd(6) }, s), 'yükleme');
const overview = (s) => ok(call('GET', '/api/family/overview', null, s), 'özet');
const task = (o, id) => o.tasks.find((t) => t.id === id);
/** Waits until `n` of the API's queries whose text contains `text` wait for a lock the test holds. */
async function lockWaiters(text, n = 1) {
  for (let i = 0; i < 400; i++) {
    const r = await h.sql.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND strpos(query, $1) > 0", [text]);
    if (r.rows[0].n >= n) return;
    await new Promise((res) => setTimeout(res, 25));
  }
  assert.fail(`kilit bekleyen sorgu yok: ${text}`);
}
/** A family whose week reached the first chest (Ahşap, 10.000), its member having given the gifts. */
async function chestReady(name) {
  const fam = await familyOf(name);
  await topUp(fam.member.session, 10000);
  await topUp(fam.member.session, 5000);
  await ok(call('POST', '/api/gifts/send', { to: fam.lead.user.id, giftId: 'g5', count: 25, place: 'family', ref: rnd(6) }, fam.member.session), 'hediye');
  return fam;
}

/** A family with its leader and one member (open join). */
let easy = null;
async function familyOf(name) {
  // New test accounts found families; leaving and joining another at once is allowed here (the wait: family-core.test.mjs).
  await (easy ??= h.setLive({ family_found_min_level: 0, family_found_min_days: 0, family_rejoin_hours: 0 }));
  const lead = await signUp(`${name} Lider`);
  await topUp(lead.session, 5000);
  const { family } = await ok(call('POST', '/api/families', { name: `${name} ${rnd(2)}`, ref: rnd(6), price: 5000 }, lead.session), 'kur');
  await ok(call('POST', '/api/family/settings', { joinMode: 'open' }, lead.session), 'açık');
  const member = await signUp(`${name} Üye`);
  assert.deepEqual(await ok(call('POST', '/api/family/join', { id: family.id }, member.session), 'katıl'), { joined: true });
  return { family, lead, member };
}

describe('Aile görevleri ve sandıklar', () => {
  test('görevler gerçek kayıtlardan sayılır, yoklama günde bir', async () => {
    const { lead, member } = await familyOf('Görev');
    let o = await overview(lead.session);
    assert.equal(o.tasks.length, 7);
    assert.ok(o.tasks.every((t) => t.progress === 0 && !t.done && t.points === 0 && t.doneBy === 0));
    assert.deepEqual([o.checkedIn, o.active, o.room, o.me.points], [false, 0, null, 0]);
    assert.ok(o.rank >= 1);

    await ok(call('POST', '/api/family/chat', { text: 'Günaydın aile' }, lead.session), 'sohbet');
    await ok(call('POST', '/api/family/checkin', {}, lead.session), 'yoklama');
    await ok(call('POST', '/api/family/checkin', {}, lead.session), 'yoklama tekrar');
    o = await overview(lead.session);
    assert.deepEqual([task(o, 'k-chat').progress, task(o, 'k-chat').done, task(o, 'k-checkin').progress, o.checkedIn], [1, true, 1, true]);
    assert.equal(o.me.points, 2, 'iki görev, ikişer değil birer puan');
    assert.equal(task(o, 'k-chat').doneBy, 1);
    assert.equal(o.active, 1);

    // The family room: the leader's open room; minutes in it count (the presence log), 15 for the task.
    const room = (await ok(call('POST', '/api/rooms', { title: `Aile odası ${rnd(2)}` }, lead.session), 'oda')).room;
    await h.sql.query("INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds) VALUES ($1, $2, now() - interval '20 minutes', now(), 1200)", [member.user.id, `oda-${room.id}`]);
    o = await overview(member.session);
    assert.equal(o.room.id, room.id);
    assert.deepEqual([task(o, 'k-room').progress, task(o, 'k-room').done], [20, true]);

    // Strangers see nothing and can't check in.
    const stranger = await signUp('Yabancı');
    assert.equal((await call('GET', '/api/family/overview', null, stranger.session))[0], 403);
    assert.equal((await call('POST', '/api/family/checkin', {}, stranger.session))[0], 403);
  });

  test('sohbet görevi bu haftanın satırlarını dizinden okur, ailenin eski sohbetini taramaz', async () => {
    const { family, lead } = await familyOf('Uzun Sohbet');
    // A long history: lines from earlier weeks, which this week's count never needs.
    await h.sql.query(
      "INSERT INTO family_messages (family_id, author, body, created_at) SELECT $1, $2, 'Eski satır', now() - interval '20 days' - g * interval '1 minute' FROM generate_series(1, 3000) g",
      [family.id, lead.user.id],
    );
    await ok(call('POST', '/api/family/chat', { text: 'Bu haftanın satırı' }, lead.session), 'sohbet');
    assert.equal(task(await overview(lead.session), 'k-chat').progress, 1, 'yalnız bu haftanın satırları sayılır');
    // The overview's count (family-more.mjs weekProgress) as the API sends it: by the family's lines since the week
    // began, from an index, not by walking every line the family ever wrote.
    await h.sql.query('ANALYZE family_messages');
    const c = await h.sql.connect();
    try {
      await c.query('SET enable_seqscan = off');
      const week = "(date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')";
      const sql = `SELECT author AS u, (created_at AT TIME ZONE 'Europe/Istanbul')::date AS d, count(*) AS n FROM family_messages WHERE family_id = $1 AND created_at >= ${week} GROUP BY 1, 2`;
      const plan = (await c.query(`EXPLAIN ${sql}`, [family.id])).rows.map((r) => r['QUERY PLAN']).join('\n');
      assert.match(plan, /family_messages_family_time/, plan);
    } finally {
      c.release();
    }
  });

  test('aile sohbetinden hediye: yalnızca aileden birine, sohbette görünür, Gelir ayrı sayar', async () => {
    const { lead, member } = await familyOf('Hediye');
    await topUp(member.session, 5000);
    const stranger = await signUp('Dışarıdan');
    const [st] = await call('POST', '/api/gifts/send', { to: stranger.user.id, giftId: 'g2', count: 1, place: 'family', ref: rnd(6) }, member.session);
    assert.equal(st, 403, 'aile dışına aile sohbetinden hediye yok');
    assert.equal((await me(member.session)).coins, 5000, 'reddedilen hediye jeton almaz');

    await ok(call('POST', '/api/gifts/send', { to: lead.user.id, giftId: 'g2', count: 10, place: 'family', ref: rnd(6) }, member.session), 'hediye');
    await ok(call('POST', '/api/gifts/send', { to: lead.user.id, giftId: 'c9', count: 1, ref: rnd(6) }, member.session), 'ikili hediye');
    const chat = await ok(call('GET', '/api/family/chat', null, lead.session), 'sohbet');
    assert.ok(chat.messages.some((m) => m.author.id === member.user.id && m.text.includes('Kalp ×10')), 'sohbette görünür');
    const o = await overview(member.session);
    assert.deepEqual([task(o, 'k-chatgift').progress, task(o, 'k-chatgift').points], [500, 2], '400 jetonda 2 puan');
    assert.deepEqual([task(o, 'k-cp').progress, task(o, 'k-cp').points], [777, 4], 'Çift hediyesi 350 jetonda 2 puan');
    assert.equal(task(o, 'k-newbie').progress, 2, 'yeni üyeye hediye');
    assert.equal(o.me.gifts, 1277);
    assert.equal(o.highlights[0].id, member.user.id);
    const income = await ok(call('GET', '/api/wallet/income?period=all', null, lead.session), 'gelir');
    assert.equal(income.sources.find((x) => x.key === 'family').diamonds, 500);
  });

  test('sandık: haftası yetince, katkı verene, kişi başı haftada bir, normal jeton', async () => {
    const { family, lead, member } = await familyOf('Sandık');
    const late = await signUp('Hiç katkısız');
    await ok(call('POST', '/api/family/join', { id: family.id }, late.session), 'katıl');
    assert.equal((await call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, lead.session))[0], 409, 'hafta yetmedi');
    assert.equal((await call('POST', '/api/family/chest', { chest: 'yok', ref: rnd(6) }, lead.session))[0], 400);

    await topUp(member.session, 10000);
    await topUp(member.session, 5000);
    await ok(call('POST', '/api/gifts/send', { to: lead.user.id, giftId: 'g5', count: 25, place: 'family', ref: rnd(6) }, member.session), 'hediye');
    let o = await overview(lead.session);
    assert.equal(o.week.power, 12_500);
    assert.deepEqual(o.chests.map((c) => [c.id, c.reached, c.claimed]), [['c1', true, false], ['c2', false, false], ['c3', false, false], ['c4', false, false]]);
    // No weekly family bonus any more (the owners, 29 Nov 2026): older apps read zero.
    assert.deepEqual(o.bonus, { rate: 0, pool: 0 });

    // The leader did nothing yet this week (the founding fee is no gift): no chest.
    assert.equal((await call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, lead.session))[0], 409, 'katkı yok');
    await ok(call('POST', '/api/family/checkin', {}, lead.session), 'yoklama');
    const before = (await me(lead.session)).coins;
    const ref = rnd(6);
    const both = await Promise.all([1, 2].map(() => call('POST', '/api/family/chest', { chest: 'c1', ref }, lead.session)));
    assert.deepEqual(both.map((x) => x[0]), [200, 200], JSON.stringify(both.map((x) => x[1].error)));
    assert.equal(both[0][1].coins, 20);
    assert.equal((await me(lead.session)).coins, before + 20, 'bir kez');
    assert.equal((await call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, lead.session))[0], 409, 'bu hafta zaten açtı');
    assert.equal((await call('POST', '/api/family/chest', { chest: 'c2', ref: rnd(6) }, lead.session))[0], 409, 'ikinci sandığa yetmedi');
    o = await overview(lead.session);
    assert.equal(o.chests[0].claimed, true);
    const reward = await h.sql.query("SELECT sum(remaining)::int AS n FROM coin_lots WHERE user_id = $1 AND channel = 'gorev'", [lead.user.id]);
    assert.equal(reward.rows[0].n, 20, 'sandığın jetonu: her yerde harcanır');
    // Chest coins are normal coins (owners, 2 Jan 2027): an account with nothing else gifts with them.
    assert.equal(before, 0);
    const [gst, g] = await call('POST', '/api/gifts/send', { to: member.user.id, giftId: 'g1', count: 1, ref: rnd(8) }, lead.session);
    assert.equal(gst, 200, g.error);
    // A chest or task lot given before (still 'odul'): migration 355 makes it 'gorev', and it pays for a gift too.
    await h.credit(lead.user.id, 50, { channel: 'odul', reason: 'Aile sandığı: Yeşil Sandık' });
    await h.sql.query(await readFile(new URL('../migrations/355_reward_coins_normal.sql', import.meta.url), 'utf8'));
    const left = await h.sql.query("SELECT coalesce(sum(remaining) FILTER (WHERE channel = 'odul'), 0)::int AS old, sum(remaining) FILTER (WHERE channel = 'gorev')::int AS now FROM coin_lots WHERE user_id = $1", [lead.user.id]);
    assert.equal(left.rows[0].old, 0);
    assert.ok(left.rows[0].now >= 50);

    // The member who gave gifts opens it too; the one who did nothing can't.
    await ok(call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, member.session), 'üye sandığı');
    assert.equal((await call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, late.session))[0], 409);

    // Leaving and joining another family doesn't open this week's chest again.
    const other = await familyOf('Öbür');
    await topUp(other.member.session, 10000);
    await topUp(other.member.session, 5000);
    await ok(call('POST', '/api/gifts/send', { to: other.lead.user.id, giftId: 'g5', count: 25, place: 'family', ref: rnd(6) }, other.member.session), 'öbür hediye');
    await ok(call('POST', '/api/family/leave', {}, member.session), 'ayrıl');
    await ok(call('POST', '/api/family/join', { id: other.family.id }, member.session), 'öbürüne katıl');
    await ok(call('POST', '/api/family/checkin', {}, member.session), 'yeni ailede yoklama');
    const [again, why] = await call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, member.session);
    assert.equal(again, 409);
    assert.match(why.error, /zaten/, 'haftada bir, hangi ailede olursa');
  });

  test('etiket ve tema: lider seçer, tema aile seviyesiyle açılır', async () => {
    const { lead, member } = await familyOf('Tema');
    const j = await ok(call('POST', '/api/family/settings', { tag: 'SC1', theme: 'ates' }, lead.session), 'etiket');
    assert.deepEqual([j.family.tag, j.family.theme], ['SC1', 'ates']);
    assert.equal((await call('POST', '/api/family/settings', { tag: 'BİZ' }, member.session))[0], 403, 'üye değiştiremez');
    assert.equal((await call('POST', '/api/family/settings', { tag: 'a-b' }, lead.session))[0], 400, 'yalnızca harf ve rakam');
    assert.equal((await call('POST', '/api/family/settings', { tag: 'çokuzunetiket' }, lead.session))[0], 400, 'en fazla 8');
    assert.equal((await call('POST', '/api/family/settings', { theme: 'orman' }, lead.session))[0], 403, 'Lv.4 tema');
    assert.equal((await call('POST', '/api/family/settings', { theme: 'yok' }, lead.session))[0], 400);
    const view = (await call('GET', '/api/family', null, member.session))[1].family;
    assert.deepEqual([view.tag, view.theme], ['SC1', 'ates']);
    await ok(call('POST', '/api/family/settings', { tag: '' }, lead.session), 'etiketi kaldır');
  });

  test('davet: lider ya da yardımcı davet eder, davetli kabul edince katılır; çevrim içi üyeler; aile şikâyeti', async () => {
    const { family, lead, member } = await familyOf('Davet');
    const guest = await signUp('Davetli');
    const other = await signUp('Öteki');
    assert.equal((await call('POST', '/api/family/invite', { userId: guest.user.id }, member.session))[0], 403, 'üye davet edemez');
    await ok(call('POST', '/api/family/invite', { userId: guest.user.id }, lead.session), 'davet');
    await ok(call('POST', '/api/family/invite', { userId: guest.user.id }, lead.session), 'tekrar davet');
    assert.equal((await call('POST', '/api/family/invite', { userId: member.user.id }, lead.session))[0], 409, 'ailesi olan davet edilmez');
    const inv = await ok(call('GET', '/api/family/invites', null, guest.session), 'davetler');
    assert.deepEqual(inv.invites.map((x) => [x.family.id, x.by.id]), [[family.id, lead.user.id]]);
    assert.equal((await call('POST', '/api/family/invite/answer', { id: family.id, accept: true }, other.session))[0], 404, 'davetsiz katılınmaz');
    assert.deepEqual(await ok(call('POST', '/api/family/invite/answer', { id: family.id, accept: true }, guest.session), 'kabul'), { joined: true });
    assert.equal((await ok(call('GET', '/api/family', null, guest.session), 'aile')).family.id, family.id);
    assert.equal((await ok(call('GET', '/api/family/invites', null, guest.session), 'davetler')).invites.length, 0, 'katılınca davetler düşer');

    await ok(call('POST', '/api/family/invite', { userId: other.user.id }, lead.session), 'ikinci davet');
    assert.deepEqual(await ok(call('POST', '/api/family/invite/answer', { id: family.id, accept: false }, other.session), 'ret'), { joined: false });
    assert.equal((await ok(call('GET', '/api/family/invites', null, other.session), 'davetler')).invites.length, 0);

    // The members signed in a moment ago are online (Birlikte oynuyor), myself not listed.
    const o = await overview(lead.session);
    assert.ok(o.online.some((x) => x.id === member.user.id && x.room === null));
    assert.ok(!o.online.some((x) => x.id === lead.user.id));
    assert.equal(o.onlineCount, o.online.length, 'çevrim içi sayısı');

    const [st] = await call('POST', '/api/report', { type: 'family', id: String(family.id), reason: 'Uygunsuz ad', note: 'Aile adında küfür var.' }, other.session);
    assert.equal(st, 200, 'aile şikâyet edilebilir');
  });
});


describe('Aile üyeleri penceresi (GET /api/family/presence)', () => {
  test('çevrim içi üyeler üstte, çevrim dışılar son görülmeyle; gizlilik ayarları geçerli; ailesiz 403', async () => {
    const { family, lead, member } = await familyOf('Pencere');
    const away = await signUp('Pencere Uzak');
    const hidden = await signUp('Pencere Gizli');
    for (const x of [away, hidden]) assert.deepEqual(await ok(call('POST', '/api/family/join', { id: family.id }, x.session), 'katıl'), { joined: true });
    const awaySince = (u, interval) => h.sql.query(`UPDATE sessions SET last_seen_at = now() - interval '${interval}' WHERE user_id = $1`, [u.user.id]);
    await awaySince(away, '2 hours');
    await awaySince(hidden, '3 hours');

    let p = await ok(call('GET', '/api/family/presence', null, lead.session), 'pencere');
    assert.deepEqual(p.online.map((x) => [x.id, x.room]), [[member.user.id, null]], 'çevrim içi üye');
    assert.deepEqual(p.offline.map((x) => x.id), [away.user.id, hidden.user.id], 'çevrim dışılar en son görülen önce');
    assert.ok(p.offline.every((x) => x.lastSeenAt), 'son görülme');
    assert.ok(!p.online.concat(p.offline).some((x) => x.id === lead.user.id), 'kendim yokum');

    await ok(call('PATCH', '/api/me/privacy', { showLastSeen: false }, hidden.session), 'son görülme gizli');
    await awaySince(hidden, '3 hours'); // the request above was a visit
    p = await ok(call('GET', '/api/family/presence', null, lead.session), 'pencere');
    assert.equal(p.offline.find((x) => x.id === hidden.user.id).lastSeenAt, null, 'gizli son görülme gösterilmez');
    await ok(call('PATCH', '/api/me/privacy', { showOnline: false }, member.session), 'çevrim içi gizli');
    p = await ok(call('GET', '/api/family/presence', null, lead.session), 'pencere');
    assert.equal(p.online.length, 0);
    assert.equal(p.offline.find((x) => x.id === member.user.id).lastSeenAt, null, 'çevrim içi gizli: zaman da yok');

    const loner = await signUp('Pencere Ailesiz');
    assert.equal((await call('GET', '/api/family/presence', null, loner.session))[0], 403);
  });
});

describe('Aile kuralları panelden (Canlı ayarlar)', () => {
  test('görev puanı ve hedefi, sandığın hedefi, jetonu ve katkı sınırı, tema seviyesi', async () => {
    const admin = await h.account('Aile Ayarcısı', 'admin');
    const setLive = async (changes) => {
      const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
      return ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Aile testi', baseV: view.v, confirm: true }, admin.session), 'ayar kaydı');
    };
    await setLive({ family_task_checkin_power: 4, family_task_room_goal: 30, family_task_chatgift_per: 100, family_chest_c1_need: 2_000, family_chest_c1_coins: 7, family_chest_min_contribution: 0, family_theme_gece_level: 5 });
    try {
      const { family, lead, member } = await familyOf('Ayarlı');
      await ok(call('POST', '/api/family/checkin', {}, lead.session), 'yoklama');
      let o = await overview(lead.session);
      assert.deepEqual([task(o, 'k-checkin').power, task(o, 'k-checkin').points, task(o, 'k-room').goal, task(o, 'k-chatgift').per], [4, 4, 30, 100]);
      assert.equal(o.me.points, 4);
      assert.deepEqual([o.chests[0].need, o.chests[0].coins, o.chestMin], [2_000, 7, 0]);
      // 2.500 coins of family gifts reach the lowered goal; the member without a contribution opens it too (0).
      await topUp(member.session, 5000);
      await ok(call('POST', '/api/gifts/send', { to: lead.user.id, giftId: 'g5', count: 5, place: 'family', ref: rnd(6) }, member.session), 'hediye');
      o = await overview(lead.session);
      assert.equal(o.chests[0].reached, true);
      const late = await signUp('Katkısız Üye');
      await ok(call('POST', '/api/family/join', { id: family.id }, late.session), 'katıl');
      const opened = await ok(call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, late.session), 'sandık');
      assert.equal(opened.coins, 7);
      // A theme opens at the family's level as set: Gece Moru at Lv.5 now, the family is Lv.2.
      const theme = await call('POST', '/api/family/settings', { theme: 'gece' }, lead.session);
      assert.equal(theme[0], 403, JSON.stringify(theme[1]));
      assert.match(theme[1].error, /Lv\.5/);
      assert.equal((await ok(call('GET', '/api/catalog'), 'katalog')).family.themes.gece, 5);
    } finally {
      await setLive({ family_task_checkin_power: null, family_task_room_goal: null, family_task_chatgift_per: null, family_chest_c1_need: null, family_chest_c1_coins: null, family_chest_min_contribution: null, family_theme_gece_level: null });
    }
  });
});

// A chest opening whose answer was lost is sent again with the same ref (the app's once()). It gets its replay
// whatever changed since: the checks that can change are a first try's only (CLAUDE.md, money).
describe('Aile sandığı: tekrar', () => {
  test('açılmış sandığın tekrarı: hafta ve ayar değişse de, aileden ayrılsa da kendi cevabını alır', async () => {
    const { lead, member } = await chestReady('Tekrar');
    const ref = rnd(6);
    const first = await ok(call('POST', '/api/family/chest', { chest: 'c1', ref }, member.session), 'sandık');
    assert.deepEqual([first.replay, first.coins], [false, 20]);
    const coins = (await me(member.session)).coins;
    try {
      // As when the week turns before the retry (the family's week below the chest's goal), and the chest's reward
      // changed meanwhile: the retry is the replay of what was paid.
      await h.setLive({ family_chest_c1_need: 50_000, family_chest_c1_coins: 35 });
      const again = await ok(call('POST', '/api/family/chest', { chest: 'c1', ref }, member.session), 'tekrar');
      assert.deepEqual([again.replay, again.coins, again.user.coins], [true, 20, coins], 'açılan sandığın jetonu');
      const [st, j] = await call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, member.session);
      assert.equal(st, 409, 'yeni deneme kurala bakar');
      assert.match(j.error, /50\.000/);
    } finally {
      await h.setLive({ family_chest_c1_need: null, family_chest_c1_coins: null });
    }
    // A ref used for something else (a gift) is no chest's replay.
    const giftRef = rnd(6);
    await ok(call('POST', '/api/gifts/send', { to: lead.user.id, giftId: 'g1', count: 1, ref: giftRef }, member.session), 'hediye');
    const [gst, gj] = await call('POST', '/api/family/chest', { chest: 'c1', ref: giftRef }, member.session);
    assert.deepEqual([gst, gj.error], [409, 'Geçersiz istek kimliği']);
    const before = (await me(member.session)).coins;
    // Out of the family now: the retry is still its replay; a new try is refused.
    await ok(call('POST', '/api/family/leave', {}, member.session), 'ayrıl');
    const out = await ok(call('POST', '/api/family/chest', { chest: 'c1', ref }, member.session), 'ayrıldıktan sonra tekrar');
    assert.deepEqual([out.replay, out.coins], [true, 20]);
    assert.equal((await call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, member.session))[0], 403);
    assert.equal((await me(member.session)).coins, before, 'tekrarlar jeton vermez');
  });

  test('kontroller sürerken aileden ayrılan: sunucu hatası değil 403, jeton yok', async () => {
    const { member } = await chestReady('Yarış');
    const before = (await me(member.session)).coins;
    // The opening stops in its checks (the overview reads this week's claims) while the member leaves.
    const c = await h.sql.connect();
    let res;
    try {
      await c.query('BEGIN');
      await c.query('LOCK TABLE family_chest_claims IN ACCESS EXCLUSIVE MODE');
      const pending = call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(6) }, member.session);
      await lockWaiters('FROM family_chest_claims WHERE user_id = $1 AND week = $2');
      await ok(call('POST', '/api/family/leave', {}, member.session), 'ayrıl');
      await c.query('COMMIT');
      res = await pending;
    } finally {
      c.release();
    }
    assert.deepEqual([res[0], res[1].error], [403, 'Bir ailede değilsin'], JSON.stringify(res[1]));
    assert.equal((await me(member.session)).coins, before);
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM family_chest_claims WHERE user_id = $1', [member.user.id])).rows[0].n, 0);
  });

  test('Aile Hazinesi açılınca: eski sandığın tekrarı yine kendi cevabını alır, yeni deneme "güncelle"', async () => {
    const { member } = await chestReady('Hazine Tekrar');
    const ref = rnd(6);
    await ok(call('POST', '/api/family/chest', { chest: 'c1', ref }, member.session), 'sandık');
    // Last in this file: nothing after it runs with Aile gelişimi once on.
    await h.setLive({ family_growth_on: 1, family_eco_on: 1 });
    try {
      const again = await ok(call('POST', '/api/family/chest', { chest: 'c1', ref }, member.session), 'tekrar');
      assert.deepEqual([again.replay, again.coins], [true, 20]);
      const [st, j] = await call('POST', '/api/family/chest', { chest: 'c2', ref: rnd(6) }, member.session);
      assert.deepEqual([st, j.code], [409, 'update_required']);
    } finally {
      await h.setLive({ family_growth_on: null, family_eco_on: null });
    }
  });
});
