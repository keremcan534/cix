/// <reference types="node" />
// Şanslı hediyeler in the room (Güncelleme 8; back on 11 Dec 2026 behind the server's switch): a Şanslı send flies from
// the middle and streams its copies out (the owners' sample videos), writes no chat line but counts on its strip from
// its first gift; the odds table opens on a tap. Nothing of it shows unless the server says it is on (GET /api/config
// `luckyGifts`; an older server sends none, which is off), and the app makes up no package, odds or winner.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { BIG_MULT, rollMs, tierOf } from '@/lib/lucky-strip';
import { EMPTY_CONFIG, parseConfig } from '@/lib/remote-config';
import { applyServerLucky, clearLucky, getLucky, luckyShare, setLuckyShare, unavailable } from '@/lib/lucky';

const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');
const room = src('components/room/live-room.tsx');
const body = (name: string) => {
  const i = room.indexOf(`const ${name} = (`);
  assert.ok(i > 0, name);
  return room.slice(i, room.indexOf('\n  };\n', i));
};

describe('Şanslı hediye anahtarı (uygulama)', () => {
  test('yalnız sunucunun gerçek true’su açar; alan yoksa (eski sunucu) kapalı', () => {
    assert.equal(EMPTY_CONFIG.luckyGifts, false);
    assert.equal(parseConfig({}).luckyGifts, false);
    assert.equal(parseConfig({ luckyGifts: 1 }).luckyGifts, false);
    assert.equal(parseConfig({ luckyGifts: 'true' }).luckyGifts, false);
    assert.equal(parseConfig({ luckyGifts: true }).luckyGifts, true);
  });

  test('raf, gönderim ve paketler anahtara bağlı; çevrimdışı sahte paket yok', () => {
    const sheet = src('components/room/gift-sheet.tsx');
    assert.match(sheet, /const luckyShelf = useLuckyOn\(\);/);
    // The shelf only once the server's read says I may (a comment may sit between ? and the condition).
    assert.match(sheet, /s\.key === 'lucky'\s*\?(?:\s*\/\/[^\n]*)*\s*luckyShelf && lucky\.config\.version > 0 && !lucky\.needWealth/);
    assert.match(sheet, /if \(visible && luckyShelf\) void refreshLucky\(\)/);
    const live = src('lib/live/lucky.ts');
    assert.match(live, /return liveMode\(\) && on;/);
    // Off on the server: nothing of it stays on the phone.
    assert.match(live, /if \(r\.active === false \|\| !Array\.isArray\(r\.gifts\) \|\| !r\.gifts\.length\) \{[^}]*clearLucky\(\);/s);
    // The phone never draws: no demo store, no forced result, no made-up records.
    const lucky = src('lib/lucky.ts');
    assert.doesNotMatch(lucky, /Math\.random|sendLuckyBatch|forceNext|DEFAULT_CONFIG/);
    // Only a server room sends; a sample room refuses.
    assert.match(body('sendLuckyGift'), /if \(!real\) \{/);
    assert.match(body('sendLuckyGift'), /blockedFeature\('gifts'\)/);
  });

  test('sunucu cevabı yokken mağaza boş; kapatınca temizlenir', () => {
    clearLucky();
    assert.deepEqual(getLucky().config.gifts, []);
    applyServerLucky({
      version: 3,
      gifts: [{ id: 'lk1', name: 'Şans Yoncası', emoji: '🍀', price: 20, enabled: true, tiers: [{ mult: 0, weight: 100_000 }] }],
      announceFrom: 50,
      open: { lk1: false },
      allowed: true,
    });
    assert.equal(getLucky().config.gifts.length, 1);
    assert.match(unavailable(getLucky().config.gifts[0]) ?? '', /Günlük ödül limiti/);
    clearLucky();
    assert.deepEqual(getLucky().config.gifts, []);
    assert.equal(getLucky().allowed, false);
  });

  test('alıcı payı sunucudan; bozuk değer yok sayılır', () => {
    assert.equal(luckyShare(), 0.1);
    setLuckyShare(2);
    setLuckyShare('0.5');
    assert.equal(luckyShare(), 0.1);
    setLuckyShare(0.15);
    assert.equal(luckyShare(), 0.15);
    setLuckyShare(0.1);
  });
});

describe('Şanslı hediyeler odada', () => {
  test('hediyeler ortadan çıkar; Şanslı kopyaları akıp fotoğrafa konar', () => {
    for (const f of ['showLuckyFrom', 'showLuckySend']) {
      assert.match(body(f), /flyLucky\(/, f);
      assert.doesNotMatch(body(f), /flyGift\(/, f);
    }
    const fly = body('flyLucky');
    assert.match(fly, /const from = giftMiddle\(\);/);
    assert.match(fly, /perch: c === copies - 1/);
    assert.doesNotMatch(fly, /bursts|hold/);
  });

  test('şerit ilk hediyede çıkar, her hediyeyi sayar, gönderim bitince gider', () => {
    const strip = body('luckyStrip');
    assert.match(strip, /const total = \(was\?\.count \?\? 0\) \+ count;/);
    assert.match(strip, /rollMs\(count\) \+ STRIP_HOLD_MS/);
    assert.match(body('showLuckySend'), /luckyStrip\('me', sentTo, first\.giftId, first\.emoji, Math\.max\(\.\.\.each\.values\(\)\)/);
    // Only Şanslı gifts have a strip; a plain gift keeps its chat line.
    assert.doesNotMatch(body('showGift'), /luckyStrip/);
  });

  test('şanslı gönderim sohbete yazı yazmaz; platform geneli kazanç duyurusu yok', () => {
    for (const f of ['showLuckyFrom', 'showLuckySend']) {
      assert.doesNotMatch(body(f), /addMsg\(|announceWin/, f);
      assert.match(body(f), /luckyStrip\(/, f);
    }
  });

  test('sayaç hızı ve renkler', () => {
    assert.equal(rollMs(1), 0);
    assert.ok(rollMs(10) > 500 && rollMs(10) < 1000);
    assert.ok(rollMs(100) < rollMs(250));
    assert.equal(rollMs(5000), 2600);
    assert.notDeepEqual(tierOf(1, false).colors, tierOf(10, false).colors);
    assert.notDeepEqual(tierOf(49, false).colors, tierOf(50, false).colors);
    assert.deepEqual(tierOf(3, true), tierOf(999, true));
    assert.ok(BIG_MULT > 1);
  });
});

// Şanslı rafında olasılık tablosu (owners, 22 Nov 2026): it opens on a tap, from "Olasılıklar" over it or under the send
// button (store rules want the odds before the purchase).
describe('Şanslı olasılık tablosu', () => {
  const sheet = src('components/room/gift-sheet.tsx');
  test('kendiliğinden açık değil; dokununca açılır', () => {
    assert.match(sheet, /useState<'odds' \| 'history' \| null>\(null\)/);
    assert.match(sheet, /onView=\{\(v\) => setLuckyView\(\(cur\) => \(cur === v \? null : v\)\)\}/);
  });
  test('gönder düğmesinin altındaki "Olasılıklar" bağlantısı duruyor', () => {
    assert.match(sheet, /<Pressable onPress=\{showOdds\}[^>]*accessibilityLabel=\{`\$\{footer\.text\}\. Olasılık tablosunu göster`\}/);
    assert.match(sheet, /setLuckyView\('odds'\);/);
  });
});
