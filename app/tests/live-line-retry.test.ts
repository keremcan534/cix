/// <reference types="node" />
// The live line (lib/live/live-line) while the server refuses it ("Çok fazla istek", 429). A refusal's own words came
// through XMLHttpRequest as if they were the line's first bytes: the phone took it for "connected", tried again every
// second instead of every 1, 2, 4… up to 30 s, and each time read the parts that ask again once the line is back
// (23 Dec 2026, seen on the live server). lib/api is the real one; the phone's storage and the server are stand-ins.
import { register } from 'node:module';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['react-native', 'react'] });
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
store.set('similarclub:device-key', 'device-key-1');
store.set('similarclub:api-session', 'S1');
const { lineOpen, onLine, startLiveLine } = await import('@/lib/live/live-line');

const REFUSED = JSON.stringify({ error: 'Çok fazla istek, biraz bekle' });
let refusing = true;
let tries: number[] = [];
let start = 0;
const asked = () => tries.push(Math.round((Date.now() - start) / 1000));

/** As React Native's: the body comes in pieces, each with a progress event, whatever the answer's status is. */
class FakeXhr {
  readyState = 0;
  status = 0;
  responseText = '';
  onreadystatechange: (() => void) | null = null;
  onprogress: (() => void) | null = null;
  onerror: (() => void) | null = null;
  open() {}
  setRequestHeader() {}
  abort() {}
  send() {
    asked();
    setTimeout(() => {
      this.status = refusing ? 429 : 200;
      this.readyState = 3;
      this.responseText = refusing ? REFUSED : ': ok\n\n';
      this.onreadystatechange?.();
      this.onprogress?.();
      if (!refusing) return; // the line stays open
      this.readyState = 4;
      this.onreadystatechange?.();
    }, 50);
  }
}

const real = { fetch: globalThis.fetch, xhr: globalThis.XMLHttpRequest };
/** `s` seconds pass on the phone, with everything waiting in them done in turn. */
async function pass(s: number) {
  for (let ms = 0; ms < s * 1000; ms += 50) {
    mock.timers.tick(50);
    await new Promise((r) => setImmediate(r));
  }
}

let stop = () => {};
beforeEach(() => {
  refusing = true;
  tries = [];
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  mock.method(Math, 'random', () => 0.5); // the waits as they are, without their ±30%
  start = Date.now();
  globalThis.fetch = (async () => {
    asked();
    if (refusing) return new Response(REFUSED, { status: 429 });
    return new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode(': ok\n\n')) }), { status: 200 });
  }) as typeof fetch;
  globalThis.XMLHttpRequest = FakeXhr as unknown as typeof XMLHttpRequest;
});
afterEach(() => {
  stop();
  mock.timers.reset();
  mock.restoreAll();
  globalThis.fetch = real.fetch;
  globalThis.XMLHttpRequest = real.xhr;
});

describe('Anlık hat: sunucu geri çevirince', () => {
  test('denemeler gittikçe seyrekleşir; geri çevrilen hat "bağlandı" sayılmaz', async () => {
    let back = 0;
    const off = onLine((e) => void (e.type === 'reconnected' && back++));
    stop = startLiveLine();
    await pass(60);
    off();
    assert.deepEqual(tries, [0, 1, 3, 7, 15, 31]);
    assert.equal(back, 0);
    assert.equal(lineOpen(), false);
  });

  test('sunucu yeniden kabul edince hat açılır, kaçanlar bir kez okunur', async () => {
    let back = 0;
    const off = onLine((e) => void (e.type === 'reconnected' && back++));
    stop = startLiveLine();
    await pass(10);
    refusing = false;
    await pass(20);
    off();
    assert.equal(lineOpen(), true);
    assert.equal(back, 1);
    assert.deepEqual(tries, [0, 1, 3, 7, 15]);
  });
});
