// Aile Faz 6 (family-guard.mjs) against a real Postgres: the scan flags members on one phone, someone hopping
// between families, two members gifting each other back and forth, and rewards taken in several families; a flag
// takes nothing by itself; staff hold the person's points (they write an appeal), let them go, take back their recent
// points or close it, each with a reason in the audit log; the overview and the alerts count what waits.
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
let easy = null;
async function familyWith(name, n = 0) {
  await (easy ??= h.setLive({ family_found_min_level: 0, family_found_min_days: 0, family_growth_on: 1, family_rejoin_hours: 0, family_guard_ring_coins: 1_000, family_guard_alert: 1 }));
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
const admin = async () => (staff ??= await h.account('Güvenlik Yönetimi', 'admin'));
const scan = async () => ok(call('POST', '/api/admin/families/suspicions/scan', {}, (await admin()).session), 'tara');
// Staff's recount; while the server's own minute count holds the lock it counts nothing (counted 0): again.
async function recount(body = {}) {
  for (let i = 0; i < 40; i++) {
    const r = await ok(call('POST', '/api/admin/families/recount', body, (await admin()).session), 'say');
    if (r.counted > 0) return r;
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error('sayım yapılamadı');
}
const flags = async (uid) => (await q('SELECT kind, status FROM family_suspicions WHERE user_id = $1 ORDER BY kind', [uid])).rows;

describe('Aile Faz 6', () => {
  test('tarama dört durumu işaretler; işaret kendi başına bir şey almaz', async () => {
    const A = await familyWith('Tarama', 2);
    const [a, b] = A.members;
    // One phone, two members.
    const dev = (await q("INSERT INTO device_registry (platform, install_hash) VALUES ('android', $1) RETURNING id", [rnd(12)])).rows[0].id;
    await q('INSERT INTO device_accounts (device_id, user_id) VALUES ($1, $2), ($1, $3)', [dev, a.user.id, b.user.id]);
    // Gifts back and forth.
    await h.credit(a.user.id, 5_000);
    await h.credit(b.user.id, 5_000);
    await ok(call('POST', '/api/gifts/send', { to: b.user.id, giftId: 'g5', count: 5, ref: rnd(6) }, a.session), 'a→b');
    await ok(call('POST', '/api/gifts/send', { to: a.user.id, giftId: 'g5', count: 5, ref: rnd(6) }, b.session), 'b→a');
    // Someone moving between families, with rewards taken in two of them.
    const hopper = await signUp('Gezgin');
    const others = [await familyWith('Durak Bir', 0), await familyWith('Durak İki', 0)];
    for (const o of others) {
      await ok(call('POST', '/api/family/join', { id: o.f.id }, hopper.session), 'katıl');
      await ok(call('POST', '/api/family/leave', {}, hopper.session), 'ayrıl');
    }
    await ok(call('POST', '/api/family/join', { id: A.f.id }, hopper.session), 'son aile');
    await q("INSERT INTO family_task_claims (task_id, family_id, user_id, period) VALUES ('gunluk-ziyaret', $1, $3, 'd:x'), ('gunluk-ziyaret', $2, $3, 'd:y')", [others[0].f.id, A.f.id, hopper.user.id]);
    const r = await scan();
    // The server's own look, a moment before, may have marked some already: then they are found, not fresh.
    const marked = (await q('SELECT count(*)::int AS n FROM family_suspicions')).rows[0].n;
    assert.ok(r.found >= 5 && marked >= 5 && r.fresh <= r.found && r.off === false, JSON.stringify(r));
    assert.deepEqual(await flags(a.user.id), [{ kind: 'gift_ring', status: 'open' }, { kind: 'shared_device', status: 'open' }]);
    assert.deepEqual((await flags(hopper.user.id)).map((x) => x.kind), ['join_hop', 'reward_hop']);
    assert.deepEqual((await flags(A.lead.user.id)).length, 0, 'temiz üye');
    // Scanning again doesn't duplicate, and nothing is new.
    assert.equal((await scan()).fresh, 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM family_suspicions WHERE user_id = $1', [a.user.id])).rows[0].n, 2);
    // A flag alone changes nothing: points still come.
    await ok(call('POST', '/api/family/chat', { text: 'Puanım hâlâ geliyor mu' }, a.session), 'yaz');
    assert.ok((await q("SELECT 1 FROM family_score_events WHERE user_id = $1 AND metric = 'chat'", [a.user.id])).rowCount);
    // The overview and the alerts count what waits.
    const a0 = await admin();
    assert.ok((await ok(call('GET', '/api/admin/families/overview', null, a0.session), 'genel')).overview.suspicious.open >= 4);
    assert.ok((await ok(call('GET', '/api/admin/alerts', null, a0.session), 'uyarı')).warnings.some((w) => w.code === 'family_suspicious'));
    const list = await ok(call('GET', '/api/admin/families/suspicions?status=open', null, a0.session), 'liste');
    const ring = list.suspicions.find((x) => x.kind === 'gift_ring' && x.person.name === a.user.name);
    assert.equal(ring.kindName, 'Karşılıklı büyük hediye');
    assert.equal(ring.family.tag, null);
    assert.equal(list.more, false);
    assert.ok(!JSON.stringify(list).includes(a.user.id), 'hesap kimliği yok');
  });

  test('kararlar: beklet (itiraz yazılır), serbest bırak, geri al, temizle; gerekçe ve denetim', async () => {
    const A = await familyWith('Karar', 2);
    const [a, b] = A.members;
    const dev = (await q("INSERT INTO device_registry (platform, install_hash) VALUES ('android', $1) RETURNING id", [rnd(12)])).rows[0].id;
    await q('INSERT INTO device_accounts (device_id, user_id) VALUES ($1, $2), ($1, $3)', [dev, a.user.id, b.user.id]);
    await scan();
    const a0 = await admin();
    const id = (await q("SELECT id FROM family_suspicions WHERE user_id = $1 AND kind = 'shared_device'", [a.user.id])).rows[0].id;
    await refused(call('POST', '/api/admin/families/suspicions/decide', { id, action: 'hold', reason: 'x' }, a0.session), 400, /Gerekçe/);
    await refused(call('POST', '/api/admin/families/suspicions/decide', { id, action: 'release', reason: 'Henüz bekletilmedi' }, a0.session), 409);
    await ok(call('POST', '/api/admin/families/suspicions/decide', { id, action: 'hold', reason: 'Aynı cihaz, inceleniyor' }, a0.session), 'beklet');
    // Held: no points, the app says so, an appeal is written.
    const xp0 = Number((await q('SELECT xp FROM families WHERE id = $1', [A.f.id])).rows[0].xp);
    for (const x of ['Bekletilirken yazıyorum', 'Bir mesaj daha yazdım', 'Üçüncü mesajım da bu']) await ok(call('POST', '/api/family/chat', { text: x }, a.session), 'yaz');
    // Written, waiting: not in the family's experience or the person's contribution yet.
    const waiting = (await q("SELECT count(*) FILTER (WHERE held_at IS NOT NULL)::int AS held, count(*) FILTER (WHERE held_at IS NULL)::int AS counted FROM family_score_events WHERE user_id = $1 AND metric = 'chat'", [a.user.id])).rows[0];
    assert.deepEqual([waiting.held > 0, waiting.counted], [true, 0]);
    assert.equal(Number((await q('SELECT xp FROM families WHERE id = $1', [A.f.id])).rows[0].xp), xp0, 'aile deneyimi beklemede');
    assert.equal(Number((await q('SELECT akp FROM family_members WHERE user_id = $1', [a.user.id])).rows[0].akp), 0, 'katkı beklemede');
    const g = await ok(call('GET', '/api/family/growth', null, a.session), 'gelişim');
    assert.equal(g.held, true);
    // My own task's reward waits (not taken and lost); it's there after the release.
    const task = g.tasks.find((x) => x.id === 'gunluk-sohbet');
    assert.deepEqual([task.done, task.claimable, task.waiting], [true, false, true]);
    await refused(call('POST', '/api/family/tasks/claim', { task: 'gunluk-sohbet' }, a.session), 409, /inceleniyor/);
    await refused(call('POST', '/api/family/appeal', { text: 'kısa' }, a.session), 400);
    await ok(call('POST', '/api/family/appeal', { text: 'Bu telefon kardeşimle ortak, ikimiz de gerçek üyeyiz' }, a.session), 'itiraz');
    await refused(call('POST', '/api/family/appeal', { text: 'Benim bekletilen puanım yok aslında' }, A.lead.session), 409);
    const listed = (await ok(call('GET', '/api/admin/families/suspicions?status=held', null, a0.session), 'liste')).suspicions.find((x) => x.id === String(id));
    assert.match(listed.appeal.text, /kardeşimle/);
    // Let go: what waited comes in, and new points count again.
    const rel = await ok(call('POST', '/api/admin/families/suspicions/decide', { id, action: 'release', reason: 'İtiraz yerinde' }, a0.session), 'serbest');
    assert.ok(rel.released >= waiting.held, `serbest: ${rel.released}`);
    assert.ok(Number((await q('SELECT akp FROM family_members WHERE user_id = $1', [a.user.id])).rows[0].akp) > 0, 'bekleyen katkı geldi');
    assert.ok(Number((await q('SELECT xp FROM families WHERE id = $1', [A.f.id])).rows[0].xp) > xp0, 'bekleyen deneyim geldi');
    assert.equal((await ok(call('POST', '/api/family/tasks/claim', { task: 'gunluk-sohbet' }, a.session), 'ödül')).akp, 20);
    await ok(call('POST', '/api/family/chat', { text: 'Serbest kaldıktan sonra' }, a.session), 'yaz');
    const after = (await q("SELECT count(*) FILTER (WHERE held_at IS NOT NULL)::int AS held, count(*)::int AS n FROM family_score_events WHERE user_id = $1 AND metric = 'chat'", [a.user.id])).rows[0];
    assert.deepEqual([after.held, after.n], [0, waiting.held + 1]);
    // b: their recent points taken back.
    await ok(call('POST', '/api/family/chat', { text: 'Benim de puanım var' }, b.session), 'yaz');
    const idB = (await q("SELECT id FROM family_suspicions WHERE user_id = $1 AND kind = 'shared_device'", [b.user.id])).rows[0].id;
    const xp = Number((await q('SELECT xp FROM families WHERE id = $1', [A.f.id])).rows[0].xp);
    const r = await ok(call('POST', '/api/admin/families/suspicions/decide', { id: idB, action: 'reverse', reason: 'İkinci hesap', days: 7 }, a0.session), 'geri al');
    assert.ok(r.reversed >= 1);
    assert.ok(Number((await q('SELECT xp FROM families WHERE id = $1', [A.f.id])).rows[0].xp) < xp);
    assert.equal(Number((await q('SELECT akp FROM family_members WHERE user_id = $1', [b.user.id])).rows[0].akp), 0);
    await refused(call('POST', '/api/admin/families/suspicions/decide', { id: idB, action: 'hold', reason: 'Tekrar' }, a0.session), 409, /zaten geri/);
    await ok(call('POST', '/api/admin/families/suspicions/decide', { id: idB, action: 'clear', reason: 'Kapatıldı' }, a0.session), 'temizle');
    assert.ok((await q("SELECT count(*)::int AS n FROM audit_events WHERE action LIKE 'family.suspicion_%'")).rows[0].n >= 4);
    await refused(call('GET', '/api/admin/families/suspicions', null, a.session), 403);
  });

  test('Birlik Anıtı: ayın geçmiş günleri günde bir kez sayılır, dakikalık sayım bugünü ekler', async (t) => {
    const day = (await q("SELECT (date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul'))::date AS m, (now() AT TIME ZONE 'Europe/Istanbul')::date AS d")).rows[0];
    if (day.m.getTime() === day.d.getTime()) return t.skip('ayın ilk günü: geçmiş gün yok');
    await h.setLive({ family_eco_on: 1 });
    const A = await familyWith('Anıt Geçmiş', 1);
    const [a] = A.members;
    const points = async () => Number((await q('SELECT points FROM family_monuments WHERE family_id = $1', [A.f.id])).rows[0]?.points ?? 0);
    // 30 room minutes on the month's first day: 30 + 10 for an active member's day.
    await q("INSERT INTO family_day_counts (user_id, family_id, day, metric, n) VALUES ($1, $2, $3, 'room_min', 30)", [a.user.id, A.f.id, day.m]);
    const a0 = await admin();
    await recount({ full: true });
    const past = await points();
    assert.ok(past >= 40, `geçmiş gün: ${past}`);
    assert.equal(Number((await q('SELECT base FROM family_monuments WHERE family_id = $1', [A.f.id])).rows[0].base), 40, 'geçmiş günler bir kez');
    // Today's line adds to it; the past isn't counted twice.
    await ok(call('POST', '/api/family/chat', { text: 'Anıta bugün de katkı' }, a.session), 'yaz');
    await recount({});
    await recount({});
    const now = await points();
    assert.ok(now > past && now < past + 40, `bugün eklendi: ${past} → ${now}`);
  });

  test('bekletilen puan geri alınınca iptal olur; bekletilen kişi anıta sayılmaz; kapanan kayıt 30 gün sonra yeniden açılır', async () => {
    await h.setLive({ family_eco_on: 1 }).catch(() => undefined); // already on from the Anıt test (400 "Değişiklik yok")
    const A = await familyWith('İptal', 2);
    const [a, b] = A.members;
    const dev = (await q("INSERT INTO device_registry (platform, install_hash) VALUES ('android', $1) RETURNING id", [rnd(12)])).rows[0].id;
    await q('INSERT INTO device_accounts (device_id, user_id) VALUES ($1, $2), ($1, $3)', [dev, a.user.id, b.user.id]);
    await scan();
    const a0 = await admin();
    const idA = (await q("SELECT id FROM family_suspicions WHERE user_id = $1 AND kind = 'shared_device'", [a.user.id])).rows[0].id;
    const say = (u, t) => ok(call('POST', '/api/family/chat', { text: t }, u.session), 'yaz');
    const monument = async () => Number((await q('SELECT points FROM family_monuments WHERE family_id = $1', [A.f.id])).rows[0]?.points ?? 0);
    // Held: their talk doesn't raise the Anıt; let go, it does.
    await ok(call('POST', '/api/admin/families/suspicions/decide', { id: idA, action: 'hold', reason: 'Aynı cihaz, inceleniyor' }, a0.session), 'beklet');
    await recount();
    const before = await monument();
    await say(a, 'Bekletilirken anıta yazıyorum');
    await recount();
    assert.equal(await monument(), before, 'bekletilen kişi anıta sayılmaz');
    // Taken back while held: what waited is cancelled, the totals don't drop for points they never had.
    const xp = Number((await q('SELECT xp FROM families WHERE id = $1', [A.f.id])).rows[0].xp);
    const r = await ok(call('POST', '/api/admin/families/suspicions/decide', { id: idA, action: 'reverse', reason: 'İkinci hesap', days: 1 }, a0.session), 'geri al');
    assert.ok(r.reversed >= 1);
    assert.equal(Number((await q('SELECT xp FROM families WHERE id = $1', [A.f.id])).rows[0].xp), xp, 'bekleyen puan toplamdan düşülmez');
    assert.equal((await q('SELECT count(*)::int AS n FROM family_score_events WHERE user_id = $1 AND held_at IS NOT NULL AND reversed_at IS NULL', [a.user.id])).rows[0].n, 0);
    // No longer held: their talk counts for the Anıt again.
    await say(a, 'Artık bekletilmiyorum, yazıyorum');
    await recount();
    assert.ok((await monument()) > before, 'yeniden sayılır');
    // A closed flag stays closed while its decision is fresh, opens again once it's 30 days old.
    await scan();
    assert.equal((await q('SELECT status FROM family_suspicions WHERE id = $1', [idA])).rows[0].status, 'reversed');
    await q("UPDATE family_suspicions SET decided_at = now() - interval '31 days' WHERE id = $1", [idA]);
    assert.ok((await scan()).fresh >= 1);
    const again = (await q('SELECT status, decided_at, reason FROM family_suspicions WHERE id = $1', [idA])).rows[0];
    assert.deepEqual([again.status, again.decided_at, again.reason], ['open', null, null]);
    // A held flag still gets what the scan sees.
    const idB = (await q("SELECT id FROM family_suspicions WHERE user_id = $1 AND kind = 'shared_device'", [b.user.id])).rows[0].id;
    await ok(call('POST', '/api/admin/families/suspicions/decide', { id: idB, action: 'hold', reason: 'Aynı cihaz, inceleniyor' }, a0.session), 'beklet');
    await q("UPDATE family_suspicions SET last_at = now() - interval '2 hours' WHERE id = $1", [idB]);
    await scan();
    const held = (await q('SELECT status, last_at FROM family_suspicions WHERE id = $1', [idB])).rows[0];
    assert.ok(held.status === 'held' && new Date(held.last_at).getTime() > Date.now() - 60_000, 'bekletilen kayıt güncellenir');
  });

  test('geri al: geçen haftanın puanı yalnız toplamdan düşer; bu haftanınki haftalık katkıdan da, pencere dışındaki kalır', async () => {
    const A = await familyWith('Hafta Karar', 1);
    const [a] = A.members;
    const a0 = await admin();
    const no = String((await q('SELECT public_no FROM users WHERE id = $1', [a.user.id])).rows[0].public_no);
    // Whatever they earned so far stays out of the window (and in the totals).
    await q("UPDATE family_score_events SET created_at = created_at - interval '5 days' WHERE user_id = $1", [a.user.id]);
    const totals = async () => {
      const m = (await q('SELECT akp, akp_week FROM family_members WHERE user_id = $1', [a.user.id])).rows[0];
      return [Number(m.akp), Number(m.akp_week)];
    };
    const [akp0, week0] = await totals();
    const give = async (akp) => (await ok(call('POST', '/api/admin/families/score', { id: A.f.id, user: no, akp, reason: 'Hafta denemesi' }, a0.session), 'düzelt')).event;
    // 120 on last Sunday, inside a one-day window (the member's week never had it); 40 today, inside it; 25 earlier
    // this week, outside it.
    const lastWeek = await give(120);
    await q("UPDATE family_score_events SET day = (date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul'))::date - 1 WHERE id = $1", [lastWeek]);
    await q('UPDATE family_members SET akp_week = akp_week - 120 WHERE user_id = $1', [a.user.id]);
    await give(40);
    const outside = await give(25);
    await q("UPDATE family_score_events SET created_at = now() - interval '3 days' WHERE id = $1", [outside]);
    assert.deepEqual(await totals(), [akp0 + 185, week0 + 65]);
    const id = (await q("INSERT INTO family_suspicions (family_id, user_id, kind) VALUES ($1, $2, 'shared_device') RETURNING id", [A.f.id, a.user.id])).rows[0].id;
    const r = await ok(call('POST', '/api/admin/families/suspicions/decide', { id, action: 'reverse', reason: 'İkinci hesap', days: 1 }, a0.session), 'geri al');
    assert.equal(r.reversed, 2, 'pencerede iki hareket');
    // The total loses both; this week's contribution only today's 40, so the 25 outside the window stays in it.
    assert.deepEqual(await totals(), [akp0 + 25, week0 + 25], 'bu haftanın pencere dışındaki puanı kalır');
    assert.deepEqual((await q("SELECT id::text FROM family_score_events WHERE user_id = $1 AND reversed_at IS NULL AND akp > 0 AND created_at > now() - interval '1 day'", [a.user.id])).rows, []);
  });

  test('günlük sayımlar 70 gün saklanır', async () => {
    const A = await familyWith('Eski Günler', 1);
    const [a] = A.members;
    const old = "(now() AT TIME ZONE 'Europe/Istanbul')::date - 71";
    const kept = "(now() AT TIME ZONE 'Europe/Istanbul')::date - 69";
    await q(`INSERT INTO family_day_counts (user_id, family_id, day, metric, n) VALUES ($1, $2, ${old}, 'chat', 3), ($1, $2, ${kept}, 'chat', 4)`, [a.user.id, A.f.id]);
    await q(`INSERT INTO family_day_peers (user_id, peer, day) VALUES ($1, $2, ${old}), ($1, $2, ${kept})`, [a.user.id, A.lead.user.id]);
    await recount();
    assert.deepEqual((await q('SELECT n FROM family_day_counts WHERE user_id = $1 ORDER BY day', [a.user.id])).rows.map((x) => Number(x.n)).slice(0, 1), [4]);
    assert.equal((await q('SELECT count(*)::int AS n FROM family_day_peers WHERE user_id = $1', [a.user.id])).rows[0].n, 1);
  });
});
