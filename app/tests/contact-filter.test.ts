/// <reference types="node" />
// The app refuses contact details before it sends (lib/contact-filter.ts); the server refuses them again
// (server/api/contact-filter.mjs). If the two drift apart, the app would send a text the server refuses, or
// refuse one the server accepts. This runs the shared red-team corpus through the app's filter and pins the
// lists, thresholds and verdicts of both sides together.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CATEGORIES,
  CONTACT_MESSAGE,
  CONTACT_TITLE,
  DEFAULT_RULES,
  checkRival,
  checkSequence,
  checkText,
  contactRefusal,
  isContactBlocked,
  isNumberOnly,
  messageRefusal,
  normalizeText,
  noteSent,
  onContactRefusal,
  refusalTitle,
  resetRules,
  setRules,
  usernameText,
  type ContactVerdict,
} from '@/lib/contact-filter';
// Plain JavaScript module of the server; TypeScript reads it through allowJs.
import * as server from '../../server/api/contact-filter.mjs';

type Corpus = {
  meta: { categoryPriority: string[] };
  block: { text: string; category: string }[];
  allow: { text: string; why?: string }[];
  sequences: { block: { messages: string[]; category: string }[]; allow: { messages: string[]; why?: string }[] };
};
const corpus = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../server/api/test/contact-filter-corpus.json'), 'utf8')) as Corpus;

const serverCheck = server.checkText as (text: unknown) => ContactVerdict;
const serverSequence = server.checkSequence as (previous: string[], current: string) => ContactVerdict;
const serverNumberOnly = server.isNumberOnly as (text: unknown) => boolean;

// Invisible characters written out so a failure list is readable.
const show = (t: unknown) => JSON.stringify(t).replace(/[​-‏⁠﻿­̀-ͯ]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const verdict = (r: ContactVerdict) => (r.ok ? 'allowed' : r.category);

/** Sends the messages one by one as the server does; the category of the first refusal, or null. */
function sendAll(messages: string[]) {
  const sent: string[] = [];
  for (const m of messages) {
    let r = checkText(m);
    if (r.ok) r = checkSequence(sent, m);
    if (!r.ok) return { at: sent.length, category: r.category };
    sent.push(m);
  }
  return null;
}

const everyText = [
  ...corpus.block.map((c) => c.text),
  ...corpus.allow.map((c) => c.text),
  ...corpus.sequences.block.flatMap((s) => s.messages),
  ...corpus.sequences.allow.flatMap((s) => s.messages),
];

describe('İletişim filtresi: ortak derlem uygulamada', () => {
  test('derlem düzgün', () => {
    assert.deepEqual(corpus.meta.categoryPriority, [...CATEGORIES]);
    assert.ok(corpus.block.length > 500 && corpus.allow.length > 400);
  });

  for (const category of CATEGORIES) {
    const cases = corpus.block.filter((c) => c.category === category);
    test(`engellenir: ${category} (${cases.length})`, () => {
      const wrong = cases.map((c) => [c.text, checkText(c.text)] as const).filter(([, r]) => r.ok || r.category !== category);
      assert.equal(wrong.length, 0, `\n${wrong.length} of ${cases.length} not refused as ${category}:\n${wrong.map(([t, r]) => `  ${show(t)} → ${verdict(r)}`).join('\n')}`);
    });
  }

  test(`geçer (${corpus.allow.length})`, () => {
    const wrong = corpus.allow.map((c) => [c, checkText(c.text)] as const).filter(([, r]) => !r.ok);
    assert.equal(wrong.length, 0, `\n${wrong.length} of ${corpus.allow.length} refused:\n${wrong.map(([c, r]) => `  ${show(c.text)} → ${verdict(r)}  (${c.why ?? ''})`).join('\n')}`);
  });

  test(`birkaç mesaja bölünmüş numara son mesajda engellenir (${corpus.sequences.block.length})`, () => {
    const wrong = corpus.sequences.block.map((s) => [s, sendAll(s.messages)] as const).filter(([s, r]) => !r || r.category !== s.category);
    assert.equal(wrong.length, 0, `\n${wrong.map(([s, r]) => `  ${show(s.messages)} → ${r ? r.category : 'all allowed'} (want ${s.category})`).join('\n')}`);
  });

  test(`her mesajı geçen diziler (${corpus.sequences.allow.length})`, () => {
    const wrong = corpus.sequences.allow.map((s) => [s, sendAll(s.messages)] as const).filter(([, r]) => r);
    assert.equal(wrong.length, 0, `\n${wrong.map(([s, r]) => `  ${show(s.messages)} → message ${(r?.at ?? 0) + 1} refused as ${r?.category} (${s.why ?? ''})`).join('\n')}`);
  });
});

describe('İletişim filtresi: uygulama ve sunucu aynı', () => {
  test('aynı mesaj, aynı kategoriler, aynı listeler ve eşikler', () => {
    assert.equal(CONTACT_MESSAGE, server.CONTACT_MESSAGE);
    assert.deepEqual([...CATEGORIES], server.CATEGORIES);
    assert.deepEqual(DEFAULT_RULES, server.DEFAULT_RULES);
  });

  test('her metinde aynı karar (derlem ve türevleri)', () => {
    // The corpus as written, plus each text in capitals, with a word on either side, and joined to the next
    // one, so the two ports are compared on more than the cases they were tuned on.
    const variants = everyText.flatMap((t, k) => [t, t.toLocaleUpperCase('tr'), `selam ${t} tamam mı`, `${t} ${everyText[(k + 1) % everyText.length]}`]);
    const wrong = variants.filter((t) => verdict(checkText(t)) !== verdict(serverCheck(t)));
    assert.equal(wrong.length, 0, `\n${wrong.map((t) => `  ${show(t)} → app ${verdict(checkText(t))}, server ${verdict(serverCheck(t))}`).join('\n')}`);
    assert.equal(normalizeText('İNSTAĞRAM ｗｐ'), (server.normalizeText as (t: string) => string)('İNSTAĞRAM ｗｐ'));
  });

  test('sayı-yalnız mesajlar ve diziler aynı', () => {
    const wrong = everyText.filter((t) => isNumberOnly(t) !== serverNumberOnly(t));
    assert.equal(wrong.length, 0, wrong.map(show).join('\n'));
    for (const s of [...corpus.sequences.block, ...corpus.sequences.allow]) {
      for (let k = 1; k < s.messages.length; k++) {
        const prev = s.messages.slice(0, k);
        assert.equal(verdict(checkSequence(prev, s.messages[k])), verdict(serverSequence(prev, s.messages[k])), show(s.messages.slice(0, k + 1)));
      }
    }
  });

  test('kullanıcı adı sunucudaki gibi okunur', () => {
    // social.mjs: name.trim().toLowerCase().replace(/[._]+/g, ' ')
    for (const u of ['insta_ayse', 'ayse.05321234567', 'elif5321234567', 'tg_elif', 'elif.yildiz', 'kerem_34']) {
      const own = usernameText(u);
      assert.equal(own, u.trim().toLowerCase().replace(/[._]+/g, ' '));
      assert.equal(verdict(checkText(own)), verdict(serverCheck(own)), u);
    }
    assert.equal(checkText(usernameText('insta_ayse')).ok, false);
    assert.equal(checkText(usernameText('elif.yildiz')).ok, true);
  });

  test('harf harf yazılmış metin sıradan metnin birkaç katı sürer, onlarca katı değil', () => {
    // Every single letter starts a join of up to 24 letters: 's s s …' (1,000 characters) took 30–60 times as long as
    // ordinary text (audit, Dec 2026), on the phone before sending too. Each round times both, so a busy machine slows
    // both alike; the middle round counts.
    const ordinary = 'Merhaba arkadaşlar, bugün odada çok güzel bir sohbet vardı. Akşam yine buluşalım mı? Herkese iyi geceler. '.repeat(10).slice(0, 1000);
    const spaced = ['s', 'l', 'w'].map((x) => `${x} `.repeat(500));
    const time = (text: string) => {
      const t0 = performance.now();
      for (let k = 0; k < 3; k++) checkText(text);
      return (performance.now() - t0) / 3;
    };
    for (const t of [ordinary, ...spaced]) for (let k = 0; k < 3; k++) checkText(t);
    const rounds: number[] = [];
    for (let r = 0; r < 9; r++) {
      const base = time(ordinary);
      rounds.push(Math.max(...spaced.map(time)) / base);
    }
    const ratio = rounds.sort((a, b) => a - b)[4];
    assert.ok(ratio < 10, `harf harf yazılmış metin sıradan metnin ${ratio.toFixed(1)} katı sürdü`);
    // The same verdicts as the server on letters typed apart around a name, over the 24-letter reach.
    const texts = ['s', 'y', 'w', 'i'].flatMap((x) => [0, 1, 20, 21, 22, 23].map((n) => `${`${x} `.repeat(n)}${x === 'i' ? 'n s t a' : x === 'y' ? 'ou tube' : x === 'w' ? 'p' : 'k y p e'}`));
    const wrong = [...spaced, ...texts].filter((t) => verdict(checkText(t)) !== verdict(serverCheck(t)));
    assert.equal(wrong.length, 0, wrong.map(show).join('\n'));
  });

  test('canlı ayarlar iki tarafta da listeleri değiştirir ve geri döner', () => {
    const extra = { words: { ...DEFAULT_RULES.words, social: [...DEFAULT_RULES.words.social, 'kusgram'] } };
    assert.ok(checkText('kuşgram hesabım').ok);
    setRules(extra);
    (server.setRules as (o: unknown) => void)(extra);
    try {
      assert.equal(verdict(checkText('kuşgram hesabım')), 'social');
      assert.equal(verdict(serverCheck('kuşgram hesabım')), 'social');
    } finally {
      resetRules();
      (server.resetRules as () => void)();
    }
    assert.ok(checkText('kuşgram hesabım').ok);
  });
});

describe('İletişim filtresi: ekranların kullandığı yardımcılar', () => {
  test('contactRefusal: engelde dostça mesaj, temizde null; tür, yer, zaman ve reddedilen metin sayılır', () => {
    const heard: unknown[] = [];
    const off = onContactRefusal((r) => heard.push(r));
    try {
      assert.equal(contactRefusal('selam, 21:30 da odada görüşürüz', 'dm'), null);
      assert.equal(contactRefusal(['', null, 'Elif', 'instadan yaz'], 'profile.bio'), CONTACT_MESSAGE);
      assert.equal(contactRefusal('0532 123 45 67', 'room.chat'), CONTACT_MESSAGE);
    } finally {
      off();
    }
    assert.equal(heard.length, 2);
    const [first, second] = heard as Record<string, unknown>[];
    assert.deepEqual(Object.keys(first).sort(), ['at', 'category', 'place', 'text']);
    assert.deepEqual([first.category, first.place, second.category, second.place], ['social', 'profile.bio', 'phone', 'room.chat']);
    // The refused one of the texts, for the automatic mute's evidence (owners, 13 Dec 2026).
    assert.deepEqual([first.text, second.text], ['instadan yaz', '0532 123 45 67']);
    contactRefusal('instadan yaz', 'dm');
    // A private chat's refusal says whom it was written to (the panel's "Kime"); a room's says the room.
    const told: unknown[] = [];
    const stop = onContactRefusal((r) => told.push([r.to, r.room]));
    try {
      messageRefusal('dm:kisi-1', 'instadan yaz', 'dm');
      messageRefusal('dm:kisi-2', 'instadan yaz', 'dm', Date.now(), true);
      messageRefusal('room:oda-1', 'instadan yaz', 'room.chat');
      messageRefusal('family', 'instadan yaz', 'family.chat');
    } finally {
      stop();
    }
    assert.deepEqual(told, [['kisi-1', undefined], ['kisi-2', undefined], [undefined, 'oda-1'], [undefined, undefined]]);
    assert.equal(heard.length, 2, 'unsubscribed');
  });

  test('messageRefusal: aynı sohbette parça parça yazılan numara son parçada durur; başka sohbet ve eski mesajlar karışmaz', () => {
    const heard: { category: string; place: string }[] = [];
    const off = onContactRefusal((r) => heard.push(r));
    const t0 = 1_000_000;
    // Sends like a composer: refused lines are not remembered, sent ones are.
    const type = (thread: string, text: string, at: number) => {
      const r = messageRefusal(thread, text, 'group.test', at);
      if (!r) noteSent(thread, text, at);
      return r;
    };
    try {
      assert.equal(type('a', '0532', t0), null);
      assert.equal(type('a', '123', t0 + 1000), null);
      assert.equal(type('b', '45', t0 + 2000), null, 'another chat has its own memory');
      assert.equal(type('a', '45', t0 + 3000), null);
      assert.equal(type('a', '67', t0 + 4000), CONTACT_MESSAGE);
      assert.deepEqual(heard.at(-1), { category: 'phone', place: 'group.test.sequence', at: t0 + 4000, text: '0532\n123\n45\n67' });
      // A room's chat: the room goes with it.
      assert.equal(messageRefusal('room:11111111-2222-4333-8444-555555555555', 'insta: ayse', 'room.chat', t0), CONTACT_MESSAGE);
      assert.deepEqual(heard.at(-1), { category: 'social', place: 'room.chat', at: t0, text: 'insta: ayse', room: '11111111-2222-4333-8444-555555555555' });
      // The window has passed: the earlier parts are forgotten.
      const later = t0 + (DEFAULT_RULES.sequence.windowSeconds + 1) * 1000;
      assert.equal(type('c', '0532', t0), null);
      assert.equal(type('c', '123', t0 + 500), null);
      assert.equal(type('c', '45', later), null);
      assert.equal(type('c', '67', later + 1000), null);
      // Everyday short numbers between words still go out.
      for (const [k, m] of ['kaç jeton attın?', '250', 'sen?', '500'].entries()) assert.equal(type('d', m, t0 + k * 1000), null, m);
      assert.equal(messageRefusal('e', 'wp 0532 123 45 67', 'dm', t0), CONTACT_MESSAGE, 'a single message is checked on its own');
      assert.equal(heard.at(-1)?.place, 'dm');
    } finally {
      off();
    }
  });

  test('refusalTitle: sunucunun iletişim reddi kendi başlığıyla, diğer hatalar ekranın başlığıyla', () => {
    const refusal = Object.assign(new Error(CONTACT_MESSAGE), { data: { code: 'contact_blocked' } });
    assert.equal(refusalTitle(refusal, 'Kaydedilemedi'), CONTACT_TITLE);
    assert.equal(refusalTitle(new Error('Sunucuya ulaşılamadı'), 'Kaydedilemedi'), 'Kaydedilemedi');
  });

  test('isContactBlocked yalnızca sunucunun contact_blocked cevabını tanır', () => {
    const refusal = Object.assign(new Error(CONTACT_MESSAGE), { status: 400, data: { error: CONTACT_MESSAGE, code: 'contact_blocked', category: 'phone' } });
    assert.ok(isContactBlocked(refusal));
    assert.ok(!isContactBlocked(Object.assign(new Error('Mesaj 1–1000 karakter olmalı'), { status: 400, data: { error: 'x' } })));
    assert.ok(!isContactBlocked(Object.assign(new Error('Susturuldun'), { status: 403, data: { code: 'muted' } })));
    assert.ok(!isContactBlocked(null) && !isContactBlocked({ data: { code: 'contact_blocked' } }));
  });
});

test('başka uygulamanın adı parça parça yazılınca: sunucuyla aynı sonuç, ekran göndermez', () => {
  const talk = ['Başka bir yer kullanmak istermisin', 'Uygulama'];
  for (const t of ['Zili', 'z i l i', 'Tango', 'Zili çaldı', 'Ne', 'zili uygulaması']) {
    assert.deepEqual(checkRival(talk, t), server.checkRival(talk, t), t);
    assert.deepEqual(checkText(t), server.checkText(t), t);
  }
  assert.equal(messageRefusal('dm:reklam', 'Zili', 'dm'), null);
  noteSent('dm:reklam', 'Uygulama');
  assert.equal(messageRefusal('dm:reklam', 'Zili', 'dm'), CONTACT_MESSAGE);
});
