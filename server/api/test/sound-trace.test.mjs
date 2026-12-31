// iPhone'un ses durumu izi (sound-trace.mjs): yalnız günlüğe bir satır; başka hiçbir şey değişmez.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { TRACE_MAX } from '../sound-trace.mjs';

const h = startApi();
const until = async (fn, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (fn()) return true;
  return false;
};

describe('POST /api/rooms/sound-trace', () => {
  test('oturum ister, yazıyı günlüğe düşürür, bozuk yazıyı reddeder, dakikada 4', async () => {
    const send = (session, text) => h.call('POST', '/api/rooms/sound-trace', { text }, session);
    assert.equal((await send(undefined, '14.05.12 +0.0 other0'))[0], 401);
    const u = await h.signUp('Iz');
    assert.equal((await send(u.session, '14.05.12 +0.0 other0 hint0 +3.2 hint1 +9.0 back'))[0], 200);
    assert.ok(await until(() => h.logs.some((l) => l.includes('sound trace:') && l.includes('+3.2 hint1 +9.0 back'))));
    for (const bad of ['satır\nbaşka', '', 7, 'a'.repeat(TRACE_MAX + 1)]) assert.ok([400, 429].includes((await send(u.session, bad))[0]));
    assert.equal((await send(u.session, 'x'))[0], 429);
  });
});
