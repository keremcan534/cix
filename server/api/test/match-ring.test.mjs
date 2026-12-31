// Hemen Tanış rings (one-on-one.mjs, migration 333; owners, 27 Dec 2026): a man who starts to wait rings every fitting
// woman streamer in the app for 40 seconds; the first to join talks to him, everyone else's card closes.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', CALL_SWEEP_MS: '300' });
const { call, signUp } = h;
const q = async (s, p) => (await h.sql.query(s, p)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return;
  throw new Error(`zaman aşımı: ${what}`);
};
async function person(name, gender) {
  const a = await signUp(name);
  await q('UPDATE users SET gender = $2 WHERE id = $1', [a.user.id, gender]);
  return a;
}
const man = (name = 'Bekleyen Can') => person(name, 'Erkek');
/** An approved agency streamer (a woman). */
async function star(name) {
  const a = await person(name, 'Kadın');
  const [ag] = await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`K${rnd(3).toUpperCase()}`, `Kıyı ${rnd(3)}`]);
  await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [a.user.id, ag.id]);
  return a;
}
/** A man whose free matches of the day are used, with `coins`. */
async function payingMan(name, coins = 1000) {
  const m = await man(name);
  for (let i = 0; i < 3; i++)
    await q("INSERT INTO calls (kind, mode, caller, callee, payer, free, max_seconds, status, ref) VALUES ('match', 'voice', $1, $1, $1, true, 58, 'ended', $2)", [m.user.id, rnd(6)]);
  if (coins) await ok(call('POST', '/api/wallet/test-topup', { amount: coins, ref: rnd(6) }, m.session), 'yükleme');
  return m;
}
const join = (p, mode = 'voice') => call('POST', '/api/match/join', { mode }, p.session);
const leave = (p) => ok(call('POST', '/api/match/leave', null, p.session), 'çık');
const state = (p, body = null) => ok(call('POST', '/api/match/state', body, p.session), 'durum');
const accept = (p, ring) => call('POST', '/api/match/accept', { ring }, p.session);
const hangUp = (p, id) => ok(call('POST', '/api/calls/end', { id }, p.session), 'bitir');
/** The cards this person's app would show now. */
const rings = async (p) => (await ok(call('GET', '/api/calls/current?rings=1', null, p.session), 'kartlar')).rings;
const coinsOf = async (p) => (await ok(call('GET', '/api/me', null, p.session), 'ben')).user.coins;
const fresh = async () => {
  await q('DELETE FROM match_queue');
  await q('UPDATE match_rings SET ended_at = now() WHERE ended_at IS NULL');
};
/** `m` starts to wait and rings; the ring's id, as `w` sees it. */
async function ringing(m, w, mode = 'voice') {
  assert.equal((await ok(join(m, mode), 'erkek bekler')).state, 'waiting');
  const r = await rings(w);
  assert.equal(r.length, 1, 'kart görünür');
  return r[0].id;
}

/** An open live line as the app opens it (`match=1`: a newer app). */
async function line(p, query = '?match=1') {
  const ctl = new AbortController();
  const res = await fetch(`${h.base}/api/live${query}`, { headers: { authorization: `Bearer ${p.session}` }, signal: ctl.signal });
  const events = [];
  (async () => {
    let raw = '';
    const dec = new TextDecoder();
    try {
      for await (const chunk of res.body) {
        raw += dec.decode(chunk, { stream: true });
        for (let i; (i = raw.indexOf('\n\n')) >= 0; raw = raw.slice(i + 2)) for (const l of raw.slice(0, i).split('\n')) if (l.startsWith('data: ')) events.push(JSON.parse(l.slice(6)));
      }
    } catch {
      // closed
    }
  })();
  const seen = (on) => events.filter((e) => e.type === 'match_ring' && e.on === on);
  return { events, seen, close: () => ctl.abort() };
}

describe('Hemen Tanış çağrısı: kime gider', () => {
  test('erkek sıraya girince uygulamadaki uygun yayıncının kartı çıkar; kim aradığı kartta yazmaz', async () => {
    await fresh();
    const m = await man('Gizli Can');
    const w = await star('Ece');
    const l = await line(w);
    const id = await ringing(m, w);
    await until(() => l.seen(true).length === 1, 'hat olayı');
    assert.deepEqual(l.seen(true)[0], { ring: id, on: true, type: 'match_ring' });
    const [r] = await rings(w);
    assert.equal(r.mode, 'voice');
    assert.ok(r.seconds > 30 && r.seconds <= 40, `kalan süre ${r.seconds}`);
    const text = JSON.stringify([r, l.events]);
    assert.ok(!text.includes('Gizli') && !text.includes(m.user.id), 'adı ve kimliği katılmadan görünmez');
    assert.equal((await ok(call('GET', '/api/calls/current', null, w.session), 'eski uygulama')).rings, undefined, 'eski uygulamanın cevabı değişmez');
    l.close();
  });

  test('ücretli eşleşmede kart dakikada kazanacağını söyler; ücretsizde kazanç yazmaz, ücretsiz olduğunu da söylemez', async () => {
    const w = await star('Nil');
    for (const [m, mode, earn] of [[await man('Hakkı Olan'), 'video', 0], [await payingMan('Ödeyen Can'), 'video', 100], [await payingMan('Ödeyen Cem'), 'voice', 60]]) {
      await fresh();
      await ringing(m, w, mode);
      const [{ id: _, seconds: _s, ...r }] = await rings(w);
      assert.deepEqual(r, { mode, earn });
    }
  });

  test('o türün araması kapalıysa, birini engellediyse, az önce görüştülerse, cezalıysa ya da görüşmedeyse gitmez', async () => {
    await fresh();
    const m = await man();
    const [open, noVoice, nobody, blocker, met, muted, busy] = await Promise.all(['Açık', 'Sesli Kapalı', 'Kimse', 'Engel', 'Görüştü', 'Cezalı', 'Meşgul'].map(star));
    const plain = await person('Yayıncı Değil', 'Kadın');
    const him = await person('Erkek Yayıncı', 'Erkek');
    await q("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, 'Ajans', 1, 'approved', $2)", [`K${rnd(3).toUpperCase()}`, him.user.id]);
    await ok(call('PATCH', '/api/me/privacy', { voiceCalls: false }, noVoice.session), 'sesli kapalı');
    await ok(call('PATCH', '/api/me/privacy', { callsFrom: 'nobody' }, nobody.session), 'kimse arayamaz');
    await ok(call('POST', '/api/block', { to: m.user.id }, blocker.session), 'engel');
    await q("INSERT INTO calls (kind, mode, caller, callee, status, ref) VALUES ('match', 'voice', $1, $2, 'ended', $3)", [m.user.id, met.user.id, rnd(6)]);
    const [reason] = await q('SELECT code FROM sanction_reasons LIMIT 1');
    await q(
      `INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, internal_note, start_at, expires_at, is_permanent, status, created_by, created_role, source)
       VALUES ($1, 'mute_all', 'global', $2, 'deneme', 'deneme', now(), now() + interval '1 hour', false, 'active', $1, 'admin', 'manual')`,
      [muted.user.id, reason.code],
    );
    const [k] = await q("INSERT INTO calls (kind, mode, caller, callee, status, started_at, ref) VALUES ('call', 'voice', $1, $2, 'live', now(), $3) RETURNING id", [plain.user.id, busy.user.id, rnd(6)]);
    const all = [open, noVoice, nobody, blocker, met, muted, busy, plain, him];
    const lines = await Promise.all(all.map((p) => line(p)));
    const id = await ringing(m, open);
    await until(() => lines[0].seen(true).length === 1, 'açık olan duyar');
    await sleep(150);
    for (let i = 1; i < all.length; i++) {
      assert.equal(lines[i].seen(true).length, 0, `${all[i].user.name} duymaz`);
      assert.deepEqual(await rings(all[i]), [], `${all[i].user.name} görmez`);
      assert.equal((await accept(all[i], id))[0], all[i] === muted ? 403 : 409, `${all[i].user.name} katılamaz`);
    }
    assert.equal((await state(m)).state, 'waiting', 'reddedilenler sırayı bozmaz');
    // Her call over, she sees it too; and a video ring reaches the one with voice off.
    await q("UPDATE calls SET status = 'ended', ended_at = now() WHERE id = $1", [k.id]);
    assert.equal((await rings(busy)).length, 1, 'görüşmesi bitince görür');
    await leave(m);
    await ok(join(m, 'video'), 'görüntülü');
    assert.equal((await rings(noVoice)).length, 1, 'görüntülü tercihi açık');
    lines.forEach((l) => l.close());
  });

  test('ekip test hesabı ile gerçek kişi birbirine çalmaz', async () => {
    await fresh();
    const m = await man();
    const w = await star('Deneme Yayıncı');
    await q("INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, 'host', 'deneme', $2)", [w.user.id, m.user.id]);
    await ok(join(m), 'bekler');
    assert.deepEqual(await rings(w), []);
  });

  test('odada mikrofonda da balkonda da olan görür', async () => {
    await fresh();
    const m = await man();
    const w = await star('Mikte');
    // LiveKit's webhook writes who is in a room's voice room, on a seat or in the balcony alike.
    await q('INSERT INTO room_presence (room, identity) VALUES ($1, $2)', [`oda-${crypto.randomUUID()}`, w.user.id]);
    await ringing(m, w);
  });

  test('yeni olayı istemeyen eski uygulamanın hattına yazılmaz', async () => {
    await fresh();
    const m = await man();
    const [old, now] = [await star('Eski'), await star('Yeni')];
    const [lo, ln] = [await line(old, '?global=1&family=1&dm=1&wins=1'), await line(now)];
    await ok(join(m), 'bekler');
    await until(() => ln.seen(true).length === 1, 'yeni uygulama');
    await sleep(100);
    assert.deepEqual(lo.events, []);
    lo.close();
    ln.close();
  });

  test('bekleyen kadın varsa hemen eşleşir, kimseye çalmaz; bekleyen kadının sırası yayıncılara çalmaz (erkeklere: match-ring-men.test.mjs)', async () => {
    await fresh();
    const m = await man();
    const [waiting, other] = [await star('Bekleyen'), await star('Diğer')];
    const l = await line(other);
    assert.equal((await ok(join(waiting), 'kadın bekler')).state, 'waiting');
    assert.deepEqual(await rings(other), []);
    assert.equal((await ok(join(m), 'erkek')).state, 'matched');
    await sleep(150);
    assert.equal(l.seen(true).length, 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM match_rings WHERE user_id = $1', [m.user.id]))[0].n, 0);
    l.close();
  });
});

describe('Hemen Tanış çağrısı: katılma', () => {
  test('ilk basan görüşür: tek görüşme; ötekilerin kartı kapanır, geç basan cümleyi görür; ikinci basış aynı görüşmeyi verir', async () => {
    await fresh();
    const m = await man();
    const [a, b] = [await star('İlk'), await star('Geç')];
    const lb = await line(b);
    const lm = await line(m);
    const id = await ringing(m, a);
    await until(() => lb.seen(true).length === 1, 'çaldı');
    const got = await ok(accept(a, id), 'katıl');
    assert.deepEqual([got.call.kind, got.call.status, got.call.mode, got.call.free, got.call.maxSeconds], ['match', 'live', 'voice', true, 58]);
    assert.equal(got.call.other.name, 'Bekleyen Can');
    await until(() => lb.seen(false).length === 1, 'kart kapanır');
    assert.deepEqual(lb.seen(false)[0], { ring: id, on: false, type: 'match_ring' });
    assert.deepEqual(await rings(b), []);
    const [st, j] = await accept(b, id);
    assert.deepEqual([st, j.code, j.error], [409, 'ring_taken', 'Başka biri senden önce katıldı.']);
    assert.equal((await ok(accept(a, id), 'tekrar')).call.id, got.call.id, 'cevabı kaybolan yeniden basar');
    const his = await state(m);
    assert.deepEqual([his.state, his.call.id, his.call.iPay], ['matched', got.call.id, true]);
    await until(() => lm.events.some((e) => e.type === 'call' && e.call === got.call.id), 'erkek hemen duyar');
    await hangUp(a, got.call.id);
    assert.equal((await accept(a, id))[0], 409, 'biten görüşme yeniden açılmaz');
    lb.close();
    lm.close();
  });

  test('aynı anda basanlar: tek görüşme, tek ücret; yayıncı mevcut kuralla kazanır', async () => {
    for (let round = 0; round < 4; round++) {
      await fresh();
      const m = await payingMan(`Yarış ${round}`);
      const stars = await Promise.all([1, 2, 3, 4, 5].map((n) => star(`Yarışan ${round}-${n}`)));
      const id = await ringing(m, stars[0]);
      const out = await Promise.all(stars.map((s) => accept(s, id)));
      const won = out.filter(([st]) => st === 200);
      assert.equal(won.length, 1, 'yalnız biri görüşür');
      for (const [st, j] of out) if (st !== 200) assert.deepEqual([st, j.code], [409, 'ring_taken']);
      const mine = await q("SELECT id, price, status FROM calls WHERE $1 IN (caller, callee) AND status = 'live'", [m.user.id]);
      assert.deepEqual(mine.map((k) => [Number(k.id), k.price]), [[won[0][1].call.id, 60]]);
      await q("UPDATE calls SET started_at = started_at - interval '31 seconds', caller_seen = now(), callee_seen = now() WHERE id = $1", [mine[0].id]);
      await ok(call('POST', '/api/calls/beat', { id: Number(mine[0].id) }, m.session), 'dakika');
      await hangUp(m, Number(mine[0].id));
      assert.equal(await coinsOf(m), 940, 'bir dakika, bir kez');
      const winner = stars[out.findIndex(([st]) => st === 200)];
      assert.equal((await ok(call('GET', '/api/me', null, winner.session), 'ben')).user.diamonds, 60);
    }
  });

  test('katılırken erkek çıkarsa ya da başka kadınla eşleşirse ikinci görüşme olmaz', async () => {
    for (let round = 0; round < 4; round++) {
      await fresh();
      const m = await payingMan(`Çıkan ${round}`);
      const [a, b] = [await star(`Basan ${round}`), await star(`Sıraya Giren ${round}`)];
      const id = await ringing(m, a);
      const out = await Promise.all([accept(a, id), round % 2 ? join(b) : call('POST', '/api/match/leave', null, m.session)]);
      for (const [st, j] of out) assert.ok(st === 200 || (st === 409 && /^ring_/.test(j.code)), `${st} ${j.error}`);
      const live = await q("SELECT id FROM calls WHERE status = 'live' AND $1 IN (caller, callee)", [m.user.id]);
      assert.ok(live.length <= 1);
      if (!(round % 2)) assert.equal(live.length, 0, 'çıkanın görüşmesi kalmaz');
      for (const k of live) await hangUp(m, Number(k.id));
      assert.equal(await coinsOf(m), 1000);
    }
  });

  test('beklerken jetonu biten: katılan görüşme kuramaz, kart kapanır, kimse ödemez', async () => {
    await fresh();
    const m = await payingMan('Jetonsuz');
    const w = await star('Basan');
    const id = await ringing(m, w);
    await h.debit(m.user.id, 990);
    const [st, j] = await accept(w, id);
    assert.deepEqual([st, j.code], [409, 'ring_over']);
    assert.deepEqual(await rings(w), []);
    assert.equal((await state(m)).state, 'idle');
  });

  test('zaten görüşmede olan katılamaz', async () => {
    await fresh();
    const [m1, m2] = [await man('Bir'), await man('İki')];
    const w = await star('Tek');
    const first = await ringing(m1, w);
    await ok(join(m2), 'ikinci erkek');
    const both = await rings(w);
    assert.deepEqual(both.map((r) => r.id)[0], first, 'önce bekleyen önce');
    assert.equal(both.length, 2);
    const got = await ok(accept(w, first), 'katıl');
    assert.deepEqual(await rings(w), [], 'görüşmedeyken kart yok');
    assert.equal((await accept(w, both[1].id))[0], 409);
    await hangUp(w, got.call.id);
    assert.equal((await rings(w)).length, 1, 'bitince sıradaki görünür');
  });
});

describe('Hemen Tanış çağrısı: bitiş', () => {
  test('erkek çıkınca kartlar kapanır', async () => {
    await fresh();
    const m = await man();
    const w = await star('Gören');
    const l = await line(w);
    const id = await ringing(m, w);
    await until(() => l.seen(true).length === 1, 'çaldı');
    await leave(m);
    await until(() => l.seen(false).length === 1, 'kapandı');
    assert.deepEqual(await rings(w), []);
    const [st, j] = await accept(w, id);
    assert.deepEqual([st, j.code, j.error], [409, 'ring_over', 'Karşıdaki kişi artık beklemiyor.']);
    l.close();
  });

  test('40 saniyede katılan olmazsa: kart kapanır, yeni uygulama "kimse yok" duyar ve sıradan çıkar; jeton ve hak gitmez', async () => {
    await fresh();
    const m = await payingMan('Sabırlı');
    const w = await star('Bakmayan');
    const l = await line(w);
    const id = await ringing(m, w);
    await until(() => l.seen(true).length === 1, 'çaldı');
    assert.equal((await state(m, { ring: true })).state, 'waiting', '40 saniye dolmadı');
    await q("UPDATE match_rings SET created_at = created_at - interval '41 seconds' WHERE id = $1", [id]);
    await q("UPDATE match_queue SET joined_at = joined_at - interval '41 seconds' WHERE user_id = $1", [m.user.id]);
    assert.deepEqual(await rings(w), []);
    assert.deepEqual([(await accept(w, id))[1].code], ['ring_over']);
    await until(() => l.seen(false).length === 1, 'kapandı');
    // An older app never asks with `ring`: it goes on waiting as before.
    const old = await state(m);
    assert.deepEqual([old.state, old.nobody], ['waiting', undefined]);
    const now = await state(m, { ring: true });
    assert.deepEqual([now.state, now.nobody], ['idle', true]);
    assert.equal((await q('SELECT 1 FROM match_queue WHERE user_id = $1', [m.user.id])).length, 0);
    assert.equal(await coinsOf(m), 1000);
    // He tries again: it rings again.
    await ringing(m, w);
    l.close();
  });

  test('ücretsiz hak, kimse katılmayınca düşmez', async () => {
    await fresh();
    const m = await man();
    await ok(join(m), 'bekler');
    await q("UPDATE match_queue SET joined_at = joined_at - interval '41 seconds' WHERE user_id = $1", [m.user.id]);
    const now = await state(m, { ring: true });
    assert.deepEqual([now.nobody, now.rights.freeLeft], [true, 3]);
  });

  test('bekleyen kadına 40 saniye kuralı uygulanmaz', async () => {
    await fresh();
    const w = await star('Bekleyen');
    await ok(join(w), 'bekler');
    await q("UPDATE match_queue SET joined_at = joined_at - interval '5 minutes' WHERE user_id = $1", [w.user.id]);
    assert.equal((await state(w, { ring: true })).state, 'waiting');
  });

  test('telefonu susan erkeğin kartı kapanır', async () => {
    await fresh();
    const m = await man();
    const w = await star('Gören');
    const l = await line(w);
    await ringing(m, w);
    await until(() => l.seen(true).length === 1, 'çaldı');
    await q("UPDATE match_queue SET seen_at = seen_at - interval '13 seconds' WHERE user_id = $1", [m.user.id]);
    assert.deepEqual(await rings(w), []);
    await until(() => l.seen(false).length === 1, 'kapandı');
    l.close();
  });

  test('girip çıkan erkek kart yağdıramaz: 10 dakikada en çok 5 boş çağrı; sonra yine bekler ama çalmaz, katılınan çağrı sayılmaz', async () => {
    await fresh();
    const m = await man('Hızlı');
    const w = await star('Rahatsız');
    const got = await ok(accept(w, await ringing(m, w)), 'katılınan');
    await hangUp(w, got.call.id);
    const w2 = await star('Gören');
    for (let i = 0; i < 5; i++) {
      await ringing(m, w2);
      await leave(m);
    }
    assert.equal((await ok(join(m), 'altıncı')).state, 'waiting', 'reddedilmez, bekler');
    assert.deepEqual(await rings(w2), []);
    await leave(m);
    await q("UPDATE match_rings SET created_at = created_at - interval '11 minutes' WHERE user_id = $1", [m.user.id]);
    await ringing(m, w2);
  });

  test('beklerken yeniden "başlat": yeni kart çıkmaz, süre uzamaz', async () => {
    await fresh();
    const m = await man();
    const w = await star('Gören');
    const id = await ringing(m, w);
    await ok(join(m), 'tekrar');
    assert.deepEqual((await rings(w)).map((r) => r.id), [id]);
    // Another kind: the first card closes, a new one opens.
    await ok(join(m, 'video'), 'görüntülü');
    const now = await rings(w);
    assert.deepEqual([now.length, now[0].mode, now[0].id !== id], [1, 'video', true]);
  });

  test('hesabı silinenin kartı kalmaz', async () => {
    await fresh();
    const m = await man();
    const w = await star('Gören');
    await ringing(m, w);
    await ok(call('DELETE', '/api/me', null, m.session), 'hesabı sil');
    assert.deepEqual(await rings(w), []);
  });

  test('Hemen Tanış kimlere açık: cinsiyetini seçmeyene kapalı', async () => {
    const none = await signUp('Kimse');
    assert.equal((await state(none)).rights.can, false);
    assert.equal((await state(await man())).rights.can, true);
  });
});
