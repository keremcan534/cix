import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';

import { FREEZE_MS, MOST, TICK_MS, moved, newWatch, ring, type Watch } from '@/lib/freeze-watch';

const at = (w: Watch, times: number[], front = true) => {
  const out: number[] = [];
  for (const t of times) {
    const r = ring(w, t, front);
    w = r.watch;
    if (r.froze) out.push(r.froze);
  }
  return { w, out };
};

describe('donma kaydı (iPhone deneme sürümü)', () => {
  test('zamanında çalan saat ve kısa gecikme donma sayılmaz', () => {
    assert.deepEqual(at(newWatch(), [1000, 1500, 2000, 2000 + TICK_MS + FREEZE_MS - 1, 4000, 4500]).out, []);
  });
  test('uzun duraklama bir kez, süresiyle bildirilir', () => {
    assert.deepEqual(at(newWatch(), [1000, 1500, 5000, 5500, 6000]).out, [3000]);
  });
  test('arka planda duran saat donma değildir (dönüş haberi geç kalsa da)', () => {
    const a = at(newWatch(), [1000, 1500, 60_000]); // the ring comes before the app says it is back
    assert.deepEqual(a.out, []);
    assert.deepEqual(at(moved(a.w), [60_500, 61_000]).out, []);
    assert.deepEqual(at(newWatch(), [1000, 9000, 20_000], false).out, []);
  });
  test('sürekli donan telefon en fazla belli sayıda bildirir', () => {
    assert.equal(at(newWatch(), Array.from({ length: 100 }, (_, i) => 1000 + i * 5000)).out.length, MOST);
  });
  test('mağaza derlemesinde yalnız istenince, imzasız iPhone sürümünde hep açık; ekran adı kimlik taşımaz, telefonun ağ kayıtları gitmez', () => {
    const src = (f: string) => readFileSync(resolve(import.meta.dirname, '..', f), 'utf8');
    const flow = src('../.github/workflows/testflight.yml');
    assert.match(flow, /donma_kaydi:\s+description: [^\n]+\s+type: boolean\s+default: false/);
    assert.match(flow, /EXPO_PUBLIC_SENTRY_DSN: \$\{\{ inputs\.donma_kaydi && vars\.SENTRY_DSN_IOS \|\| '' \}\}/);
    assert.match(src('../.github/workflows/ios.yml'), /EXPO_PUBLIC_SENTRY_DSN: \$\{\{ vars\.SENTRY_DSN_IOS \}\}/);
    const r = src('src/lib/reporting.ts');
    assert.match(r, /appHangTimeoutInterval: FREEZE_MS \/ 1000/);
    assert.match(r, /enableNetworkBreadcrumbs: false/);
    const where = src('src/components/report-where.tsx');
    assert.match(where, /useSegments\(\)/);
    assert.doesNotMatch(where, /usePathname/);
  });
});
