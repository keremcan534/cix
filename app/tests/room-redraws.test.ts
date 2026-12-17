/// <reference types="node" />
// The room screen's smoothness and two small slips found with it (docs/DENETIM.md › Akıcılık, 5 Aralık 2026): a gift,
// someone coming in or a look that arrives draws only what it changes, not the whole room and every chat line; a
// minimized room keeps no entrances for later; the person card's lock locks the mic the person is on. The screens
// can't be drawn here (no React Native in these tests), so the shape that keeps them still is checked in their source,
// next to the pure parts' own tests (room-contrib topThreeKey, room-rocket sameRocket, rank rankLookOf, room-mention).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const room = src('components/room/live-room.tsx');
/** The part of `text` from `start` to the first `end` after it. */
const part = (text: string, start: string, end: string) => {
  const at = text.indexOf(start);
  assert.ok(at >= 0, `bulunamadı: ${start}`);
  const stop = text.indexOf(end, at + start.length);
  assert.ok(stop > at, `sonu bulunamadı: ${end}`);
  return text.slice(at, stop);
};
const count = (text: string, what: string) => text.split(what).length - 1;

describe('Oda: hediye bütün odayı çizmez', () => {
  test('hediye kaydı ve kimin ne gönderdiği odanın hücrelerinde; odanın kendi durumu değil', () => {
    assert.doesNotMatch(room, /setGiftLog|setContrib|useState<GiftLogRow/);
    assert.match(room, /log: newCell<GiftLogRow\[\]>\(\[\]\)/);
    assert.match(room, /gifts\.log\.set\(/);
    assert.match(room, /gifts\.sent\.set\(/);
  });

  test('üst çubuğun ilk üçü, roket ve sıralama hediyeyi hücreden dinler; oda kartı ve Katkı sıralaması açıkken okur', () => {
    assert.match(room, /useRoomTop\(id, real && unlocked, gifts\.log\)/);
    assert.match(room, /gifts: gifts\.log, onNews/);
    // The demo's three are one value: a gift that doesn't change them draws nothing.
    assert.match(room, /useCell\(gifts\.sent, real \? noTop : topThreeKey\)/);
    const card = src('components/room/owner.tsx');
    assert.match(card, /useCell\(gifts\.sent, visible && owner && !live \?/);
    assert.match(card, /useCell\(gifts\.log, visible \? allLog : noLog\)/);
    const board = src('components/room/contrib-board.tsx');
    assert.match(board, /useCell\(gifts\.sent, demoOpen \? allSent : noSent\)/);
    assert.match(board, /useRoomContrib\(roomId, side, period, visible && real && !locked, gifts\.log\)/);
  });

  test('sunucudan okunan ilk üç ve roket yalnız değişince odayı çizer; hediyeden sonraki okuma odayı çizmeden başlar', () => {
    const top = src('lib/live/room-contrib.ts');
    assert.doesNotMatch(top, /bump/);
    assert.match(top, /if \(look === shown\.current\) return;/);
    const topHook = part(top, 'export function useRoomTop', '\n}\n');
    assert.doesNotMatch(topHook, /setRound/, 'hediyeden sonraki okuma bir durum değişikliğiyle başlamaz');
    // The bar draws its own copy, which only its reads write: the open board's reads of the same list don't change it
    // behind the room's back (tests/live-room-contrib.test.ts runs it).
    assert.match(topHook, /const key = topKey\(roomId\);/);
    assert.match(topHook, /return enabled \? topOf\(kept\.get\(key\)\) : \[\];/);
    const rocket = src('lib/live/room-rocket.ts');
    assert.doesNotMatch(rocket, /bump/);
    assert.match(rocket, /sameRocket\(had\.rocket, rocket\) \? had/);
  });
});

describe('Oda: sohbet', () => {
  test('satır yazanın görünüşünü değer olarak alır: bir görünüş okununca ya da biri girince satırlar yeniden çizilmez', () => {
    const line = part(src('components/room/parts.tsx'), 'export const ChatLine = memo(', '} & LinePeople) {');
    assert.doesNotMatch(line, /bubbleOf|rankOf/);
    const render = part(room, 'const renderChat = useCallback(', '\n  );\n');
    assert.match(render, /bubbleId=\{bubbleOf\(item\.userId\)\}/);
    assert.match(render, /rank=\{item\.userId \? rankLookFor\(item\.userId\) : null\}/);
    // Only a line with an "@" gets the room's names.
    assert.match(render, /mentionNames=\{item\.text\.includes\('@'\) \? roomNames : undefined\}/);
    // Someone moving from the Balkon to a mic is no new list of names.
    assert.match(part(room, 'const roomNamesKey = ', ";\n"), /\.sort\(\)\s*\.join\('\\n'\)/);
  });

  test('oda başka bir şey için çizilince sohbetin üç listesi ve satırları çizilmez', () => {
    assert.match(src('components/room/room-air.tsx'), /export const RoomFeed = memo\(function RoomFeed/);
    const stage = src('components/room/fit-stage.tsx');
    assert.match(stage, /const onBasis = useCallback\(/);
    assert.match(stage, /useMemo\(\(\) => chat\(onBasis\), \[chat, onBasis\]\)/);
    const list = part(src('components/room/chat-feed.tsx'), '<FlatList\n', '/>');
    assert.match(list, /strictMode/);
    // Every prop a kept value: no function or object made while drawing.
    assert.doesNotMatch(list, /=\{\(|=\{\{/);
    assert.match(room, /onTouch=\{emojiOpen \? closeEmoji : undefined\}/);
  });

  test('yeni satır yalnız açık sekmenin listesinde çizilir; kapalı sekme açılınca yetişir', () => {
    const feed = src('components/room/chat-feed.tsx');
    const list = part(feed, 'function FeedList(', '\nconst s = tonedSheet(');
    assert.match(list, /if \(active && kept !== data\) setKept\(data\);/);
    assert.match(list, /const rows = active \? data : kept;/);
    assert.match(part(list, '<FlatList\n', '/>'), /data=\{rows\}/);
    // Nothing else in the list reads the open tab's lines while it is closed.
    assert.doesNotMatch(list, /[^.]data(\.length|\.findIndex|\[0\])/);
  });
});

describe('Oda: girişler', () => {
  test('küçültülmüş ya da arkadaki oda giriş gösterisi biriktirmez; dönünce eski giriş ve videosu oynamaz', () => {
    assert.match(part(room, 'const queueEntry = ', '};'), /if \(visibleRef\.current\) setEntries/);
    // Mine too, a second after I come in: minimized or in the background by then, it isn't kept for the way back.
    assert.match(part(room, 'const t = setTimeout(() => {', '}, MY_ENTRY_DELAY_MS);'), /if \(visibleRef\.current\) setEntries\(\(l\) => pushEntry\(l, \{ id: 'mine'/);
    // Every entrance goes through one of those checks (the demo's has its own, the bonded pair's reads `visible`).
    const pushes = room.split('\n').filter((l) => /setEntries\(.*pushEntry\(/.test(l));
    assert.ok(pushes.length > 0);
    for (const l of pushes) assert.match(l, /visibleRef\.current|shows\.reduce|l\.now \? l/, l.trim());
    // The bonded pair's entrance is worked out while drawing: there it reads `visible`, not the ref.
    assert.match(room, /if \(!invisible && entryOn && visible\) \{/);
    const arrival = part(room, 'const playEntry = () => {', 'const asked = nowMs();');
    assert.match(arrival, /if \(gone\.current\) return;/);
    // No tune and no once-a-minute use while the room isn't on screen.
    assert.ok(arrival.indexOf('!visibleRef.current') < arrival.indexOf('playEntryMusic('), 'müzik görünürlükten sonra');
    assert.ok(arrival.indexOf('!visibleRef.current') < arrival.indexOf('entryShownAt.set('), 'dakika kuralı görünürlükten sonra');
  });

  test('odadan çıkınca girişin zamanlayıcıları satır yazmaz, müzik çalmaz', () => {
    assert.match(room, /if \(lined \|\| gone\.current\) return;/);
    assert.match(part(room, 'const gone = useRef(false);', '}, []);'), /gone\.current = true;/);
  });
});

describe('Oda: kişi kartından Yönet', () => {
  test('Mikrofonu kilitle, kart açıldığındaki koltuğu değil kişinin şimdi oturduğu mikrofonu kilitler', () => {
    const lock = part(room, "label: 'Mikrofonu kilitle',\n            icon: 'lock-closed-outline',", "key: 'kick'");
    assert.doesNotMatch(lock, /toggleLock\(index, true\)/);
    assert.match(lock, /const at = seatNow\(uid\);/);
    assert.match(lock, /toggleLock\(at, true\)/);
    assert.match(lock, /showAlert\('Mikrofonda değil'/);
    // "Yönet" opens at the mic they are on when it is pressed.
    assert.match(part(room, 'const openManage = () => {', '};'), /seatNow\(uid\)/);
  });
});

describe('Giriş kutusu (kişi kartı)', () => {
  test('hareketler bir kez kurulur: kart her çizildiğinde 37 yeni animasyon yapılmaz', () => {
    const box = src('components/room/entry-box.tsx');
    const banner = part(box, 'function MiniBanner(', '\nconst s = tonedSheet(');
    const made = part(banner, 'const moves = useMemo(() => {', '}, [t, size, w, face, flip]);');
    assert.ok(count(made, '.interpolate(') > 0);
    assert.equal(count(banner, '.interpolate('), count(made, '.interpolate('), 'her interpolate useMemo içinde');
  });
});

describe('Oda: konuşma halkaları React çizimi yapmaz (17 Aralık 2026, sesli oda ölçümü)', () => {
  test('ses seviyesi ve konuşma animasyonları bitince halkayı React\'te yeniden çizdirmez', () => {
    // React Native draws an animated view again in React when its native animation ends or is cut short, unless the
    // animation is started as a loop's step: a commit per speaker per level report.
    const level = src('lib/live/voice-level.ts');
    const timings = level.split('Animated.timing(').slice(1);
    assert.ok(timings.length >= 2);
    for (const t of timings) assert.match(t.slice(0, t.indexOf(';')), /\.start\(undefined, NATIVE\)$/, t.slice(0, 80));
  });

  test('koltuk, konuşanın her başlayıp susmasında çizilmez: halka bir süre kalır, telefonda açılıp kapanır', () => {
    const seat = part(src('components/room/parts.tsx'), 'function SeatView(', '\nexport const Seat = memo(');
    assert.doesNotMatch(seat, /useTalking\(/);
    assert.match(seat, /const ring = useRingShown\(talkers, userId\);/);
    assert.match(seat, /const talkLayer = useMemo\(\(\) => \[StyleSheet\.absoluteFill, \{ opacity: talk \}\], \[talk\]\);/);
    // Every ring the seat draws is under the talking layer.
    assert.equal(count(seat, '<VoiceWave '), count(seat, '<Animated.View pointerEvents="none" style={talkLayer}>'));
    assert.match(room, /useState\(\(\) => newTalkers\(reportTalking\)\)/);
  });
});
