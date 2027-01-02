/// <reference types="node" />
// Room modes and mic layouts ("Yayına Katılma Modu"): catalog, mic rules, permission and level checks in the
// domain layer, YouTube link validation and shared playback sync.
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { ROOM_LAYOUTS, ROOM_MODES, cameraCount, camerasAt, compileSchema, type RoomLayout } from '@/data/room-layouts';
import { getRoom, inviteToMic, resetPresence, seedRoom, setConnection, setLocks, setMicMute, takeSeat } from '@/lib/room-presence';
import {
  ALL_FEATURES,
  SYNC_TOLERANCE_S,
  changeLayout,
  expectedPosition,
  getStage,
  getStages,
  layoutAccess,
  layoutById,
  layoutsOf,
  pauseVideo,
  planInside,
  playVideo,
  playerSync,
  reportPlayer,
  resetStages,
  seedStage,
  seekVideo,
  setClassicCapacity,
  setLayoutCatalog,
  setStageInfo,
  setVideo,
  slotStates,
  stageCapacity,
  stopVideo,
  type StageInfo,
} from '@/lib/room-modes';
import { parseYouTubeUrl } from '@/lib/youtube';
// Plain JavaScript module of the server; TypeScript reads it through allowJs.
import { fitPlan, layoutMics } from '../../server/api/seat-settle-rules.mjs';

const R = 'stage-test';
const ID = 'dQw4w9WgXcQ';
const info = (p: Partial<StageInfo> = {}): StageInfo => ({ level: 9, theme: 'pk', manageFunctions: 'admins', classicCapacity: 10, classicMax: 10, features: ALL_FEATURES, ...p });
describe('Küçük düzene geçerken dışarıda kalanlar', () => {
  const n: string | null = null;
  test('sahip boş 1. koltuğa, doluysa başka boş mikrofona; diğerleri sırayla; yer kalmayan Balkon’a', () => {
    assert.deepEqual(planInside([n, 'a', n, n, n, n, 'host'], [], 6, 'host'), [{ uid: 'host', seat: 0 }]);
    assert.deepEqual(planInside([n, 'a', n, n, n, n, 'b', 'host'], [2], 6, 'host'), [{ uid: 'host', seat: 0 }, { uid: 'b', seat: 3 }]);
    assert.deepEqual(planInside(['a', 'b', 'c', 'd', 'e', n, 'host', 'f', 'g'], [], 6, 'host'), [
      { uid: 'host', seat: 5 },
      { uid: 'f', seat: null },
      { uid: 'g', seat: null },
    ]);
    assert.deepEqual(planInside([n, 'a', 'c', 'b'], [] as number[], 3, 'host'), [{ uid: 'b', seat: null }], '1. koltuk sahibe ayrılmış');
    assert.deepEqual(planInside(['host', 'a'], [], 6, 'host'), []);
  });
  test('sunucunun kuralıyla aynı: her dolulukta, her düzende', () => {
    const ids: string[] = ['host', 'a', 'b', 'c', 'd', 'e'];
    let x = 7;
    const rand = (k: number) => (x = (x * 1103515245 + 12345) % 2147483648) % k;
    for (let i = 0; i < 3000; i++) {
      const seats = Array<string | null>(12).fill(null);
      for (const id of ids) if (rand(4)) seats[rand(12)] = id;
      for (const id of ids) while (seats.indexOf(id) !== seats.lastIndexOf(id)) seats[seats.lastIndexOf(id)] = null;
      const locked = Array.from({ length: 12 }, (_, s) => s).filter((s) => !seats[s] && !rand(3));
      const mics = 1 + rand(11);
      const crown = !!rand(2);
      const mine = planInside(seats, locked, mics, 'host', crown);
      const people = seats.map((identity, seat) => ({ identity, seat })).filter((p) => p.identity);
      const theirs = fitPlan(people, { mics, owner: 'host', locked: locked as never[], kept: !crown }) as { identity: string; to: number | null }[];
      assert.deepEqual(mine, theirs.map((m) => ({ uid: m.identity, seat: m.to })));
      // Afterwards nobody sits beyond it, nobody shares a mic, and an owner who had a mic still has one.
      const after = new Map(people.map((p) => [p.identity, p.seat as number | null]));
      for (const m of mine) after.set(m.uid, m.seat);
      const on = [...after.values()].filter((s) => s !== null);
      assert.ok(on.every((s) => s < mics) && new Set(on).size === on.length);
      if (after.has('host')) assert.notEqual(after.get('host'), null);
    }
  });
  test('sunucu her düzenin mikrofon sayısını bilir', () => {
    for (const l of ROOM_LAYOUTS) assert.equal(layoutMics(l.id), l.microphoneCapacity, l.id);
    for (const id of [null, undefined, 'x', 'audio-', 'audio-6x']) assert.equal(layoutMics(id), null);
  });
});
/** Owner "host", admin "admin", member "u1"; 10 classic mics, host and admin seated. */
function room(p: Partial<StageInfo> = {}, seats: (string | null)[] = ['host', 'admin']) {
  seedRoom(R, { ownerId: 'host', adminIds: ['admin'], seats, capacity: 10, total: 6, regulars: ['admin', 'u1', 'u2', 'u3'] });
  seedStage(R, { info: info(p) });
}
const cards = (mode: Parameters<typeof layoutsOf>[0]) => layoutsOf(mode).map((l) => `${l.microphoneCapacity}${l.isPkLayout ? 'pk' : ''}/${l.minimumRoomLevel}`);

beforeEach(() => {
  resetPresence();
  resetStages();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 5_000_000 });
});
afterEach(() => mock.timers.reset());

describe('Katalog', () => {
  test('sekmeler sırayla Ses, Video, Sinema Salonu, Çift Odası', () => {
    assert.deepEqual(ROOM_MODES.map((m) => m.name), ['Ses', 'Video', 'Sinema Salonu', 'Çift Odası']);
  });
  test('her sekme doğru kartları doğru seviyelerle gösterir', () => {
    assert.deepEqual(cards('audio'), ['2/1', '5pk/1', '6/1', '6/1', '6pk/1', '9pk/1', '9pk/1', '11/1', '12pk/1', '13pk/4', '15pk/1', '15/5', '16pk/6', '20/7', '24/8', '30/9']);
    assert.deepEqual(cards('video'), ['1/4', '3/4', '4/5', '3/6', '4/7', '5/4', '6/4', '8/4', '10/4', '6/5', '11/5', '7/6', '12/6', '8/7', '13/7', '9/8', '10/9', '15/9', '12/10', '13/11', '14/12', '15/13', '15/14', '15/15']);
    assert.deepEqual(cards('cinema'), ['2/2', '3/2', '4/2', '7/5']);
    assert.deepEqual(layoutsOf('couple').map((l) => `${l.name}:${l.microphoneCapacity}/${l.minimumRoomLevel}`), ['Randevu:5/1', 'Düğün:10/3']);
  });
  // Owners, 30 Dec 2026: cameras start at Lv.4 with one and every level adds one, up to twelve at Lv.15.
  test('kamera hakkı: Lv.4 ile 1, her seviyede 1 fazla, Lv.15 ile 12; en fazla 15 mikrofon', () => {
    assert.deepEqual([...Array(15).keys()].map((i) => camerasAt(i + 1)), [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const l of layoutsOf('video')) {
      assert.equal(cameraCount(l), l.minimumRoomLevel - 3, l.id);
      assert.ok(l.microphoneCapacity <= 15, l.id);
      // The server gives the camera right by this start of the id (sanctions.mjs videoLayout).
      assert.match(l.id, /^video-/);
    }
  });
  test('kapasite her yerleşimde şemadaki yuva sayısına eşit; yuva numaraları 0..n-1', () => {
    for (const l of ROOM_LAYOUTS) {
      assert.equal(l.layoutSchema.slots.length, l.microphoneCapacity, l.id);
      assert.deepEqual(l.layoutSchema.slots.map((s) => s.index), [...Array(l.microphoneCapacity).keys()], l.id);
    }
  });
  test('kimlikler benzersiz; aynı kapasitede birden fazla yerleşim olabilir', () => {
    assert.equal(new Set(ROOM_LAYOUTS.map((l) => l.id)).size, ROOM_LAYOUTS.length);
    const sixes = layoutsOf('audio').filter((l) => l.microphoneCapacity === 6);
    assert.equal(sixes.length, 3);
    assert.notDeepEqual(sixes[0].layoutSchema, sixes[1].layoutSchema);
    assert.equal(layoutsOf('video').filter((l) => l.microphoneCapacity === 10).length, 2);
  });
  test('PK olmayan odada takım düzenleri gizli: aynı görünen kart iki kez çıkmaz; odanın seçili düzeni kalır', () => {
    const plain = layoutsOf('audio', { pkRoom: false });
    assert.ok(!plain.some((l) => l.id.endsWith('-team')));
    assert.equal(plain.filter((l) => l.microphoneCapacity === 6).length, 2);
    assert.equal(plain.filter((l) => l.microphoneCapacity === 9).length, 1);
    // Outside a PK room no two cards draw the same shape.
    const shape = (l: RoomLayout) => JSON.stringify(l.layoutSchema.slots.map((s) => [s.row, s.col, s.area, s.kind, !!s.host]));
    assert.equal(new Set(plain.map(shape)).size, plain.length);
    assert.ok(layoutsOf('audio', { pkRoom: false, keep: 'audio-9-team' }).some((l) => l.id === 'audio-9-team'));
    assert.equal(layoutsOf('audio', { pkRoom: true }).length, layoutsOf('audio').length);
  });
  test('şema içeriği: sinemada ve videoda ortak ekran, seste yok; PK takım yerleşiminde kırmızı/mavi bölgeler eşit', () => {
    assert.ok(layoutsOf('cinema').every((l) => l.layoutSchema.content));
    assert.ok(layoutsOf('video').every((l) => !l.layoutSchema.content), 'Video düzeninde YouTube ekranı yok');
    assert.ok(layoutsOf('audio').every((l) => !l.layoutSchema.content));
    const team = layoutById('audio-9-team')!.layoutSchema.slots;
    assert.equal(team.filter((s) => s.team === 'red').length, 4);
    assert.equal(team.filter((s) => s.team === 'blue').length, 4);
    const side = layoutById('video-10-side')!.layoutSchema.slots;
    assert.equal(side.filter((s) => s.area === 'side').length, 9);
    assert.deepEqual(layoutById('couple-wedding')!.layoutSchema.pairs, [[0, 1]]);
  });
  test('yeni yerleşim kod yazmadan katalog verisiyle eklenir ve hemen seçilebilir', () => {
    room();
    const extra: RoomLayout = { id: 'audio-8-custom', modeId: 'audio', name: '8 mikrofon', microphoneCapacity: 8, minimumRoomLevel: 2, layoutSchema: compileSchema(['hmm', 'mmm', 'mm'], '', 'audio'), isPkLayout: false, isEnabled: true, sortOrder: 1500 };
    setLayoutCatalog([...ROOM_LAYOUTS, extra]);
    assert.ok(layoutsOf('audio').some((l) => l.id === 'audio-8-custom'));
    assert.equal(changeLayout(R, 'host', 'audio-8-custom').ok, true);
    assert.equal(getRoom(R)!.seats.length, 8);
  });
  test('kapalı yerleşim sekmede görünmez ve id ile gönderilse de reddedilir', () => {
    room();
    setLayoutCatalog(ROOM_LAYOUTS.map((l) => (l.id === 'audio-20' ? { ...l, isEnabled: false } : l)));
    assert.ok(!layoutsOf('audio').some((l) => l.id === 'audio-20'));
    const r = changeLayout(R, 'host', 'audio-20');
    assert.equal(r.ok, false);
  });
});

describe('Yetki ve kilit (domain katmanında)', () => {
  test('üye düzen değiştiremez; oda değişmez ve ret kaydı tutulur', () => {
    room();
    const r = changeLayout(R, 'u1', 'audio-11');
    assert.equal(r.ok, false);
    assert.equal(getStage(R)!.layoutId, null);
    assert.equal(getRoom(R)!.seats.length, 10);
    assert.equal(getStages().audit[0].ok, false);
  });
  test('yönetici, oda işlevleri yalnız sahibe aitse düzen değiştiremez; sahip değiştirebilir', () => {
    room({ manageFunctions: 'owner' });
    assert.equal(changeLayout(R, 'admin', 'audio-11').ok, false);
    assert.equal(changeLayout(R, 'host', 'audio-11').ok, true);
    setStageInfo(R, info({ manageFunctions: 'admins' }));
    assert.equal(changeLayout(R, 'admin', 'audio-15').ok, true);
  });
  test('seviyesi yetmeyen (kilitli) yerleşim, istemciden id gönderilse bile reddedilir', () => {
    room({ level: 7 });
    const r = changeLayout(R, 'host', 'audio-24');
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.reason : '', /Lv\.8/);
    assert.equal(getStage(R)!.layoutId, null);
    assert.equal(changeLayout(R, 'host', 'audio-20').ok, true, 'Lv.7 yerleşim açık');
  });
  test('kilit kartta da aynı kuraldan hesaplanır; gereken özellik yoksa yerleşim kapalı', () => {
    assert.equal(layoutAccess(layoutById('video-15')!, { level: 8, features: ALL_FEATURES }).ok, false);
    assert.equal(layoutAccess(layoutById('video-15')!, { level: 9, features: ALL_FEATURES }).ok, true);
    room({ features: ['youtube'] });
    const r = changeLayout(R, 'host', 'video-5');
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.reason : '', /Görüntülü/);
    // Closed from the panel: Yakında on every Video card, whatever the level; Sinema Salonu stays open.
    const soon = layoutAccess(layoutById('video-5')!, { level: 15, features: ['youtube'] });
    assert.deepEqual(soon.ok ? null : soon.code, 'soon');
    assert.equal(layoutAccess(layoutById('cinema-2')!, { level: 15, features: ['youtube'] }).ok, true);
  });
  test('bilinmeyen yerleşim ve bağlantı yokken değişiklik reddedilir (başarılı gösterilmez)', () => {
    room();
    assert.equal(changeLayout(R, 'host', 'yok-boyle-bir-sey').ok, false);
    setConnection('offline');
    const r = changeLayout(R, 'host', 'audio-11');
    assert.equal(r.ok, false);
    assert.equal(getStage(R)!.layoutId, null);
    setConnection('online');
  });
});

describe('Mikrofon kuralları', () => {
  test('bir kullanıcı tek yuvada: başka yuvaya geçince eskisi boşalır', () => {
    room();
    assert.equal(takeSeat(R, 'u1', 3).ok, true);
    assert.equal(takeSeat(R, 'u1', 5).ok, true);
    assert.deepEqual(getRoom(R)!.seats.map((s, i) => (s === 'u1' ? i : -1)).filter((i) => i >= 0), [5]);
  });
  test('dolu yuvaya ikinci kişi oturamaz', () => {
    room();
    takeSeat(R, 'u1', 3);
    const r = takeSeat(R, 'u2', 3);
    assert.equal(r.ok, false);
    assert.equal(getRoom(R)!.seats[3], 'u1');
  });
  test('kapasite küçültülürken sınır dışındaki boş mikrofona taşınır, düzen değişir', () => {
    room();
    takeSeat(R, 'u1', 7);
    assert.equal(changeLayout(R, 'host', 'audio-6').ok, true);
    assert.deepEqual(getRoom(R)!.seats, ['host', 'admin', 'u1', null, null, null]);
  });
  test('klasik mikrofon sayısı: 7. koltuktaki sahip boş mikrofona, 1. koltuktaki kalır, sığmayan Balkon’a; yönetici de yapabilir', () => {
    room({}, ['u1', 'u2', 'u3', null, null, null, 'host', 'admin']);
    assert.equal(setClassicCapacity(R, 'admin', 4).ok, true);
    assert.deepEqual(getRoom(R)!.seats, ['u1', 'u2', 'u3', 'host']);
    assert.ok(getRoom(R)!.members.includes('admin'), 'odada kalır');
    assert.equal(setClassicCapacity(R, 'u2', 2).ok, false, 'üye yapamaz');
  });
  test('kilitli 1. koltuğa taşınan sahip kilidini kaldırır', () => {
    room({}, [null, 'admin', null, null, null, null, 'host']);
    setLocks(R, [0]);
    assert.equal(changeLayout(R, 'admin', 'cinema-4').ok, true);
    assert.deepEqual([getRoom(R)!.seats[0], getRoom(R)!.locked], ['host', []]);
  });
  test('sınır içinde herkes oturuyorsa küçültme başarılı; yerinden kimse oynamaz, sınır dışı kilitler düşer', () => {
    room();
    takeSeat(R, 'u1', 4);
    setLocks(R, [2, 8]);
    assert.equal(changeLayout(R, 'host', 'audio-6').ok, true);
    const r = getRoom(R)!;
    assert.deepEqual([r.seats.length, r.seats[0], r.seats[1], r.seats[4]], [6, 'host', 'admin', 'u1']);
    assert.deepEqual(r.locked, [2]);
    assert.equal(stageCapacity(R), 6);
  });
  test('büyütme her zaman serbest; klasik düzene dönüş aynı kurala tabi', () => {
    room();
    changeLayout(R, 'host', 'audio-30');
    takeSeat(R, 'u1', 25);
    assert.equal(changeLayout(R, 'host', null).ok, true);
    assert.equal(getRoom(R)!.seats.length, 10);
    assert.equal(getRoom(R)!.seats[2], 'u1');
  });
  test('klasik mikrofon sayısı da aynı kuralla ve oda sınırıyla değişir', () => {
    room({ classicMax: 10 });
    takeSeat(R, 'u1', 9);
    assert.equal(setClassicCapacity(R, 'host', 8).ok, true);
    assert.equal(getRoom(R)!.seats[2], 'u1');
    assert.equal(setClassicCapacity(R, 'host', 12).ok, false, 'oda sınırının üstü');
    assert.equal(setClassicCapacity(R, 'u1', 10).ok, false, 'üye');
  });
  test('yuva durumları: boş, kilitli, davet bekliyor, mikrofon açık, kapalı, susturulmuş', () => {
    room({}, ['host', 'admin', 'u1']);
    setLocks(R, [5]);
    setMicMute(R, 'host', 'u1', true);
    const inv = inviteToMic(R, 'host', 'u2', 4);
    assert.equal(inv.ok, true);
    const st = slotStates(getRoom(R)!, (uid) => uid === 'admin').map((x) => x.state);
    assert.deepEqual(st.slice(0, 6), ['on', 'mic_off', 'mod_muted', 'empty', 'invited', 'locked']);
  });
});

describe('YouTube bağlantıları', () => {
  test('desteklenen biçimlerden güvenli 11 karakterli kimlik çıkar', () => {
    const ok = [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?feature=share&v=${ID}`,
      `http://m.youtube.com/watch?v=${ID}&list=PL123`,
      `https://youtu.be/${ID}`,
      `https://youtu.be/${ID}?si=abc`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/live/${ID}`,
      `youtube.com/watch?v=${ID}`,
      `  https://WWW.YOUTUBE.COM/watch?v=${ID}  `,
    ];
    for (const u of ok) assert.deepEqual(parseYouTubeUrl(u), { ok: true, videoId: ID }, u);
  });
  test('başlangıç zamanı (t=) okunur', () => {
    assert.deepEqual(parseYouTubeUrl(`https://youtu.be/${ID}?t=90`), { ok: true, videoId: ID, startSeconds: 90 });
    assert.deepEqual(parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&t=1m30s`), { ok: true, videoId: ID, startSeconds: 90 });
  });
  test('yabancı alan adı, benzer alan adı, javascript: ve diğer şemalar reddedilir', () => {
    const bad = [
      `https://vimeo.com/123456`,
      `https://www.youtube.com.evil.com/watch?v=${ID}`,
      `https://evil-youtube.com/watch?v=${ID}`,
      `https://youtu.be.example.org/${ID}`,
      `https://notyoutube.com/watch?v=${ID}`,
      `https://youtube.co/watch?v=${ID}`,
      `https://www.youtube.com@evil.com/watch?v=${ID}`,
      `https://evil.com@www.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com:8080/watch?v=${ID}`,
      `javascript:alert(1)//youtube.com/watch?v=${ID}`,
      `JaVaScRiPt:alert(1)`,
      `data:text/html,<script>alert(1)</script>`,
      `file:///etc/passwd`,
      `ftp://youtube.com/watch?v=${ID}`,
      `//youtube.com/watch?v=${ID}`,
      `https://evil.com/?u=https://youtube.com/watch?v=${ID}`,
      `https://evil.com/redirect#https://youtu.be/${ID}`,
    ];
    for (const u of bad) assert.equal(parseYouTubeUrl(u).ok, false, u);
  });
  test('kimliği bozuk veya eksik bağlantılar reddedilir', () => {
    const bad = [
      '',
      'https://www.youtube.com/',
      'https://www.youtube.com/watch',
      'https://www.youtube.com/watch?v=short',
      `https://www.youtube.com/watch?v=${ID}x`,
      `https://www.youtube.com/watch?v=${ID.slice(0, 10)}"`,
      `https://youtu.be/${ID}/extra`,
      `https://www.youtube.com/channel/UC1234567890`,
      `https://www.youtube.com/watch?v=<script>alert</script>`,
      `https://youtu.be/%3Cscript%3E`,
      `https://www.youtube.com/watch?v=${ID} onerror=x`,
      ID,
    ];
    for (const u of bad) assert.equal(parseYouTubeUrl(u).ok, false, u);
  });
});

describe('Ortak izleme', () => {
  function cinema() {
    room();
    changeLayout(R, 'host', 'cinema-4');
  }
  test('ortak ekranı olmayan düzende video açılamaz', () => {
    room();
    assert.equal(setVideo(R, 'host', `https://youtu.be/${ID}`).ok, false);
  });
  test('yetkili açar ve oynatır; yetkisiz kontrol reddedilir ve durumu değiştirmez', () => {
    cinema();
    assert.equal(setVideo(R, 'u1', `https://youtu.be/${ID}`).ok, false, 'üye video açamaz');
    const r = setVideo(R, 'admin', `https://youtu.be/${ID}`);
    assert.equal(r.ok, true);
    const before = getStage(R)!.playback;
    assert.equal(pauseVideo(R, 'u1').ok, false);
    assert.equal(seekVideo(R, 'u1', 100).ok, false);
    assert.equal(stopVideo(R, 'u1').ok, false);
    assert.deepEqual(getStage(R)!.playback, before);
    assert.equal(before!.playbackStatus, 'playing');
    assert.equal(before!.updatedBy, 'admin');
  });
  test('yabancı bağlantı oynatıcıya ulaşmaz', () => {
    cinema();
    assert.equal(setVideo(R, 'host', 'https://evil.com/watch?v=dQw4w9WgXcQ').ok, false);
    assert.equal(getStage(R)!.playback, null);
  });
  test('yeniden bağlanınca konum = konum + (şimdi − güncellenme)', () => {
    cinema();
    setVideo(R, 'host', `https://youtu.be/${ID}?t=30`);
    mock.timers.tick(45_000);
    const p = getStage(R)!.playback!;
    assert.equal(expectedPosition(p), 75);
    // A viewer who was offline still shows second 30 when coming back: the player seeks to 75 and plays.
    const sync = playerSync(p, { position: 30, playing: false });
    assert.deepEqual(sync, { seek: 75, play: true, target: 75 });
    // Close enough: no seek (no stutter).
    assert.equal(playerSync(p, { position: 75 - SYNC_TOLERANCE_S + 0.5, playing: true }).seek, null);
    // A viewer who paused for themselves is left alone.
    assert.deepEqual(playerSync(p, { position: 30, playing: false }, Date.now(), true), { seek: null, play: false, target: 75 });
  });
  test('duraklatma konumu sabitler; ileri sarma ve süre sınırı', () => {
    cinema();
    setVideo(R, 'host', `https://youtu.be/${ID}`);
    reportPlayer(R, 'u1', { videoId: ID, duration: 200 });
    mock.timers.tick(20_000);
    pauseVideo(R, 'host');
    mock.timers.tick(60_000);
    assert.equal(expectedPosition(getStage(R)!.playback!), 20);
    seekVideo(R, 'host', 500);
    assert.equal(getStage(R)!.playback!.position, 200, 'süreyle sınırlı');
    seekVideo(R, 'host', 50);
    playVideo(R, 'host');
    mock.timers.tick(10_000);
    assert.equal(expectedPosition(getStage(R)!.playback!), 60);
  });
  test('videoya ait hata (silinmiş/özel/gömülemez) tüm odada gösterilir; cihaz hatası odayı etkilemez', () => {
    cinema();
    setVideo(R, 'host', `https://youtu.be/${ID}`);
    reportPlayer(R, 'u1', { videoId: ID, errorCode: 5 });
    assert.equal(getStage(R)!.playback!.playbackStatus, 'playing');
    reportPlayer(R, 'u1', { videoId: 'aaaaaaaaaaa', errorCode: 150 });
    assert.equal(getStage(R)!.playback!.playbackStatus, 'playing', 'eski videoya ait geç rapor yok sayılır');
    reportPlayer(R, 'u1', { videoId: ID, errorCode: 150 });
    assert.equal(getStage(R)!.playback!.playbackStatus, 'error');
    assert.equal(playVideo(R, 'host').ok, false);
  });
  test('ekransız düzene geçince video o anki konumda duraklar; geri dönünce kaldığı yerden', () => {
    cinema();
    setVideo(R, 'host', `https://youtu.be/${ID}`);
    mock.timers.tick(12_000);
    assert.equal(changeLayout(R, 'host', 'audio-11').ok, true);
    const p = getStage(R)!.playback!;
    assert.deepEqual([p.playbackStatus, p.position], ['paused', 12]);
    assert.equal(changeLayout(R, 'host', 'cinema-7').ok, true);
    assert.equal(getStage(R)!.playback!.videoId, ID);
  });
});
