/// <reference types="node" />
// Aile Faz 3 in the app (lib/live/family): the growth answer read defensively (off or malformed: null, so Görevler
// shows the earlier screen), an older server without the address, a task's reward, the bar between two steps, the
// family's new fields falling back on an older server, and the level tables matching the server's
// (server/api/family-rules.mjs). The phone's storage is a stand-in (tests/api-stub-hooks.mjs); fetch is a fake server.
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
const GROWTH = {
  on: true,
  family: { level: 3, name: 'Güçlenen Aile', xp: 16_000, from: 15_000, next: 35_000, nextName: 'Köklü Aile', capacity: 50, abp: 40, activity: 'aktif', activityName: 'Aktif' },
  me: { level: 2, name: 'Yol Arkadaşı', akp: 300, from: 250, next: 750, nextName: 'Sadık Üye', week: 45 },
  sources: [{ id: 'chat', label: 'Geçerli sohbet mesajı', points: 5, cap: 25, earned: 10 }, { label: 'kimliksiz' }],
  tasks: [
    { id: 'gunluk-sohbet', name: 'Ailene yaz', description: '3 mesaj', scope: 'daily', metric: 'chat', goal: 3, progress: 3, akp: 20, abp: 0, done: true, claimed: false, claimable: true, blocked: false, minMembers: 0, endsAt: null },
    { id: 'ortak', name: 'Birlikte', scope: 'garip', metric: 'members', goal: 0, progress: 'x' },
    null,
  ],
  recent: [{ metric: 'chat', label: 'Geçerli sohbet mesajı', akp: 5, at: '2026-11-29T10:00:00.000Z', reversed: false }],
};

describe('Aile Faz 3, canlı istemci', () => {
  test('gelişim cevabı denetlenir; kapalı ya da eski sunucu: null', async () => {
    const fam = await import('@/lib/live/family');
    serve(GROWTH);
    const g = await fam.growth();
    assert.ok(g);
    assert.deepEqual([g.family.level, g.family.activity, g.me.week], [3, 'aktif', 45]);
    assert.deepEqual(g.sources.map((s) => s.id), ['chat']);
    assert.deepEqual(
      g.tasks.map((t) => [t.id, t.scope, t.goal, t.progress]),
      [
        ['gunluk-sohbet', 'daily', 3, 3],
        ['ortak', 'daily', 1, 0],
      ],
      'bozuk görev varsayılanla, null düşer',
    );
    serve({ on: false, tasks: [] });
    assert.equal(await fam.growth(), null, 'kapalı');
    serve({ error: 'Bulunamadı' }, 404);
    assert.equal(await fam.growth(), null, 'eski sunucu');
    assert.equal(fam.growthOf('çöp'), null);
  });

  test('görev ödülü ve çubuk', async () => {
    const fam = await import('@/lib/live/family');
    const asked = serve({ claimed: true, akp: 20, abp: 0, growth: GROWTH });
    const r = await fam.claimTask('gunluk-sohbet');
    assert.deepEqual(asked[0].body, { task: 'gunluk-sohbet' });
    assert.deepEqual([r.akp, r.abp, r.growth?.family.level], [20, 0, 3]);
    assert.equal(fam.stepProgress(16_000, 15_000, 35_000), 0.05);
    assert.equal(fam.stepProgress(3_000_000, 2_500_000, null), 1, 'en yüksek seviye');
    assert.equal(fam.stepProgress(10, 50, 100), 0);
  });

  test('Faz 6: bekletilen puan ve itiraz', async () => {
    const fam = await import('@/lib/live/family');
    serve({ ...GROWTH, held: true, tasks: GROWTH.tasks.map((t) => ({ ...t, claimable: false, waiting: true })) });
    const held = await fam.growth();
    assert.equal(held?.held, true);
    assert.ok(held?.tasks.every((t) => t.waiting && !t.claimable), 'ödül bekliyor');
    serve(GROWTH);
    const plain = await fam.growth();
    assert.equal(plain?.held, false, 'eski sunucu: bekletme yok');
    assert.ok(plain?.tasks.every((t) => !t.waiting), 'eski sunucu: bekleyen ödül yok');
    const asked = serve({ ok: true });
    await fam.appeal('Telefonu kardeşimle paylaşıyorum');
    assert.deepEqual([asked[0].url.endsWith('/api/family/appeal'), asked[0].body], [true, { text: 'Telefonu kardeşimle paylaşıyorum' }]);
  });

  test('ailenin yeni alanları eski sunucuda boş; durum adları', async () => {
    const fam = await import('@/lib/live/family');
    const f = fam.normalizeFamily({ id: '1', name: 'Eski', level: 2 } as never);
    assert.deepEqual([f.xp, f.levelName, f.xpNext, f.activity], [0, null, null, null]);
    const n = fam.normalizeFamily({ id: '1', name: 'Yeni', level: 3, xp: 16000, levelName: 'Güçlenen Aile', xpFrom: 15000, xpNext: 35000, activity: 'cok_aktif' } as never);
    assert.deepEqual([n.levelName, n.activity, fam.ACTIVITY_NAME[n.activity!]], ['Güçlenen Aile', 'cok_aktif', 'Çok Aktif']);
    assert.deepEqual(Object.values(fam.ACTIVITY_NAME), Object.values(rules.ACTIVITY));
  });
});
