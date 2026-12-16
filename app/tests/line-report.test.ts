/// <reference types="node" />
// Şikâyet et on a chat line (owners, 16 Dec 2026; lib/line-report): the quick reasons (the ad reason first, spelled as
// the server's), the request bodies for a room line and a direct message, and which room lines can be reported.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { AD_REASON, LINE_MAX, LINE_REPORT_REASONS, NOTE_MAX, dmReportBody, lineOf, reportableLine, userReportBody } from '@/lib/line-report';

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
