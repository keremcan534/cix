/// <reference types="node" />
// The tab screens stay mounted behind each other (Expo Router SDK 58 freezes none of them): what a tab does on its own
// runs on while another tab, a room or a full-screen window is in front, and a link's mark stays on the tab after it
// was used. These read the screens' source, as the screens can't be rendered under Node.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SRC = resolve(import.meta.dirname, '../src');
const TABS = join(SRC, 'app/(tabs)');
const read = (path: string) => readFileSync(join(SRC, path), 'utf8');
/** Each `useEffect(() => { … }, [deps])` of a file: its body and its dependencies. */
const effects = (src: string) => [...src.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\}, \[([^\]]*)\]\);/g)].map((m) => ({ body: m[1], deps: m[2].split(',').map((d) => d.trim()) }));

describe('Bağlantıyla açılan sekmeler', () => {
  // Ben › Arkadaşlar opened Mesajlar on Arkadaşlarım once: back on Ben after moving to another list, the same tap found
  // `tab=friends` still on Mesajlar and changed nothing. A second notice about the same event left Etkinlik Merkezi shut.
  test('sekme okuduğu işareti kullanınca siler: aynı bağlantı ikinci kez de açar', () => {
    const files = readdirSync(TABS).filter((f) => f.endsWith('.tsx') && !f.startsWith('_'));
    const kept: string[] = [];
    for (const f of files) {
      const src = readFileSync(join(TABS, f), 'utf8');
      for (const m of src.matchAll(/useLocalSearchParams<\{([^}]*)\}>/g)) {
        for (const [, name] of m[1].matchAll(/(\w+)\??:/g)) {
          if (!src.includes(`router.setParams({ ${name}: undefined })`) && !src.includes(`navigation.setParams({ ${name}: undefined })`)) kept.push(`${f}: ${name}`);
        }
      }
    }
    assert.deepEqual(kept, []);
  });

  // A shared event link can start the app: Odalar's first effect runs before the navigators' own, when router.setParams
  // finds no screen in front yet and does nothing. The screen's own navigation queues the change for its own route.
  test('Odalar etkinlik işaretini kendi yolundan siler', () => {
    const src = read('app/(tabs)/index.tsx');
    assert.match(src, /import \{ [^}]*\buseNavigation\b[^}]* \} from 'expo-router';/);
    assert.match(src, /const navigation = useNavigation\b/);
    assert.match(src, /navigation\.setParams\(\{ etkinlik: undefined \}\);\s*\}, \[etkinlik, navigation\]\);/);
  });
});

describe('Görünmeyen Odalar', () => {
  // The banners went on turning under another tab or a room, and each banner that came round was posted as seen: every
  // person counted as a view of every banner in Banner Yönetimi's figures.
  test('bannerlar görünmezken kaymaz ve yalnız görünen banner görülmüş sayılır', () => {
    const src = read('components/room-banners.tsx');
    assert.match(src, /import \{ useInSight \} from '@\/lib\/motion-scope';/);
    assert.match(src, /const inSight = useInSight\(\);/);
    const all = effects(src);
    const turn = all.find((e) => e.body.includes('scrollTo({ x: ((index + 1) % count) * step'));
    assert.ok(turn, 'kaydırma zamanlayıcısı bulunamadı');
    assert.match(turn.body, /^\s*if \([^)]*!inSight[^)]*\) return;/, 'görünmezken kaydırma durmuyor');
    assert.ok(turn.deps.includes('inSight'));
    const seen = all.find((e) => e.body.includes('bannerSeen('));
    assert.ok(seen, 'görüldü bildirimi bulunamadı');
    assert.match(seen.body, /if \(shownBanner && inSight\) bannerSeen\(shownBanner\);/, 'görünmezken de görüldü sayılıyor');
    assert.deepEqual(seen.deps, ['shownBanner', 'inSight']);
  });
});

describe('Anlar akışı', () => {
  // A moment's photo (1280 px) was decoded whole on Android in a box about a third of its size, and the feed kept ten
  // screens of cards each way drawn (the default), every one drawn again at each like.
  test('fotoğraf çizildiği boyda açılır, liste yakınındakileri tutar', () => {
    const src = read('app/(tabs)/anlar.tsx');
    const photo = read('components/moments/moment-card.tsx').match(/<Image source=\{\{ uri: moment\.image \}\}[^>]*\/>/)?.[0];
    assert.ok(photo, 'anın fotoğrafı bulunamadı');
    assert.match(photo, /resizeMethod="resize"/);
    const lists = [...src.matchAll(/<FlatList\b([\s\S]*?)renderItem=/g)].map((m) => m[1]);
    assert.equal(lists.length, 2, 'demo ve canlı akış');
    for (const l of lists) assert.match(l, /windowSize=\{7\}/);
  });
});

describe('Ben sekmesi', () => {
  // The "Odam" line read the whole room list every 6 s while Ben was open (lib/live useServerRooms): 50 reads of the
  // busiest list in 5 minutes for one line, even with the line hidden. Reading it only on focus then left the line's
  // count stale after the phone was locked on Ben: coming back from the background is no navigation focus.
  test('oda listesini 6 saniyede bir okumaz; Odam satırı varsa sekme açılınca ve uygulamaya dönünce okur', () => {
    const src = read('app/(tabs)/profil.tsx');
    assert.doesNotMatch(src, /useServerRooms\(\)/);
    assert.match(src, /const serverRooms = useServerRoomList\(\);/);
    assert.match(src, /const showsRoom = live && myRoom\.profileVisible;/);
    assert.match(src, /import \{ everyWhileActive \} from '@\/lib\/live\/while-active';/);
    assert.match(
      src,
      /useFocusEffect\(\s*useCallback\(\(\) => \{\s*if \(!showsRoom\) return;\s*reloadServerRooms\(\);\s*return everyWhileActive\(reloadServerRooms, OWN_ROOM_EVERY_MS\);\s*\}, \[showsRoom\]\),?\s*\);/,
      'Odam satırı yalnız sekme açılınca okunuyor; uygulamaya dönüş okumuyor',
    );
    const minutes = Number(src.match(/const OWN_ROOM_EVERY_MS = (\d+) \* 60_000;/)?.[1]);
    assert.ok(minutes >= 1, 'Odam satırı dakikada birden sık okunuyor');
  });
});

describe('Varsayılan oda kapağı', () => {
  // A room without its own cover shows one of the app's sea scenes (900 x 1600, 5.5 MB decoded whole). The lists draw
  // it in an 84 dp box, and Android decodes a bundled picture whole unless told to resize it: the room list held up to
  // seven whole scenes (emulator, Dec 2026, docs/DENETIM.md › Bellek).
  test('uygulamanın kendi sahnesi de çizildiği boyda açılır', () => {
    const src = read('components/photo.tsx');
    const fallback = src.match(/if \(kind === 'cover'\) return (<Image\b[^>]*\/>)/)?.[1];
    assert.ok(fallback, 'kapağın yedek resmi bulunamadı');
    assert.match(fallback, /source=\{pick\(seed\)\}/);
    assert.match(fallback, /resizeMethod="resize"/);
  });
});
