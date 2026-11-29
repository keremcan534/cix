/// <reference types="node" />
// Aile Faz 5 in the app (lib/live/family): worn pieces, the treasury, the collection and Birlik Anıtı read defensively
// (a malformed piece is left out or falls back, an older server's family has no pieces), and the stages and chest
// tiers matching the server's (server/api/family-rules.mjs). The phone's storage is a stand-in; fetch is a fake server.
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
const piece = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: 'frame', kindName: 'Çerçeve', scope: 'family', name: id, art: 'crown', colors: ['#F6BD60', '#FF5FA2'], source: 'level', requirement: 3, owned: true, equipped: false, ...over });

describe('Aile Faz 5, canlı istemci', () => {
  test('takılı parçalar denetlenir; eski sunucuda boş', async () => {
    const fam = await import('@/lib/live/family');
    assert.deepEqual(fam.wornOf(null), {});
    const w = fam.wornOf({ frame: { id: 'cerceve-gul', name: 'Gül Çerçeve', art: 'heart', colors: ['#FF5FA2', '#D8175E'] }, badge: { id: 'x', name: 'X', colors: ['red', 'blue'] }, garip: { id: 'y', name: 'Y', colors: ['#000000', '#FFFFFF'] } });
    assert.deepEqual(Object.keys(w), ['frame'], 'renkleri bozuk ve bilinmeyen yuva düşer');
    const f = fam.normalizeFamily({ id: '1', name: 'Eski', level: 1 } as never);
    assert.deepEqual([f.equipped, f.eco], [{}, false]);
  });

  test('hazine, koleksiyon ve anıt', async () => {
    const fam = await import('@/lib/live/family');
    serve({ on: true, abp: 420, may: true, chests: [{ tier: 1, name: 'Bronz Sandık', abp: 100, next: piece('sandik-bronz'), canOpen: true }, { tier: 2, name: 'Gümüş Sandık', abp: 300, next: null, canOpen: false }, 'çöp'], opened: [{ tier: 1, item: piece('sandik-bronz'), by: 'Ayşe', at: '2026-11-30T10:00:00Z' }] });
    const t = await fam.treasury();
    assert.deepEqual([t.abp, t.chests.length, t.chests[0].next?.id, t.chests[1].next, t.opened[0].by], [420, 2, 'sandik-bronz', null, 'Ayşe']);
    const asked = serve({ item: piece('sandik-bronz'), abp: 320 });
    assert.deepEqual((await fam.openTreasuryChest(1)).abp, 320);
    assert.deepEqual(asked[0].body, { tier: 1 });
    serve({ on: true, family: { items: [piece('a', { colors: 'bozuk' }), { name: 'kimliksiz' }], equipped: {} }, me: { items: [piece('unvan', { scope: 'member', kind: 'title' })], equipped: { title: { id: 'unvan', name: 'Sadık Üye', art: 'heart', colors: ['#FF5FA2', '#7C5CFF'] } } } });
    const c = await fam.collection();
    assert.deepEqual([c.family.items.length, c.family.items[0].colors, c.me.items[0].scope, c.me.equipped.title?.name], [1, ['#F6BD60', '#FF5FA2'], 'member', 'Sadık Üye']);
    serve({ on: true, season: '2026-11-01', points: 640, stage: 9, stages: [{ n: 1, name: 'Temel Taşı', goal: 500, axp: 300, abp: 20, reached: true }], celebrate: 1 });
    const m = await fam.monument();
    assert.deepEqual([m.stage, m.celebrate, m.stages[0].reached], [5, 1, true], 'aşama 0–5 arasında');
  });

  test('aşamalar ve sandıklar sunucununkiyle aynı', async () => {
    assert.deepEqual(rules.MONUMENT_STAGES.map((s) => s.name), ['Temel Taşı', 'Birlik Sütunları', 'Aile Mührü', 'Işık Kulesi', 'Birlik Anıtı']);
    assert.deepEqual(rules.CHEST_TIERS.map((c) => c.tier), [1, 2, 3, 4]);
  });
});
