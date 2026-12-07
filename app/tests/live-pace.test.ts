/// <reference types="node" />
// How often the live parts read the server (lib/live/pace): a phone in the background, a dropped live line, a busy
// room's gifts and a host's incoming gifts must not turn into a read storm on the one shared server.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CALL_DOWN_MS,
  FOLLOW_READ_GAP_MS,
  MESSAGE_RUN_GAP_MS,
  PROFILE_GIFT_GAP_MS,
  SYNC_CHECK_MS,
  SYNC_DROPS_MS,
  SYNC_SLOW_MS,
  callCheckMs,
  callReadDue,
  coalesce,
  jitter,
  levelChanges,
  oneSoon,
  pkGiftDelay,
  pkMomentDelay,
  roomGiftDelay,
  soonByKey,
  syncLineRuns,
  syncPacer,
  type Clock,
  type SyncState,
} from '@/lib/live/pace';

const MIN = 60_000;

/** A fake clock: timers run in order as time is moved forward. */
function fakeClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: Clock = {
    now: () => now,
    set: (fn, ms) => {
      timers.set(++seq, { at: now + ms, fn });
      return seq;
    },
    clear: (t) => void timers.delete(t as number),
  };
  const advance = (to: number) => {
    for (;;) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next || next[1].at > to) break;
      timers.delete(next[0]);
      now = next[1].at;
      next[1].fn();
    }
    now = to;
  };
  return { clock, advance, at: () => now };
}

/** LiveSync's timer over `ms` of fake time: a look every SYNC_CHECK_MS, a run when due. */
function syncRuns(state: (t: number) => SyncState, ms: number, rand = Math.random) {
  const pace = syncPacer(rand);
  const runs: number[] = [0];
  pace.ran(0, state(0));
  for (let t = SYNC_CHECK_MS; t <= ms; t += SYNC_CHECK_MS) {
    if (pace.due(t, state(t))) {
      pace.ran(t, state(t));
      runs.push(t);
    }
  }
  return runs;
}

/** Before: every 15 s with the line open, every 3 s without it, the app in the background or not. */
function oldSyncRuns(state: (t: number) => SyncState, ms: number) {
  let last = 0;
  let n = 1;
  for (let t = 3_000; t <= ms; t += 3_000) {
    if (t - last < (state(t).lineOpen ? 15_000 : 3_000) - 500) continue;
    last = t;
    n++;
  }
  return n;
}

describe('LiveSync okuma sıklığı', () => {
  test('arka planda (oda açık, hat kapalı) 10 dakikada en fazla ~15 okuma; önce 200', () => {
    const bg = () => ({ active: false, lineOpen: false });
    assert.equal(oldSyncRuns(bg, 10 * MIN), 201);
    assert.ok(syncRuns(bg, 10 * MIN).length <= 15, `${syncRuns(bg, 10 * MIN).length}`);
    assert.equal(syncRuns(bg, 10 * MIN, () => 0.5).length, 11);
  });

  test('hat açıkken dakikada bir civarı (önce 15 sn)', () => {
    const open = () => ({ active: true, lineOpen: true });
    assert.equal(oldSyncRuns(open, 10 * MIN), 41);
    const n = syncRuns(open, 10 * MIN).length;
    assert.ok(n >= 8 && n <= 15, `${n}`);
  });

  test('hat düşünce hemen okur, sonra 3→6→12→30 sn aralıkla yavaşlar; hat gelince sıfırlanır', () => {
    // Open for a minute, down for 5 minutes, open again.
    const s = (t: number) => ({ active: true, lineOpen: t < MIN || t >= 6 * MIN });
    const runs = syncRuns(s, 7 * MIN, () => 0.5);
    const down = runs.filter((t) => t >= MIN && t < 6 * MIN);
    assert.equal(down[0], MIN, 'the first look after the drop reads');
    const gaps = down.slice(1).map((t, i) => t - down[i]);
    assert.deepEqual(gaps.slice(0, 4), [3_000, 6_000, 12_000, 30_000]);
    assert.ok(gaps.every((g) => g <= 30_000));
    // The line back: a minute apart again.
    const after = runs.filter((t) => t >= down[down.length - 1]);
    assert.ok(after.slice(1).every((t, i) => t - after[i] >= 42_000), `${after}`);
    // Down in the app for 5 minutes: about 13 reads instead of 100.
    assert.ok(down.length <= 16, `${down.length}`);
    assert.equal(oldSyncRuns(() => ({ active: true, lineOpen: false }), 5 * MIN - 3_000), 100);
  });

  test('rastgele pay ±%30: hat düşen telefonlar aynı anda dönmez', () => {
    assert.equal(jitter(10_000, 0), 7_000);
    assert.equal(jitter(10_000, 0.5), 10_000);
    assert.equal(jitter(10_000, 0.999999), 13_000);
    assert.equal(jitter(10_000, 5), 13_000);
  });
});

/**
 * LiveSync over `ms` of fake time with a live-line event every `eventMs` (0: none): each event starts a run, as the
 * timer does when due. Returns the runs and when the slower read `ms` (SYNC_SLOW_MS or SYNC_DROPS_MS) ran.
 */
function slowReads(state: (t: number) => SyncState, ms: number, eventMs: number, gap = SYNC_SLOW_MS) {
  const pace = syncPacer(() => 0.5);
  let runs = 0;
  const reads: number[] = [];
  const run = (t: number) => {
    pace.ran(t, state(t));
    runs++;
    if (pace.slow(t, state(t), 'followers', gap)) reads.push(t);
  };
  run(0);
  for (let t = 1_000; t <= ms; t += 1_000) {
    if (eventMs && t % eventMs === 0) run(t);
    else if (t % SYNC_CHECK_MS === 0 && pace.due(t, state(t))) run(t);
  }
  return { runs, reads };
}

describe('LiveSync yavaş okumaları (kazanç, rütbe, takipçiler, davetler)', () => {
  const open = () => ({ active: true, lineOpen: true });
  test('sohbet eden telefon (3 sn de bir olay) 10 dakikada 3 kez okur; önce her 4 olayda bir (51)', () => {
    const { runs, reads } = slowReads(open, 10 * MIN, 3_000);
    // Before: every fourth run, whatever started it.
    assert.equal(Math.ceil(runs / 4), 51);
    assert.deepEqual(reads, [0, 4 * MIN, 8 * MIN]);
  });

  test('boştaki telefon eskisi gibi: hat açıkken ve arka planda ~4 dakikada bir', () => {
    for (const s of [open, () => ({ active: false, lineOpen: false })]) {
      const { runs, reads } = slowReads(s, 20 * MIN, 0);
      const before = Math.ceil(runs / 4);
      assert.ok(reads.length <= before, `${reads.length} > ${before}`);
      assert.ok(reads.length >= 4, `${reads}`);
      assert.ok(reads.slice(1).every((t, i) => t - reads[i] >= SYNC_SLOW_MS - 500), `${reads}`);
    }
  });

  test('hat uygulamada düşükken (olay gelmez) daha sık: ~2 dakikada bir', () => {
    const { reads } = slowReads(() => ({ active: true, lineOpen: false }), 20 * MIN, 0);
    assert.ok(reads.length >= 8 && reads.length <= 11, `${reads.length}`);
    assert.ok(reads.slice(1).every((t, i) => t - reads[i] >= SYNC_SLOW_MS / 2 - 500), `${reads}`);
  });

  test('olay ya da uygulamaya dönüş hemen okutur; sayaç oradan başlar', () => {
    const pace = syncPacer(() => 0.5);
    const s = open();
    assert.equal(pace.slow(0, s, 'invites', SYNC_SLOW_MS), true);
    assert.equal(pace.slow(MIN, s, 'invites', SYNC_SLOW_MS), false);
    assert.equal(pace.slow(MIN, s, 'invites', SYNC_SLOW_MS, true), true, 'davet olayı');
    assert.equal(pace.slow(4 * MIN, s, 'invites', SYNC_SLOW_MS), false, 'sayaç olaydan başladı');
    assert.equal(pace.slow(5 * MIN, s, 'invites', SYNC_SLOW_MS), true);
    assert.equal(pace.slow(5 * MIN, s, 'rank', SYNC_SLOW_MS), true, 'her okuma kendi sayacında');
  });

  test('seviye düşüşleri 16 dakikada bir (önce 16 çalışmada bir)', () => {
    const { reads } = slowReads(open, 40 * MIN, 3_000, SYNC_DROPS_MS);
    assert.deepEqual(reads, [0, 16 * MIN, 32 * MIN]);
  });

  test('her saniye takip gelse de takipçi listesi 10 saniyede en fazla bir kez okunur; sonuncusu kaçmaz', () => {
    const { clock, advance } = fakeClock();
    const reads: number[] = [];
    const ask = coalesce(() => reads.push(clock.now()), FOLLOW_READ_GAP_MS, clock);
    for (let t = 0; t <= 60_000; t += 1_000) {
      advance(t);
      ask();
    }
    advance(80_000);
    // 61 follows, 8 reads; the one at 60 s (just as a read went) is read once more when the gap ends.
    assert.deepEqual(reads, [0, 10_000, 20_000, 30_000, 40_000, 50_000, 60_000, 70_000]);
  });

  test('mesaj yağsa da (yabancılarınki de hatta gelir) liste 5 saniyede en fazla bir kez okunur; ilki hemen, sonuncusu kaçmaz', () => {
    const { clock, advance } = fakeClock();
    const runs: number[] = [];
    const nudge = syncLineRuns(() => runs.push(clock.now()), clock);
    // 60 messages in a minute: before, a run (GET /api/me and /api/conversations) for each one, 60.
    for (let t = 0; t < 60_000; t += 1_000) {
      advance(t);
      nudge('message');
    }
    advance(70_000);
    assert.equal(MESSAGE_RUN_GAP_MS, 5_000);
    assert.equal(runs.length, 13, `${runs}`);
    assert.equal(runs[0], 0, 'ilk mesaj hemen');
    assert.equal(runs.at(-1), 60_000, 'son mesaj (59. sn) kaçmaz');
    assert.ok(runs.slice(1).every((t, i) => t - runs[i] >= MESSAGE_RUN_GAP_MS), `${runs}`);
    // A quiet spell: the next message is read at once.
    advance(100_000);
    nudge('message');
    assert.equal(runs.at(-1), 100_000);
  });

  test('mesaj dışındaki olaylar (takip, davet, hediye, hat dönüşü) beklemeden okutur', () => {
    const { clock, advance } = fakeClock();
    const runs: number[] = [];
    const nudge = syncLineRuns(() => runs.push(clock.now()), clock);
    nudge('message');
    advance(1_000);
    nudge('message');
    for (const type of ['follow', 'room_invite', 'gift', 'reconnected']) nudge(type);
    assert.deepEqual(runs, [0, 1_000, 1_000, 1_000, 1_000]);
    // The message that waited is still read when its gap ends.
    advance(10_000);
    assert.deepEqual(runs, [0, 1_000, 1_000, 1_000, 1_000, 5_000]);
  });

  test('LiveSync hattın olaylarını bu kuraldan geçirir', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/lib/live/sync.tsx', import.meta.url), 'utf8');
    assert.match(src, /const nudge = syncLineRuns\(\(\) => \{\n\s+if \(alive\) void run\(\);\n\s+\}\);/);
    const line = src.slice(src.indexOf('onLine((e) => {'), src.indexOf('AppState.addEventListener'));
    assert.match(line, /nudge\(e\.type\);\n\s+\}\);/);
    assert.doesNotMatch(line, /void run\(\)/, 'olay run() ı doğrudan çağırmaz');
  });
});

describe('Arama okuması (calls/current)', () => {
  const reads = (s: { open: boolean; active: boolean; lineOpen: boolean }, ms: number, r = 0.5) => {
    let last = -Infinity;
    let n = 0;
    for (let t = 0; t <= ms; t += callCheckMs(s.open)) {
      if (callReadDue(s, t - last, r)) {
        last = t;
        n++;
      }
    }
    return n;
  };
  test('hat açık, arama yok: dakikada bir (önce 6 sn: 10 dakikada 100)', () => {
    assert.ok(reads({ open: false, active: true, lineOpen: true }, 10 * MIN) <= 11);
    assert.ok(reads({ open: false, active: true, lineOpen: true }, 10 * MIN, 0) <= 15);
  });
  test('hat yokken 6 sn, arka planda hiç, açık aramada her 3 sn', () => {
    assert.equal(reads({ open: false, active: true, lineOpen: false }, MIN), MIN / CALL_DOWN_MS + 1);
    assert.equal(reads({ open: false, active: false, lineOpen: false }, 10 * MIN), 0);
    assert.equal(reads({ open: true, active: false, lineOpen: false }, MIN), 21);
  });
});

describe('Hediye sonrası okumalar', () => {
  test('PK: saniyede 2,5 hediyede telefon başına en fazla ~4 sn de bir okuma (önce 400 ms)', () => {
    const { clock, advance } = fakeClock();
    let last = -Infinity;
    let r = Math.random();
    let n = 0;
    const soon = soonByKey(() => {
      last = clock.now();
      r = Math.random();
      n++;
    }, clock);
    for (let t = 0; t < MIN; t += 400) {
      advance(t);
      soon('r1', pkGiftDelay(clock.now(), last, r));
    }
    advance(MIN + 10_000);
    assert.ok(n >= 10 && n <= 16, `${n}`);
    // The first gift after a quiet spell is read within 1.4 s.
    assert.ok(pkGiftDelay(100_000, 0, 1) <= 1_400);
    assert.equal(pkGiftDelay(1_000, 0, 0), 3_000);
  });

  test('PK başlarken ve biterken: odanın telefonları aynı anda değil, anın 0,7–1,7 sn sonrasına yayılarak okur', () => {
    assert.equal(pkMomentDelay(0), 700, 'sunucunun saati de geçmiş olsun');
    assert.equal(pkMomentDelay(1), 1_700);
    assert.equal(pkMomentDelay(2), 1_700);
    const at = Array.from({ length: 200 }, () => pkMomentDelay(Math.random()));
    assert.ok(new Set(at.map((ms) => Math.floor(ms / 100))).size >= 8, '200 telefon tek ana yığılmaz');
    const src = readFileSync(new URL('../src/lib/live/pk.ts', import.meta.url), 'utf8');
    assert.match(src, /setTimeout\(\(\) => refreshRoomPkSoon\(roomId, 0\), ms \+ pkMomentDelay\(Math\.random\(\)\)\)/);
  });

  test('PK: sonraya kurulmuş okuma, sunucunun PK paketiyle öne alınır; tek okuma olur', () => {
    const { clock, advance } = fakeClock();
    const at: number[] = [];
    const soon = soonByKey(() => at.push(clock.now()), clock);
    soon('r1', 4_000);
    advance(1_000);
    soon('r1', 0);
    soon('r1', 3_000);
    advance(10_000);
    assert.deepEqual(at, [1_000]);
  });

  test('cüzdan: 1 saniyede bana gelen 20 hediye 2 okuma yapar', () => {
    const { clock, advance } = fakeClock();
    const at: number[] = [];
    const read = coalesce(() => at.push(clock.now()), 2_500, clock);
    for (let i = 0; i < 20; i++) {
      advance(i * 50);
      read();
    }
    advance(10_000);
    assert.deepEqual(at, [0, 2_500]);
    // A gift long after: read at once again.
    advance(20_000);
    read();
    assert.deepEqual(at, [0, 2_500, 20_000]);
  });

  test('profil: 10 saniyede gönderilen 20 hediye 3 kez okunur (önce 20); sonuncusu kaçmaz', () => {
    const { clock, advance } = fakeClock();
    const at: number[] = [];
    const read = coalesce(() => at.push(clock.now()), PROFILE_GIFT_GAP_MS, clock);
    for (let i = 0; i < 20; i++) {
      advance(i * 500);
      read();
    }
    advance(60_000);
    assert.equal(PROFILE_GIFT_GAP_MS, 5_000);
    assert.deepEqual(at, [0, 5_000, 10_000], 'ilk hediye hemen, sonra 5 saniyede bir; son hediye (9,5 sn) 10. saniyede okunur');
  });
});

// Oda roketi's pill (lib/live/room-rocket: 1,2 s after a gift, gap 10 s) and the room's top three (lib/live/room-contrib
// useRoomTop: 0,9 s, gap 10 s). The room was read as it opened (t = 0); the minute's poll is left out.
const ROCKET = { minMs: 1_200, gapMs: 10_000 };
const TOP = { minMs: 900, gapMs: 10_000 };

/** The reads gifts at `gifts` (ms) make now: one waiting read that later gifts join. */
function giftReads(gifts: number[], o: { minMs: number; gapMs: number }, until: number, r = 0.5) {
  const { clock, advance } = fakeClock();
  let last = 0;
  const at: number[] = [];
  const soon = oneSoon(() => {
    last = clock.now();
    at.push(last);
  }, clock);
  for (const g of gifts) {
    advance(g);
    soon.ask(roomGiftDelay(clock.now(), last, o.minMs, o.gapMs, r));
  }
  advance(until);
  return at;
}

/**
 * Before (Dec 2026): each gift's effect cleared the waiting read and set it again, `minMs` later or at the gap's end
 * (`dropInGap`: the rocket's dropped a gift inside the gap instead).
 */
function oldGiftReads(gifts: number[], o: { minMs: number; gapMs: number }, until: number, dropInGap: boolean) {
  const { clock, advance } = fakeClock();
  let last = 0;
  let t: unknown = null;
  const at: number[] = [];
  for (const g of gifts) {
    advance(g);
    if (t !== null) clock.clear(t);
    t = null;
    if (dropInGap && clock.now() - last < o.gapMs) continue;
    t = clock.set(() => {
      last = clock.now();
      at.push(last);
    }, dropInGap ? o.minMs : Math.max(o.minMs, last + o.gapMs - clock.now()));
  }
  advance(until);
  return at;
}

const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

describe('Oda roketi ve odanın ilk üçü: hediye sonrası okuma', () => {
  test('okumadan 3–9 sn sonra gelen hediyeler düşmez: aralık bitince bir kez okunur (önce dakikalık okumaya kalıyordu)', () => {
    const gifts = range(3_000, 9_000, 1_000);
    assert.deepEqual(giftReads(gifts, ROCKET, 50_000), [10_500]);
    assert.deepEqual(oldGiftReads(gifts, ROCKET, 50_000, true), [], 'önce: hepsi düşerdi');
  });

  test('yarım saniyede bir gelen hediyeler okumayı itemez: akış sürerken ~10 sn de bir okunur (önce akış bitene kadar hiç)', () => {
    const gifts = range(20_000, 60_000, 500);
    for (const [o, dropInGap] of [[ROCKET, true], [TOP, false]] as const) {
      const at = giftReads(gifts, o, 120_000);
      const during = at.filter((t) => t <= 60_000);
      assert.ok(during.length >= 4, `${at}`);
      assert.ok(at[0] <= 20_000 + o.minMs + 1_000, 'ilk hediyeden hemen sonra');
      for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= o.gapMs, `en çok 10 sn de bir: ${at}`);
      assert.ok(!oldGiftReads(gifts, o, 120_000, dropInGap).some((t) => t <= 60_000), 'önce: akış sürerken hiç okunmazdı');
    }
  });

  test('sessizlikten sonraki ilk hediye 1,2–2,2 sn içinde okunur; telefonlar aynı anda okumaz', () => {
    assert.equal(roomGiftDelay(100_000, 0, ROCKET.minMs, ROCKET.gapMs, 0), 1_200);
    assert.equal(roomGiftDelay(100_000, 0, ROCKET.minMs, ROCKET.gapMs, 1), 2_200);
    assert.equal(roomGiftDelay(4_000, 0, ROCKET.minMs, ROCKET.gapMs, 0), 6_000, 'aralık içindeyse sonuna');
    assert.equal(roomGiftDelay(4_000, 0, TOP.minMs, TOP.gapMs, 2), 7_000, 'rastgele pay en çok 1 sn');
  });

  test('bekleyen okuma oda değişince ya da roket sayfası açılınca düşer', () => {
    const { clock, advance } = fakeClock();
    let n = 0;
    const soon = oneSoon(() => n++, clock);
    soon.ask(1_000);
    soon.stop();
    advance(5_000);
    assert.equal(n, 0);
    soon.ask(1_000);
    advance(10_000);
    assert.equal(n, 1, 'durduktan sonra yeniden kurulabilir');
  });

  // The hooks don't load under Node: their wiring is read from the source.
  test('kancalar bekleyen okumayı her hediyede silip yeniden kurmaz', () => {
    for (const [file, hook, gap] of [
      ['room-rocket.ts', 'useRoomRocket', 'GIFT_GAP_MS'],
      ['room-contrib.ts', 'useRoomTop', 'TOP_GAP_MS'],
    ]) {
      const src = readFileSync(resolve(import.meta.dirname, '../src/lib/live', file), 'utf8');
      const fn = src.slice(src.indexOf(`export function ${hook}(`));
      // Each gift (the room's gifts cell, which draws nothing) asks the one pending read; nothing is torn down per gift.
      const effect = fn.split('useEffect(').find((c) => c.includes('gifts.sub('));
      assert.ok(effect, file);
      const body = effect.slice(0, effect.indexOf('\n  }, ['));
      assert.match(body, /const soon = oneSoon\(/, file);
      assert.match(body, new RegExp(`gifts\\.sub\\(\\(\\) => soon\\.ask\\(roomGiftDelay\\(Date\\.now\\(\\), lastRead\\.current, AFTER_GIFT_MS, ${gap}, Math\\.random\\(\\)\\)\\)\\);`), file);
      assert.ok(!/setTimeout|clearTimeout/.test(body), `${file}: hediye başına zamanlayıcı yok`);
      assert.match(effect, /^[\s\S]*?\n {2}\}, \[roomId, (open, gifts|gifts, enabled)\]\);/, `${file}: oda ve hediye hücresiyle kurulur`);
    }
  });
});

describe('Konuşma halkası seviyeleri', () => {
  test('200 kişilik odada 3 kişi konuşurken sadece 3 kişinin halkası oynar', () => {
    const loud = new Map([
      ['me', 0.4],
      ['u7', 0.2],
      ['u9', 0.6],
    ]);
    const last = new Map<string, number>();
    const first = levelChanges(last, loud, true);
    assert.equal(first.length, 3);
    for (const [uid, l] of first) if (l > 0) last.set(uid, l);
    // u7 went quiet: it goes back to 0 once, the others keep moving.
    const next = levelChanges(last, new Map([['me', 0.3], ['u9', 0.5]]), true);
    assert.deepEqual(next.sort(), [['me', 0.3], ['u7', 0], ['u9', 0.5]]);
    // A listener in the speakers list at 0 who was never lit: nothing to move.
    assert.deepEqual(levelChanges(new Map(), new Map([['u3', 0]]), true), []);
  });

  test('arka planda halkalar bir kez söner, sonra hiçbir şey oynamaz', () => {
    const last = new Map([
      ['me', 0.4],
      ['u9', 0.6],
    ]);
    const loud = new Map([['u9', 0.7]]);
    assert.deepEqual(levelChanges(last, loud, false).sort(), [['me', 0], ['u9', 0]]);
    assert.deepEqual(levelChanges(new Map(), loud, false), []);
  });
});
