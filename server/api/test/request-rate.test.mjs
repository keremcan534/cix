// The general limit on requests, with its defaults (index.mjs RATE_ALL, RATE_IP). On 23 Dec 2026 the live server refused
// 819 requests in three hours at 120 a minute per person: going in and out of a room is about 30 of them, so someone
// looking round three or four rooms ran into "Çok fazla istek". The worst minute had 115 refused.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ RATE_ALL: undefined, RATE_IP: undefined });
const { call, signUp } = h;

const PERSON = 300;
const ADDRESS = 1500;

/** `n` reads from the address `ip`, 20 at a time; how many of them were refused. */
async function reads(n, ip, path, session = null) {
  let refused = 0;
  for (let left = n; left > 0; left -= 20) {
    const got = await Promise.all(Array.from({ length: Math.min(20, left) }, () => call('GET', path, null, session, { 'x-forwarded-for': ip })));
    refused += got.filter(([s]) => s === 429).length;
  }
  return refused;
}
/**
 * Reads until one is refused. The counts start again every minute, so up to `max` more can pass when that falls in the
 * middle; still none refused after them means there is no limit.
 */
async function endsWithin(max, ip, path, session = null) {
  for (let sent = 0; sent <= max; sent += 20) if (await reads(20, ip, path, session)) return true;
  return false;
}

describe('Dakikalık istek sınırı', () => {
  test('bir kişi dakikada 300 isteğe kadar durdurulmaz, sonrası bekletilir', async () => {
    const a = await signUp('Gezgin');
    assert.equal(await reads(PERSON, '203.0.113.1', '/api/calls/current', a.session), 0);
    assert.equal(await endsWithin(PERSON, '203.0.113.1', '/api/calls/current', a.session), true, 'sınır yine var');
  });

  test('aynı internetten beş kişi aynı anda bu hızla gezebilir; adresin de bir sınırı var', async () => {
    const people = [];
    for (let i = 0; i < 5; i++) people.push(await signUp(`Komşu ${i}`));
    const refused = await Promise.all(people.map((p) => reads(PERSON, '203.0.113.2', '/api/calls/current', p.session)));
    assert.deepEqual(refused, [0, 0, 0, 0, 0]);
    assert.equal(await endsWithin(ADDRESS, '203.0.113.2', '/api/calls/current'), true, 'sınır yine var');
  });
});
