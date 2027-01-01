// Otomatik mesaj's matching (auto-chat.mjs) against a real Postgres, one round at a time (POST /api/admin/auto-chat/
// round, the sweep off): who gets a streamer's automatic message and when, the daily rights, the people who are never
// written to (switched off, blocked, already talking), a man's free conversation start only once his app told him, and
// the scoring rules on their own (auto-chat-rules.mjs).
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { manCap, manScore, streamerScore } from '../auto-chat-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', AUTO_CHAT_SWEEP_MS: '0', HOLD_SWEEP_MS: '200' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
/** `fn`'s value once it is truthy: a notice is written just after the answer, not before it. */
const until = async (fn, what) => {
  for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
    const v = await fn();
    if (v) return v;
  }
  assert.fail(`beklenen olmadı: ${what}`);
};
/** A person; `opener` false: a man who switched off the conversation starts sent in his name (streamers' tests). */
const person = async (name, gender, { daysOld = 0, opener = true } = {}) => {
  const a = await signUp(name);
  if (!opener) await ok(call('PATCH', '/api/me/privacy', { autoOpener: false }, a.session), 'başlangıç kapalı');
  await q("UPDATE users SET gender = $2, created_at = now() - make_interval(days => $3) WHERE id = $1", [a.user.id, gender, daysOld]);
  return a;
};
async function streamer(name) {
  const a = await person(name, 'Kadın');
  const [ag] = (await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`M${rnd(3).toUpperCase()}`, `Ay ${rnd(3)}`])).rows;
  await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [a.user.id, ag.id]);
  return a;
}
/** The Abonelik runs for `days` more (negative: it ended). */
const subscribed = (a, days = 5) => q("UPDATE users SET vip_sub_until = now() + make_interval(days => $2) WHERE id = $1", [a.user.id, days]);
let admin = null;
const round = () => ok(call('POST', '/api/admin/auto-chat/round', {}, admin.session), 'tur');
async function setLive(changes) {
  const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
  return ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Eşleştirme testi', baseV: view.v, confirm: true }, admin.session), 'ayar kaydı');
}
const sends = async (sender) => (await q('SELECT kind, recipient, template_no FROM auto_sends WHERE sender = $1 ORDER BY id', [sender])).rows;
/** The last automatic message she sent is `minutes` old, so her next turn may come. */
const later = (sender, minutes = 30) => q("UPDATE auto_sends SET created_at = created_at - make_interval(mins => $2) WHERE sender = $1", [sender, minutes]);

beforeEach(async () => {
  if (!admin) {
    admin = await signUp('Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  }
  // Each test matches only its own people.
  await q('UPDATE users SET gender = NULL WHERE id <> $1', [admin.user.id]);
});

describe('Eşleştirme', () => {
  test('yeni erkek önce; yayıncının mesajları arayla gider, aynı kişiye bir kez; kendi şablonundan', async () => {
    const star = await streamer('Zeynep');
    const fresh = await person('Yeni', 'Erkek', { opener: false });
    const old = await person('Eski', 'Erkek', { daysOld: 40, opener: false });
    await ok(call('POST', '/api/auto-chat/templates', { no: 1, text: 'Merhaba, bugün nasılsın?' }, star.session), 'şablon');
    assert.equal((await round()).streamer, 1);
    let s = await sends(star.user.id);
    assert.deepEqual(s.map((x) => x.recipient), [fresh.user.id], 'yeni kullanıcı öncelikli');
    const msg = (await q("SELECT body, source, template_no FROM messages WHERE sender = $1", [star.user.id])).rows[0];
    assert.equal(msg.source, 'auto_streamer');
    const mine = (await ok(call('GET', '/api/auto-chat/templates', null, star.session), 'şablonlar')).templates;
    assert.equal(msg.body, mine[msg.template_no - 1].text, 'kendi şablonlarından');
    // The man sees it marked as automatic.
    const his = (await ok(call('GET', `/api/messages?with=${star.user.id}`, null, fresh.session), 'konuşma')).messages;
    assert.equal(his[0].source, 'auto_streamer');
    // Too soon for her next one.
    assert.equal((await round()).streamer, 0);
    await later(star.user.id);
    assert.equal((await round()).streamer, 1);
    s = await sends(star.user.id);
    assert.deepEqual(s.map((x) => x.recipient), [fresh.user.id, old.user.id], 'aynı kişiye ikinci kez gitmez');
    assert.notEqual(s[0].template_no, s[1].template_no, 'şablon tekrar etmez');
    const me = await ok(call('GET', '/api/auto-chat/me', null, star.session), 'haklarım');
    assert.equal(me.auto.used, 2);
    assert.equal(me.auto.left, 8);
  });

  test('kapatan, engelleyen, zaten yazışan ve çevrimdışı yayıncı eşleşmez; erkek yayıncı olamaz', async () => {
    const star = await streamer('Melek');
    const off = await person('Kapalı', 'Erkek', { opener: false });
    const blocker = await person('Engelleyen', 'Erkek', { opener: false });
    const talked = await person('Yazışan', 'Erkek', { opener: false });
    await subscribed(off);
    await ok(call('PATCH', '/api/me/privacy', { autoReceive: false }, off.session), 'kapat');
    await q('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2) ON CONFLICT DO NOTHING', [blocker.user.id, star.user.id]);
    await ok(call('POST', '/api/messages', { to: talked.user.id, text: 'Önceden yazdım', ref: rnd(6) }, star.session), 'önceki mesaj');
    assert.equal((await round()).streamer, 0);
    // Offline: nobody sends in her name.
    const fresh = await person('Taze', 'Erkek', { opener: false });
    await q("UPDATE sessions SET last_seen_at = now() - interval '2 hours' WHERE user_id = $1", [star.user.id]);
    assert.equal((await round()).streamer, 0);
    await q("UPDATE sessions SET last_seen_at = now() WHERE user_id = $1", [star.user.id]);
    // Her own switch.
    await ok(call('PATCH', '/api/me/privacy', { autoSend: false }, star.session), 'gönderme');
    assert.equal((await round()).streamer, 0);
    await ok(call('PATCH', '/api/me/privacy', { autoSend: true }, star.session), 'gönder');
    assert.equal((await round()).streamer, 1);
    assert.deepEqual((await sends(star.user.id)).map((x) => x.recipient), [fresh.user.id]);
  });

  test('otomatik mesajları kapatmak Abonelik ayrıcalığı: abonesiz kapatamaz, abonelik bitince yeniden gelir, yenilenince seçim geri döner', async () => {
    const man = await person('Abone', 'Erkek', { opener: false });
    const receives = async () => (await ok(call('GET', '/api/auto-chat/me', null, man.session), 'tercih')).receive;
    const choose = (autoReceive) => call('PATCH', '/api/me/privacy', { autoReceive }, man.session);
    /** Whether a new streamer's round reaches him now (she may write to him alone). */
    const reached = async () => {
      const star = await streamer('Yıldız');
      const n = (await round()).streamer;
      await q('UPDATE users SET gender = NULL WHERE id = $1', [star.user.id]);
      // The gap between two automatic messages is over for the next look.
      await later(star.user.id, 24 * 60);
      return n === 1;
    };
    const [st, j] = await choose(false);
    assert.deepEqual([st, j.code, j.perk], [403, 'privacy_perk', 'auto_messages']);
    assert.match(j.error, /Abonelik ayrıcalığı/);
    assert.equal(await receives(), true);
    assert.equal(await reached(), true, 'abonesize gelir');

    await subscribed(man);
    assert.equal(await reached(), true, 'abone kapatmadıysa gelir');
    await ok(choose(false), 'kapat');
    assert.equal(await receives(), false);
    assert.equal(await reached(), false, 'kapatan aboneye gelmez');

    await subscribed(man, -1);
    assert.equal(await receives(), true, 'abonelik bitti');
    assert.equal(await reached(), true);
    await subscribed(man, 30);
    assert.equal(await receives(), false, 'yenilenince seçimi durur');
    assert.equal(await reached(), false);

    // The panel takes the right off the Abonelik: the choice stops counting, and can't be made.
    const save = async (on) => {
      const v = (await ok(call('GET', '/api/admin/levels', null, admin.session), 'seviye ayarları')).systems.find((x) => x.system === 'sub');
      const doc = { ...v.doc, perks: v.doc.perks.map((p) => (p.key === 'auto_messages' ? { ...p, on } : p)) };
      await ok(call('POST', '/api/admin/levels/save', { system: 'sub', doc, rev: v.rev, confirm: true }, admin.session), 'kayıt');
    };
    await save(false);
    assert.equal(await receives(), true);
    assert.equal(await reached(), true);
    assert.equal((await choose(false))[0], 403);
    await save(true);
    assert.equal(await receives(), false);
    // On again is always his to choose, subscribed or not.
    await subscribed(man, -1);
    await ok(choose(true), 'aç');
    await subscribed(man);
    assert.equal(await receives(), true);
  });

  test('kapatan abone kadına erkeğin sohbet başlangıcı da gelmez', async () => {
    const man = await person('Başlatan', 'Erkek');
    await ok(call('PATCH', '/api/me/privacy', { autoOpenerSeen: true }, man.session), 'gördü');
    const woman = await person('Abone Kadın', 'Kadın');
    await subscribed(woman);
    await ok(call('PATCH', '/api/me/privacy', { autoReceive: false }, woman.session), 'kapat');
    assert.equal((await round()).opener, 0);
    await subscribed(woman, -1);
    assert.equal((await round()).opener, 1);
  });

  test('günlük hak dolunca durur ve bir kez haber verilir; eski günün hakkı saymaz; meşgul yayıncıya gitmez', async () => {
    await setLive({ auto_daily: 2 });
    try {
      const star = await streamer('Sena');
      const men = await Promise.all([1, 2, 3].map((i) => person(`Erkek ${i}`, 'Erkek', { opener: false })));
      assert.equal((await round()).streamer, 1);
      await later(star.user.id);
      assert.equal((await round()).streamer, 1);
      await later(star.user.id);
      assert.equal((await round()).streamer, 0, 'günlük 2 hak bitti');
      const quotaNotes = async () => (await q("SELECT body FROM team_notices WHERE target = $1 AND category = 'quota'", [star.user.id])).rows;
      await until(async () => (await quotaNotes()).length, 'hak bitti bildirimi');
      const note = await quotaNotes();
      assert.equal(note.length, 1);
      assert.match(note[0].body, /Otomatik mesaj hakkın kalmadı/);
      // A new day in Turkey.
      await q("UPDATE auto_quota SET day = day - 1 WHERE user_id = $1", [star.user.id]);
      // Three paid messages wait for her answer: busy, no new start.
      const firstTo = (await sends(star.user.id))[0].recipient;
      const payer = men.find((m) => m.user.id === firstTo);
      await ok(call('POST', '/api/wallet/test-topup', { amount: 5000, ref: rnd(6) }, payer.session), 'yükleme');
      for (let i = 0; i < 3; i++) await ok(call('POST', '/api/messages', { to: star.user.id, text: `Cevap ${i}`, ref: rnd(6) }, payer.session), 'ücretli cevap');
      assert.equal((await q('SELECT replied_at FROM auto_sends WHERE recipient = $1 AND sender = $2', [payer.user.id, star.user.id])).rows[0].replied_at !== null, true, 'cevap sayıldı');
      assert.equal((await round()).streamer, 0, 'meşgul yayıncıya yeni başlangıç yok');
      await ok(call('POST', '/api/messages', { to: payer.user.id, text: 'Geldim', ref: rnd(6) }, star.session), 'cevap');
      assert.equal((await round()).streamer, 1);
    } finally {
      await setLive({ auto_daily: null });
    }
  });

  test('erkeğin başlangıcı herkeste açık gelir; ücretsiz, işaretli, elmas getirmez', async () => {
    const man = await person('Onur', 'Erkek');
    const woman = await person('Gül', 'Kadın');
    await ok(call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, man.session), 'yükleme');
    assert.equal((await round()).opener, 1);
    const m = (await q('SELECT recipient, source, body FROM messages WHERE sender = $1', [man.user.id])).rows;
    assert.equal(m.length, 1);
    assert.equal(m[0].recipient, woman.user.id);
    assert.equal(m[0].source, 'auto_opener');
    const coins = (await q('SELECT coins FROM users WHERE id = $1', [man.user.id])).rows[0].coins;
    assert.equal(Number(coins), 1000, 'ücretsiz');
    assert.equal((await q('SELECT count(*)::int AS n FROM message_holds WHERE payer = $1', [man.user.id])).rows[0].n, 0, 'ödüle uygun değil');
    assert.equal((await ok(call('GET', '/api/auto-chat/me', null, man.session), 'haklarım')).opener.used, 1);
    // He switches it off: no more.
    await ok(call('PATCH', '/api/me/privacy', { autoOpener: false }, man.session), 'kapat');
    await q("UPDATE auto_sends SET created_at = created_at - interval '3 hours' WHERE sender = $1", [man.user.id]);
    await person('Başka Kadın', 'Kadın');
    assert.equal((await round()).opener, 0);
  });

  test('kartı hiç yanıtlamamış erkek adına da gider; karttan kapatınca durur', async () => {
    const man = await person('Kartsız', 'Erkek');
    const woman = await person('Selin', 'Kadın');
    assert.equal((await round()).opener, 1);
    assert.deepEqual((await sends(man.user.id)).map((x) => x.recipient), [woman.user.id]);
    // The card in Mesajlar stays until he answers it.
    assert.equal((await ok(call('GET', '/api/auto-chat/me', null, man.session), 'haklarım')).opener.seen, false);
    await ok(call('PATCH', '/api/me/privacy', { autoOpener: false }, man.session), 'İstemiyorum');
    await later(man.user.id);
    await person('Başka', 'Kadın');
    assert.equal((await round()).opener, 0);
  });
});

describe('Kesilen sohbet', () => {
  test('erkek adına giden başlangıç onu yazışıyor saymaz: yayıncının mesajı beklemez', async () => {
    const man = await person('Açık', 'Erkek');
    await person('Hanım', 'Kadın');
    assert.equal((await round()).opener, 1);
    const star = await streamer('Yıldız');
    assert.equal((await round()).streamer, 1);
    assert.deepEqual((await sends(star.user.id)).map((x) => x.recipient), [man.user.id]);
  });

  const quiet = (a, b, days) => q('UPDATE messages SET created_at = created_at - make_interval(days => $3) WHERE (sender = $1 AND recipient = $2) OR (sender = $2 AND recipient = $1)', [a.user.id, b.user.id, days]);
  const aged = (a, b, days) => q('UPDATE auto_sends SET created_at = created_at - make_interval(days => $3) WHERE (sender = $1 AND recipient = $2) OR (sender = $2 AND recipient = $1)', [a.user.id, b.user.id, days]);
  const write = (a, b, text) => ok(call('POST', '/api/messages', { to: b.user.id, text, ref: rnd(6) }, a.session), 'mesaj');

  test('konuşma ayarlanan gün kadar kesilince iki yönde de yeniden otomatik mesaj gider; sürerken gitmez', async () => {
    const star = await streamer('Derya');
    const man = await person('Eski Dost', 'Erkek');
    await ok(call('PATCH', '/api/me/privacy', { autoOpenerSeen: true }, man.session), 'gördüm');
    await write(star, man, 'Selam, nasılsın?');
    await quiet(star, man, 2);
    let r = await round();
    assert.deepEqual([r.streamer, r.opener], [0, 0], 'iki gün: henüz kesilmiş sayılmaz');
    await quiet(star, man, 2);
    r = await round();
    assert.equal(r.streamer, 1, 'dört gün sonra yeniden');
    assert.deepEqual((await sends(star.user.id)).map((x) => x.recipient), [man.user.id]);
    assert.equal(r.opener, 0, 'yeni giden otomatik mesajın üstüne erkeğinki gitmez');
  });

  test('erkek adına da kesilen sohbete gider', async () => {
    const man = await person('Arayan', 'Erkek');
    const woman = await person('Nil', 'Kadın');
    await ok(call('PATCH', '/api/me/privacy', { autoOpenerSeen: true }, man.session), 'gördüm');
    await write(woman, man, 'Merhaba oradaydım');
    assert.equal((await round()).opener, 0);
    await quiet(man, woman, 4);
    assert.equal((await round()).opener, 1);
  });

  test('cevapsız kalan otomatik mesajın arkasından bir daha gitmez; cevap verdiyse gider; engel hep kapatır', async () => {
    const star = await streamer('Pelin');
    const man = await person('Sessiz', 'Erkek');
    assert.equal((await round()).streamer, 1);
    await quiet(star, man, 9);
    await aged(star, man, 9);
    assert.equal((await round()).streamer, 0, 'cevap vermedi');
    await q('UPDATE auto_sends SET replied_at = created_at WHERE sender = $1', [star.user.id]);
    assert.equal((await round()).streamer, 1, 'cevap vermişti');
    await quiet(star, man, 9);
    await aged(star, man, 9);
    await q('UPDATE auto_sends SET replied_at = created_at WHERE sender = $1', [star.user.id]);
    await q('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [man.user.id, star.user.id]);
    assert.equal((await round()).streamer, 0, 'engelledi');
  });

  test('0: bir kez yazışana bir daha gitmez (eski kural)', async () => {
    await setLive({ auto_again_days: 0 });
    const star = await streamer('Ayla');
    const man = await person('Önceki', 'Erkek');
    await write(star, man, 'Önceden yazmıştım');
    await quiet(star, man, 90);
    assert.equal((await round()).streamer, 0);
    await setLive({ auto_again_days: 3 });
    assert.equal((await round()).streamer, 1);
  });
});

describe('Puanlama kuralları', () => {
  const s = { autoNewWeight: 40, autoReplyWeight: 30, autoOnlineWeight: 20, autoStreamerCoef: 50, autoManDaily: 3, autoQuietCut: 50 };
  const none = () => 0;
  test('yeni ve hiç sohbet etmemiş öne geçer; cevap verene öncelik; cevapsıza sınır düşer', () => {
    assert.ok(manScore({ newUser: true, chatted: false, received: 0, replied: 0, online: false }, s, none) > manScore({ newUser: true, chatted: true, received: 0, replied: 0, online: false }, s, none));
    assert.ok(manScore({ newUser: false, received: 10, replied: 9, online: false }, s, none) > manScore({ newUser: false, received: 10, replied: 1, online: false }, s, none));
    assert.equal(manCap({ received: 10, replied: 1 }, s), 1, 'yarıya iner');
    assert.equal(manCap({ received: 2, replied: 0 }, s), 3, 'az mesajda ceza yok');
    assert.equal(manCap({ received: 10, replied: 5 }, s), 3);
  });
  test('yeni yayıncı ortalama sayılır, dışlanmaz; katsayı 0 ise herkes eşit', () => {
    assert.equal(streamerScore({ total: 0, inTime: 0 }, s, none), 0.25);
    assert.equal(streamerScore({ total: 10, inTime: 10 }, s, none), 0.5);
    assert.equal(streamerScore({ total: 10, inTime: 0 }, s, none), 0);
    assert.equal(streamerScore({ total: 10, inTime: 10 }, { ...s, autoStreamerCoef: 0 }, () => 0.3), 0.3);
  });
});
