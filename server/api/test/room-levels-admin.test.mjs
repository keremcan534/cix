// Oda seviyeleri, the finance panel's one screen (room-levels-admin.mjs, room-level-rules.mjs; owners, 1 Jan 2027): what
// it reads, its preview, a save over the three stores at once (level_settings, Canlı ayarlar, room_bgs), stale and
// confirm answers, history and undo; and that the server holds each value: layouts, themes, staff, DJs, password,
// Patron koltuğu, the title, the free background and moving cover by level, the free seat colors and Seviye kutlaması.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { checkRoomDoc } from '../room-level-check.mjs';
import { LAYOUTS, roomDefaults, roomSuggested, versionAtLeast } from '../room-level-rules.mjs';
import { layoutMics } from '../seat-settle-rules.mjs';
import { ROOM_XP_THRESHOLDS } from '../catalog.mjs';
import { ROOM_MEMBER_CAPS, ROOM_STAFF_CAPS } from '../room-rules.mjs';
import { rnd, startApi } from './harness.mjs';

// music.mjs needs LiveKit's keys when it loads: read as text, as music.test.mjs does.
const DJ_LIMITS = JSON.parse(/export const DJ_LIMITS = (\[[^\]]+\])/.exec(fs.readFileSync(path.join(import.meta.dirname, '..', 'music.mjs'), 'utf8'))[1]);

const h = startApi({ SEAT_COLOR_SWEEP_MS: '200', LEVELS_CACHE_MS: '0', LIVE_POLL_MS: '200' });
const { call, signUp } = h;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j.error}`);
  if (re) assert.match(j.error, re);
  return j;
};
let admin;
const screen = () => ok(call('GET', '/api/admin/room-levels', null, admin.session), 'ekran');
/** Changes the screen's state with `fn` and saves it. */
async function edit(fn, extra = {}) {
  const v = await screen();
  fn(v.state);
  return ok(call('POST', '/api/admin/room-levels/save', { state: v.state, reason: 'Deneme', rev: v.rev, confirm: true, ...extra }, admin.session), 'kaydet');
}
/** A new owner with an open room at `level`. */
async function roomAt(level, extra = {}) {
  const owner = await signUp(`Sahip ${rnd(3)}`);
  await h.sql.query('UPDATE users SET room_xp = $2 WHERE id = $1', [owner.user.id, ROOM_XP_THRESHOLDS[level - 1]]);
  const j = await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(3)}`, ...extra }, owner.session), 'oda');
  return { owner, id: j.room.id };
}
const update = (r, body) => call('POST', '/api/rooms/update', { id: r.id, ...body }, r.owner.session);

describe('Kurallar', () => {
  test('ilk değerler bugünkü sabitlerle aynı, yeni olanlar kapalı', () => {
    const d = roomDefaults(ROOM_XP_THRESHOLDS);
    assert.deepEqual(d.levels.map((l) => l.staff), ROOM_STAFF_CAPS);
    assert.deepEqual(d.levels.map((l) => l.dj), DJ_LIMITS);
    assert.deepEqual(d.levels.map((l) => l.seatColors), Array(15).fill(0));
    assert.deepEqual(d.levels.map((l) => l.supers), Array(15).fill(1));
    assert.deepEqual(roomSuggested(d).levels.map((l) => l.supers), [1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 4, 5, 6, 7]);
    for (const l of LAYOUTS) assert.equal(l.isNew ? d.opens[`layout:${l.id}`] : d.opens[`layout:${l.id}`] >= 1, l.isNew ? null : true, l.id);
    for (const k of ['right:ownbg', 'right:cover', 'right:celebrate', 'frame:altin', 'frame:yakut', 'frame:efsane', 'frame:satir-kristal', 'frame:satir-zirve', 'frame:satir-kraliyet', 'frame:satir-anka']) assert.equal(d.opens[k], null, k);
    assert.equal(ROOM_MEMBER_CAPS.length, 15);
  });
  test('sunucu her düzenin mikrofon sayısını bilir', () => {
    for (const l of LAYOUTS) assert.ok(layoutMics(l.id) >= 1, l.id);
    assert.deepEqual(['audio-40', 'audio-21-team', 'couple-engagement', 'couple-ball'].map(layoutMics), [40, 21, 14, 20]);
  });
  test('eksik alan eldekini korur; yanlış değer geri çevrilir', () => {
    const d = roomDefaults(ROOM_XP_THRESHOLDS);
    assert.deepEqual(checkRoomDoc({ levels: ROOM_XP_THRESHOLDS.map((points, i) => ({ level: i + 1, points })) }, d), d);
    const bad = (fn) => {
      const x = structuredClone(d);
      fn(x);
      assert.throws(() => checkRoomDoc(x, d), (e) => e.code === 400);
    };
    bad((x) => (x.levels[0].points = 5));
    bad((x) => (x.levels[5].points = x.levels[4].points));
    bad((x) => (x.levels[2].staff = 1));
    bad((x) => (x.levels[2].supers = 0));
    bad((x) => (x.levels[2].supers = x.levels[2].staff));
    bad((x) => (x.levels[2].mics = 16));
    bad((x) => (x.levels[2].name = ''));
    bad((x) => (x.opens['layout:audio-15'] = 16));
    bad((x) => (x.opens['theme:pk'] = 0));
    bad((x) => (x.agencyMics = 3));
    bad((x) => x.levels.pop());
  });
  test('sürüm karşılaştırması', () => {
    assert.deepEqual([versionAtLeast(null, '1.2.14'), versionAtLeast('1.2.13', '1.2.14'), versionAtLeast('1.2.14', '1.2.14'), versionAtLeast('1.10.0', '1.2.14')], [false, false, true, true]);
  });
});

describe('Ekran ve kayıt', () => {
  before(async () => {
    admin = await signUp('Panel');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  });

  test('yalnız yönetici; ilk hâli bugünkü değerler', async () => {
    const other = await signUp('Başkası');
    await refused(call('GET', '/api/admin/room-levels', null, other.session), 403);
    const v = await screen();
    assert.deepEqual(v.state, v.defaults);
    assert.deepEqual(v.state.levels[0], { level: 1, points: 0, name: 'Başlangıç', staff: 3, supers: 1, dj: 3, mics: 10, seatColors: 0, people: 50 });
    assert.deepEqual([v.state.opens['right:boss'], v.state.opens['right:mic'], v.state.opens['right:lock'], v.state.opens['right:title'], v.state.opens['bg:bg3']], [3, 4, 4, 10, 4]);
    assert.deepEqual(v.state.rules, { agencyMics: 15, eventMinLevel: 1, openWealth: 10 });
    for (const k of Object.keys(v.state.opens)) assert.ok(v.items.some((i) => i.key === k), `${k} listede`);
    const cat = await ok(call('GET', '/api/catalog'));
    assert.deepEqual([cat.rooms.micMinLevel, cat.rooms.bossMinLevel, cat.rooms.staff, cat.rooms.djs], [4, 3, ROOM_STAFF_CAPS, DJ_LIMITS]);
    assert.equal(cat.rooms.layouts['audio-40'], null);
  });

  test('Süper Yönetici sayısı: Lv.10 ve üstünde birer artar, Lv.15’te yedi; azalınca kimse düşmez, yenisi eklenmez', async () => {
    // Someone else of the staff: the saves of one person in a minute are limited.
    const was = admin;
    admin = await signUp('Panel 2');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    await edit((s) => s.levels.forEach((l) => (l.supers = Math.max(1, l.level - 8))));
    const cat = await ok(call('GET', '/api/catalog'));
    assert.deepEqual([cat.rooms.superCap, cat.rooms.supers[8], ...cat.rooms.supers.slice(9)], [1, 1, 2, 3, 4, 5, 6, 7]);
    const people = await Promise.all(Array.from({ length: 8 }, (_, i) => signUp(`Süper ${i}`)));
    const name = (r, i) => call('POST', '/api/rooms/admin', { room: r.id, user: people[i].user.id, admin: true, super: true }, r.owner.session);
    const nine = await roomAt(9);
    await ok(name(nine, 0), 'Lv.9 birinci');
    await refused(name(nine, 1), 409, /zaten bir Süper Yönetici var/);
    const ten = await roomAt(10);
    for (const i of [0, 1]) await ok(name(ten, i), `Lv.10 ${i}`);
    await refused(name(ten, 2), 409, /Lv\.10 odada en fazla 2 Süper Yönetici olabilir; önce birini Yönetici yap/);
    const top = await roomAt(15);
    for (const i of [0, 1, 2, 3, 4, 5, 6]) await ok(name(top, i), `Lv.15 ${i}`);
    await refused(name(top, 7), 409, /en fazla 7/);
    const v = await screen();
    v.state.levels[14].supers = 3;
    const plan = await ok(call('POST', '/api/admin/room-levels/preview', { state: v.state }, admin.session));
    assert.ok(plan.effects.some((e) => e.tone === 'loss' && /1 odada fazlası var, kalırlar/.test(e.text)), JSON.stringify(plan.effects));
    await edit((s) => (s.levels[14].supers = 3));
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM room_admins WHERE room_id = $1 AND super', [top.id])).rows[0].n, 7);
    await refused(name(top, 7), 409, /en fazla 3/);
    await edit((s) => s.levels.forEach((l) => (l.supers = 1)));
    admin = was;
  });

  test('bir kayıt üç yere birden yazar, geçmişe girer, geri alınır', async () => {
    const first = await screen();
    await edit((s) => {
      s.levels[1].points = 6_000;
      s.levels[1].people = 120;
      s.levels[1].name = 'Yeni Ad';
      s.opens['right:boss'] = 2;
      s.opens['bg:bg4'] = 9;
      s.opens['theme:kupa'] = null;
      s.rules.eventMinLevel = 2;
    });
    const v = await screen();
    assert.deepEqual([v.state.levels[1].points, v.state.levels[1].people, v.state.levels[1].name, v.state.opens['right:boss'], v.state.opens['bg:bg4'], v.state.opens['theme:kupa'], v.state.rules.eventMinLevel], [6_000, 120, 'Yeni Ad', 2, 9, null, 2]);
    const cat = await ok(call('GET', '/api/catalog?levels=1&roombg=1'));
    assert.deepEqual([cat.levels.room.points[1], cat.rooms.caps[1], cat.rooms.names[1], cat.rooms.bossMinLevel, cat.roomBgs.items.find((x) => x.id === 'bg4').minLevel, cat.rooms.themes.kupa], [6_000, 120, 'Yeni Ad', 2, 9, null]);
    // Canlı ayarlar'ın geçmişi de bunu görür.
    const live = await ok(call('GET', '/api/admin/live-settings/history', null, admin.session));
    assert.equal(live.batches[0].reason, 'Deneme');
    const hist = await ok(call('GET', '/api/admin/room-levels/history', null, admin.session));
    assert.equal(hist.rows[0].changes.length, 7);
    assert.equal(hist.rows[0].reason, 'Deneme');
    const dry = await ok(call('POST', '/api/admin/room-levels/undo', { id: hist.rows[0].id, dryRun: true }, admin.session));
    assert.equal(dry.changes.length, 7);
    await ok(call('POST', '/api/admin/room-levels/undo', { id: hist.rows[0].id, reason: 'Geri al', rev: dry.rev, confirm: true }, admin.session), 'geri al');
    assert.deepEqual((await screen()).state, first.state);
    const after = await ok(call('GET', '/api/admin/room-levels/history', null, admin.session));
    assert.deepEqual([after.rows[0].undoOf, after.rows[1].undone], [hist.rows[0].id, true]);
  });

  test('başkası araya girerse, neden yoksa, değişiklik yoksa, kayıp onaylanmazsa kaydolmaz; yanlış değer hiçbir yere yazılmaz', async () => {
    const v = await screen();
    const save = (b) => call('POST', '/api/admin/room-levels/save', { state: v.state, rev: v.rev, reason: 'Deneme', confirm: true, ...b }, admin.session);
    await refused(save({}), 400, /Değişiklik yok/);
    v.state.levels[2].staff = 9;
    await refused(save({ reason: '' }), 400);
    await refused(save({ rev: 'eski' }), 409, /az önce/);
    v.state.levels[2].staff = 4;
    const j = await refused(save({ confirm: undefined }), 409, /onayla/);
    assert.equal(j.code, 'confirm');
    v.state.levels[2].staff = 5;
    v.state.levels[3].people = 7_000;
    v.state.opens['right:boss'] = 1;
    await refused(save({}), 400, /kişi/);
    v.state.levels[3].people = 305;
    await refused(save({}), 400, /10'un katı/);
    assert.equal((await screen()).state.opens['right:boss'], 3);
    v.state.opens['layout:yok'] = 1;
    await refused(save({}), 400, /yenile/);
  });

  test('ön izleme kaç odanın kaybettiğini söyler ve hiçbir şey yazmaz', async () => {
    const r = await roomAt(4);
    await ok(update(r, { password: 'gizli1' }), 'şifre');
    const v = await screen();
    v.state.opens['right:lock'] = 6;
    const p = await ok(call('POST', '/api/admin/room-levels/preview', { state: v.state }, admin.session), 'ön izleme');
    assert.equal(p.loses, true);
    assert.match(p.effects.find((e) => e.tone === 'loss').text, /1 oda kaybeder; 1 odanın şifresi/);
    assert.equal((await screen()).rev, v.rev);
  });

  test('eski panel yalnız XP gönderirse öteki değerler durur', async () => {
    await edit((s) => (s.levels[3].dj = 7));
    const all = await ok(call('GET', '/api/admin/levels', null, admin.session));
    const room = all.systems.find((x) => x.system === 'room');
    const levels = room.doc.levels.map((l) => ({ level: l.level, points: l.level === 2 ? 5_500 : l.points }));
    await ok(call('POST', '/api/admin/levels/save', { system: 'room', doc: { levels }, rev: room.rev, confirm: true }, admin.session));
    const s = (await screen()).state;
    assert.deepEqual([s.levels[1].points, s.levels[3].dj], [5_500, 7]);
    await edit((x) => ((x.levels[1].points = 5_000), (x.levels[3].dj = 3)));
  });

  test('yeni düzenler sürüm zorunlu olmadan açılmaz', async () => {
    const v = await screen();
    assert.equal(v.newLayouts.open, false);
    assert.equal(v.suggested.opens['layout:audio-40'], 14);
    assert.deepEqual([v.suggested.opens['layout:audio-15'], v.suggested.opens['right:cover'], v.suggested.levels[7].seatColors, v.suggested.levels[8].seatColors], [4, 10, 1, 2]);
    v.state.opens['layout:audio-40'] = 14;
    const p = await ok(call('POST', '/api/admin/room-levels/preview', { state: v.state }, admin.session), 'önizleme');
    assert.deepEqual([p.loses, p.effects.map((e) => e.tone)], [false, ['note']]);
    assert.match(p.effects[0].text, /1 yeni düzen .*1\.2\.14 zorunlu sürüm olunca kendiliğinden/);
    await edit((s) => (s.opens['layout:audio-40'] = 14));
    assert.equal((await screen()).state.opens['layout:audio-40'], 14, 'seviyesi saklanır');
    assert.equal((await ok(call('GET', '/api/catalog'), 'katalog')).rooms.layouts['audio-40'], null, 'uygulama kapalı görür');
    await refused(update(await roomAt(15), { layoutId: 'audio-40' }), 403, /kapalı/);
  });
});

describe('Sunucu her değeri uygular', () => {
  test('düzen: seviyesi yetmeyen seçemez, kullanan oda korur, kapalı düzen seçilmez, bilinmeyen geçer', async () => {
    const r = await roomAt(4);
    await refused(update(r, { layoutId: 'audio-15' }), 403, /Lv\.5/);
    await edit((s) => (s.opens['layout:audio-15'] = 4));
    await ok(update(r, { layoutId: 'audio-15' }), 'düzen');
    await edit((s) => (s.opens['layout:audio-15'] = null));
    await ok(update(r, { layoutId: 'audio-15', micQueue: true }), 'aynı düzen kalır');
    await ok(update(r, { layoutId: null }), 'klasik');
    await refused(update(r, { layoutId: 'audio-15' }), 403, /kapalı/);
    await ok(update(r, { layoutId: 'audio-12-grid' }), 'bilinmeyen');
    await edit((s) => (s.opens['layout:audio-15'] = 5));
  });

  test('şifre, patron koltuğu, üye mikrofonu', async () => {
    const r = await roomAt(3);
    await refused(update(r, { password: 'gizli1' }), 403, /Lv\.4/);
    await ok(update(r, { rules: { bossSeat: true } }), 'patron');
    await edit((s) => ((s.opens['right:lock'] = 3), (s.opens['right:boss'] = null), (s.opens['right:mic'] = 3)));
    await ok(update(r, { password: 'gizli1' }), 'şifre');
    await ok(update(r, { rules: { micPermission: 'members' } }), 'üyeler');
    const other = await roomAt(15);
    await refused(update(other, { rules: { bossSeat: true } }), 403, /kapalı/);
    const cat = await ok(call('GET', '/api/catalog'));
    assert.deepEqual([cat.rooms.bossMinLevel >= 1 && cat.rooms.bossMinLevel <= 15, cat.rooms.rights.boss], [true, null], 'eski uygulama geçerli sayı görür');
    await edit((s) => ((s.opens['right:lock'] = 4), (s.opens['right:boss'] = 3), (s.opens['right:mic'] = 4)));
  });

  test('yetkili ve DJ sayısı', async () => {
    const r = await roomAt(1);
    await edit((s) => ((s.levels[0].staff = 2), (s.levels[0].dj = 1)));
    const [a, b, c] = await Promise.all([signUp('Bir'), signUp('İki'), signUp('Üç')]);
    await ok(call('POST', '/api/rooms/admin', { room: r.id, user: a.user.id, admin: true }, r.owner.session));
    await refused(call('POST', '/api/rooms/admin', { room: r.id, user: b.user.id, admin: true }, r.owner.session), 409, /en fazla 2 yetkili/);
    await ok(call('POST', '/api/rooms/dj', { room: r.id, user: b.user.id, dj: true }, r.owner.session));
    await refused(call('POST', '/api/rooms/dj', { room: r.id, user: c.user.id, dj: true }, r.owner.session), 409, /en fazla 1 DJ/);
    await edit((s) => ((s.levels[0].staff = 3), (s.levels[0].dj = 3)));
  });

  test('etkinlik temaları', async () => {
    const r = await roomAt(2);
    await edit((s) => ((s.opens['theme:kupa'] = 2), (s.opens['theme:sahne'] = null)));
    const f = await ok(call('GET', '/api/events/meta', null, r.owner.session), 'etkinlik formu');
    assert.equal(f.themes.find((t) => t.id === 'kupa').minLevel, 2);
    assert.equal(f.themes.some((t) => t.id === 'sahne'), false);
    assert.equal(f.themes.find((t) => t.id === 'sade').minLevel, 1);
    await edit((s) => ((s.opens['theme:kupa'] = 3), (s.opens['theme:sahne'] = 2)));
  });

  test('kendi resmi ve hareketli kapak: hak seviyeyle de gelir', async () => {
    const r = await roomAt(8);
    const decor = async () => (await ok(call('GET', `/api/rooms/decor?room=${r.id}&bgs=2`, null, r.owner.session))).decor;
    let d = await decor();
    assert.deepEqual([d.custom.rankRight.active, d.cover.right.active], [false, false]);
    await edit((s) => ((s.opens['right:ownbg'] = 8), (s.opens['right:cover'] = 10)));
    d = await decor();
    assert.deepEqual([d.custom.rankRight.active, d.custom.rankRight.status, d.custom.rankRight.byLevel, d.cover.right.active], [true, 'available', true, false]);
    await h.sql.query('UPDATE users SET room_xp = $2 WHERE id = $1', [r.owner.user.id, ROOM_XP_THRESHOLDS[9]]);
    assert.equal((await decor()).cover.right.active, true);
    await edit((s) => ((s.opens['right:ownbg'] = null), (s.opens['right:cover'] = null)));
  });

  test('ücretsiz koltuk rengi: seviyenin hakkı kadar, jeton düşmez', async () => {
    const r = await roomAt(8);
    const { SEAT_COLORS, SEAT_DEFAULT } = await import('../catalog.mjs');
    const ids = [...SEAT_COLORS.values()].map((x) => x.sku ?? x.id).filter((x) => x !== SEAT_DEFAULT);
    assert.ok(ids.length >= 3, 'renkler');
    const take = (color) => call('POST', '/api/rooms/seat-color', { room: r.id, color, free: true }, r.owner.session);
    await refused(take(ids[0]), 409, /hakkın/);
    await edit((s) => ((s.levels[7].seatColors = 1), (s.levels[8].seatColors = 2)));
    assert.equal((await ok(call('GET', `/api/rooms/seat-color?room=${r.id}`, null, r.owner.session))).freeLeft, 1);
    const [x, y] = await Promise.all([take(ids[0]), take(ids[1])]);
    assert.deepEqual([x[0], y[0]].sort(), [200, 409], 'iki dokunuştan biri');
    const won = x[0] === 200 ? ids[0] : ids[1];
    const other = won === ids[0] ? ids[1] : ids[0];
    await h.sql.query('UPDATE users SET room_xp = $2 WHERE id = $1', [r.owner.user.id, ROOM_XP_THRESHOLDS[8]]);
    const j = await ok(take(other), 'Lv.9 ikinci renk');
    assert.deepEqual([j.price, j.freeLeft, j.owned.length, j.color], [0, 0, 2, other]);
    await ok(take(other), 'yeniden dokunmak hak yemez');
    await refused(take(ids[2]), 409);
    assert.equal((await h.sql.query("SELECT count(*)::int AS n FROM ledger WHERE user_id = $1 AND reason ILIKE 'Koltuk%'", [r.owner.user.id])).rows[0].n, 0);
    await edit((s) => ((s.levels[7].seatColors = 0), (s.levels[8].seatColors = 0)));
  });

  test('seviye kutlaması: yalnız açıkken, açık odada, soran telefona', async () => {
    const lineOf = async (who, q) => {
      const ctl = new AbortController();
      const res = await fetch(`${h.base}/api/live?${q}`, { headers: { authorization: `Bearer ${who.session}` }, signal: ctl.signal });
      const got = [];
      (async () => {
        const dec = new TextDecoder();
        try {
          for await (const c of res.body) for (const l of dec.decode(c).split('\n')) if (l.startsWith('data: ')) got.push(JSON.parse(l.slice(6)));
        } catch {}
      })();
      return { got, close: () => ctl.abort() };
    };
    const [fan, old, giver] = await Promise.all([signUp('Dinleyen'), signUp('Eski'), signUp('Veren')]);
    await h.credit(giver.user.id, 1_000_000);
    const gift = (await ok(call('GET', '/api/catalog?gifts=2'))).gifts.filter((g) => g.price >= 100 && g.price <= 5_000 && !g.minSvip && g.cat !== 'bond').sort((a, b) => a.price - b.price)[0];
    const near = async () => {
      const r = await roomAt(9);
      await h.sql.query('UPDATE users SET room_xp = $2 WHERE id = $1', [r.owner.user.id, ROOM_XP_THRESHOLDS[9] - 1]);
      return r;
    };
    const send = (r) => ok(call('POST', '/api/gifts/send', { to: r.owner.user.id, giftId: gift.id, count: 1, price: gift.price, ref: rnd(8), room: r.id }, giver.session), 'hediye');
    const a = await lineOf(fan, 'roomlevel=1');
    const b = await lineOf(old, 'global=1');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await send(await near());
    await wait(400);
    assert.equal(a.got.some((e) => e.type === 'room_level'), false, 'kapalıyken yok');
    await edit((s) => (s.opens['right:celebrate'] = 10));
    const locked = await near();
    await ok(update(locked, { password: 'gizli1' }), 'şifre');
    await send(locked);
    await wait(400);
    assert.equal(a.got.some((e) => e.type === 'room_level'), false, 'şifreli oda duyurulmaz');
    const r = await near();
    await send(r);
    await wait(600);
    const e = a.got.filter((x) => x.type === 'room_level');
    assert.equal(e.length, 1);
    assert.deepEqual([e[0].level, e[0].name, e[0].room.id], [10, 'Kudret', r.id]);
    assert.equal(b.got.some((x) => x.type === 'room_level'), false, 'eski uygulama duymaz');
    a.close();
    b.close();
    await edit((s) => (s.opens['right:celebrate'] = null));
  });

  test('yeni sürüm zorunlu olunca yeni düzenler açılır', async () => {
    // Canlı ayarlar asks for phones seen on it first; written as that save would.
    await h.sql.query("INSERT INTO live_settings (batch, key, value, reason, set_by) VALUES (gen_random_uuid(), 'min_version', '\"1.2.14\"', 'deneme', $1)", [admin.user.id]);
    await new Promise((r) => setTimeout(r, 900));
    const v = await screen();
    // Kept from before: open now with no save.
    assert.equal((await ok(call('GET', '/api/catalog'), 'katalog')).rooms.layouts['audio-40'], 14);
    await ok(update(await roomAt(14), { layoutId: 'audio-40' }), 'kaydetmeden açıldı');
    assert.deepEqual([v.newLayouts.open, v.suggested.opens['layout:audio-40'], v.suggested.opens['layout:couple-ball']], [true, 14, 9]);
    await edit((s) => Object.assign(s, v.suggested));
    const r = await roomAt(14);
    await ok(update(r, { layoutId: 'audio-40' }), '40 mikrofon');
    const low = await roomAt(13);
    await refused(update(low, { layoutId: 'audio-40' }), 403, /Lv\.14/);
  });
});
