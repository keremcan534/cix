/// <reference types="node" />
// Aile Faz 4 in the app (lib/live/family): the lists, my prestige and the challenges read defensively (an older
// server or rivalry off: on false, so the earlier list shows), each board's value as its row says it, and the prestige
// parts matching the server's (server/api/family-rules.mjs). The phone's storage is a stand-in; fetch is a fake server.
import { register } from 'node:module';
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import * as rules from '../../server/api/family-rules.mjs';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
function serve(body: unknown, status = 200) {
  const asked: { method: string; url: string; body: unknown }[] = [];
  store.set('similarclub:api-session', 'session-1');
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    asked.push({ method: init?.method ?? 'GET', url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return asked;
}

describe('Aile Faz 4, canlı istemci', () => {
  test('listeler: bozuk satır düşer, eski sunucu kapalı sayılır; değer yazıları', async () => {
    const fam = await import('@/lib/live/family');
    const asked = serve({ on: true, rows: [{ rank: 1, id: '7', name: 'Martılar', tag: 'MRT', level: 3, levelName: 'Güçlenen Aile', members: 12, prestige: 300, value: 72.45 }, { rank: 2 }, null], mine: { rank: 9, id: '9', name: 'Biz', value: 10 } });
    const r = await fam.rankings('country', 'DE');
    assert.match(asked[0].url, /board=country&country=DE$/);
    assert.deepEqual([r.on, r.rows.length, r.rows[0].emblem, r.mine?.rank], [true, 1, 'cadir', 9]);
    serve({ error: 'yok' }, 404);
    assert.deepEqual(await fam.rankings('week'), { on: false, rows: [], mine: null, country: null });
    assert.equal(fam.boardValue('week', 72.45), '72,5 prestij');
    assert.equal(fam.boardValue('rising', -3.2), '-3,2');
    assert.equal(fam.boardValue('rising', 4), '+4,0');
    assert.equal(fam.boardValue('general', 125000), '125.000 deneyim');
    assert.equal(fam.boardValue('active', 18), '18 aktif üye');
    assert.deepEqual(fam.RANK_BOARDS, Object.keys(fam.BOARD_NAME));
  });

  test('prestij ve mücadeleler', async () => {
    const fam = await import('@/lib/live/family');
    serve({ on: true, app: 61.2, last: 40, parts: [{ id: 'active', name: 'Aktif üye', max: 20, value: 12 }], rank: 4, history: [{ week: '2026-11-23', app: 40, rank: 7 }], badges: [{ kind: 'week_top', title: 'Haftanın Ailesi · 1.', at: '2026-11-23T21:00:00Z' }], prestige: 300 });
    const p = await fam.prestige();
    assert.deepEqual([p.on, p.rank, p.parts[0].value, p.badges[0].kind, p.prestige], [true, 4, 12, 'week_top', 300]);
    serve({}, 404);
    assert.equal((await fam.prestige()).on, false);
    const asked = serve({
      on: true,
      current: { id: '5', status: 'live', days: 3, startsOn: '2026-11-29', endsOn: '2026-12-02', from: { id: '1', name: 'Kartal', score: 120, parts: { room: 60 } }, to: { id: '2', name: 'Şahin', score: 80 }, mine: 'from', winner: null },
      incoming: [{ id: '6', status: 'garip', from: { id: '3', name: 'Doğan' }, to: { id: '1' } }, { status: 'pending' }],
      outgoing: [],
      history: [],
    });
    const c = await fam.challenges();
    assert.deepEqual([c.current?.status, c.current?.from.parts?.room, c.current?.to.parts, c.incoming.length, c.incoming[0].status], ['live', 60, null, 1, 'cancelled']);
    assert.match(asked[0].url, /\/api\/family\/challenges$/);
    const sent = serve({ challenge: { id: '9', status: 'pending', days: 3, from: {}, to: {} } });
    const made = await fam.inviteChallenge('2', 3);
    assert.deepEqual(sent[0].body, { to: '2', days: 3 });
    assert.equal(made?.status, 'pending');
  });

  test('prestijin parçaları ve ağırlıkları sunucunun', async () => {
    assert.equal(Object.values(rules.APP_PARTS).reduce((a: number, b) => a + (b as number), 0), 100);
    const fam = await import('@/lib/live/family');
    assert.deepEqual(Object.keys(fam.CHALLENGE_PART_NAME).sort(), Object.keys(rules.challengeScoreOf([], 0).parts).sort());
  });
});
