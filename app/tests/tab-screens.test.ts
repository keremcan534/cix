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
