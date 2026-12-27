/// <reference types="node" />
// iPhone's row swipes (components/swipe-row, owners, 24 Dec 2026: "ios'a özel kaydırarak silme"; 26 Dec 2026: what a
// long press did on a row there is behind the swipe, as in WhatsApp), the swipe to answer (components/swipe-reply), and
// the sheet that opens from another sheet's row there (lib/sheet-gap useSheetBeside).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { REPLY_AT, replyAt, swipeAt, swipeRest, swipeWidth } from '@/lib/swipe-row-core';

const root = resolve(import.meta.dirname, '..', 'src');
const src = (f: string) => readFileSync(join(root, f), 'utf8');
const L = 100; // left-hand buttons
const T = 160; // right-hand buttons

describe('iPhone: satır kaydırma', () => {
  test('simgeli düğme dar, yalnız yazılı düğme geniş', () => {
    assert.equal(swipeWidth([]), 0);
    assert.equal(swipeWidth([{ icon: 'trash' }, { icon: 'pin' }]), 156);
    assert.equal(swipeWidth([{}]), 104);
  });

  test('satır parmakla gider, düğmelerden öteye zor gider', () => {
    assert.equal(swipeAt(0, -40, L, T), -40);
    assert.equal(swipeAt(0, 40, L, T), 40);
    assert.equal(swipeAt(0, -T - 40, L, T), -T - 10);
    assert.equal(swipeAt(0, L + 40, L, T), L + 10);
  });

  test('düğmesi olmayan yana gitmez', () => {
    assert.equal(swipeAt(0, 40, 0, T), 0);
    assert.equal(swipeAt(0, -40, L, 0), 0);
    assert.equal(swipeRest(0, 90, 2, 0, T), 0);
    assert.equal(swipeRest(0, -90, -2, L, 0), 0);
  });

  test('açık satır geri çekilince kapanır, öbür yana açılmaz', () => {
    assert.equal(swipeAt(-T, 30, L, T), -T + 30);
    assert.equal(swipeAt(-T, T + 80, L, T), 0);
    assert.equal(swipeRest(-T, T + 80, 2, L, T), 0);
    assert.equal(swipeAt(L, -L - 80, L, T), 0);
    assert.equal(swipeRest(L, -L - 80, -2, L, T), 0);
  });

  test('yarıyı geçince ya da hızlı kaydırınca açık kalır', () => {
    assert.equal(swipeRest(0, -T / 2 - 1, 0, L, T), -T);
    assert.equal(swipeRest(0, -T / 2 + 1, 0, L, T), 0);
    assert.equal(swipeRest(0, L / 2 + 1, 0, L, T), L);
    assert.equal(swipeRest(0, -20, -1, L, T), -T);
    assert.equal(swipeRest(0, 20, 1, L, T), L);
    assert.equal(swipeRest(-T, 20, 1, L, T), 0);
    assert.equal(swipeRest(-T, 5, 0, L, T), -T);
  });

  test('yalnız iPhone’da; kaydırmak tek başına bir şey yapmaz, düğmeye basılır', () => {
    const row = src('components/swipe-row.tsx');
    assert.match(row, /export const ROWS_SWIPE = Platform\.OS === 'ios';/);
    assert.match(row, /if \(!ROWS_SWIPE \|\| \(!trailing\.length && !leading\.length\)\) return <>\{children\}<\/>;/);
    assert.doesNotMatch(row.slice(row.indexOf('class RowDrag'), row.indexOf('function Swiping')), /onPress/);
  });

  test('sohbet: sola Diğer ve Sil, sağa Okundu ve Sabitle', () => {
    const chats = src('app/(tabs)/mesajlar.tsx');
    assert.match(chats, /<SwipeRow trailing=\{trailing\} leading=\{leading\}>/);
    const at = (s: string) => {
      const i = chats.indexOf(s);
      assert.ok(i > 0, s);
      return i;
    };
    assert.ok(at("label: 'Diğer', icon") < at("label: 'Sil', icon: 'trash', tone: 'red'"));
    assert.ok(at("label: 'Okundu', icon") < at("'Sabitlemeyi kaldır' : 'Sabitle', icon: pinned"));
  });

  test('oda yöneticileri, DJ’ler ve giriş yasakları kaydırılır', () => {
    const room = src('components/room/live-room.tsx');
    for (const l of ['Yöneticilikten al', 'DJ’likten al', 'Yasağı kaldır']) assert.ok(room.includes(`{ label: '${l}', onPress: `), l);
  });

  // A list row's long press is Android's: a new one needs its swipe on iPhone. What keeps it on both phones does so on
  // iPhone's own apps too: messages (and their writer's photo, which a hold names: owners, 27 Dec 2026), and a gift in the grid.
  test('iPhone’da satırın basılı tutması yok', () => {
    const both = ['components/chat-thread.tsx', 'components/dm-voice.tsx', 'components/family-chat-live.tsx', 'components/agency-chat-live.tsx', 'components/room/gift-sheet.tsx'];
    for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' }).map((x) => x.replaceAll('\\', '/'))) {
      if (!f.endsWith('.tsx') || both.includes(f)) continue;
      for (const [line] of src(f).matchAll(/<(?:Pressable|\w*Touchable\w*)[^]*?onLongPress=\{.*/g)) {
        const press = line.slice(line.lastIndexOf('onLongPress='));
        assert.match(press, /ROWS_SWIPE/, `${f}: ${press.slice(0, 80)}`);
      }
    }
  });

  test('kişiye dokununca açılan pencere, ayarların geri açılmasıyla çakışmaz', () => {
    const room = src('components/room/live-room.tsx');
    assert.match(room, /= useSheetBeside</);
    assert.doesNotMatch(room, /setSheet\(null\), backToMenu\(\)/);
  });
});

describe('iPhone: sağa kaydırınca yanıtla', () => {
  test('mesaj yalnız sağa gider, sınırdan sonra ağırlaşır', () => {
    assert.equal(replyAt(-30), 0);
    assert.equal(replyAt(30), 30);
    assert.equal(replyAt(REPLY_AT + 50), REPLY_AT + 10);
  });

  test('yanıtlanamayan mesaj kaymaz', () => {
    assert.match(src('components/swipe-reply.tsx'), /if \(!ROWS_SWIPE \|\| !onReply\) return <>\{children\}<\/>;/);
    assert.match(src('components/chat-thread.tsx'), /const reply = answerable \? \(\) => acts\.reply\(item\) : undefined;/);
    assert.match(src('components/family-chat-live.tsx'), /includes\('reply'\) \? setReplyTo : undefined/);
  });

  // Since iOS 26 a swipe to the right anywhere goes back; it would close the chat instead of answering.
  test('kaydırmalı ekranlarda geri dönüş yalnız ekranın kenarından', () => {
    const layout = src('app/_layout.tsx');
    assert.match(layout, /const EDGE_BACK = \{ fullScreenGestureEnabled: false \}/);
    for (const n of ['sohbet/[id]', 'kabile/sohbet', 'aile', 'koruma/index', 'ayarlar', 'vip', 'siralama', 'magaza', 'oda-seviye'])
      assert.ok(layout.includes(`<Stack.Screen name="${n}" options={EDGE_BACK} />`), n);
  });
});
