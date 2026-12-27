/// <reference types="node" />
// My songs on this phone (lib/live/my-songs) and how they play in a room (lib/live/song-feeder), against a small copy of
// the server's list (server/api/music.mjs: play, ahead, skip, stop…) on a clock the test moves: 200 shortcuts that no
// song leaves by playing; the next two sent in time, nothing sent twice; what someone above me does ends it; a file that
// is gone doesn't stop the rest; the list of a room from before stays.
import { register } from 'node:module';
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type { LibraryTrack, MusicAction, QueueTrack, RoomMusic } from '@/lib/live/music';
import type { MySong } from '@/lib/live/my-songs';

register('./api-stub-hooks.mjs', import.meta.url);
const phone = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
const songs = () => import('@/lib/live/my-songs');
const feeder = () => import('@/lib/live/song-feeder');
const { ApiError } = await import('@/lib/api');

let clock = 1_000_000_000;
let uid = 0;
beforeEach(() => {
  phone.clear();
  clock += 1_000_000;
});
const S = (n: number | string, seconds = 100): MySong => ({ id: `m${n}`, title: `Şarkı ${n}`, artist: '', seconds, type: 'audio/mpeg', src: { kind: 'media', id: String(n), uri: `file:///${n}.mp3` } });
const settle = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r));
};

/** The server's side of one room: its list and clock. */
function server(me: string) {
  let seq = 0;
  type Track = { id: string; title: string; url: string; seconds: number; owner: string };
  const tracks = new Map<string, Track>();
  let list: (QueueTrack & { track: string })[] = [];
  let cur: string | null = null;
  let started = 0;
  let paused: number | null = null;
  let repeat: 'off' | 'one' | 'all' = 'off';
  const at = () => list.findIndex((t) => t.key === cur);
  const go = (i: number) => {
    cur = list[i]?.key ?? null;
    started = clock;
    paused = null;
  };
  const step = () => {
    while (cur && paused === null && clock - started >= list[at()].seconds * 1000) {
      const end = started + list[at()].seconds * 1000;
      if (repeat !== 'one') {
        const i = at() + 1;
        cur = (list[i] ?? (repeat === 'all' ? list[0] : undefined))?.key ?? null;
      }
      started = end;
    }
  };
  const rowOf = (id: string, by: string) => {
    const t = tracks.get(id);
    if (!t || t.owner !== by) throw new ApiError(404, 'Parça kütüphanende yok');
    return { key: String(++seq), title: t.title, artist: '', url: t.url, seconds: t.seconds, by, byName: by, track: id };
  };
  const srv = {
    calls: [] as string[],
    sent: [] as string[],
    /** The answers leave the rows out. */
    hide: false,
    tracks,
    get list() {
      return list.map((t) => t.title);
    },
    get plays() {
      step();
      return cur ? list[at()].title : null;
    },
    track(title: string, owner: string, seconds = 100): LibraryTrack {
      const id = String(++seq);
      const t = { id, title, url: `https://cdn.test/api/media/f/music/${owner}/${id}-x.mp3`, seconds, owner };
      tracks.set(id, t);
      return { id, title, url: t.url, seconds, createdAt: '' };
    },
    music(): RoomMusic {
      step();
      if (srv.hide) return { tracks: [], startedAt: null, pausedAt: null, repeat, list: [] };
      const i = at();
      const walk = i < 0 ? [] : repeat === 'one' ? [list[i]] : repeat === 'all' ? [...list.slice(i), ...list.slice(0, i)] : list.slice(i);
      return { tracks: walk, startedAt: i < 0 ? null : started, pausedAt: i < 0 ? null : paused, repeat, list: [...list] };
    },
    act(body: MusicAction, by = me): RoomMusic {
      step();
      srv.calls.push(body.action + ('tracks' in body ? `:${body.tracks.map((x) => tracks.get(x)?.title ?? '?').join(',')}` : ''));
      const i = at();
      if (body.action === 'add' && 'tracks' in body) {
        const was = list.length;
        list.push(...body.tracks.map((x) => rowOf(x, by)));
        if (i < 0) go(was);
      } else if (body.action === 'ahead') {
        const add = body.tracks.filter((x) => i < 0 || list[i].track !== x).map((x) => rowOf(x, by));
        list = [...list.filter((t) => t.key === cur || t.by !== by), ...add];
        if (i < 0 && body.start && add.length) go(list.length - add.length);
      } else if (body.action === 'play') {
        list.splice(i < 0 ? list.length : i + 1, 0, rowOf(body.track, by));
        go(i < 0 ? list.length - 1 : i + 1);
      } else if (body.action === 'jump') go(list.findIndex((t) => t.key === body.key));
      else if (body.action === 'skip') go(i + 1 < list.length ? i + 1 : repeat === 'off' ? -1 : 0);
      else if (body.action === 'prev') go(Math.max(0, i - 1));
      else if (body.action === 'stop') cur = null;
      else if (body.action === 'pause') paused = clock;
      else if (body.action === 'resume') {
        started += clock - (paused ?? clock);
        paused = null;
      } else if (body.action === 'repeat') repeat = body.mode;
      else if (body.action === 'remove') {
        const gone = list.findIndex((t) => t.key === body.key);
        list.splice(gone, 1);
        if (gone === i) go(i);
      } else if (body.action === 'clear') {
        list = list.filter((t) => t.by !== by);
        if (!list.some((t) => t.key === cur)) cur = null;
      }
      return srv.music();
    },
  };
  return srv;
}

async function setup(count: number, more: { old?: boolean; seconds?: number; library?: LibraryTrack[]; srv?: ReturnType<typeof server>; me?: string } = {}) {
  const me = more.me ?? `ben${++uid}`;
  const { songStore, withAdded, withListed } = await songs();
  const { SongFeeder, SongProblem } = await feeder();
  const store = songStore(me);
  const all = Array.from({ length: count }, (_, i) => S(i + 1, more.seconds));
  if (count) await store.change((s) => withListed(withAdded(s, all), all.map((x) => x.id)));
  const srv = more.srv ?? server(me);
  const gone = new Set<string>();
  let wait: Promise<void> | null = null;
  let offline = false;
  const make = () =>
    new SongFeeder({
      me,
      room: 'oda',
      store,
      now: () => clock,
      read: async () => srv.music(),
      act: async (b) => {
        if (offline) throw new Error('internet yok');
        return srv.act(b);
      },
      tracks: async () => more.library ?? [],
      send: async (song) => {
        if (wait) await wait;
        if (offline) throw new Error('internet yok');
        if (gone.has(song.id)) throw new SongProblem('Şarkı telefonunda bulunamadı');
        srv.sent.push(song.title);
        const t = srv.track(song.title, me, song.seconds);
        return { track: t.id, file: t.url.split('/').pop()! };
      },
      recall: async () => phone.get(`kopya:${me}`) ?? null,
      remember: (v) => void phone.set(`kopya:${me}`, v),
      after: () => () => {},
    });
  let f = make();
  f.open();
  await settle();
  const heard = async () => {
    f.hear(srv.music());
    await settle();
  };
  return {
    me,
    srv,
    store,
    gone,
    get f() {
      return f;
    },
    heard,
    /** The clock moves; the phone hears of the music at the end of each song, as the server's metadata tells it. */
    async pass(seconds: number) {
      for (let left = seconds * 1000; left > 0; left -= 5_000) {
        clock += Math.min(5_000, left);
        await heard();
      }
    },
    async back() {
      f.close();
      f = make();
      f.open();
      await settle();
      await heard();
    },
    slow(p: Promise<void> | null) {
      wait = p;
    },
    net(on: boolean) {
      offline = !on;
    },
  };
}
const titles = (r: ReturnType<typeof server>) => r.list;

describe('telefondaki şarkı listesi', () => {
  test('en çok 200 şarkı; telefonda saklanır, uygulama kapanınca kalır; aynı şarkı iki kez girmez', async () => {
    const { SONGS_MAX, SongStore, withAdded, withListed } = await songs();
    assert.equal(SONGS_MAX, 200);
    const a = new SongStore('u1');
    const all = Array.from({ length: 230 }, (_, i) => S(i + 1));
    await a.change((s) => withAdded(s, all));
    assert.equal(a.get().library.length, 200);
    await a.change((s) => withListed(s, all.map((x) => x.id)));
    await a.change((s) => withListed(withAdded(s, all.slice(0, 3)), ['m2', 'm2', 'yok']));
    assert.equal(a.get().list.length, 200);
    // The app starts again: another store reads what the phone holds. Another account has its own.
    const b = new SongStore('u1');
    await b.load();
    assert.deepEqual(b.get(), a.get());
    const c = new SongStore('u2');
    await c.load();
    assert.deepEqual(c.get().library, []);
  });

  test('bozuk kayıt gerisini götürmez; telefon okunamazsa üstüne yazılmaz', async () => {
    const { SongStore, withAdded, parseSongs } = await songs();
    assert.deepEqual(parseSongs({ library: [S(1), { id: 'x' }, null, S(1), S(2)], list: ['m2', 'yok', 'm1', 'm2'], rooms: 'x' }), { library: [S(1), S(2)], list: ['m2', 'm1'], rooms: [] });
    phone.set('similarclub:songs:v1:u1', JSON.stringify({ library: [S(1)], list: ['m1'] }));
    const g = globalThis as { __asyncDelay?: () => Promise<void> };
    g.__asyncDelay = async () => {
      throw new Error('disk');
    };
    const a = new SongStore('u1');
    await assert.rejects(a.change((s) => withAdded(s, [S(2)])));
    delete g.__asyncDelay;
    await a.change((s) => withAdded(s, [S(2)]));
    assert.deepEqual(a.get().library.map((x) => x.id), ['m2', 'm1']);
  });

  test('öne al, eski uygulamanın yükledikleri ve kütüphaneden çıkarma', async () => {
    const { NO_SONGS, withAdded, withListed, withNext, withTracks, withoutSongs } = await songs();
    const s = withListed(withAdded(NO_SONGS, [S(1), S(2), S(3)]), ['m1', 'm2', 'm3']);
    assert.deepEqual(withNext(s, 'm3', 'm1').list, ['m1', 'm3', 'm2']);
    assert.deepEqual(withNext(s, 'm3', null).list, ['m3', 'm1', 'm2']);
    assert.equal(withNext(s, 'yok', 'm1'), s);
    const old = { id: '7', title: 'Eski', url: 'https://cdn.test/a/7.mp3', seconds: 90, createdAt: '' };
    const t = withListed(withTracks(s, [old]), ['t7']);
    assert.deepEqual(t.library.map((x) => x.id), ['m1', 'm2', 'm3', 't7']);
    assert.equal(withTracks(t, [old]), t, 'aynı kütüphane ikinci kez yazılmaz');
    assert.deepEqual(withTracks(t, []).list, ['m1', 'm2', 'm3'], 'sunucudan silinen listeden de çıkar');
    assert.deepEqual(withoutSongs(t, ['m2', 't7']).list, ['m1', 'm3']);
  });
});

describe('şarkıları odada çalma', () => {
  test('seçilen şarkı çalar, sıradaki ikisi hazır durur; çalınan listeden silinmez', async () => {
    const x = await setup(5);
    await x.f.play('m1');
    await x.pass(5);
    assert.equal(x.srv.plays, 'Şarkı 1');
    assert.deepEqual(titles(x.srv), ['Şarkı 1', 'Şarkı 2', 'Şarkı 3']);
    assert.deepEqual(x.srv.sent, ['Şarkı 1', 'Şarkı 2', 'Şarkı 3'], 'yalnız sıradakiler gönderilir');
    const heard: string[] = [];
    for (let i = 0; i < 110; i++) {
      await x.pass(5);
      if (x.srv.plays && heard.at(-1) !== x.srv.plays) heard.push(x.srv.plays);
    }
    assert.deepEqual(heard, ['Şarkı 1', 'Şarkı 2', 'Şarkı 3', 'Şarkı 4', 'Şarkı 5']);
    assert.equal(x.srv.plays, null, 'liste bitince durur');
    assert.equal(x.srv.sent.length, 5, 'hiçbiri iki kez gönderilmez');
    assert.equal(x.store.get().list.length, 5, 'liste yerinde');
    // Moving songs on a finished list starts nothing by itself.
    await x.f.top('m1');
    await x.pass(10);
    assert.equal(x.srv.plays, null);
  });

  test('boşluk olmaz: şarkı değişirken odada hep sıradaki satır vardır', async () => {
    const x = await setup(6, { seconds: 30 });
    await x.f.play('m1');
    await x.pass(5);
    for (let i = 0; i < 20; i++) {
      const before = x.srv.list.indexOf(x.srv.plays!);
      assert.ok(x.srv.plays === 'Şarkı 6' || x.srv.list.length > before + 1, `${x.srv.plays} çalarken sıra boş`);
      await x.pass(5);
    }
  });

  test('sıradaki geç giderse müzik susar, gelince kendiliğinden sürer', async () => {
    const x = await setup(3, { seconds: 20 });
    await x.f.play('m1');
    let go = () => {};
    x.slow(new Promise<void>((r) => (go = r)));
    await x.pass(30);
    assert.equal(x.srv.plays, null);
    go();
    x.slow(null);
    await settle();
    await x.heard();
    assert.equal(x.srv.plays, 'Şarkı 2');
  });

  test('tekrar: liste başa döner; kısa listede dosya yeniden gönderilmez', async () => {
    const x = await setup(3, { seconds: 60 });
    await x.f.act({ action: 'repeat', mode: 'all' });
    await x.f.play('m1');
    const heard: string[] = [];
    for (let i = 0; i < 90; i++) {
      await x.pass(5);
      if (x.srv.plays && heard.at(-1) !== x.srv.plays) heard.push(x.srv.plays);
    }
    assert.deepEqual(heard.slice(0, 7), ['Şarkı 1', 'Şarkı 2', 'Şarkı 3', 'Şarkı 1', 'Şarkı 2', 'Şarkı 3', 'Şarkı 1']);
    assert.equal(x.srv.sent.length, 3);
  });

  test('üst yetki durdurursa ya da kendi şarkısını başlatırsa karışmaz; ▶ ile yeniden başlar', async () => {
    const x = await setup(5);
    await x.f.play('m1');
    await x.pass(10);
    x.srv.act({ action: 'stop' }, 'sahip');
    await x.pass(30);
    assert.equal(x.srv.plays, null, 'durdurulan müzik kendiliğinden başlamaz');
    await x.f.start('first');
    await x.pass(10);
    assert.equal(x.srv.plays, 'Şarkı 1');
    const t = x.srv.track('Sahibin şarkısı', 'sahip', 300);
    x.srv.act({ action: 'clear' } as MusicAction, x.me);
    x.srv.act({ action: 'play', track: t.id }, 'sahip');
    const calls = x.srv.calls.length;
    await x.pass(60);
    assert.equal(x.srv.plays, 'Sahibin şarkısı');
    assert.equal(x.srv.calls.length, calls, 'sıraya kendini sokmaz');
  });

  test('kendi durdurmam, art arda geçmem ve önceki', async () => {
    const x = await setup(8);
    await x.f.play('m1');
    await x.pass(5);
    await x.f.skip();
    assert.equal(x.srv.plays, 'Şarkı 2');
    await x.f.skip();
    await x.f.skip();
    await x.pass(1);
    assert.equal(x.srv.plays, 'Şarkı 4', 'hazır olmayan da gönderilip çalar');
    await x.pass(2);
    await x.f.prev();
    assert.equal(x.srv.plays, 'Şarkı 3');
    await x.pass(5);
    assert.deepEqual(titles(x.srv).slice(-2), ['Şarkı 4', 'Şarkı 5']);
    await x.f.stop();
    await x.pass(60);
    assert.equal(x.srv.plays, null, 'kapatınca kapalı kalır');
    assert.equal(x.store.get().list.length, 8);
  });

  test('öne alınan sıradaki olur; listeden çıkarılan çalmaz; çalan çıkarılınca sıradaki başlar', async () => {
    const x = await setup(6);
    await x.f.play('m1');
    await x.pass(5);
    await x.f.top('m5');
    await x.pass(5);
    assert.deepEqual(titles(x.srv), ['Şarkı 1', 'Şarkı 5', 'Şarkı 2']);
    await x.f.remove('m5');
    await x.pass(5);
    assert.deepEqual(titles(x.srv), ['Şarkı 1', 'Şarkı 2', 'Şarkı 3']);
    await x.f.remove('m1');
    assert.equal(x.srv.plays, 'Şarkı 2');
    await x.pass(5);
    assert.deepEqual(titles(x.srv), ['Şarkı 2', 'Şarkı 3', 'Şarkı 4']);
    await x.f.clear();
    await x.pass(5);
    assert.deepEqual([x.srv.plays, titles(x.srv), x.store.get().list], [null, [], []]);
    assert.equal(x.store.get().library.length, 6, 'kütüphane yerinde');
  });

  test('çalan listeden çıkarılınca sıra başa dönmez: ondan sonraki çalar', async () => {
    const x = await setup(5);
    await x.f.play('m3');
    await x.pass(5);
    await x.f.remove('m3');
    await x.pass(5);
    assert.deepEqual([x.srv.plays, titles(x.srv)], ['Şarkı 4', ['Şarkı 4', 'Şarkı 5']]);
    // The one after it hadn't arrived yet (slow internet): it plays when it does.
    const y = await setup(5);
    let go = () => {};
    await y.f.play('m3');
    y.slow(new Promise((r) => (go = r)));
    await y.f.remove('m4');
    await y.f.remove('m5');
    await y.f.add(['m5', 'm4']);
    await y.pass(5);
    await y.f.remove('m3');
    y.slow(null);
    go();
    await y.pass(5);
    assert.equal(y.srv.plays, 'Şarkı 5');
    // Taken out of the list from Kütüphanem while it plays, too.
    await x.f.forget(['m4']);
    await x.pass(5);
    assert.deepEqual([x.srv.plays, x.store.get().list], ['Şarkı 5', ['m1', 'm2', 'm5']]);
  });

  test('listenin sonundaki şarkıya dokununca, önceden gönderilmişler onun ardından yeniden çalmaz', async () => {
    const x = await setup(5);
    await x.f.play('m2');
    await x.pass(5);
    assert.deepEqual(titles(x.srv), ['Şarkı 2', 'Şarkı 3', 'Şarkı 4']);
    await x.f.play('m5');
    await x.pass(5);
    assert.equal(x.srv.plays, 'Şarkı 5');
    await x.pass(100);
    assert.equal(x.srv.plays, null, 'liste bitti');
    // The last but one: only the last follows it.
    await x.f.play('m1');
    await x.pass(5);
    await x.f.play('m4');
    const heard: (string | null)[] = [];
    for (let i = 0; i < 45; i++) {
      await x.pass(5);
      if (heard.at(-1) !== x.srv.plays) heard.push(x.srv.plays);
    }
    assert.deepEqual(heard, ['Şarkı 4', 'Şarkı 5', null]);
  });

  test('telefondan silinmiş şarkı atlanır ve satırında yazar; sıradaki çalar', async () => {
    const x = await setup(4);
    x.gone.add('m2');
    await x.f.play('m1');
    await x.pass(5);
    assert.deepEqual(titles(x.srv), ['Şarkı 1', 'Şarkı 3', 'Şarkı 4']);
    assert.match(x.f.get().bad.m2, /bulunamadı/);
    await assert.rejects(x.f.play('m2'), /bulunamadı/);
    await x.pass(5);
    assert.equal(x.srv.plays, 'Şarkı 1', 'çalan sürer');
  });

  test('odanın sırası istediğini göstermezse aynı istek durmadan tekrarlanmaz', async () => {
    const x = await setup(4);
    x.srv.hide = true;
    await x.f.play('m1');
    await x.pass(5);
    const asked = () => x.srv.calls.filter((c) => c.startsWith('ahead')).length;
    assert.ok(asked() <= 2, `${asked()} istek`);
    await x.pass(30);
    assert.ok(asked() <= 6, `${asked()} istek`);
    // Shown again: the list goes on by itself.
    x.srv.hide = false;
    await x.pass(15);
    assert.deepEqual(titles(x.srv), ['Şarkı 1', 'Şarkı 2', 'Şarkı 3']);
  });

  test('sunucunun adını kabul etmediği şarkı bir daha gönderilmez', async () => {
    const x = await setup(2);
    await x.store.change((s) => ({ ...s, library: s.library.map((y) => (y.id === 'm2' ? { ...y, refused: 'İletişim bilgisi' } : y)) }));
    await x.f.play('m1');
    await x.pass(20);
    await assert.rejects(x.f.play('m2'), /İletişim bilgisi/);
    assert.deepEqual(x.srv.sent, ['Şarkı 1']);
  });

  test('sunucu kopyayı silmişse şarkı yeniden gönderilir', async () => {
    const x = await setup(3);
    await x.f.play('m1');
    await x.pass(5);
    await x.f.stop();
    x.srv.tracks.clear();
    await x.f.play('m1');
    assert.equal(x.srv.plays, 'Şarkı 1');
    await x.pass(40);
    assert.deepEqual(titles(x.srv).slice(-3), ['Şarkı 1', 'Şarkı 2', 'Şarkı 3']);
  });

  test('başkasının müziği çalarken eklenen arkasına girer; onunki sürer', async () => {
    const x = await setup(3);
    const t = x.srv.track('Dj şarkısı', 'dj', 60);
    x.srv.act({ action: 'add', tracks: [t.id] }, 'dj');
    await x.heard();
    assert.deepEqual(x.srv.calls, ['add:Dj şarkısı'], 'kendiliğinden bir şey eklenmez');
    await x.f.add(['m2']);
    await x.pass(5);
    assert.deepEqual(titles(x.srv), ['Dj şarkısı', 'Şarkı 2', 'Şarkı 3']);
    assert.equal(x.srv.plays, 'Dj şarkısı');
    await x.pass(60);
    assert.equal(x.srv.plays, 'Şarkı 2');
  });

  test('odadan çıkınca gönderilmişler çalar; geri dönünce liste kaldığı yerden sürer', async () => {
    const x = await setup(6);
    await x.f.play('m1');
    await x.pass(5);
    const sent = x.srv.sent.length;
    x.f.close();
    clock += 120_000;
    assert.equal(x.srv.plays, 'Şarkı 2', 'odadakiler için müzik sürer');
    assert.equal(x.srv.sent.length, sent);
    await x.back();
    await x.pass(5);
    assert.deepEqual(titles(x.srv).slice(-3), ['Şarkı 2', 'Şarkı 3', 'Şarkı 4']);
  });

  test('internet gidince yeniden dener', async () => {
    const x = await setup(3, { seconds: 60 });
    await x.f.play('m1');
    x.net(false);
    await x.pass(20);
    x.net(true);
    await x.pass(60);
    assert.equal(x.srv.plays, 'Şarkı 2');
  });

  test('eski uygulamanın odadaki listesi kişinin listesine geçer, satırları silinmez', async () => {
    const me = `eski${++uid}`;
    const srv = server(me);
    const old = [1, 2, 3, 4, 5].map((n) => srv.track(`Eski ${n}`, me));
    srv.act({ action: 'add', tracks: old.map((t) => t.id) });
    const calls = srv.calls.length;
    const x = await setup(0, { me, srv, library: old });
    await x.heard();
    assert.deepEqual(x.store.get().list, old.map((t) => `t${t.id}`));
    await x.pass(150);
    assert.equal(srv.plays, 'Eski 2');
    assert.equal(srv.calls.length, calls, 'sunucudaki liste olduğu gibi sürer');
    // Once: a song taken off doesn't come back when the room is opened again.
    await x.f.remove(`t${old[4].id}`);
    await settle();
    await x.back();
    assert.equal(x.store.get().list.length, 4);
    assert.ok(!srv.list.includes('Eski 5'));
    assert.deepEqual(srv.sent, [], 'yüklü şarkı yeniden gönderilmez');
  });
});

test('sınırlar sunucudakiyle uyumlu: sunucu kopyayı telefonun sandığından uzun tutar', () => {
  const read = (f: string) => fs.readFileSync(path.resolve(import.meta.dirname, f), 'utf8');
  const keep = Number(/MUSIC_KEEP_MS \?\? (\d+) \* 60_000/.exec(read('../../server/api/music.mjs'))?.[1]);
  const mine = Number(/COPY_KEEP_MS = (\d+) \* 60_000/.exec(read('../src/lib/live/song-feeder.ts'))?.[1]);
  assert.ok(mine > 0 && mine < keep);
});
