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

  test('başka bir isteği bekleyen tür eksik kalınca önce onu gönderir; beklediği karışımda yoksa test başlamaz', async () => {
    // What 'bitir' ends is there only right after a request and its yes, and any other request takes it away: left to
    // the mix alone, its turn finds nothing ("hiç denenmedi").
    let step = 0;
    const answer = async (m, p) => {
      step = p === '/iste' ? 1 : p === '/kabul' && step === 1 ? 2 : p === '/bitir' && step === 2 ? 3 : 0;
      return step || p === '/vazgeç' ? [200, {}] : [409, { error: 'Sırası değil' }];
    };
    const mix = [
      { w: 1000, labels: ['diğer'], build: async () => ['diğer', 'POST', '/iste'] },
      { w: 0, labels: ['iste'], build: async () => ['iste', 'POST', '/iste'] },
      // Two make a yes: this one mostly takes the request back, so what waits for a yes uses the other.
      { w: 0, labels: ['kabul', 'vazgeç'], build: async () => ['vazgeç', 'POST', '/vazgeç'] },
      { w: 0, labels: ['kabul'], build: async () => (step === 1 ? ['kabul', 'POST', '/kabul'] : null) },
      { w: 0, labels: ['bitir'], build: async () => (step === 2 ? ['bitir', 'POST', '/bitir'] : null) },
    ];
    const labels = (after) => ({ 'diğer': { refuse: [409] }, 'iste': { refuse: [409] }, 'vazgeç': { refuse: [] }, 'kabul': { refuse: [409], after: ['iste'] }, 'bitir': { refuse: [409], ...after } });
    const one = async (after) => {
      step = 0;
      return (await runFuzz({ call: answer, people: [{}], mix, labels: labels(after), ops: 30, random, pick, workers: 1 })).problems;
    };
    assert.deepEqual(await one({ after: ['iste', 'kabul'] }), []);
    await assert.rejects(one({ after: ['yok böyle'] }), /bitir: beklediği yok böyle karışımda yok/);
  });

  test('hep reddedilmesi gereken bir kez geçerse ya da kuralı yoksa test düşer', async () => {
    let n = 0;
    assert.match((await run(async () => (++n === 5 ? [200, {}] : [409, {}]), { a: { refuse: [409], never: true } })).join(), /^a: beklenmeyen 200 \(1 kez\)/);
    assert.deepEqual(await run(async () => [409, {}], { a: { refuse: [409], never: true } }), []);
    assert.match((await run(async () => [200, {}], {}, [{ w: 1, labels: ['c'], build: async () => ['c', 'GET', '/c'] }])).join(), /^c: karışımda var, kuralı yazılmamış/);
  });
});
