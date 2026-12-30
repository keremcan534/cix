/// <reference types="node" />
// A voice recording the phone stopped by itself (owners, 30 Dec 2026, iPhone: "sesli mesaj bir saniyeden uzun olmalı diyor"
// after six seconds of holding): lib/voice-take notices it, starts it again at once, and never sends or counts what
// wasn't recorded. The stand-in behaves as expo-audio's recorder on iPhone: once stopped, currentTime is 0.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { EARLY_MS, TRIES, createTake, takeEnd } from '@/lib/voice-take';

const MIN = 1000;
/** `dies`: after how many ms each recording in turn is stopped by the phone (Infinity: it isn't). */
function phone(dies: number[], refuse = 0) {
  let clock = 5_000;
  let begun = 0;
  let on = false;
  let n = -1;
  const calls: string[] = [];
  const settle = () => {
    if (on && clock - begun >= (dies[n] ?? Infinity)) on = false;
  };
  const rec = {
    get isRecording() { settle(); return on; },
    get currentTime() { settle(); return on ? (clock - begun) / 1000 : 0; },
    get uri() { return n < 0 ? null : `file:///${n}.m4a`; },
    async prepareToRecordAsync() { calls.push('prepare'); if (on) throw new Error('hazırlanmış kayıt'); },
    record() { n += 1; begun = clock; on = n >= refuse; calls.push('record'); },
    async stop() { settle(); on = false; calls.push('stop'); },
  };
  return { rec, calls, now: () => clock, pass: (ms: number) => void (clock += ms) };
}
/** Holds for `ms`, looking every 150 ms as the screens do. */
async function hold(p: ReturnType<typeof phone>, take: ReturnType<typeof createTake>, ms: number) {
  const seen: { state: string; ms: number }[] = [];
  for (let t = 0; t < ms; t += 150) {
    p.pass(150);
    seen.push(await take.look());
  }
  return seen;
}

describe('ses kaydı: telefon kaydı kendiliğinden durdurursa', () => {
  test('sağlam kayıt eskisi gibi: süre kaydedicinin, gönderilir', async () => {
    const p = phone([Infinity]);
    const take = createTake(p.rec, () => {}, p.now);
    await take.start();
    const seen = await hold(p, take, 6000);
    assert.ok(seen.every((x) => x.state === 'on'));
    const end = await take.stop();
    assert.deepEqual([end.ms, end.cut, end.uri], [6000, false, 'file:///0.m4a']);
    assert.equal(takeEnd(end, MIN), 'send');
    assert.deepEqual(p.calls, ['prepare', 'record', 'stop'], 'sağlam kayda dokunulmaz');
  });

  test('videodaki hata: kayıt 0,4 saniyede durur, parmak 6 saniye basılı; kayıt yeniden başlar ve konuşma gider', async () => {
    const p = phone([400, Infinity]);
    const take = createTake(p.rec, () => {}, p.now);
    await take.start();
    const seen = await hold(p, take, 6000);
    assert.ok(seen.some((x) => x.state === 'again'), 'durduğu fark edilir');
    const end = await take.stop();
    assert.equal(end.uri, 'file:///1.m4a', 'gönderilen, süren kayıt');
    assert.ok(end.ms >= 5000 && end.ms <= 5700, `gerçek kayıt süresi (${end.ms})`);
    assert.equal(takeEnd(end, MIN), 'send');
  });

  test('iPhone kaydı hiç başlatmazsa da yeniden denenir', async () => {
    const p = phone([], 1);
    const take = createTake(p.rec, () => {}, p.now);
    await take.start();
    await hold(p, take, 3000);
    const end = await take.stop();
    assert.deepEqual([takeEnd(end, MIN), end.uri], ['send', 'file:///1.m4a'], 'boş dosya değil, ikincisi gider');
  });

  test('her seferinde duruyorsa sayaç uydurmaz: bildirir, kısa dosyayı göndermez', async () => {
    const p = phone([300, 300, 300, 300, 300, 300]);
    const take = createTake(p.rec, () => {}, p.now);
    await take.start();
    const seen = await hold(p, take, 6000);
    assert.equal(seen.at(-1)!.state, 'lost');
    assert.equal(p.calls.filter((c) => c === 'record').length, TRIES, 'sonsuza dek denemez');
    assert.equal(takeEnd(await take.stop(), MIN), 'cut');
  });

  test('konuşmanın ortasında durursa baştan başlatmaz, yarım kaydı göndermez', async () => {
    const p = phone([4000]);
    const take = createTake(p.rec, () => {}, p.now);
    await take.start();
    const seen = await hold(p, take, 6000);
    assert.equal(seen.at(-1)!.state, 'lost');
    assert.ok(seen.at(-1)!.ms <= 4000 && seen.at(-1)!.ms > EARLY_MS, 'saat ilerlemez');
    assert.equal(p.calls.filter((c) => c === 'record').length, 1);
    assert.equal(takeEnd(await take.stop(), MIN), 'cut');
  });

  test('iki bakış arasında durup bırakılsa da yarım kayıt gitmez', async () => {
    const p = phone([1200]);
    const take = createTake(p.rec, () => {}, p.now);
    await take.start();
    p.pass(3000);
    assert.equal(takeEnd(await take.stop(), MIN), 'cut');
  });

  test('kısa basış yine ipucu; yeniden başlayan kayıt kısa kaldıysa suç kişide değil', async () => {
    assert.equal(takeEnd({ heldMs: 700, ms: 700, cut: false }, MIN), 'short');
    assert.equal(takeEnd({ heldMs: 700, ms: 200, cut: true }, MIN), 'short');
    assert.equal(takeEnd({ heldMs: 1100, ms: 960, cut: false }, MIN), 'short');
    assert.equal(takeEnd({ heldMs: 2400, ms: 600, cut: false }, MIN), 'cut');
    assert.equal(takeEnd({ heldMs: 2400, ms: 2300, cut: false }, MIN), 'send');
  });

  test('ekran kapanıp kaydedici gittiyse hata fırlatmaz', async () => {
    const p = phone([Infinity]);
    let gone = false;
    const rec = new Proxy(p.rec, { get(t, k) { if (gone) throw new Error('shared object released'); return Reflect.get(t, k, t); } });
    const take = createTake(rec, () => {}, p.now);
    await take.start();
    p.pass(2000);
    gone = true;
    assert.equal((await take.stop()).uri, null);
  });

  test('yeniden başlarken bırakılırsa iki kayıt karışmaz', async () => {
    const p = phone([100, Infinity]);
    const take = createTake(p.rec, () => {}, p.now);
    await take.start();
    p.pass(1200);
    const looking = take.look();
    const end = await take.stop();
    await looking;
    assert.equal(p.rec.isRecording, false, 'mikrofon açık kalmaz');
    assert.equal(takeEnd(end, MIN), 'cut');
  });
});
