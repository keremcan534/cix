// The money fuzz's own guard (fuzz-run.mjs): a label that is always refused, an answer nobody listed, a refusal that
// goes through and a label without a rule each fail the run; a replay is no success. No server here: the calls are made up.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { runFuzz, seeded } from './fuzz-run.mjs';

const { random, pick } = seeded(7);
const run = async (answer, labels, mix) =>
  (await runFuzz({ call: answer, people: [{}], mix: mix ?? Object.keys(labels).map((l) => ({ w: 1, labels: [l], build: async () => [l, 'POST', `/${l}`] })), labels, ops: 30, random, pick, workers: 4 })).problems;

describe('Para karıştırma testinin kendi denetimi', () => {
  test('her şey beklendiği gibiyse sorun yok', async () => {
    let n = 0;
    assert.deepEqual(await run(async () => (n++ % 3 ? [409, { error: 'Yetersiz' }] : [200, {}]), { a: { refuse: [409] }, b: { refuse: [409] } }), []);
  });

  test('hep reddedilen, beklenmeyen cevap veren, yalnız tekrar dönen ve hiç denenmeyen tür testi düşürür', async () => {
    const [always] = await run(async (m, p) => (p === '/a' ? [409, { error: 'Kapalı' }] : [200, {}]), { a: { refuse: [409] }, b: { refuse: [] } });
    assert.match(always, /^a: hiç geçmedi \(409×\d+ Kapalı\)/);
    const odd = await run(async (m, p) => (p === '/a' && random() < 0.5 ? [400, { error: 'Geçersiz' }] : [200, {}]), { a: { refuse: [409] } });
    assert.match(odd.join(), /^a: beklenmeyen 400 \(\d+ kez\) Geçersiz$/);
    assert.match((await run(async () => [200, { replay: true }], { a: { refuse: [] } })).join(), /^a: hiç geçmedi/);
    const never = { w: 1, labels: ['a'], build: async () => null };
    assert.deepEqual(await run(async () => [200, {}], { a: { refuse: [] } }, [never]), ['a: hiç denenmedi']);
    assert.match((await run(async () => Promise.reject(new Error('bağlantı koptu')), { a: { refuse: [] } })).join(), /a: beklenmeyen 0 .*bağlantı koptu/);
  });

  test('hep reddedilmesi gereken bir kez geçerse ya da kuralı yoksa test düşer', async () => {
    let n = 0;
    assert.match((await run(async () => (++n === 5 ? [200, {}] : [409, {}]), { a: { refuse: [409], never: true } })).join(), /^a: beklenmeyen 200 \(1 kez\)/);
    assert.deepEqual(await run(async () => [409, {}], { a: { refuse: [409], never: true } }), []);
    assert.match((await run(async () => [200, {}], {}, [{ w: 1, labels: ['c'], build: async () => ['c', 'GET', '/c'] }])).join(), /^c: karışımda var, kuralı yazılmamış/);
  });
});
