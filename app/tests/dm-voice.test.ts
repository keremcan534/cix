/// <reference types="node" />
// Sesli mesaj in a direct chat (owners, 17 Dec 2026): the hold-to-record microphone's rules (lib/dm-voice-core) and how
// a voice message from the server joins the chat (lib/dm-thread): it plays here, the list and a quote read
// "🎤 Sesli mesaj" (never the older apps' "uygulamayı güncelle" line), and taking it back drops the recording.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { VOICE_LABEL, mergeThread, quoteOf, voiceOf, type ServerDm } from '@/lib/dm-thread';
import { CANCEL_PX, DEFAULT_SECONDS, audioBusy, barsOf, clock, maxMsOf, onRelease, slidOff, stopVoices, takeTurn } from '@/lib/dm-voice-core';

const ME = 'me1';
const PEER = 'p1';
const OLD_APP = '🎤 Sesli mesaj — dinlemek için uygulamayı güncelle';
const URL = 'https://api.example.com/api/media/f/dmvoice/u/abc.m4a';
const dm = (id: number, from: string, extra: Partial<ServerDm> = {}): ServerDm => ({ id, from, to: from === PEER ? ME : PEER, text: OLD_APP, createdAt: '2026-12-17T10:00:00Z', readAt: null, voice: { url: URL, ms: 7300 }, ...extra });

describe('Sesli mesaj: mikrofon', () => {
  test('bırakınca gönderilir; 1 saniyeden kısa basış ipucu, kaydırınca iptal', () => {
    assert.equal(onRelease(4200, false), 'send');
    assert.equal(onRelease(999, false), 'short');
    assert.equal(onRelease(30_000, true), 'cancel');
    assert.equal(slidOff(-CANCEL_PX, 0), true, 'sola');
    assert.equal(slidOff(0, -CANCEL_PX), true, 'yukarı');
    assert.equal(slidOff(-CANCEL_PX + 1, -10), false);
    assert.equal(slidOff(200, 200), false, 'sağa ya da aşağı iptal etmez');
  });

  test('en uzun süre panelden (5–180 sn), yoksa 60 sn', () => {
    assert.equal(maxMsOf(30), 30_000);
    assert.equal(maxMsOf(180), 180_000);
    for (const bad of [undefined, null, 0, 4, 181, Number.NaN, '60']) assert.equal(maxMsOf(bad), DEFAULT_SECONDS * 1000, String(bad));
    assert.deepEqual([clock(0), clock(7300), clock(60_000), clock(-5)], ['0:00', '0:07', '1:00', '0:00']);
  });

  test('oda ya da görüşme varken kayıt ve dinleme yok, Türkçe sebebiyle', () => {
    assert.equal(audioBusy('record', false, false), null);
    assert.equal(audioBusy('play', false, false), null);
    assert.match(audioBusy('record', true, false)!.text, /Odadayken sesli mesaj kaydedilemez/);
    // Owners, 30 Dec 2026: a message plays in a room, which is quiet until it is over (lib/other-sound).
    assert.equal(audioBusy('play', true, false), null);
    assert.match(audioBusy('play', true, true)!.title, /Görüşmedesin/);
    assert.match(audioBusy('play', false, true)!.title, /Görüşmedesin/);
  });

  test('aynı anda tek ses çalar', () => {
    const stopped: string[] = [];
    const a = () => stopped.push('a');
    const b = () => stopped.push('b');
    const giveA = takeTurn(a);
    takeTurn(b);
    assert.deepEqual(stopped, ['a'], 'ikincisi başlayınca birincisi durur');
    giveA();
    stopVoices();
    assert.deepEqual(stopped, ['a', 'b'], 'eskisinin geri vermesi yenisini silmez');
    stopVoices();
    assert.deepEqual(stopped, ['a', 'b']);
  });

  test('dalga aynı mesajda her telefonda aynı', () => {
    assert.deepEqual(barsOf(URL), barsOf(URL));
    assert.ok(barsOf(URL).every((h) => h > 0 && h <= 1));
  });
});

describe('Sesli mesaj: sohbette', () => {
  test('gelen sesli mesaj çalınır; metni "🎤 Sesli mesaj", eski uygulama satırı değil', () => {
    const r = mergeThread([], [dm(5, PEER)], { peer: PEER, after: 0 });
    const m = r.messages[0];
    assert.deepEqual(m.voice, { url: URL, ms: 7300 });
    assert.equal(m.text, VOICE_LABEL);
    assert.equal(quoteOf(m)?.text, VOICE_LABEL, 'yanıtlanınca alıntısı');
    assert.equal(r.incoming, 1);
  });

  test('benim sesli mesajım yazılı bir mesajla eşleşmez (sunucudan gelir)', () => {
    const local = [{ id: 'l1', fromMe: true, text: VOICE_LABEL, time: '10:00', ref: 'r1' }];
    const r = mergeThread(local, [dm(6, ME)], { peer: PEER, after: 0 });
    assert.equal(r.messages.length, 2);
    assert.equal(r.messages[1].sid, 6);
    assert.ok(r.messages[1].voice);
  });

  test('geri alınınca ses gider, "geri alındı" kalır', () => {
    const first = mergeThread([], [dm(7, PEER)], { peer: PEER, after: 0 }).messages;
    const back = mergeThread(first, [dm(7, PEER, { text: 'Bu mesaj geri alındı', retracted: 'unsent', voice: undefined })], { peer: PEER, after: 7 }).messages[0];
    assert.equal(back.voice, undefined);
    assert.equal(back.retracted, 'unsent');
    assert.equal(back.text, 'Bu mesaj geri alındı');
  });

  test('bozuk ya da eski sunucu: ses yok, metin olduğu gibi', () => {
    assert.equal(voiceOf({ voice: undefined }), null);
    assert.equal(voiceOf({ voice: { url: 3 } }), null);
    assert.deepEqual(voiceOf({ voice: { url: URL } }), { voice: { url: URL, ms: 0 } });
    const m = mergeThread([], [dm(8, PEER, { voice: undefined, text: 'Merhaba' })], { peer: PEER, after: 0 }).messages[0];
    assert.equal(m.voice, undefined);
    assert.equal(m.text, 'Merhaba');
  });
});
