// What the open app itself tells shows no push banner (lib/open-chat, used by lib/push).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { isOpenChat, markAgencyChatOpen, markChatOpen, markRoomOpen, quietInApp } from '@/lib/open-chat';

describe('Açık sohbetin bildirimi', () => {
  test('yalnız ekrandaki kişinin mesajı susturulur', () => {
    const close = markChatOpen('u1');
    assert.equal(isOpenChat({ type: 'message', sender: 'u1' }), true);
    assert.equal(isOpenChat({ type: 'message', from: 'u1' }), true, 'Expo bildirimi');
    assert.equal(isOpenChat({ type: 'message', sender: 'u2' }), false, 'başka sohbet');
    assert.equal(isOpenChat({ type: 'gift', sender: 'u1' }), false, 'hediye bildirimi görünür');
    close();
    assert.equal(isOpenChat({ type: 'message', sender: 'u1' }), false);
  });

  test('üstüne başka sohbet açıldıysa alttaki kapanınca onu silmez', () => {
    const closeA = markChatOpen('a');
    const closeB = markChatOpen('b');
    closeA();
    assert.equal(isOpenChat({ type: 'message', sender: 'b' }), true);
    closeB();
  });
});

describe('Uygulama açıkken gelen bildirim', () => {
  test('uygulamanın kendisinin gösterdiği üstten çıkmaz', () => {
    const quiet = [
      { type: 'message', from: 'u1' },
      { type: 'gift', from: 'u1' },
      { type: 'follow', from: 'u1', room: 'r1' }, // "Odana yeni takipçi" (videodaki)
      { type: 'visit' },
      { type: 'room_invite', room: 'r1' },
      { type: 'family_chat', family: '3' },
      { type: 'call', call: '5' },
      { type: 'call', call: 5, missed: false },
    ];
    for (const d of quiet) assert.equal(quietInApp(d), true, JSON.stringify(d));
  });

  test('uygulamada başka yerde yazmayan görünmeye devam eder', () => {
    const shown = [{ type: 'withdrawal' }, { type: 'team', category: 'security' }, { type: 'agency_leave' }, { type: 'call', missed: true }, { type: 'call', missed: 'true' }, { type: 'room_password', room: 'r1' }];
    const leave = markRoomOpen('r1');
    for (const d of shown) assert.equal(quietInApp(d), false, JSON.stringify(d));
    leave();
    assert.equal(quietInApp(undefined), false);
  });

  test('ajans sohbetinde bahsedilme yalnız o sohbet ekrandayken susar', () => {
    const line = { type: 'agency_chat', agency: 'a1' };
    assert.equal(quietInApp(line), false, 'uygulamada başka yerde yazmaz');
    const leave = markAgencyChatOpen('a1');
    assert.equal(quietInApp(line), true);
    assert.equal(quietInApp({ ...line, agency: 'a2' }), false, 'başka ajansın sohbeti');
    leave();
    assert.equal(quietInApp(line), false);
  });

  test('ekrandaki odanın roketi ve PK daveti susar, başka odanınki görünür', () => {
    const leave = markRoomOpen('r1');
    assert.equal(quietInApp({ type: 'pk_invite', room: 'r1' }), true);
    assert.equal(quietInApp({ type: 'rocket', room: 'r1' }), true);
    assert.equal(quietInApp({ type: 'pk_invite', room: 'r2' }), false);
    leave();
    assert.equal(quietInApp({ type: 'pk_invite', room: 'r1' }), false, 'oda küçültülünce');
  });

  test('yalnız uygulama öndeyken susar', () => {
    const push = readFileSync(resolve(import.meta.dirname, '..', 'src/lib/push.ts'), 'utf8');
    assert.match(push, /const show = AppState\.currentState !== 'active' \|\| !quietInApp\(data\);/);
  });
});
