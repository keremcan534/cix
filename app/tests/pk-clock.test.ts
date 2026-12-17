/// <reference types="node" />
// The PK clocks (lib/pk-clock, components/room/pk) draw once a second, and only the small part that shows them: until
// Dec 2026 the Takım PK arena, the Odalar arası PK board and Normal PK's header pill each held a clock that ticked
// every half second, so the whole arena (every seat on it), the board and the closed detail card under the pill drew
// twice a second for the whole PK, half of the time with the same text. React runs under Node (tests/react-root.mjs);
// the screens can't be drawn here (no React Native), so where the clock lives is checked in their source.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import type { PkSession } from '@/lib/pk';

const { createElement } = await import('react');
const { mount } = await import('./react-root.mjs');
const { CLOCK_TICK_MS, clockText, endedPkFor, pillClock, plainClock, pkTicking, useClockNow } = await import('@/lib/pk-clock');

type Clock = Pick<PkSession, 'status' | 'inviteExpiresAt' | 'startAt' | 'endAt'>;
const shown: string[] = [];
/** A clock as components/room/pk PkTimer draws one: the text it draws, each time it draws. */
function Probe({ pk }: { pk: Clock }) {
  const now = useClockNow(plainClock, pk, pkTicking(pk));
  shown.push(plainClock(pk, now));
  return null;
}
/** A moment of the real clock, for React's own work (a draw runs there, not on the test's clock). */
const settle = () => new Promise((r) => setTimeout(r, 20));
/** Waits until the clock drew `n` times in all (a busy machine may take a while), at most 5 s of the real clock. */
async function drawn(n: number, what = `${n}. çizim`) {
  for (const end = performance.now() + 5_000; shown.length < n; await settle()) {
    if (performance.now() > end) assert.fail(`${what}: 5 saniyede olmadı (${shown.join(' | ')})`);
  }
}
/** One second of the PK's time: two looks. */
async function second() {
  for (let i = 0; i < 1000 / CLOCK_TICK_MS; i++) {
    mock.timers.tick(CLOCK_TICK_MS);
    await settle();
  }
}
let roots: { update: (el: unknown) => void; unmount: () => void }[] = [];

beforeEach(() => {
  shown.length = 0;
  // Date too (the test's clock), as `Date.now()` is the clock's time; React's work stays on the real clock.
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
});
afterEach(async () => {
  for (const r of roots) r.unmount();
  roots = [];
  await settle();
  mock.timers.reset();
});

test('süre bir saniyede bir kez çizilir, her saniye bir kez ve doğru', async () => {
  // Its seconds turn 300 ms after a look's, as on a phone (the end comes from the server).
  const pk: Clock = { status: 'active', endAt: Date.now() + 60_300 };
  roots.push(mount(createElement(Probe, { pk })));
  await drawn(1, 'ilk çizim');
  for (let s = 1; s <= 10; s++) {
    await second();
    await drawn(1 + s);
  }
  await settle();
  assert.deepEqual(shown, ['1:01', '1:00', '0:59', '0:58', '0:57', '0:56', '0:55', '0:54', '0:53', '0:52', '0:51'], 'on saniyede on çizim, hepsi farklı');
});

test('süre bitince "Sonuç bekleniyor…" bir kez; biten PK’nın saati durur', async () => {
  const pk: Clock = { status: 'active', endAt: Date.now() + 2_000 };
  const root = mount(createElement(Probe, { pk }));
  roots.push(root);
  await drawn(1, 'ilk çizim');
  await second();
  await drawn(2);
  await second();
  await drawn(3);
  for (let s = 0; s < 4; s++) await second();
  assert.deepEqual(shown, ['0:02', '0:01', 'Sonuç bekleniyor…']);
  shown.length = 0;
  root.update(createElement(Probe, { pk: { ...pk, status: 'done' } }));
  await drawn(1, 'biten PK');
  for (let s = 0; s < 5; s++) await second();
  assert.deepEqual(shown, ['Tamamlandı'], 'biten PK bir kez çizilir, sonra saat yok');
});

test('yeni gelen değer hemen gösterilir: geri sayımdan süreye', async () => {
  const start = Date.now() + 3_000;
  const root = mount(createElement(Probe, { pk: { status: 'prep', startAt: start, endAt: start + 15 * 60_000 } }));
  roots.push(root);
  await drawn(1, 'ilk çizim');
  assert.deepEqual(shown, ['Başlıyor 0:03']);
  for (let s = 0; s < 3; s++) await second();
  root.update(createElement(Probe, { pk: { status: 'active', startAt: start, endAt: start + 15 * 60_000 } }));
  for (const end = performance.now() + 5_000; shown.at(-1) !== '15:00'; await settle()) {
    if (performance.now() > end) assert.fail(`süre gösterilmedi (${shown.join(' | ')})`);
  }
});

test('yazılar', () => {
  const now = 5_000_000;
  assert.equal(clockText({ status: 'invite', inviteExpiresAt: now + 59_001 }, now), '📨 1:00');
  assert.equal(plainClock({ status: 'active', endAt: now + 3_600_000 }, now), '1:00:00');
  assert.equal(pillClock({ status: 'active', endAt: now }, now), 'Sonuç…');
  assert.equal(pillClock({ status: 'cancelled' }, now), 'İptal edildi');
});

const pkSrc = readFileSync(new URL('../src/components/room/pk.tsx', import.meta.url), 'utf8');
/** The body of `export function name(` up to the next top-level function. */
const body = (name: string) => {
  const at = pkSrc.indexOf(`export function ${name}(`);
  assert.ok(at >= 0, `bulunamadı: ${name}`);
  const end = pkSrc.indexOf('\nfunction ', at + 1);
  const next = pkSrc.indexOf('\nexport function ', at + 1);
  return pkSrc.slice(at, Math.min(...[end, next].filter((x) => x > 0)));
};

test('arena, oda panosu, Normal PK hapı ve ayrıntı kartı saati kendileri tutmaz', () => {
  for (const name of ['TeamArena', 'PkBoard', 'SoloPkPill', 'PkDetail']) {
    assert.doesNotMatch(body(name), /useNow\(|useClockNow\(|setInterval\(/, `${name} saati tutmaz`);
  }
  assert.match(body('TeamArena'), /<PkTimer pk=\{pk\} \/>/);
  assert.match(body('PkBoard'), /<PkTimer pk=\{pk\} \/>/);
  assert.match(body('PkDetail'), /<PkTimer pk=\{pk\} \/>/);
  assert.match(pkSrc, /function PkTimer\(\{ pk \}: \{ pk: PkSession \}\) \{\n  const now = useClockNow\(plainClock, pk, pkTicking\(pk\)\);/);
});

test('PK sonucu yalnız PK sırasında odada olana: çıkan ya da sonradan giren görmez', () => {
  const pk = (status: PkSession['status']) => ({ id: 'p1', status });
  const watched = new Set(['p1']);
  assert.deepEqual(endedPkFor(pk('done'), watched), pk('done'));
  assert.deepEqual(endedPkFor(pk('cancelled'), watched), pk('cancelled'));
  assert.equal(endedPkFor(pk('active'), watched), null, 'sürerken sonuç yok');
  assert.equal(endedPkFor(pk('done'), new Set()), null, 'PK bitince odada değildi');
  assert.equal(endedPkFor(pk('done'), new Set(['p0'])), null, 'başka bir PK’yı izlemişti');
  assert.equal(endedPkFor(null, watched), null);
  assert.equal(endedPkFor(undefined, watched), null);

  // The room keeps what this visit saw running and draws the result (and the "bitti" line) only from it.
  const room = readFileSync(new URL('../src/components/room/live-room.tsx', import.meta.url), 'utf8');
  assert.match(room, /if \(pk && !watchedPks\.has\(pk\.id\)\) setWatchedPks\(/);
  assert.match(room, /const pkEnded = endedPkFor\(lastPk, watchedPks\);/);
  assert.match(room, /if \(text\[lastPk\.status\] && \(pkTicking\(lastPk\) \|\| watchedPks\.has\(lastPk\.id\)\)\)/);
});
