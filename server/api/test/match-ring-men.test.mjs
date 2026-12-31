// Hemen Tanış rings the men too (match-rings.mjs, one-on-one.mjs, migration 349; owners, 31 Dec 2026): a woman streamer who
// starts to wait rings every man with the app open who is in no room and no call, with or without coins; the first to
// join talks to her and pays from the first minute: his free matches are for the ones he asks for himself. The card says
// the price of a minute. No number a day: "Tanışma isteği al" turns them off.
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
const man = (name = 'Açık Can') => person(name, 'Erkek');
async function star(name = 'Bekleyen Ece') {
  const a = await person(name, 'Kadın');
  const [ag] = await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`K${rnd(3).toUpperCase()}`, `Kıyı ${rnd(3)}`]);
  await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [a.user.id, ag.id]);
  return a;
}
const useFree = async (m) => {
  for (let i = 0; i < 3; i++)
    await q("INSERT INTO calls (kind, mode, caller, callee, payer, free, max_seconds, status, ref) VALUES ('match', 'voice', $1, $1, $1, true, 58, 'ended', $2)", [m.user.id, rnd(6)]);
};
const topUp = (m, amount) => h.credit(m.user.id, amount);
async function payingMan(name, coins = 1000) {
  const m = await man(name);
  await useFree(m);
  if (coins) await topUp(m, coins);
  return m;
}
const join = (p, mode = 'voice') => call('POST', '/api/match/join', { mode }, p.session);
const leave = (p) => ok(call('POST', '/api/match/leave', null, p.session), 'çık');
const state = (p, body = { ring: true }) => ok(call('POST', '/api/match/state', body, p.session), 'durum');
/** "Katıl" on a man's card, with the price it showed (undefined: an app that says none). */
const accept = (p, ring, price) => call('POST', '/api/match/accept', { ring, ...(price !== undefined && { price }) }, p.session);
/** His free matches left, as Hemen Tanış's screen says. */
const freeLeft = async (p) => (await state(p)).rights.freeLeft;
const hangUp = (p, id) => ok(call('POST', '/api/calls/end', { id }, p.session), 'bitir');
/** The cards this person's app would show now (`meet=1`: an app that shows men theirs). */
const cards = async (p, query = '?rings=1&meet=1') => (await ok(call('GET', `/api/calls/current${query}`, null, p.session), 'kartlar')).rings;
const me = async (p) => (await ok(call('GET', '/api/me', null, p.session), 'ben')).user;
const given = async (p) => (await q('SELECT count(*)::int AS n FROM match_ring_cards WHERE user_id = $1', [p.user.id]))[0].n;
const fresh = async () => {
  await q('DELETE FROM match_queue');
  await q('UPDATE match_rings SET ended_at = now() WHERE ended_at IS NULL');
};
/** `w` starts to wait and `m` is given the card; its id. */
async function ringing(w, m, mode = 'voice') {
  assert.equal((await ok(join(w, mode), 'yayıncı bekler')).state, 'waiting');
  const r = await cards(m);
  assert.equal(r.length, 1, 'kart görünür');
  return r[0].id;
}
async function line(p, query = '?match=1&meet=1') {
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
  return { events, seen: (on) => events.filter((e) => e.type === 'match_ring' && e.on === on), close: () => ctl.abort() };
}
const inRoom = (p) => q('INSERT INTO room_presence (room, identity) VALUES ($1, $2)', [`oda-${crypto.randomUUID()}`, p.user.id]);

describe('yayıncının çağrısı: kime gider', () => {
  test('yayıncı girince uygulaması açık erkeğe kart çıkar; dakika ücretini yazar, kim olduğunu yazmaz; bildirim gitmez', async () => {
    await fresh();
    const [w, m] = [await star('Gizli Ece'), await man()];
    const l = await line(m);
    const id = await ringing(w, m);
    await until(() => l.seen(true).length === 1, 'hat olayı');
    assert.deepEqual(l.seen(true)[0], { ring: id, on: true, type: 'match_ring' });
    const [{ seconds, ...r }] = await cards(m);
    assert.deepEqual(r, { id, mode: 'voice', earn: 0, cost: { price: 60 } });
    assert.ok(seconds > 30 && seconds <= 40);
    const text = JSON.stringify([r, l.events]);
    assert.ok(!text.includes('Gizli') && !text.includes(w.user.id));
    assert.equal(await given(m), 1, 'kaç kez okunursa okunsun bir kart sayılır');
    l.close();
  });

  test('jetonu olmayana da çıkar (yalnız ödül jetonu olana da); ücret türe göre ve canlı ayardan', async () => {
    await fresh();
    const w = await star();
    const [rich, poor, prize] = [await payingMan('Jetonlu', 100), await payingMan('Jetonsuz', 0), await payingMan('Ödüllü', 0)];
    await h.credit(prize.user.id, 500, { channel: 'odul' });
    const lp = await line(poor);
    await ok(join(w, 'video'), 'görüntülü');
    await until(() => lp.seen(true).length === 1, 'jetonsuz da duyar');
    for (const p of [rich, poor, prize]) assert.deepEqual((await cards(p)).map((r) => [r.mode, r.cost]), [['video', { price: 100 }]], p.user.name);
    await leave(w);
    await h.setLive({ match_voice_price: 75 });
    await ok(join(w, 'voice'), 'sesli');
    assert.deepEqual((await cards(poor))[0].cost, { price: 75 });
    await h.setLive({ match_voice_price: 60 });
    lp.close();
  });

  test('günlük harcama sınırına takılana gitmez', async () => {
    await fresh();
    const [w, m] = [await star(), await payingMan('Sınırlı', 1000)];
    await ok(call('POST', '/api/me/spend-limit', { limit: 100 }, m.session), 'sınır');
    await ok(join(w, 'video'), 'görüntülü 100');
    assert.equal((await cards(m)).length, 1, 'sınıra tam sığar');
    await leave(w);
    await q("UPDATE spend_limits SET spent = 50, spent_day = (now() AT TIME ZONE 'Europe/Istanbul')::date WHERE user_id = $1", [m.user.id]);
    await ok(join(w), 'sesli 60');
    assert.deepEqual(await cards(m), []);
  });

  test('odada, görüşmede, ayarı kapalı, o türü kapalı, engelli, az önce görüşmüş, cezalı, 18 yaşından küçük, ekip hesabı: kart ne duyulur ne görünür ne de açılır', async () => {
    await fresh();
    const w = await star();
    const [open, room, busy, off, noVoice, blocker, met, muted, young, crew] = await Promise.all(['Açık', 'Odada', 'Görüşmede', 'Kapalı', 'Seslisi Kapalı', 'Engel', 'Görüştü', 'Cezalı', 'Küçük', 'Ekip'].map(man));
    const woman = await star('Başka Yayıncı');
    const nobody = await signUp('Cinsiyetsiz');
    await inRoom(room);
    const [k] = await q("INSERT INTO calls (kind, mode, caller, callee, status, started_at, ref) VALUES ('call', 'voice', $1, $1, 'live', now(), $2) RETURNING id", [busy.user.id, rnd(6)]);
    assert.equal((await ok(call('PATCH', '/api/me/privacy', { matchCards: false }, off.session), 'kapat')).privacy.matchCards, false);
    await ok(call('PATCH', '/api/me/privacy', { voiceCalls: false }, noVoice.session), 'sesli kapalı');
    await ok(call('POST', '/api/block', { to: w.user.id }, blocker.session), 'engel');
    await q("INSERT INTO calls (kind, mode, caller, callee, status, ref) VALUES ('match', 'voice', $1, $2, 'ended', $3)", [met.user.id, w.user.id, rnd(6)]);
    await q("UPDATE users SET birth_date = (now() AT TIME ZONE 'Europe/Istanbul')::date - interval '18 years' + interval '1 day' WHERE id = $1", [young.user.id]);
    await q("UPDATE users SET birth_date = (now() AT TIME ZONE 'Europe/Istanbul')::date - interval '18 years' WHERE id = $1", [open.user.id]);
    const [reason] = await q('SELECT code FROM sanction_reasons LIMIT 1');
    await q(
      `INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, internal_note, start_at, expires_at, is_permanent, status, created_by, created_role, source)
       VALUES ($1, 'mute_all', 'global', $2, 'deneme', 'deneme', now(), now() + interval '1 hour', false, 'active', $1, 'admin', 'manual')`,
      [muted.user.id, reason.code],
    );
    await q("INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, 'host', 'deneme', $2)", [crew.user.id, open.user.id]);
    const all = [open, room, busy, off, noVoice, blocker, met, muted, young, crew, woman, nobody];
    const lines = await Promise.all(all.map((p) => line(p)));
    const id = await ringing(w, open);
    await until(() => lines[0].seen(true).length === 1, 'açık olan duyar');
    await sleep(150);
    for (let i = 1; i < all.length; i++) {
      assert.equal(lines[i].seen(true).length, 0, `${all[i].user.name} duymaz`);
      assert.deepEqual(await cards(all[i]), [], `${all[i].user.name} görmez`);
      const [st] = await accept(all[i], id, 60);
      assert.equal(st, all[i] === muted ? 403 : 409, `${all[i].user.name} katılamaz`);
      assert.equal(await given(all[i]), 0);
    }
    assert.equal((await state(w)).state, 'waiting', 'reddedilenler sırayı bozmaz');
    // What kept them out is over while it still rings: the next look brings the card.
    await q("UPDATE calls SET status = 'ended', ended_at = now() WHERE id = $1", [k.id]);
    assert.equal((await cards(busy)).length, 1, 'görüşmesi bitince');
    await q('DELETE FROM room_presence WHERE identity = $1', [room.user.id]);
    assert.equal((await cards(room)).length, 1, 'odadan çıkınca');
    await ok(call('PATCH', '/api/me/privacy', { matchCards: true }, off.session), 'aç');
    assert.equal((await cards(off)).length, 1, 'ayarı açınca');
    lines.forEach((l) => l.close());
  });

  test('yayıncı olmayan kadın beklerken kimseye çalmaz', async () => {
    await fresh();
    const [w, m] = [await person('Üye Kadın', 'Kadın'), await man()];
    await ok(join(w), 'bekler');
    assert.deepEqual(await cards(m), []);
    assert.equal((await q('SELECT count(*)::int AS n FROM match_rings WHERE user_id = $1', [w.user.id]))[0].n, 0);
  });

  test('eski uygulamadaki erkek ne olay duyar ne kart görür, basamaz; eski uygulamadaki yayıncı da çaldırır', async () => {
    await fresh();
    const [w, old, now] = [await star(), await man('Eski'), await man('Yeni')];
    const [lo, ln] = [await line(old, '?global=1&family=1&dm=1&wins=1&match=1'), await line(now)];
    const id = await ringing(w, now);
    await until(() => ln.seen(true).length === 1, 'yeni uygulama');
    await sleep(100);
    assert.deepEqual(lo.events, []);
    assert.deepEqual(await cards(old, '?rings=1'), []);
    assert.equal((await accept(old, id, 60))[0], 409, 'kart verilmeden katılınmaz');
    assert.equal(await given(old), 0);
    lo.close();
    ln.close();
  });

  test('bekleyen erkek varsa hemen eşleşir, kimseye çalmaz; erkeğin çağrısı erkeklere, yayıncınınki yayıncılara gitmez', async () => {
    await fresh();
    const [w, w2, m, other] = [await star(), await star('Öteki Yayıncı'), await man('Bekleyen'), await man('Diğer')];
    await ok(join(m), 'erkek bekler');
    assert.deepEqual(await cards(other), []);
    assert.equal((await cards(w2)).length, 1);
    const l = await line(other);
    assert.equal((await ok(join(w), 'yayıncı')).state, 'matched');
    await sleep(150);
    assert.equal(l.seen(true).length, 0);
    await fresh();
    await ringing(w2, other);
    assert.deepEqual(await cards(await star('Üçüncü')), []);
    l.close();
  });
});

describe('yayıncının çağrısı: katılma', () => {
  test('ilk basan görüşür: erkek öder, yayıncı kazanır; ötekilerin kartı kapanır, geç basan cümleyi görür', async () => {
    await fresh();
    const [w, a, b] = [await star(), await payingMan('İlk'), await payingMan('Geç')];
    const [lw, lb] = [await line(w), await line(b)];
    const id = await ringing(w, a);
    assert.equal((await cards(b)).length, 1);
    const got = await ok(accept(a, id, 60), 'katıl');
    assert.deepEqual([got.call.kind, got.call.status, got.call.iPay, got.call.free, got.call.price, got.call.other.name], ['match', 'live', true, false, 60, 'Bekleyen Ece']);
    await until(() => lb.seen(false).length === 1, 'kart kapanır');
    assert.deepEqual(await cards(b), []);
    const [st, j] = await accept(b, id, 60);
    assert.deepEqual([st, j.code, j.error], [409, 'ring_taken', 'Başka biri senden önce katıldı.']);
    assert.equal((await ok(accept(a, id, 60), 'tekrar')).call.id, got.call.id, 'cevabı kaybolan yeniden basar');
    const hers = await state(w);
    assert.deepEqual([hers.state, hers.call.id, hers.call.iEarn], ['matched', got.call.id, true]);
    await until(() => lw.events.some((e) => e.type === 'call' && e.call === got.call.id), 'yayıncı hemen duyar');
    await q("UPDATE calls SET started_at = started_at - interval '31 seconds', caller_seen = now(), callee_seen = now() WHERE id = $1", [got.call.id]);
    await ok(call('POST', '/api/calls/beat', { id: got.call.id }, a.session), 'dakika');
    await hangUp(a, got.call.id);
    assert.deepEqual([(await me(a)).coins, (await me(w)).diamonds], [940, 60]);
    const seen = await q('SELECT user_id, joined_at IS NOT NULL AS joined FROM match_ring_cards WHERE ring_id = $1', [id]);
    assert.deepEqual(new Map(seen.map((x) => [x.user_id, x.joined])), new Map([[a.user.id, true], [b.user.id, false]]), 'kaç kart çıktı, kim katıldı kayıtlı');
    lw.close();
    lb.close();
  });

  test('aynı anda basanlar: tek görüşme, tek ücret', async () => {
    for (let round = 0; round < 3; round++) {
      await fresh();
      const w = await star(`Yarış ${round}`);
      const men = await Promise.all([1, 2, 3, 4, 5].map((n) => payingMan(`Yarışan ${round}-${n}`)));
      const id = await ringing(w, men[0]);
      await Promise.all(men.map((m) => cards(m)));
      const out = await Promise.all(men.map((m) => accept(m, id, 60)));
      assert.equal(out.filter(([st]) => st === 200).length, 1, 'yalnız biri görüşür');
      for (const [st, j] of out) if (st !== 200) assert.deepEqual([st, j.code], [409, 'ring_taken']);
      assert.equal((await q("SELECT 1 FROM calls WHERE $1 IN (caller, callee) AND status = 'live'", [w.user.id])).length, 1);
      await hangUp(w, out.find(([st]) => st === 200)[1].call.id);
      for (const m of men) assert.equal((await me(m)).coins, 1000, '10 saniyeden kısa: ücret yok');
    }
  });

  test('erkekle yayıncı aynı anda birbirinin kartına basarsa: tek görüşme, ikisi de aynı görüşmede', async () => {
    for (let round = 0; round < 4; round++) {
      await fresh();
      const [w, m] = [await star(`Karşılıklı ${round}`), await payingMan(`Karşılıklı Can ${round}`)];
      // Two kinds: neither pairs with the other from the queue, and both ring.
      await ok(join(m, 'video'), 'erkek görüntülü');
      const hers = (await cards(w))[0].id;
      const his = await ringing(w, m, 'voice');
      const [x, y] = await Promise.all([accept(m, his, 60), accept(w, hers)]);
      assert.deepEqual([x[0], y[0]], [200, 200], `${x[1].error} ${y[1].error}`);
      assert.equal(x[1].call.id, y[1].call.id);
      assert.equal((await q("SELECT 1 FROM calls WHERE $1 IN (caller, callee) AND status = 'live'", [m.user.id])).length, 1);
      assert.equal((await q('SELECT 1 FROM match_queue WHERE user_id = ANY($1::uuid[])', [[m.user.id, w.user.id]])).length, 0);
      await hangUp(m, x[1].call.id);
    }
  });

  test('katılırken yayıncı çıkarsa ya da başka erkek sıraya girerse ikinci görüşme olmaz', async () => {
    for (let round = 0; round < 4; round++) {
      await fresh();
      const [w, a, b] = [await star(`Çıkan ${round}`), await payingMan(`Basan ${round}`), await man(`Sıraya Giren ${round}`)];
      const id = await ringing(w, a);
      const out = await Promise.all([accept(a, id, 60), round % 2 ? join(b) : call('POST', '/api/match/leave', null, w.session)]);
      for (const [st, j] of out) assert.ok(st === 200 || (st === 409 && /^ring_/.test(j.code)), `${st} ${j.error}`);
      const live = await q("SELECT id FROM calls WHERE status = 'live' AND $1 IN (caller, callee)", [w.user.id]);
      assert.ok(live.length <= 1);
      if (!(round % 2)) assert.equal(live.length, 0, 'çıkanın görüşmesi kalmaz');
      for (const k of live) await hangUp(w, Number(k.id));
    }
  });

  test('jetonu yetmeyen basınca "yetersiz" duyar, hiçbir şey kesilmez; kart ötekilerde çalmaya devam eder, jetonu olan görüşür', async () => {
    await fresh();
    const [w, a, b] = [await star(), await payingMan('Az Jetonlu', 59), await payingMan('Jetonlu', 60)];
    const lb = await line(b);
    const id = await ringing(w, a);
    await cards(b);
    const [st, j] = await accept(a, id, 60);
    assert.deepEqual([st, j.code], [409, 'insufficient']);
    assert.equal((await me(a)).coins, 59);
    assert.equal((await state(w)).state, 'waiting');
    assert.equal(lb.seen(false).length, 0, 'ötekinin kartı kapanmaz');
    const got = await ok(accept(b, id, 60), 'jetonlu katılır');
    assert.deepEqual([got.call.free, got.call.price], [false, 60]);
    lb.close();
  });

  test('ödül jetonu görüşme ödemez: yalnız o jetonu olan basınca "yetersiz" duyar', async () => {
    await fresh();
    const [w, m] = [await star(), await payingMan('Ödüllü', 0)];
    await h.credit(m.user.id, 500, { channel: 'odul' });
    const [st, j] = await accept(m, await ringing(w, m), 60);
    assert.deepEqual([st, j.code], [409, 'insufficient']);
  });

  test('kartın yazdığı ücret değiştiyse ya da uygulama ücret söylemediyse görüşme açılmaz, jeton gitmez; yeni ücreti söyler', async () => {
    await fresh();
    const [w, m] = [await star(), await payingMan('Fiyatı Gören', 500)];
    const id = await ringing(w, m);
    await h.setLive({ match_voice_price: 80 });
    for (const shown of [60, undefined, 0]) {
      const [st, j] = await accept(m, id, shown);
      assert.deepEqual([st, j.code, j.price], [409, 'price_changed', 80], String(shown));
    }
    assert.equal((await me(m)).coins, 500);
    assert.equal((await q("SELECT 1 FROM calls WHERE status = 'live' AND $1 IN (caller, callee)", [m.user.id])).length, 0);
    assert.deepEqual((await cards(m))[0].cost, { price: 80 }, 'yeniden okunan kart doğrusunu yazar');
    assert.equal((await ok(accept(m, id, 80), 'yeni ücretle')).call.price, 80);
    await h.setLive({ match_voice_price: 60 });
  });
});

describe('ücretsiz hak yalnız erkeğin kendi istediği eşleşmede kullanılır', () => {
  /** `seconds` into the call, a beat charges what is due. */
  const lasted = async (p, id, seconds) => {
    await q("UPDATE calls SET started_at = now() - make_interval(secs => $2), caller_seen = now(), callee_seen = now() WHERE id = $1", [id, seconds]);
    return (await ok(call('POST', '/api/calls/beat', { id }, p.session), 'sinyal')).call;
  };

  test('yayıncının çağrısına katılan baştan öder: hakkı ne kullanılır ne sayılır, süre sınırı yok, yayıncı kazanır', async () => {
    await fresh();
    const [w, m] = [await star(), await man('Hakkı Duran')];
    await topUp(m, 200);
    assert.equal(await freeLeft(m), 3);
    const { call: k } = await ok(accept(m, await ringing(w, m), 60), 'katıl');
    assert.deepEqual([k.free, k.price, k.maxSeconds, k.iPay], [false, 60, null, true]);
    assert.equal((await lasted(m, k.id, 31)).coins, 60, 'birinci dakika');
    const still = await lasted(m, k.id, 61);
    assert.deepEqual([still.status, still.coins], ['live', 120], 'ücretsiz süre sınırında bitmez, ikinci dakika');
    await hangUp(m, k.id);
    assert.deepEqual([(await me(m)).coins, (await me(w)).diamonds], [80, 120]);
    assert.equal(await freeLeft(m), 3, 'hakkı duruyor');
  });

  test('hakkı olsa da jetonu yoksa yayıncının çağrısına katılamaz', async () => {
    await fresh();
    const [w, m] = [await star(), await man('Yalnız Hakkı Olan')];
    const [st, j] = await accept(m, await ringing(w, m), 60);
    assert.deepEqual([st, j.code], [409, 'insufficient']);
    assert.equal(await freeLeft(m), 3);
  });

  test('erkek istediğinde hakkı kullanılır: yayıncı onun kartına bassa da, o beklerken yayıncı girse de, yayıncı beklerken o girse de', async () => {
    const ways = {
      'yayıncı kartına basar': async (w, m) => {
        await ok(join(m), 'erkek bekler');
        return (await ok(accept(w, (await cards(w))[0].id), 'yayıncı katılır')).call;
      },
      'yayıncı sıraya girer': async (w, m) => {
        await ok(join(m), 'erkek bekler');
        return (await ok(join(w), 'yayıncı girer')).call;
      },
      'yayıncı beklerken erkek girer': async (w, m) => {
        await ringing(w, m);
        return (await ok(join(m), 'erkek girer')).call;
      },
    };
    for (const [what, go] of Object.entries(ways)) {
      await fresh();
      const [w, m] = [await star(), await man()];
      const k = await go(w, m);
      assert.deepEqual([k.kind, k.free, k.price, k.maxSeconds], ['match', true, 0, 58], what);
      assert.equal(await freeLeft(m), 2, what);
      await hangUp(m, k.id);
      assert.equal((await me(w)).diamonds, 0, what);
    }
  });

  test('ikisi aynı anda sıraya girerse tek görüşme olur, erkek istediği için hakkından gider', async () => {
    for (let round = 0; round < 4; round++) {
      await fresh();
      const [w, m] = [await star(`Birlikte ${round}`), await man(`Birlikte Can ${round}`)];
      const out = await Promise.all([join(w), join(m)]);
      const made = out.map(([st, j]) => (assert.equal(st, 200, j.error), j)).filter((j) => j.state === 'matched');
      assert.equal(made.length, 1);
      assert.deepEqual([made[0].call.free, made[0].call.price], [true, 0]);
      assert.equal((await q("SELECT 1 FROM calls WHERE $1 IN (caller, callee)", [m.user.id])).length, 1);
      await hangUp(m, made[0].call.id);
    }
  });
});

describe('yayıncının çağrısı: ne sıklıkla', () => {
  test('günlük sınır ve ara yok: her bekleyen yayıncının kartı çıkar, aynı anda bekleyenlerin hepsi, en çok bekleyen önce', async () => {
    const m = await man();
    const l = await line(m);
    for (let i = 1; i <= 6; i++) {
      await fresh();
      await ringing(await star(`Art Arda ${i}`), m);
      await until(() => l.seen(true).length === i, 'duyar');
    }
    await fresh();
    const [first, second] = [await star('Bir'), await star('İki')];
    await ok(join(first), 'bir');
    await ok(join(second, 'video'), 'iki');
    // Two phones at once: the same cards, each kept once.
    const out = await Promise.all(Array.from({ length: 8 }, () => cards(m)));
    for (const r of out) assert.deepEqual(r.map((x) => [x.mode, x.cost.price]), [['voice', 60], ['video', 100]]);
    assert.equal(await given(m), 8);
    l.close();
  });

  test('girip çıkan yayıncı kart yağdıramaz: 10 dakikada en çok 5 boş çağrı', async () => {
    await fresh();
    const w = await star('Hızlı');
    for (let i = 0; i < 5; i++) {
      await ringing(w, await man(`Gören ${i}`));
      await leave(w);
    }
    assert.equal((await ok(join(w), 'altıncı')).state, 'waiting', 'reddedilmez, bekler');
    assert.deepEqual(await cards(await man('Altıncı')), []);
  });
});

describe('yayıncının çağrısı: bitiş', () => {
  test('yayıncı çıkınca ya da telefonu susunca kartlar kapanır, geç basan duyar', async () => {
    for (const quiet of [false, true]) {
      await fresh();
      const [w, m] = [await star(), await man()];
      const l = await line(m);
      const id = await ringing(w, m);
      if (quiet) await q("UPDATE match_queue SET seen_at = seen_at - interval '13 seconds' WHERE user_id = $1", [w.user.id]);
      else await leave(w);
      await until(() => l.seen(false).length === 1, 'kapandı');
      assert.deepEqual(await cards(m), []);
      const [st, j] = await accept(m, id, 60);
      assert.deepEqual([st, j.code, j.error], [409, 'ring_over', 'Karşıdaki kişi artık beklemiyor.']);
      l.close();
    }
  });

  test('40 saniyede katılan olmazsa kart kapanır; yayıncı sırada kalır, "henüz katılan yok" duyar ve gelen erkekle hemen eşleşir', async () => {
    await fresh();
    const [w, m] = [await star(), await man()];
    const l = await line(m);
    const id = await ringing(w, m);
    assert.equal((await state(w)).quiet, undefined, '40 saniye dolmadı');
    await q("UPDATE match_rings SET created_at = created_at - interval '41 seconds' WHERE id = $1", [id]);
    await q("UPDATE match_queue SET joined_at = joined_at - interval '41 seconds' WHERE user_id = $1", [w.user.id]);
    await until(() => l.seen(false).length === 1, 'kapandı');
    assert.deepEqual(await cards(m), []);
    const s = await state(w);
    assert.deepEqual([s.state, s.quiet, s.nobody], ['waiting', true, undefined]);
    assert.equal((await ok(join(m), 'erkek girer')).state, 'matched');
    l.close();
  });

  test('hesabı silinen yayıncının kartı kalmaz; silinen erkeğin kaydı engel olmaz', async () => {
    await fresh();
    const [w, m] = [await star(), await man()];
    await ringing(w, m);
    await ok(call('DELETE', '/api/me', null, w.session), 'yayıncı siler');
    assert.deepEqual(await cards(m), []);
    await ok(call('DELETE', '/api/me', null, m.session), 'erkek siler');
  });
});
