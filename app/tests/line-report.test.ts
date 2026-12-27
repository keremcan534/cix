/// <reference types="node" />
// Şikâyet et on a chat line (owners, 16 Dec 2026; lib/line-report): the quick reasons (the ad reason first, spelled as
// the server's), the request bodies for a room line and a direct message, and which room lines can be reported.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  AD_REASON,
  EXPLAIN_MIN,
  LINE_MAX,
  LINE_REPORT_REASONS,
  NOTE_MAX,
  PICK_LIST_MAX,
  REPORT_LINES_MAX,
  dmLines,
  dmReportBody,
  evidenceOf,
  explainRequired,
  lineOf,
  linesOf,
  personLines,
  pickList,
  pickedEvidence,
  reportProblem,
  reportableLine,
  userReportBody,
} from '@/lib/line-report';
import { ROOM_LINES_KEEP_MS, keepRoomLines, lastRoomLines } from '@/lib/room-lines';

const SENDER = '00000000-0000-4000-8000-000000000001';
const ROOM = '00000000-0000-4000-8000-0000000000aa';

describe('quick reasons', () => {
  test('the ad reason comes first, spelled exactly', () => {
    assert.equal(LINE_REPORT_REASONS[0], 'Başka uygulama reklamı');
    assert.equal(AD_REASON, 'Başka uygulama reklamı');
    assert.deepEqual([...LINE_REPORT_REASONS], ['Başka uygulama reklamı', 'Spam', 'Taciz veya hakaret', 'Uygunsuz içerik', 'Dolandırıcılık', 'Nefret söylemi']);
  });
  test('each fits the server (at most 60 characters)', () => {
    for (const r of LINE_REPORT_REASONS) assert.ok(r.length <= 60, r);
  });
});

describe('room line report body', () => {
  test('a person with the line, the room and the arrival time', () => {
    const at = Date.UTC(2026, 11, 16, 12, 0, 0);
    assert.deepEqual(userReportBody(SENDER, AD_REASON, '  bunu herkese yazıyor  ', { text: ' örnek uygulamayı indirin ', room: ROOM, at }), {
      type: 'user',
      id: SENDER,
      reason: 'Başka uygulama reklamı',
      note: 'bunu herkese yazıyor',
      line: { text: 'örnek uygulamayı indirin', room: ROOM, at: '2026-12-16T12:00:00.000Z' },
    });
  });
  test('no note, no time: neither is sent', () => {
    assert.deepEqual(userReportBody(SENDER, 'Spam', '   ', { text: 'merhaba', room: ROOM }), { type: 'user', id: SENDER, reason: 'Spam', line: { text: 'merhaba', room: ROOM } });
  });
  test('a person reported without a line stays as before', () => {
    assert.deepEqual(userReportBody(SENDER, 'Spam'), { type: 'user', id: SENDER, reason: 'Spam' });
  });
  test('the line and the note are cut to the server limits; an empty line is not sent', () => {
    const body = userReportBody(SENDER, 'Spam', 'n'.repeat(900), { text: 'x'.repeat(900), room: ROOM });
    assert.equal(body.note?.length, NOTE_MAX);
    assert.equal(body.line?.text.length, LINE_MAX);
    assert.equal(lineOf({ text: '   ', room: ROOM }), null);
    assert.equal(lineOf({ text: 'merhaba', room: '' }), null);
  });
});

describe('direct message report body', () => {
  test('the message id with the reason and the note', () => {
    assert.deepEqual(dmReportBody(42, AD_REASON, ' not '), { type: 'message', id: '42', reason: 'Başka uygulama reklamı', note: 'not' });
    assert.deepEqual(dmReportBody(7, 'Spam'), { type: 'message', id: '7', reason: 'Spam' });
  });
});

describe('which room lines can be reported', () => {
  const line = { id: 'a', userId: 'u1', text: 'merhaba' };
  test("someone else's own words", () => {
    assert.equal(reportableLine(line), true);
    assert.equal(reportableLine({ ...line, kind: 'chat' }), true);
  });
  test('never mine, system, notice, bot, gift, failed or empty lines', () => {
    assert.equal(reportableLine({ ...line, userId: 'me' }), false);
    assert.equal(reportableLine({ ...line, userId: undefined }), false);
    assert.equal(reportableLine({ ...line, system: true }), false);
    assert.equal(reportableLine({ ...line, system: true, notice: true }), false);
    assert.equal(reportableLine({ ...line, bot: true }), false);
    assert.equal(reportableLine({ ...line, gift: {} }), false);
    assert.equal(reportableLine({ ...line, kind: 'gift' }), false);
    assert.equal(reportableLine({ ...line, kind: 'system' }), false);
    assert.equal(reportableLine({ ...line, status: 'failed' }), false);
    assert.equal(reportableLine({ ...line, text: '  ' }), false);
  });
});

// Şikâyet kanıtları (owners, 17 Dec 2026): the serious reasons ask what happened, screenshots and the person's room
// lines go with the report, and a report without any of it is the body an older server always read.
describe('what happened: required for the serious reasons', () => {
  test('fraud, harassment (both spellings) and threats; the others stay optional', () => {
    for (const r of ['Dolandırıcılık', 'Taciz veya hakaret', 'Taciz / hakaret', 'Tehdit']) assert.equal(explainRequired(r), true, r);
    for (const r of ['Spam', 'Sahte profil', 'Başka uygulama reklamı', 'Uygunsuz içerik', null, undefined, '']) assert.equal(explainRequired(r), false, String(r));
  });
  test('no reason, or a serious one with too short a text, stops the report with a sentence that says what to do', () => {
    assert.match(reportProblem(null, '') ?? '', /neden seç/);
    assert.match(reportProblem('Dolandırıcılık', '  para  ') ?? '', new RegExp(`en az ${EXPLAIN_MIN} karakter`));
    assert.equal(reportProblem('Dolandırıcılık', 'Benden para istedi, gönderince engelledi.'), null);
    assert.equal(reportProblem('Spam', ''), null);
  });
});

describe('evidence in the request body', () => {
  const at = Date.UTC(2026, 11, 17, 20, 0, 0);
  test('a person from a room: the room, their lines (oldest first, times as ISO) and the screenshots', () => {
    assert.deepEqual(userReportBody(SENDER, 'Dolandırıcılık', 'Para istedi', undefined, { room: ROOM, lines: [{ text: ' jeton at ', at }, { text: 'iban yaz' }], photos: ['https://cdn/a.jpg'] }), {
      type: 'user',
      id: SENDER,
      reason: 'Dolandırıcılık',
      note: 'Para istedi',
      room: ROOM,
      lines: [{ text: 'jeton at', at: '2026-12-17T20:00:00.000Z' }, { text: 'iban yaz' }],
      photos: ['https://cdn/a.jpg'],
    });
  });
  test('nothing to add: the same body as before', () => {
    assert.deepEqual(userReportBody(SENDER, 'Spam', undefined, undefined, { lines: [], photos: [] }), { type: 'user', id: SENDER, reason: 'Spam' });
    assert.deepEqual(dmReportBody(7, 'Spam', undefined, []), { type: 'message', id: '7', reason: 'Spam' });
  });
  test('a direct message takes screenshots; a room and lines only go with a person', () => {
    assert.deepEqual(dmReportBody(7, 'Spam', undefined, ['u1']), { type: 'message', id: '7', reason: 'Spam', photos: ['u1'] });
    assert.deepEqual(evidenceOf('room', { room: ROOM, lines: [{ text: 'x' }], photos: ['u1'] }), { photos: ['u1'] });
  });
  test('at most 3 screenshots and 10 lines (the newest), each line cut to the server limit, empty ones left out', () => {
    assert.equal(evidenceOf('user', { photos: ['1', '2', '3', '4'] }).photos?.length, 3);
    const many = Array.from({ length: 14 }, (_, i) => ({ text: `satır ${i}` }));
    const l = linesOf([...many, { text: '   ' }, { text: 'x'.repeat(LINE_MAX + 5) }]);
    assert.equal(l.length, REPORT_LINES_MAX);
    assert.equal(l[0].text, 'satır 5');
    assert.equal(l.at(-1)?.text.length, LINE_MAX);
  });
});

describe('the reported person\'s lines in the room', () => {
  const feed = [
    { id: '1', userId: 'u1', text: 'merhaba', at: 1 },
    { id: '2', userId: 'u2', text: 'başkası', at: 2 },
    { id: '3', userId: 'u1', text: 'hediye', kind: 'gift' as const, at: 3 },
    { id: '4', userId: 'u1', text: 'jeton at bana', at: 4 },
    { id: '5', system: true, text: 'u1 odaya girdi', about: 'u1' },
    { id: '6', userId: 'u1', text: ':kalp:', at: 6 },
  ];
  test('only their own words, oldest first, as the chat drew them', () => {
    assert.deepEqual(personLines(feed, 'u1', (t) => t.replace(':kalp:', '❤️')), [
      { text: 'merhaba', at: 1 },
      { text: 'jeton at bana', at: 4 },
      { text: '❤️', at: 6 },
    ]);
  });
  test('the newest ones up to the limit; none for someone who said nothing', () => {
    const lots = Array.from({ length: 15 }, (_, i) => ({ id: String(i), userId: 'u1', text: `s${i}`, at: i }));
    const got = personLines(lots, 'u1');
    assert.equal(got.length, REPORT_LINES_MAX);
    assert.deepEqual([got[0].text, got.at(-1)?.text], ['s5', 's14']);
    assert.deepEqual(personLines(feed, 'u9'), []);
  });
});

// Owners, 25 Dec 2026: "kişi satırı seçsin veya sen şikâyet edebileceği satırları göster … bomboş kayıt bir işe
// yaramıyor". A person's report shows what they wrote (the room's lines, their messages to me) to pick from, and
// nothing goes without a line, an explanation or a screenshot.
describe('the lines to pick from', () => {
  const dm = (sid: number, more: object = {}) => ({ id: `s${sid}`, sid, fromMe: false, text: `mesaj ${sid}`, time: '', at: new Date(sid * 1000).toISOString(), ...more });
  test('their messages to me: never mine, an automatic one, a note, a gift or one the server has no id for', () => {
    const thread = [
      dm(1),
      dm(2, { fromMe: true }),
      dm(3, { source: 'auto_streamer' }),
      dm(4, { source: 'auto_opener' }),
      dm(5, { source: 'quick_reply' }),
      dm(6, { follow: true }),
      dm(7, { missed: 'voice' }),
      dm(8, { gift: { id: 'g1', count: 1 } }),
      dm(9, { shopGift: {} }),
      { ...dm(10), sid: undefined },
      dm(11, { retracted: 'unsent', text: '' }),
      dm(12, { retracted: 'expired' }),
      dm(13, { text: ':kalp:' }),
    ];
    assert.deepEqual(
      dmLines(thread as never, (t) => t.replace(':kalp:', '❤️')).map((l) => [l.sid, l.text]),
      [[1, 'mesaj 1'], [5, 'mesaj 5'], [11, 'Geri aldığı mesaj'], [13, '❤️']],
    );
  });
  test('room lines and messages in one list, the newest first, each with its own key', () => {
    const list = pickList([{ text: 'odada', at: 5000 }, { text: 'odada', at: 9000 }], [{ sid: 7, text: 'bana', at: 7000 }]);
    assert.deepEqual(list.map((l) => [l.place, l.text, l.at]), [['room', 'odada', 9000], ['dm', 'bana', 7000], ['room', 'odada', 5000]]);
    assert.equal(new Set(list.map((l) => l.key)).size, 3);
    assert.equal(pickList(Array.from({ length: 50 }, (_, i) => ({ text: `s${i}`, at: i })), []).length, PICK_LIST_MAX);
  });
  test('what goes: the picked room lines marked among the newest ones, at most 10, oldest first; the picked messages by id', () => {
    const lines = Array.from({ length: 15 }, (_, i) => ({ text: `s${i}`, at: i }));
    const list = pickList(lines, [{ sid: 7, text: 'bana', at: 99 }, { sid: 8, text: 'ona', at: 98 }]);
    const picked = list.filter((l) => l.text === 's1' || l.sid === 7);
    const e = pickedEvidence(list, picked, true);
    assert.deepEqual(e.messages, [7]);
    assert.equal(e.lines.length, REPORT_LINES_MAX);
    assert.deepEqual(e.lines[0], { text: 's1', at: 1, picked: true });
    assert.deepEqual([e.lines[1], e.lines.at(-1)], [{ text: 's6', at: 6 }, { text: 's14', at: 14 }]);
    assert.deepEqual(userReportBody(SENDER, 'Spam', undefined, undefined, { room: ROOM, ...e }).lines?.[0], { text: 's1', at: new Date(1).toISOString(), picked: true });
    assert.deepEqual(userReportBody(SENDER, 'Spam', undefined, undefined, e).messages, [7]);
  });
  test('opened away from the room: its lines go only when one of them is picked', () => {
    const list = pickList([{ text: 'odada', at: 1 }], [{ sid: 7, text: 'bana', at: 2 }]);
    assert.deepEqual(pickedEvidence(list, [list[0]], false), { lines: [], messages: [7] });
    assert.equal(pickedEvidence(list, [list[1]], false).lines.length, 1);
  });
});

describe('no empty report', () => {
  const nothing = { lines: 3, picked: 0, photos: 0 };
  test('a line, an explanation or a screenshot is needed, whichever they have', () => {
    assert.match(reportProblem(AD_REASON, '', nothing) ?? '', /satırı seç/);
    assert.match(reportProblem(AD_REASON, 'kısa', nothing) ?? '', /satırı seç/);
    assert.equal(reportProblem(AD_REASON, '', { ...nothing, picked: 1 }), null);
    assert.equal(reportProblem(AD_REASON, '', { ...nothing, photos: 1 }), null);
    assert.equal(reportProblem(AD_REASON, 'Mikrofonda başka uygulamayı anlattı', nothing), null);
    assert.doesNotMatch(reportProblem(AD_REASON, '', { ...nothing, lines: 0 }) ?? '', /satırı seç/);
  });
  test('a serious reason still asks what happened', () => {
    assert.match(reportProblem('Dolandırıcılık', '', { ...nothing, picked: 2 }) ?? '', /en az/);
  });
  test('a report that is its own evidence (a message, a post) stays as it was', () => {
    assert.equal(reportProblem('Spam', ''), null);
  });
});

describe('the lines of the room I am in, or just left', () => {
  test('kept for reports made elsewhere (the profile), for a while after leaving', () => {
    assert.equal(lastRoomLines('u1'), null);
    const leave = keepRoomLines(ROOM, (id) => (id === 'u1' ? [{ text: 'merhaba', at: 1 }] : []));
    assert.deepEqual(lastRoomLines('u1'), { room: ROOM, lines: [{ text: 'merhaba', at: 1 }] });
    assert.equal(lastRoomLines('u2'), null, 'nothing written: no room either');
    leave(1000);
    assert.equal(lastRoomLines('u1', 1000 + ROOM_LINES_KEEP_MS)?.room, ROOM);
    assert.equal(lastRoomLines('u1', 1001 + ROOM_LINES_KEEP_MS), null);
    const second = keepRoomLines('b', () => [{ text: 'x' }]);
    const third = keepRoomLines('c', () => [{ text: 'y' }]);
    second(5);
    assert.equal(lastRoomLines('u1', 10 ** 12)?.room, 'c', 'leaving the old room leaves the new one');
    third(5);
  });
});
