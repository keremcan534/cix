/// <reference types="node" />
// Live chats (lib/dm-thread): how the server's copy of a thread joins the one on this phone. Both directions
// arrive, nothing comes twice, a deleted message stays deleted, my unconfirmed message gets the server's id
// instead of a second copy, and the unread count follows the server without lighting up an open chat.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { Conversation } from '@/data/mock';
import { applyThread, hideIds, listRead, markSent, mergeThread, newestFirst, quoteOf, settle, type ChatMessage, type ServerDm } from '@/lib/dm-thread';
import { isTodayTime, messageTime } from '@/data/messages-ui';
import { noticeHref } from '@/lib/notice-links';
import { unreadTotal } from '@/lib/unread';

const ME = 'me1';
const PEER = 'p1';
const dm = (id: number, from: string, text: string, extra: Partial<ServerDm> = {}): ServerDm => ({
  id,
  from,
  to: from === PEER ? ME : PEER,
  text,
  createdAt: `2026-11-06T10:${String(id).padStart(2, '0')}:00.000Z`,
  ...extra,
});

describe('Sohbet eşitleme (mergeThread)', () => {
  test('etkinlikle gelen mesaj kartıyla gelir; düz mesajda kart yok', () => {
    const r = mergeThread([], [dm(3, PEER, '📅 Seni etkinliğe bekliyorum!', { event: { id: 42, title: 'Akustik Gece', startsAt: '2026-11-11T18:30:00.000Z' } }), dm(4, PEER, 'Selam')], { peer: PEER, after: 0 });
    assert.deepEqual(r.messages.map((m) => m.event), [{ id: 42, title: 'Akustik Gece', startsAt: '2026-11-11T18:30:00.000Z' }, undefined]);
    // My own share, waiting for its answer, keeps its card when the server's copy takes its place.
    const mine: ChatMessage[] = [{ id: 'l1', fromMe: true, text: 'Etkinlik', time: '10:00', ref: 'r1', event: { id: 42, title: 'Akustik Gece' } }];
    const m = mergeThread(mine, [dm(5, ME, 'Etkinlik', { event: { id: 42, title: 'Akustik Gece' } })], { peer: PEER, after: 0 });
    assert.deepEqual([m.messages.length, m.messages[0].sid, m.messages[0].event?.id], [1, 5, 42]);
  });

  test('fotoğraf adresiyle gelir; benim fotoğrafım yazılı bekleyen mesajın yerini almaz', () => {
    const url = 'https://cdn.example.com/dm/me1/a.jpg';
    const local: ChatMessage[] = [{ id: 'l1', fromMe: true, text: 'Fotoğraf', time: '10:00', ref: 'r1' }];
    const r = mergeThread(local, [dm(4, ME, 'Fotoğraf', { image: url }), dm(5, PEER, 'Fotoğraf', { image: url })], { peer: PEER, after: 0 });
    assert.deepEqual(r.messages.map((m) => [m.id, m.sid, m.image]), [
      ['l1', undefined, undefined],
      ['s4', 4, url],
      ['s5', 5, url],
    ]);
  });

  test('iki yöndeki mesajlar sunucu sırasıyla ve sunucu saatiyle eklenir', () => {
    const r = mergeThread([], [dm(3, PEER, 'naber'), dm(2, ME, 'selam')], { peer: PEER, after: 0 });
    assert.deepEqual(r.messages.map((m) => [m.text, m.fromMe, m.sid]), [
      ['selam', true, 2],
      ['naber', false, 3],
    ]);
    assert.equal(r.messages[0].at, '2026-11-06T10:02:00.000Z');
    assert.equal(r.incoming, 1);
    assert.equal(r.changed, true);
  });

  test('bilinen mesaj ikinci kez eklenmez', () => {
    const first = mergeThread([], [dm(5, PEER, 'a')], { peer: PEER, after: 0 }).messages;
    const again = mergeThread(first, [dm(5, PEER, 'a')], { peer: PEER, after: 0 });
    assert.equal(again.messages.length, 1);
    assert.equal(again.changed, false);
    assert.equal(again.incoming, 0);
  });

  test('silinen mesaj (eşiğin altında ya da gizli listede) geri gelmez', () => {
    const r = mergeThread([], [dm(4, PEER, 'eski'), dm(7, PEER, 'gizli'), dm(8, PEER, 'yeni')], { peer: PEER, after: 4, hidden: [7] });
    assert.deepEqual(r.messages.map((m) => m.text), ['yeni']);
  });

  test('cevabı gelmeden kalan kendi mesajım sunucu kimliğini alır, hata notu silinir', () => {
    const local: ChatMessage[] = [{ id: 'l1', fromMe: true, text: 'selam', time: '10:00', ref: 'r1', failed: 'Sunucuya ulaşılamadı', noRetry: false }];
    const r = mergeThread(local, [dm(9, ME, 'selam')], { peer: PEER, after: 0 });
    assert.equal(r.messages.length, 1);
    assert.equal(r.messages[0].sid, 9);
    assert.equal(r.messages[0].ref, 'r1');
    assert.equal('failed' in r.messages[0], false);
    assert.equal('noRetry' in r.messages[0], false);
  });

  test('aynı metinde önce gönderilmekte olan mesajım eşleşir; sunucunun reddettiği mesaj hiç eşleşmez', () => {
    const local: ChatMessage[] = [
      { id: 'l1', fromMe: true, text: 'ok', time: '10:00', ref: 'r1', failed: 'Mesaj çok uzun', noRetry: true },
      { id: 'l2', fromMe: true, text: 'ok', time: '10:01', ref: 'r2', failed: 'Sunucuya ulaşılamadı' },
      { id: 'l3', fromMe: true, text: 'ok', time: '10:02', ref: 'r3' },
    ];
    const r = mergeThread(local, [dm(9, ME, 'ok')], { peer: PEER, after: 0 });
    assert.deepEqual(r.messages.map((m) => [m.ref, m.sid, m.failed]), [
      ['r1', undefined, 'Mesaj çok uzun'],
      ['r2', undefined, 'Sunucuya ulaşılamadı'],
      ['r3', 9, undefined],
    ]);
    // Gönderilmekte olan yoksa cevabı gelmeyen (belki saklanmış) mesaj eşleşir; reddedilen yine eşleşmez.
    const r2 = mergeThread(local.slice(0, 2), [dm(9, ME, 'ok')], { peer: PEER, after: 0 });
    assert.deepEqual(r2.messages.map((m) => [m.ref, m.sid]), [
      ['r1', undefined],
      ['r2', 9],
    ]);
    const r3 = mergeThread(local.slice(0, 1), [dm(9, ME, 'ok')], { peer: PEER, after: 0 });
    assert.deepEqual(r3.messages.map((m) => [m.ref, m.sid]), [
      ['r1', undefined],
      [undefined, 9],
    ]);
  });

  test('karşı taraf okuyunca mesajım okundu olur', () => {
    const local: ChatMessage[] = [{ id: 'l1', fromMe: true, text: 'selam', time: '10:00', sid: 2 }];
    const r = mergeThread(local, [dm(2, ME, 'selam', { readAt: '2026-11-06T10:05:00.000Z' })], { peer: PEER, after: 2 });
    assert.equal(r.messages[0].read, true);
    assert.equal(r.changed, true);
    const fresh = mergeThread([], [dm(3, ME, 'x', { readAt: '2026-11-06T10:05:00.000Z' })], { peer: PEER, after: 0 });
    assert.equal(fresh.messages[0].read, true);
  });
});

describe('Eşik ve gizli kimlikler (settle, hideIds)', () => {
  test('eşik en yüksek kimliğe çıkar, altında kalan gizli kimlikler atılır', () => {
    assert.deepEqual(settle({ peer: PEER, after: 3, hidden: [5, 12] }, [dm(4, PEER, 'a'), dm(9, PEER, 'b')]), { after: 9, hidden: [12] });
    assert.deepEqual(settle({ peer: PEER, after: 10 }, []), { after: 10, hidden: [] });
  });

  test('yalnızca eşiğin üstündeki sunucu mesajları gizlenir, tekrarsız', () => {
    assert.deepEqual(hideIds({ peer: PEER, after: 5, hidden: [8] }, [3, 8, 9, undefined]), [8, 9]);
  });
});

describe('Sohbet listesi (applyThread, markSent)', () => {
  const conv = (unread: number, messages: ChatMessage[] = [{ id: 'm1', fromMe: false, text: 'eski', time: '09:00', sid: 1 }]): Conversation => ({
    id: `c-${PEER}`,
    userId: PEER,
    unread,
    messages,
  });

  test('yeni sohbet sunucu sayısıyla en üste eklenir, boş sohbet açılmaz', () => {
    const other: Conversation = { id: 'c-x', userId: 'x', unread: 0, messages: [] };
    const list = applyThread([other], PEER, [dm(2, PEER, 'selam')], { peer: PEER, after: 0 }, 1);
    assert.deepEqual(list.map((c) => c.userId), [PEER, 'x']);
    assert.equal(list[0].unread, 1);
    const same = [other];
    assert.equal(applyThread(same, PEER, [], { peer: PEER, after: 0 }, 0), same);
  });

  test('açık sohbette (sayı yok) yeni gelenler yerel sayıya eklenir', () => {
    const list = applyThread([conv(0)], PEER, [dm(2, PEER, 'a'), dm(3, PEER, 'b')], { peer: PEER, after: 1 }, null);
    assert.equal(list[0].unread, 2);
  });

  test('yeni mesaj yokken sunucunun düşürdüğü sayı alınır, artanı alınmaz', () => {
    assert.equal(applyThread([conv(3)], PEER, [], { peer: PEER, after: 1 }, 0)[0].unread, 0);
    assert.equal(applyThread([conv(0)], PEER, [], { peer: PEER, after: 1 }, 4)[0].unread, 0);
  });

  test('değişiklik yoksa aynı liste döner', () => {
    const list = [conv(0)];
    assert.equal(applyThread(list, PEER, [dm(1, PEER, 'eski')], { peer: PEER, after: 1 }, 0), list);
  });

  test('sunucu mesajımı aldı: kimliği ve saati yazılır, hata silinir', () => {
    const list = [conv(0, [{ id: 'l1', fromMe: true, text: 'x', time: '10:00', ref: 'r1', failed: 'Hata' }])];
    const next = markSent(list, PEER, 'r1', { id: 42, createdAt: '2026-11-06T10:42:00.000Z' });
    assert.equal(next[0].messages[0].sid, 42);
    assert.equal(next[0].messages[0].at, '2026-11-06T10:42:00.000Z');
    assert.equal('failed' in next[0].messages[0], false);
    // Silinmiş ya da eşitlemenin zaten eşlediği mesaj: liste değişmez.
    assert.equal(markSent(list, PEER, 'yok', { id: 43, createdAt: '' }), list);
    assert.equal(markSent(next, PEER, 'r1', { id: 42, createdAt: '' }), next);
  });

  test('eşitleme kimliği aynı metinli öbür mesajıma verdiyse cevap gelince yer değiştirir', () => {
    // İki kez "ok" gönderildi; sunucu ikincisini (r2) önce sakladı ve eşitleme 50'yi ilk balona (r1) verdi.
    const list = [
      conv(0, [
        { id: 'l1', fromMe: true, text: 'ok', time: '10:00', ref: 'r1', sid: 50, at: '2026-11-06T10:50:00.000Z', read: true },
        { id: 'l2', fromMe: true, text: 'ok', time: '10:00', ref: 'r2' },
      ]),
    ];
    const next = markSent(list, PEER, 'r2', { id: 50, createdAt: '2026-11-06T10:50:00.000Z' });
    const [first, second] = next[0].messages;
    assert.equal(second.sid, 50);
    assert.equal(second.read, true);
    assert.equal(first.sid, undefined, 'ilk balon kendi cevabını bekler');
    assert.equal('read' in first, false);
    const done = markSent(next, PEER, 'r1', { id: 51, createdAt: '2026-11-06T10:51:00.000Z' });
    assert.deepEqual(done[0].messages.map((m) => [m.ref, m.sid]), [
      ['r1', 51],
      ['r2', 50],
    ]);
  });
});

describe('Mesaj saati (messageTime, isTodayTime)', () => {
  const now = new Date(2026, 10, 6, 15, 0);
  const at = (d: Date) => ({ time: '10:00', at: d.toISOString() });

  test('bugün saat, dün "Dün", daha eski gün ve ay, başka yıl yılıyla', () => {
    assert.equal(messageTime(at(new Date(2026, 10, 6, 9, 5)), now), '09:05');
    assert.equal(messageTime(at(new Date(2026, 10, 5, 23, 0)), now), 'Dün');
    assert.equal(messageTime(at(new Date(2026, 10, 3, 12, 0)), now), '3 Kas');
    assert.equal(messageTime(at(new Date(2025, 1, 14, 12, 0)), now), '14 Şub 2025');
  });

  test('zamanı olmayan (demo) mesaj kendi etiketini gösterir', () => {
    assert.equal(messageTime({ time: 'Dün' }, now), 'Dün');
    assert.equal(messageTime({ time: '10:00', at: 'bozuk' }, now), '10:00');
  });

  test('"Bugün" süzgeci gerçek tarihe bakar', () => {
    assert.equal(isTodayTime(at(new Date(2026, 10, 6, 1, 0)), now), true);
    assert.equal(isTodayTime(at(new Date(2026, 10, 2, 10, 0)), now), false);
    assert.equal(isTodayTime({ time: '14:20' }, now), true);
    assert.equal(isTodayTime({ time: 'Dün' }, now), false);
  });
});

describe('Bildirim bağlantıları (noticeHref)', () => {
  test('demoda her bağlantı açılır', () => {
    assert.equal(noticeHref('/anlar', false), '/anlar');
    assert.equal(noticeHref('/sohbet/u3', false), '/sohbet/u3');
  });

  test('canlıda arama ekranı ve örnek kişi/oda/aile açılmaz', () => {
    for (const href of ['/kabile/k1', '/sohbet/u3', '/kullanici/u12', '/oda/r2', '/arama/u1?mode=sesli', '/arama']) {
      assert.equal(noticeHref(href, true), undefined, href);
    }
  });

  test('canlıda sunucudaki bölümler açılır: Anlar, Aile, Hemen Tanış', () => {
    for (const href of ['/anlar', '/(tabs)/anlar', '/aile', '/kabile', '/eslesme']) {
      assert.equal(noticeHref(href, true), href, href);
    }
  });

  test('canlıda gerçek hedefler açılır', () => {
    const uuid = '3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
    for (const href of ['/cuzdan', `/sohbet/${uuid}`, `/kullanici/${uuid}`, `/oda/${uuid}`, '/bildirimler']) assert.equal(noticeHref(href, true), href, href);
    assert.equal(noticeHref(undefined, true), undefined);
  });
});

// Cevapsız arama (owners, 3 Dec 2026): the server's line (source 'call') is a note for both, not a message.
test('cevapsız arama: not olarak gelir, kendi yazdığım mesajla eşleşmez', () => {
  const { messages, incoming } = mergeThread([], [dm(7, PEER, '📞 Cevapsız görüntülü arama', { source: 'call' })], { peer: PEER, after: 0 });
  assert.equal(incoming, 1);
  assert.equal(messages[0].missed, 'video');
  assert.equal(mergeThread([], [dm(8, PEER, '📞 Cevapsız sesli arama')], { peer: PEER, after: 0 }).messages[0].missed, undefined);
});

// "Şimdi müsaitim, arayabilirsin" (owners, 31 Dec 2026): the server's line (source 'ready') after a call cut for his coins.
test('müsaitim notu: türüyle gelir; aynı sözü yazan kişi not olmaz', () => {
  const { messages } = mergeThread([], [dm(9, PEER, '📹 Şimdi müsaitim, arayabilirsin', { source: 'ready' })], { peer: PEER, after: 0 });
  assert.equal(messages[0].ready, 'video');
  assert.equal(mergeThread([], [dm(10, PEER, '📞 Şimdi müsaitim, arayabilirsin', { source: 'ready' })], { peer: PEER, after: 0 }).messages[0].ready, 'voice');
  assert.equal(mergeThread([], [dm(11, PEER, '📞 Şimdi müsaitim, arayabilirsin')], { peer: PEER, after: 0 }).messages[0].ready, undefined);
});

// Takip satırı (owners, 22 Nov 2026): they followed me; the server's line (source 'follow') is a note, not a message.
describe('Takip satırı', () => {
  test('takip satırı not olarak gelir; benim gönderilmemiş mesajımla eşleşmez', () => {
    const { messages, incoming } = mergeThread([], [dm(5, PEER, 'Seni takip etti', { source: 'follow' })], { peer: PEER, after: 0 });
    assert.equal(incoming, 1);
    assert.equal(messages[0].follow, true);
    assert.equal(messages[0].source, undefined, 'otomatik mesaj etiketi yok');
    // A plain message with the same words is a message.
    assert.equal(mergeThread([], [dm(6, PEER, 'Seni takip etti')], { peer: PEER, after: 0 }).messages[0].follow, undefined);
  });
  test('sohbet ekranı satırı ortada not olarak çizer', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../src/components/chat-thread.tsx'), 'utf8');
    assert.match(src, /if \(item\.follow\)\s*return \(\s*<View style=\{styles\.followNote\}/);
    assert.match(src, /\{peerName\} seni takip etti · \{messageTime\(item\)\}/);
    assert.match(src, /peerName=\{user\.name\}/);
  });
});

describe('Yanıtla, geri al, ücretli fotoğraf (27 Kasım 2026)', () => {
  const sync = { peer: PEER, after: 0 };
  test('yanıt alıntısıyla gelir; bozuk alıntı yok sayılır', () => {
    const r = mergeThread([], [dm(5, PEER, 'Evet geliyorum', { replyTo: { id: 4, from: ME, text: 'Odada mısın?', photo: false } }), dm(6, PEER, 'Selam', { replyTo: { id: 'x' } })], sync);
    assert.deepEqual(r.messages[0].replyTo, { sid: 4, fromMe: true, text: 'Odada mısın?', photo: false });
    assert.equal(r.messages[1].replyTo, undefined);
  });
  test('geri alınan mesaj zaten telefondaysa da güncellenir, fotoğrafı gider', () => {
    const first = mergeThread([], [dm(7, PEER, 'Fotoğraf', { image: 'https://cdn/x.jpg' })], sync).messages;
    const r = mergeThread(first, [dm(7, PEER, 'Bu mesaj geri alındı', { retracted: 'unsent', image: null })], sync);
    assert.equal(r.changed, true);
    assert.deepEqual([r.messages[0].text, r.messages[0].image, r.messages[0].retracted], ['Bu mesaj geri alındı', undefined, 'unsent']);
  });
  test('kilitli ücretli fotoğraf bu uygulamanın sözüyle görünür, açılınca fotoğraf gelir, süresi dolan alıcıda silinir', () => {
    const until = '2026-11-27T10:02:00.000Z';
    const locked = mergeThread([], [dm(8, PEER, '🔒 Ücretli fotoğraf (120 jeton). Açmak için uygulamayı güncelle.', { image: null, paidPhoto: { price: 120, state: 'locked', until } })], sync).messages;
    assert.deepEqual([locked[0].text, locked[0].image, locked[0].paidPhoto?.state], ['🔒 Ücretli fotoğraf · 120 jeton', undefined, 'locked']);
    const open = mergeThread(locked, [dm(8, PEER, 'Fotoğraf', { image: 'https://cdn/p.jpg', paidPhoto: { price: 120, state: 'open', until } })], sync).messages;
    assert.deepEqual([open[0].image, open[0].paidPhoto?.state], ['https://cdn/p.jpg', 'open']);
    const gone = mergeThread(locked, [dm(8, PEER, 'Ücretli fotoğraf açılmadı, süresi doldu', { image: null, retracted: 'expired', paidPhoto: { price: 120, state: 'expired', until } })], sync);
    assert.equal(gone.messages.length, 0, 'alıcıda silinir');
    assert.equal(mergeThread([], [dm(9, PEER, 'x', { retracted: 'expired', paidPhoto: { price: 120, state: 'expired', until } })], sync).messages.length, 0, 'yeni gelen de eklenmez');
    // The sender keeps hers, marked.
    const mine = mergeThread([], [dm(10, ME, 'Fotoğraf', { image: 'https://cdn/m.jpg', retracted: 'expired', paidPhoto: { price: 120, state: 'expired', until } })], sync).messages;
    assert.equal(mine[0].paidPhoto?.state, 'expired');
  });
});

describe('Alıntılanan mesaj geri alınınca', () => {
  test('yanıttaki alıntı da "geri alındı" olur', () => {
    const sync = { peer: PEER, after: 0 };
    const first = mergeThread([], [dm(12, PEER, 'Tamam', { replyTo: { id: 11, from: ME, text: 'Akşam oradayım', photo: false } })], sync).messages;
    const r = mergeThread(first, [dm(12, PEER, 'Tamam', { replyTo: { id: 11, from: ME, text: 'Bu mesaj geri alındı', photo: false } })], sync);
    assert.equal(r.messages[0].replyTo?.text, 'Bu mesaj geri alındı');
  });
});

describe('Yanıt tekrar denenince alıntısını korur', () => {
  const sync = { peer: PEER, after: 0 };
  test('gönderilen yanıtın baloncuğu alıntıyı hemen taşır (quoteOf), sunucunun alıntısıyla aynı biçimde', () => {
    const theirs: ChatMessage = { id: 's4', fromMe: false, text: 'Yarın gelir misin?', time: '10:04', sid: 4 };
    assert.deepEqual(quoteOf(theirs), { sid: 4, fromMe: false, text: 'Yarın gelir misin?', photo: false });
    assert.deepEqual(quoteOf({ ...theirs, text: 'Fotoğraf', image: 'https://cdn/x.jpg' }), { sid: 4, fromMe: false, text: 'Fotoğraf', photo: true });
    // My own paid photo: as the server quotes it, never its picture.
    assert.deepEqual(quoteOf({ ...theirs, fromMe: true, text: 'Fotoğraf', image: 'https://cdn/p.jpg', paidPhoto: { price: 120, state: 'locked', until: '' } }), {
      sid: 4,
      fromMe: true,
      text: 'Ücretli fotoğraf',
      photo: false,
    });
    assert.equal(quoteOf({ ...theirs, sid: undefined }), undefined, 'sunucunun bilmediği mesaj alıntılanamaz');
  });

  test('cevabı gelmeyen yanıt eşleşince sunucunun alıntısını alır; alıntısız saklanan mesajda yerel alıntı kalmaz', () => {
    const quote = { sid: 4, fromMe: false, text: 'Yarın gelir misin?', photo: false };
    const local: ChatMessage[] = [{ id: 'l1', fromMe: true, text: 'evet', time: '10:05', ref: 'r1', failed: 'Sunucuya ulaşılamadı', replyTo: quote }];
    const r = mergeThread(local, [dm(9, ME, 'evet', { replyTo: { id: 4, from: PEER, text: 'Yarın gelir misin? (sunucu)', photo: false } })], sync);
    assert.deepEqual([r.messages[0].sid, r.messages[0].replyTo?.text], [9, 'Yarın gelir misin? (sunucu)']);
    const bare = mergeThread(local, [dm(9, ME, 'evet')], sync);
    assert.deepEqual([bare.messages[0].sid, bare.messages[0].replyTo], [9, undefined]);
  });

  test('sohbet ekranı "tekrar dene"de alıntıyı yeniden gönderir', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../src/components/chat-thread.tsx'), 'utf8');
    assert.match(src, /deliver\(m\.text, m\.ref, m\.event\?\.id, m\.replyTo\?\.sid\)/);
    assert.match(src, /sendMessage\(user\.id, text, true, undefined, ref, undefined, quote\)/);
  });
});

describe('Geri alınan fotoğraf alıcıda da gider (14 Aralık 2026)', () => {
  const url = 'https://cdn.example.com/dm/p1/foto.jpg';
  const unsent = dm(7, PEER, 'Bu mesaj geri alındı', { retracted: 'unsent', image: null });
  const received = (): Conversation[] => applyThread([], PEER, [dm(6, ME, 'selam'), dm(7, PEER, 'Fotoğraf', { image: url })], { peer: PEER, after: 0 }, 1);

  test('sohbet listesinin son satırı (yeni mesaj yok) geri almayı getirir: fotoğraf ve "Fotoğraf" önizlemesi gider', () => {
    const before = received();
    assert.equal(before[0].messages.at(-1)?.image, url);
    // The list's read: nothing newer than the settled id 7, so only its own newest line is applied.
    const sync = { peer: PEER, after: 7 };
    assert.equal(listRead(7, sync, false), 'last');
    const after = applyThread(before, PEER, [unsent], sync, 0);
    const last = after[0].messages.at(-1)!;
    assert.deepEqual([last.text, last.image, last.retracted], ['Bu mesaj geri alındı', undefined, 'unsent']);
    assert.equal(after[0].messages.length, 2, 'mesaj silinmez, "geri alındı" olur');
    // Again with the same line: nothing changes (the list is read every few seconds).
    assert.equal(applyThread(after, PEER, [unsent], sync, 0), after);
  });

  test('canlı hat geri almayı söyleyince sohbet yeni mesaj olmadan da yeniden okunur', () => {
    const sync = { peer: PEER, after: 9 };
    assert.equal(listRead(9, sync, false), 'last');
    assert.equal(listRead(9, sync, true), 'chat', 'geri alınan son satır değilse sohbet okunur');
    assert.equal(listRead(10, sync, false), 'chat', 'yeni satır');
    // The chat's page brings the taken-back photo that is no longer the newest line.
    const before = applyThread(received(), PEER, [dm(8, ME, 'çok güzel'), dm(9, PEER, 'bak')], { peer: PEER, after: 7 }, 0);
    const after = applyThread(before, PEER, [dm(9, PEER, 'bak'), dm(8, ME, 'çok güzel'), unsent], sync, 0);
    const m = after[0].messages.find((x) => x.sid === 7)!;
    assert.deepEqual([m.text, m.image], ['Bu mesaj geri alındı', undefined]);
  });

  test('listenin son satırı silinmiş ya da bilinmeyen mesajı geri getirmez', () => {
    // Deleted here (settled, not in the thread any more): the list's line doesn't add it back.
    const list: Conversation[] = [{ id: `c-${PEER}`, userId: PEER, messages: [{ id: 's6', fromMe: true, text: 'selam', time: '10:06', sid: 6 }], unread: 0 }];
    assert.equal(applyThread(list, PEER, [unsent], { peer: PEER, after: 7 }, 0), list);
  });

  test('açık tam ekran fotoğraf geri alınınca kapanır; listenin okuması son satırı uygular', () => {
    const chat = readFileSync(resolve(import.meta.dirname, '../src/components/chat-thread.tsx'), 'utf8');
    assert.match(chat, /<PhotoViewer uri=\{viewing && messages\.some\(\(m\) => m\.image === viewing\) \? viewing : null\}/);
    const live = readFileSync(resolve(import.meta.dirname, '../src/lib/live/messages.ts'), 'utf8');
    assert.match(live, /listRead\(c\.last\.id, sync, changed\.delete\(peer\)\) === 'chat'/);
    assert.match(live, /app\.importDms\(toLocal\(peer\), c\.last \? \[c\.last\] : \[\], sync, c\.unread\)/);
    const sync = readFileSync(resolve(import.meta.dirname, '../src/lib/live/sync.tsx'), 'utf8');
    assert.match(sync, /e\.type === 'message_unsent' && typeof e\.from === 'string'\) markThreadChanged\(e\.from\)/);
  });
});

describe('Bildirimi gelen mesaj sohbette kaybolmaz (19 Ara 2026)', () => {
  const have = (id: number, fromMe: boolean): ChatMessage => ({ id: `s${id}`, fromMe, text: `m${id}`, time: '', sid: id });
  test('alındı sayılmış ama ekranda olmayan, sunucuda okunmamış mesaj yerine gelir', () => {
    const r = mergeThread([have(1, true), have(3, true)], [dm(3, ME, 'm3'), dm(2, PEER, 'kayıp', { readAt: null }), dm(1, ME, 'm1')], { peer: PEER, after: 3 });
    assert.deepEqual([r.messages.map((m) => m.sid), r.incoming], [[1, 2, 3], 1]);
  });
  test('okunmuş (burada silinmiş), gizlenmiş ya da benim olan geri gelmez', () => {
    const server = [dm(1, PEER, 'a', { readAt: '2026-11-06T10:05:00.000Z' }), dm(2, PEER, 'b', { readAt: null }), dm(3, ME, 'c', { readAt: null })];
    assert.equal(mergeThread([], server, { peer: PEER, after: 3, hidden: [2] }).changed, false);
  });
});

// 24 Dec 2026 (iPhone, a fresh sign-in): the badge said 2 and no unread chat was in sight. The server sends the chats
// newest first and each went on top of the one before, so the list stood upside down: the unread ones at its very end.
describe('sohbet listesi en yeniden eskiye durur', () => {
  // GET /api/conversations as the server sends it: the pinned chat first, then the newest.
  const SENT = [['sabit', 22, 0], ['yeni1', 24, 1], ['yeni2', 23, 1], ['orta', 18, 0], ['eski', 15, 0]] as const;
  const line = (peer: string, day: number, id: number, read = true): ServerDm => ({ id, from: peer, to: ME, text: 'Selam', createdAt: `2026-12-${day}T10:00:00.000Z`, readAt: read ? `2026-12-${day}T11:00:00.000Z` : null });
  const fresh = () => SENT.reduce<Conversation[]>((list, [peer, day, unread]) => applyThread(list, peer, [line(peer, day, day * 10, !unread)], { peer, after: 0 }, unread), []);
  const names = (list: Conversation[]) => list.map((c) => c.userId);

  test('ilk girişte okunmamış yeni sohbetler üstte, en eski altta', () => {
    const list = fresh();
    assert.deepEqual(names(list), ['yeni1', 'yeni2', 'sabit', 'orta', 'eski']);
    assert.equal(unreadTotal(list, new Set()), 2);
  });

  test('birkaç sohbete birden yeni mesaj gelince de sıra doğru', () => {
    let list = fresh();
    for (const [peer, id] of [['eski', 301], ['orta', 300]] as const)
      list = applyThread(list, peer, [{ ...line(peer, 25, id, false), createdAt: `2026-12-25T10:00:0${id - 300}.000Z` }], { peer, after: 250 }, 1);
    assert.deepEqual(names(list), ['eski', 'orta', 'yeni1', 'yeni2', 'sabit']);
  });

  test('telefonda ters kaydedilmiş liste açılışta düzelir; sırası doğru olan aynı dizi kalır', () => {
    const right = fresh();
    assert.deepEqual(names(newestFirst([...right].reverse())), names(right));
    assert.equal(newestFirst(right), right);
    const store = readFileSync(resolve(import.meta.dirname, '../src/store.tsx'), 'utf8');
    assert.match(store, /return liveMode\(\) \? newestFirst\(saved\.filter\(\(c\) => isServerId\(c\.userId\)\)\) : saved;/);
  });
});
