/// <reference types="node" />
// Doğrulamasız yayıncının kazancı (lib/earn-verify; server/api/earning-rule.mjs): what the card on Yayıncı Merkezi and
// Gelir, the note after joining an agency and the agency owner's list say in every state, before the day and from it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { agencyEarnCard, earnCard, joinedNote, parseEarnVerify, tagged, type EarnState, type EarnVerify } from '@/lib/earn-verify';
import { rewardLine } from '@/lib/msg-reward';

const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');
const DAY = '2027-01-18';
const v = (state: EarnState, blocked: boolean, extra: Partial<EarnVerify> = {}): EarnVerify => ({ state, blocked, day: DAY, today: 0, total: 0, ...extra });

describe('Sunucunun cevabı', () => {
  test('eski sunucu, doğrulanmış hesap ve bozuk cevap: hiçbir şey çizilmez', () => {
    for (const x of [undefined, null, '', 5, [], {}, { state: 'needed' }, { state: 'needed', day: '18.01.2027' }, { day: DAY }, { state: 7, day: DAY }]) assert.equal(parseEarnVerify(x), null, JSON.stringify(x));
  });
  test('tam cevap olduğu gibi; bozuk sayı 0; bilinmeyen durum "doğrulan" sayılır', () => {
    assert.deepEqual(parseEarnVerify({ state: 'expired', blocked: true, day: DAY, today: 1240, total: 3860 }), { state: 'expired', blocked: true, day: DAY, today: 1240, total: 3860 });
    assert.deepEqual(parseEarnVerify({ state: 'yeni', blocked: 1, day: DAY, today: -4, total: '9' }), v('needed', false));
  });
});

describe('Yayıncının kartı', () => {
  test('kural işlerken: kırmızı kart, bugün ve toplam yazılmayan, Şimdi doğrula', () => {
    for (const state of ['needed', 'expired'] as const)
      assert.deepEqual(earnCard(v(state, true)), {
        tone: 'danger',
        icon: 'alert-circle',
        title: 'Kazancın yazılmıyor',
        text: 'Cinsiyet doğrulamanı yapana kadar hediye ve mesaj kazancın bakiyene eklenmez, sonradan da verilmez.',
        action: 'Şimdi doğrula',
        figures: true,
      });
  });
  test('gün gelmeden: tarih yazılır, kazandıkları kendisinde kalır, sayı yok', () => {
    const c = earnCard(v('needed', false));
    assert.equal(c.title, '18 Ocak’a kadar doğrulan');
    assert.match(c.text, /Bugüne kadar kazandıkların sende kalır\.$/);
    assert.deepEqual([c.tone, c.icon, c.action, c.figures], ['gold', 'time', 'Şimdi doğrula', false]);
  });
  test('ekip bakıyor: kazanan sakin kartı görür, kazanmayan bunu okur; ikisinde de düğme yok', () => {
    const review = earnCard(v('review', false));
    assert.equal(review.text, 'Ekibimiz selfie’ne bakıyor. Bu sırada kazancın yazılmaya devam eder.');
    const waiting = earnCard(v('waiting', true, { total: 40 }));
    assert.equal(waiting.text, 'Ekibimiz selfie’ne bakıyor. Karar verilene kadar kazancın yazılmaz.');
    assert.match(earnCard(v('waiting', false)).text, /Karar 18 Ocak’a kadar çıkmazsa/);
    assert.deepEqual([review.action, waiting.action, review.figures, waiting.figures], [null, null, false, true]);
  });
  test('ekip reddetti: Yeniden dene; gün gelmeden kazancının yazılmadığını söylemez', () => {
    assert.match(earnCard(v('refused', true)).text, /^Kazancın yazılmıyor\./);
    const before = earnCard(v('refused', false));
    assert.doesNotMatch(before.text, /yazılmıyor/);
    assert.match(before.text, /18 Ocak’a kadar yazılır/);
    assert.equal(before.action, 'Yeniden dene');
  });
});

describe('Ajansa katılınca ve ajansın listesi', () => {
  test('katılan: gün gelince ve gelmeden ayrı söz; doğrulanmışa ve ekibi bekleyene söz yok', () => {
    assert.match(joinedNote(v('needed', true)) ?? '', /^Kazancının yazılması için cinsiyet doğrulamanı yap\./);
    assert.match(joinedNote(v('expired', false)) ?? '', /18 Ocak’a kadar yap/);
    for (const x of [null, v('review', false), v('waiting', true)]) assert.equal(joinedNote(x), null);
  });
  test('ajans: doğrulanmayanların sayısı; ekibin baktığı kazandığı için sayılmaz', () => {
    const list = [null, v('needed', true), v('refused', true), v('review', false)];
    const c = agencyEarnCard(list);
    assert.equal(c?.title, '2 yayıncın doğrulanmadı');
    assert.match(c?.text ?? '', /senin komisyonun yazılmaz\. Kendilerine hatırlat\.$/);
    assert.deepEqual([c?.tone, c?.action], ['danger', null]);
    assert.deepEqual(list.map(tagged), [false, true, true, false]);
    assert.equal(agencyEarnCard([null, v('review', false)]), null);
    assert.match(agencyEarnCard([v('needed', false)])?.text ?? '', /^18 Ocak’a kadar cinsiyet doğrulaması yapmazlarsa/);
  });
});

test('mesaj ödülü: doğrulanmamış yayıncı kazanamadığını okur', () => {
  assert.deepEqual(rewardLine({ diamonds: 240, state: 'unverified', deadline: null } as never, Date.now()), { title: 'Cinsiyet doğrulaman yok, kazanç yazılmaz.', sub: null, tone: 'dim' });
});

test('kartlar yalnız canlı sunucunun cevabıyla görünür', () => {
  for (const p of ['app/yayinci/index.tsx', 'app/gelir/index.tsx']) assert.match(src(p), /\{live && server\.verify && <EarnVerifyCard v=\{server\.verify\} \/>\}/, p);
});
