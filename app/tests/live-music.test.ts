/// <reference types="node" />
// Live mode, music in the rooms (lib/live/music, lib/live/room-bus parseMusic): every phone reads the same point of
// the same track from the room's clock (pauses included, played-through tracks walked past, round and round with
// repeat), the playlist is built from the server's order, a song of the phone goes to the
// storage for its turn after the server took its name (lib/live/send-song; a "Sanatçı - Parça" name is split), the search folds
// Turkish letters, the room actions carry the server's clock, and the DJ counts and list size are the server's
// (server/api/music.mjs). The phone's storage is a stand-in (tests/api-stub-hooks.mjs); fetch is a fake server and a
// fake storage.
import { register } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { ROOM_LIMITS, djCapacity } from '@/data/catalog';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Seen = { method: string; url: string; path: string; body: unknown };
type Reply = { status?: number; body?: unknown; blob?: Blob };

const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
let seen: Seen[] = [];
let route: (s: Seen) => Reply = () => ({ status: 404, body: { error: 'yok' } });
const realFetch = globalThis.fetch;
beforeEach(() => {
  store.clear();
  store.set('similarclub:device-key', 'device-key-1');
  store.set('similarclub:api-session', 'S1');
  seen = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const raw = init?.body;
    const s: Seen = { method: init?.method ?? 'GET', url: url.href, path: url.pathname + url.search, body: typeof raw === 'string' ? JSON.parse(raw) : raw };
    seen.push(s);
    const r = route(s);
    if (r.blob) return new Response(r.blob, { status: r.status ?? 200 });
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const music = () => import('@/lib/live/music');
const bus = () => import('@/lib/live/room-bus');
const T = (key: string, seconds: number) => ({ key, title: `Parça ${key}`, artist: '', url: `https://cdn.test/music/u1/${key}.mp3`, seconds, by: 'u1', byName: 'Deniz' });
/** Music as the phone keeps it: `tracks` walked from startedAt, the list (here the same rows), repeat off. */
const M = (tracks: ReturnType<typeof T>[], startedAt: number | null, pausedAt: number | null = null, repeat: 'off' | 'one' | 'all' = 'off') => ({ tracks, startedAt, pausedAt, repeat, list: tracks });

describe('odanın saati', () => {
  test('herkes aynı parçanın aynı anını çalar; biten parçalar geçilir, duraklatınca durur', async () => {
    const { nowPlaying } = await music();
    const m = M([T('1', 60), T('2', 30)], 1_000_000);
    assert.deepEqual(nowPlaying(m, 1_000_000 + 12_500), { index: 0, track: m.tracks[0], position: 12.5, paused: false, lap: 0 });
    // The first one played through but the server hasn't read the queue yet: the second plays.
    assert.equal(nowPlaying(m, 1_000_000 + 70_000)?.index, 1);
    assert.equal(nowPlaying(m, 1_000_000 + 70_000)?.position, 10);
    assert.equal(nowPlaying(m, 1_000_000 + 95_000), null);
    // Paused 20 s in: the clock stands still at 20 s however late it is.
    const p = { ...m, pausedAt: 1_000_000 + 20_000 };
    assert.deepEqual(nowPlaying(p, 1_000_000 + 500_000), { index: 0, track: m.tracks[0], position: 20, paused: true, lap: 0 });
    // A clock a little ahead of the server's start reads 0, nothing / empty reads null.
    assert.equal(nowPlaying(m, 999_000)?.position, 0);
    assert.equal(nowPlaying(M([], null), 1), null);
    assert.equal(nowPlaying(null, 1), null);
  });

  test('tekrar: bir parça başa döner, hepsi listeyi dolaşır; her tur ayrı sayılır', async () => {
    const { nowPlaying, nextRepeat } = await music();
    const one = M([T('1', 60)], 1_000_000, null, 'one');
    // Two laps and 10 s: the same track, 10 s in, third round.
    assert.deepEqual(nowPlaying(one, 1_000_000 + 130_000), { index: 0, track: one.tracks[0], position: 10, paused: false, lap: 2 });
    // An older server's metadata with more tracks: repeat one still plays only the first.
    assert.equal(nowPlaying({ ...one, tracks: [T('1', 60), T('2', 30)] }, 1_000_000 + 70_000)?.track.key, '1');
    const all = M([T('1', 60), T('2', 30)], 1_000_000, null, 'all');
    assert.deepEqual(nowPlaying(all, 1_000_000 + 95_000), { index: 0, track: all.tracks[0], position: 5, paused: false, lap: 1 });
    assert.equal(nowPlaying(all, 1_000_000 + 160_000)?.track.key, '2');
    // Paused: the clock stands still, in whatever round.
    assert.equal(nowPlaying({ ...all, pausedAt: 1_000_000 + 100_000 }, 9_999_999)?.position, 10);
    assert.deepEqual(['off', 'all', 'one'].map((r) => nextRepeat(r as 'off')), ['all', 'one', 'off']);
  });

  test('oda bilgisindeki müzik: tuhaf parçalar düşer, boş sırada saat yok', async () => {
    const { parseMusic, parseRoomState } = await bus();
    const raw = {
      tracks: [T('1', 60), { ...T('2', 3) }, { ...T('3', 60), url: 'http://x.test/a.mp3' }, { ...T('x', 60) }, null, { ...T('4', 90), byName: 5 }],
      startedAt: 123,
      pausedAt: 'dün',
    };
    // A server from before the playlist: no repeat, no order; the tracks are the list.
    const kept = [T('1', 60), { ...T('4', 90), byName: '' }];
    assert.deepEqual(parseMusic(raw), M(kept, 123));
    assert.deepEqual(parseMusic({ tracks: [], startedAt: 5, pausedAt: 6 }), M([], null));
    assert.equal(parseMusic({ startedAt: 5 }), null);
    assert.equal(parseMusic('müzik'), null);
    const state = parseRoomState(JSON.stringify({ micQueue: false, queue: [], music: { tracks: [T('9', 60)], startedAt: 50, pausedAt: null } }));
    assert.deepEqual(state?.music, M([T('9', 60)], 50));
  });

  test('çalma listesi: sunucunun sırası; çalınmışlar ve sıradakiler bir arada, sanatçı adıyla', async () => {
    const { parseMusic } = await bus();
    const a = { ...T('1', 60), artist: 'Gece Grubu' };
    // Row 2 plays (tracks: it and what follows), row 1 played (others), order is the list.
    const m = parseMusic({ tracks: [T('2', 60), T('3', 60)], others: [a, { ...T('x', 60) }], order: ['1', '2', '3', 'x', 7], startedAt: 10, pausedAt: null, repeat: 'all' });
    assert.deepEqual(m?.list.map((t) => t.key), ['1', '2', '3']);
    assert.equal(m?.list[0].artist, 'Gece Grubu');
    assert.deepEqual(m?.tracks.map((t) => t.key), ['2', '3']);
    assert.equal(m?.repeat, 'all');
    // Nothing plays but the list stays; an odd repeat is off.
    // The room's own level: whoever runs the music turns it down for everyone; missing or odd: as it was.
    const { TALK_LEVEL, lowerTap, roomLevelOf } = await music();
    const at = (volume?: unknown) => roomLevelOf(parseMusic({ tracks: [T('2', 60)], startedAt: 1, volume }));
    assert.deepEqual([at(), at(35), at(0), at(100), at(-5), at('35')], [1, 0.35, 0, 1, 1, 1]);
    assert.equal(roomLevelOf(null), 1);
    assert.deepEqual([lowerTap(1, null), lowerTap(0.8, null), lowerTap(0.35, 80), lowerTap(0.35, null), lowerTap(0, 20)], [TALK_LEVEL, TALK_LEVEL, 80, 100, 100]);
    const idle = parseMusic({ tracks: [], others: [a], order: ['1'], startedAt: null, pausedAt: null, repeat: 'hep' });
    assert.deepEqual([idle?.list.map((t) => t.key), idle?.startedAt, idle?.repeat], [['1'], null, 'off']);
    // A row that plays but is missing from order still shows.
    assert.deepEqual(parseMusic({ tracks: [T('5', 60)], others: [], order: [], startedAt: 1, pausedAt: null })?.list.map((t) => t.key), ['5']);
  });

  test('iPhone’da müzik aynı çubukta daha yüksek; Android’de eskisi gibi, “kıs” iki yerde de aynı oranda', async () => {
    const { TALK_LEVEL, playerVolume } = await music();
    for (const p of ['android', 'web']) for (const [v, r] of [[0.65, 1], [1, 0.35], [0.3, 0.8]]) assert.equal(playerVolume(v, r, p).toFixed(9), ((v * r) ** 2).toFixed(9));
    assert.deepEqual([playerVolume(0, 1, 'ios'), playerVolume(1, 1, 'ios')], [0, 1]);
    assert.ok(playerVolume(0.65, 1, 'ios') / playerVolume(0.65, 1, 'android') > 2);
    let was = 0;
    for (let v = 0.05; v <= 1; v += 0.05) {
      const now = playerVolume(v, 1, 'ios');
      assert.ok(now > was && now <= 1 && now >= playerVolume(v, 1, 'android'), String(v));
      was = now;
    }
    const lowered = (p: string) => playerVolume(0.65, TALK_LEVEL / 100, p) / playerVolume(0.65, 1, p);
    assert.equal(lowered('ios').toFixed(9), lowered('android').toFixed(9));
    const src = fs.readFileSync(path.resolve(import.meta.dirname, '../src/components/room/room-music.tsx'), 'utf8');
    assert.match(src, /const to = playerVolume\(volume, roomLevel, Platform\.OS\);/);
  });

  test('herkes listede yalnız kendi şarkılarını görür: pencere telefondaki listeyi çizer, odanın satırlarını değil', () => {
    const src = fs.readFileSync(path.resolve(import.meta.dirname, '../src/components/room/room-music.tsx'), 'utf8');
    assert.match(src, /const songs = useSongs\(feeder\?\.store\);/);
    assert.match(src, /list=\{mine\}\n\s+playing=\{feeder\?\.songAt\(np\?\.track\) \?\? null\}/);
    assert.doesNotMatch(src, /\.list\.map\(\(r\)|shown\.list|music\.list/, 'başkalarının satırları pencereye girmez');
  });

  // Owners, 31 Dec 2026: "liste çok az görünüyor ... ses çubuklarını da daraltıp açabilelim".
  test('müzik penceresinde yer listenin: telefon sesi başlıkta simge, ses çubukları kapalı açılır', () => {
    const read = (f: string) => fs.readFileSync(path.resolve(import.meta.dirname, '../src/components/room', f), 'utf8');
    const src = read('room-music.tsx');
    const phone = read('phone-sound.tsx');
    // The phone's button is in the head beside "Müzik ekle", and says what the row said, lit while the sound goes.
    assert.match(src, /<PhoneSoundButton room=\{room\}[\s\S]{0,200}accessibilityLabel="Müzik ekle"/);
    assert.match(phone, /accessibilityLabel=\{on \? 'Telefonunun sesi odaya gidiyor' : paused \? 'Telefon sesi duraklatıldı' : 'Telefonunda çalanı odaya ver'\}/);
    assert.match(phone, /const held = on \|\| paused;[\s\S]{0,400}style=\{\[s\.headBtn, held && s\.headBtnOn\]\}/);
    // The line with "Durdur" takes room only while it goes or is paused; where the phone can't do it, no button.
    assert.match(phone, /export function PhoneSoundLine[\s\S]{0,200}if \(!on && !paused\) return null;/);
    assert.match(phone, /export function PhoneSoundButton[\s\S]{0,120}if \(!phoneSoundAvailable\(\)\) return null;/);
    // Android and iPhone get the same window (owners, 31 Dec 2026); only the phone's module decides the button.
    assert.doesNotMatch(src.slice(src.indexOf('export function LiveMusicSheet'), src.indexOf('const lengthOf')), /Platform\.OS/);
    assert.doesNotMatch(phone, /Platform\.OS/);
    const cfg = path.resolve(import.meta.dirname, '../modules/similar-phone-sound/expo-module.config.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(cfg, 'utf8')).platforms, ['apple', 'android']);
    // Closed at first and again each time the sheet opens (iPhone keeps a closed sheet's state).
    assert.match(src, /const \[volumes, setVolumes\] = useState\(false\);/);
    assert.match(src, /if \(was !== visible\) \{\n\s+setWas\(visible\);\n\s+setVolumes\(false\);/);
    assert.match(src, /\{volumes && \(\n\s+<>\n\s+<View style=\{s\.volumeTight\}>\{inRoom\}<\/View>\n\s+<View style=\{s\.volumeTight\}>\{here\}<\/View>\n\s+<View style=\{s\.volumeTight\}>\{voices\}<\/View>/);
    // Silent on this phone shows on the button, so nobody forgets it.
    assert.match(src, /const silent = level === 0;/);
    assert.match(src, /name=\{silent \? 'volume-mute' : 'volume-high'\}/);
  });

  test('arama Türkçe harfleri ayırt etmez; ad, sanatçı ya da ekleyende arar', async () => {
    const { matchTrack } = await music();
    const t = { title: 'Şarkı İçin', artist: 'Işık Grubu', byName: 'Deniz' };
    for (const q of ['şarkı', 'SARKI', 'için', 'isik', 'ışık grubu', 'deniz', '  ', 'şar ışı']) assert.ok(matchTrack(t, q), q);
    for (const q of ['gece', 'şarkım']) assert.ok(!matchTrack(t, q), q);
  });
});

describe('Kütüphanem', () => {
  const FILE = new Blob([new Uint8Array(4096)], { type: 'audio/mpeg' });
  const TARGET = { uploadUrl: 'https://storage.test/music/u1/a.mp3?sig=1', method: 'PUT', headers: { 'Content-Type': 'audio/mpeg' }, publicUrl: 'https://cdn.test/music/u1/a.mp3', expiresIn: 300 };

  test('dosya türü seçiciden ya da uzantıdan; adı uzantısız', async () => {
    const { audioType, trackTitle } = await music();
    assert.equal(audioType('a.mp3', 'audio/mpeg'), 'audio/mpeg');
    assert.equal(audioType('Şarkı.M4A', null), 'audio/mp4');
    assert.equal(audioType('ses.flac', 'application/octet-stream'), 'audio/flac');
    assert.equal(audioType('video.mkv', 'video/x-matroska'), null);
    assert.equal(trackTitle('gece_mavisi__01.mp3'), 'gece mavisi 01');
    assert.equal(trackTitle('.mp3'), 'Parça');
    assert.equal(trackTitle(`${'a'.repeat(100)}.wav`).length, 80);
  });

  test('"Sanatçı - Parça" adı ikiye ayrılır; tiresiz ad yalnız parça adı', async () => {
    const { trackName } = await music();
    assert.deepEqual(trackName('Sezen Aksu - Gülümse.mp3'), { title: 'Gülümse', artist: 'Sezen Aksu' });
    assert.deepEqual(trackName('Grup_Gece_–_Yol (Canlı).m4a'), { title: 'Yol (Canlı)', artist: 'Grup Gece' });
    assert.deepEqual(trackName('AC-DC - Yıldırım.mp3'), { title: 'Yıldırım', artist: 'AC-DC' });
    assert.deepEqual(trackName('gece_mavisi-01.mp3'), { title: 'gece mavisi-01', artist: '' });
    assert.deepEqual(trackName(' - .mp3'), { title: '-', artist: '' });
  });

  const SONG = { id: 'f:a.mp3', title: 'gece mavisi', artist: '', seconds: 185, type: 'audio/mpeg', src: { kind: 'file' as const, name: 'file:///gece_mavisi.mp3' } };
  const ROW = { id: '7', title: 'gece mavisi', url: 'https://api.test/api/media/f/music/u1/a.mp3', seconds: 185, createdAt: '2026-11-08T10:00:00.000Z' };
  const send = () => import('@/lib/live/send-song');

  test('sırası gelen şarkı: önce adı ve boyu sunucuya, sonra dosya doğrudan depoya; kütüphaneye yazılmaz', async () => {
    const { sendSong } = await send();
    route = (s) => (s.url.startsWith('file:') ? { blob: FILE } : s.path === '/api/music/passing' ? { body: { track: ROW, ...TARGET } } : { status: 200 });
    assert.deepEqual(await sendSong('oda-1', SONG, false), { track: '7', file: 'a.mp3' });
    assert.deepEqual(
      seen.map((s) => `${s.method} ${s.url}`),
      ['GET file:///gece_mavisi.mp3', 'POST http://api.test/api/music/passing', `PUT ${TARGET.uploadUrl}`],
    );
    assert.deepEqual(seen[1].body, { room: 'oda-1', title: 'gece mavisi', seconds: 185, size: 4096, contentType: 'audio/mpeg' });
    seen = [];
    await sendSong('oda-1', { ...SONG, artist: 'Gece Grubu' }, true);
    assert.deepEqual(seen[1].body, { room: 'oda-1', title: 'gece mavisi', artist: 'Gece Grubu', seconds: 185, size: 4096, contentType: 'audio/mpeg', now: true });
  });

  test('silinmiş ya da büyük dosya hiç gönderilmez; sunucunun reddettiği ad işaretlenir, internet hatası işaretlenmez', async () => {
    const { sendSong } = await send();
    const { SongProblem } = await import('@/lib/live/song-feeder');
    const is = (refused: boolean, text: RegExp) => (e: unknown) => e instanceof SongProblem && e.refused === refused && text.test(e.message);
    route = () => ({ status: 404 });
    await assert.rejects(sendSong('o', SONG, false), is(false, /bulunamadı/));
    route = (s) => (s.url.startsWith('file:') ? { blob: new Blob([new Uint8Array(20 * 1024 * 1024 + 1)]) } : {});
    await assert.rejects(sendSong('o', SONG, false), is(false, /20 MB/));
    assert.ok(!seen.some((s) => s.path.startsWith('/api/')), 'sunucuya hiçbir şey gitmez');
    route = (s) => (s.url.startsWith('file:') ? { blob: FILE } : { status: 400, body: { error: 'Telefon numarası yazılamaz' } });
    await assert.rejects(sendSong('o', SONG, false), is(true, /Telefon numarası/));
    route = (s) => (s.url.startsWith('file:') ? { blob: FILE } : s.path === '/api/music/passing' ? { body: { track: ROW, ...TARGET } } : { status: 403 });
    await assert.rejects(sendSong('o', SONG, false), (e: Error) => !(e instanceof SongProblem) && /gönderilemedi \(403\)/.test(e.message));
  });

  test('seçilen dosya: türü ve boyu dosya okunmadan denetlenir', async () => {
    const { checkTrackFile } = await music();
    assert.equal(checkTrackFile({ uri: 'file:///a.mp3', name: 'a.mp3' }), 'audio/mpeg');
    assert.throws(() => checkTrackFile({ uri: 'file:///a.mkv', name: 'a.mkv' }), /MP3, M4A/);
    assert.throws(() => checkTrackFile({ uri: 'file:///b.mp3', name: 'b.mp3', size: 21 * 1024 * 1024 }), /20 MB/);
  });
});

describe('odada çalma', () => {
  test('işlemler odayla gider, cevaptaki sunucu saati konum için kullanılır', async () => {
    const { roomMusicAction, roomMusicGet, playingNow } = await music();
    const startedAt = Date.parse('2026-11-08T10:00:00.000Z');
    route = (s) =>
      s.method === 'GET'
        ? { body: { music: { tracks: [T('1', 120)], startedAt, pausedAt: null }, canPlay: false, serverNow: '2026-11-08T10:00:30.000Z' } }
        : { body: { music: { tracks: [T('1', 120)], startedAt, pausedAt: startedAt + 45_000 }, serverNow: '2026-11-08T10:00:45.000Z' } };
    const got = await roomMusicGet('oda 1');
    assert.equal(seen[0].path, '/api/rooms/music?room=oda%201');
    assert.equal(got.canPlay, false);
    // This phone's clock may be anything: the position comes from the server's.
    const pos = playingNow(got.music)?.position ?? -1;
    assert.ok(pos >= 30 && pos < 32, String(pos));
    const paused = await roomMusicAction('oda 1', { action: 'pause' });
    assert.deepEqual(seen[1].body, { room: 'oda 1', action: 'pause' });
    assert.deepEqual(playingNow(paused), { index: 0, track: T('1', 120), position: 45, paused: true, lap: 0 });
    await roomMusicAction('oda 1', { action: 'add', tracks: ['7', '9'] });
    assert.deepEqual(seen[2].body, { room: 'oda 1', action: 'add', tracks: ['7', '9'] });
    await roomMusicAction('oda 1', { action: 'repeat', mode: 'one' });
    assert.deepEqual(seen[3].body, { room: 'oda 1', action: 'repeat', mode: 'one' });
  });

  test('DJ sayısı seviyeyle sunucudakiyle aynı', () => {
    const server = fs.readFileSync(path.resolve(import.meta.dirname, '../../server/api/music.mjs'), 'utf8');
    const limits = /export const DJ_LIMITS = \[([^\]]+)\]/.exec(server)?.[1].split(',').map(Number);
    assert.deepEqual(limits, ROOM_LIMITS.map((r) => r.djs));
    assert.equal(djCapacity(1), 3);
    assert.equal(djCapacity(15), 18);
  });

  test('çalma listesinin boyu sunucudakiyle aynı', async () => {
    const { LIST_MAX } = await music();
    const server = fs.readFileSync(path.resolve(import.meta.dirname, '../../server/api/music.mjs'), 'utf8');
    assert.equal(Number(/export const LIST_MAX = (\d+)/.exec(server)?.[1]), LIST_MAX);
  });
});

describe('odanın müzik çaları', () => {
  test('saati parça bitince ya da en geç 10 saniyede bir okur; saniyede bir değil (her okuma bütün odayı çizer)', async () => {
    const { clockReadIn, nowPlaying } = await music();
    const m = M([T('1', 180), T('2', 60)], 1_000_000);
    assert.equal(clockReadIn(nowPlaying(m, 1_000_000 + 10_000)), 10_000);
    assert.equal(clockReadIn(nowPlaying(m, 1_000_000 + 178_000)), 2_060, 'parçanın bitişinden hemen sonra');
    assert.equal(clockReadIn(nowPlaying(m, 1_000_000 + 179_990)), 250, 'en az 250 ms arayla');
    assert.equal(clockReadIn(nowPlaying(M([T('1', 180)], 1_000_000, 1_050_000), 9_999_999)), 10_000, 'duraklatılmış');
    assert.equal(clockReadIn(null), 10_000);
    // The app away and the music silent here: nobody hears or sees it, only the next song is waited for.
    assert.equal(clockReadIn(nowPlaying(m, 1_000_000 + 10_000), true), 170_060);
    assert.equal(clockReadIn(nowPlaying(M([T('1', 180)], 1_000_000, 1_050_000), 9_999_999), true), null, 'duraklatılmış');
    assert.equal(clockReadIn(null, true), null);
  });
  test('müzik paneli açıkken oda her saniye çizilmez: panel ve müzik çubuğu saniyeyi kendisi sayar', () => {
    const src = (f: string) => fs.readFileSync(path.resolve(import.meta.dirname, '../src', f), 'utf8');
    const player = src('components/room/room-music.tsx');
    assert.match(player, /export function useRoomMusicPlayer\(music: RoomMusic \| null, enabled: boolean, volume: number, background = false\) \{/);
    assert.doesNotMatch(player, /watching/);
    assert.match(player, /const wait = clockReadIn\(playingNow\(music\), !front && !on\);/);
    // Music coming on here reads the clock at once: the player starts at that point, and the last read can be 10 s old.
    assert.match(player, /if \(on\) setTick\(\(n\) => n \+ 1\);/);
    const start = player.indexOf('type Props = {');
    assert.doesNotMatch(player.slice(start, player.indexOf('};', start)), /\bnp\?/, 'panel odanın okumasını almaz');
    const room = src('components/room/live-room.tsx');
    assert.match(room, /useRoomMusicPlayer\(liveMusic, real && musicEnabled && !callActive && !quiet, musicVolume, musicBar\.background\);/);
    assert.doesNotMatch(room, /np=\{nowMusic\}/);
  });
});
