/// <reference types="node" />
// React Native makes Android views ahead of time from a queue that is emptied once a frame. A view that is shown and then
// flattened before that frame is written down as made although it is gone; the next time it is needed its creation is skipped and
// Android drops the whole app (29 Dec 2026: sign-up, then Anlar; the tab bar's own icon. docs/CIZIM_HATASI.md). The plugin turns
// the making ahead off.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const APP = resolve(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(APP, p), 'utf8').replace(/\r\n/g, '\n');
const RN = 'node_modules/react-native/ReactAndroid/src/main/';
const FLAGS = `${RN}java/com/facebook/react/internal/featureflags/`;
const { withoutPreallocation } = createRequire(import.meta.url)('../plugins/with-view-preallocation-off.js') as { withoutPreallocation: (s: string) => string };

const MAIN = `class MainApplication : Application(), ReactApplication {
  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }
}`;

describe('Android görünümleri önceden oluşturmaz', () => {
  test('eklenti uygulamada kayıtlı', () => {
    const { plugins } = JSON.parse(read('app.json')).expo as { plugins: unknown[] };
    assert.ok(plugins.includes('./plugins/with-view-preallocation-off'));
  });

  test('ayar React Native yüklendikten hemen sonra, ekranlardan önce verilir; ikinci kez eklenmez', () => {
    const out = withoutPreallocation(MAIN);
    const [load, off, rest] = ['loadReactNative(this)', 'disableViewPreallocationAndroid(): Boolean = true', 'ApplicationLifecycleDispatcher'].map((x) => out.indexOf(x));
    assert.ok(load > 0 && off > load && rest > off);
    assert.equal(withoutPreallocation(out), out);
  });

  test('beklenen satır yoksa derleme durur, sessizce atlanmaz', () => {
    assert.throws(() => withoutPreallocation(MAIN.replace('loadReactNative(this)', '')), /with-view-preallocation-off/);
  });

  // The plugin puts its own set of switches in place of React Native's stable one, so the two must stay the same but for this one.
  test('React Native’in öbür ayarları değişmez', () => {
    assert.match(read(`${FLAGS}ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android.kt`), /Stable_Android\(\) :\s+ReactNativeNewArchitectureFeatureFlagsDefaults\(\)\s*$/);
    assert.match(read(`${FLAGS}ReactNativeNewArchitectureFeatureFlagsDefaults.kt`), /public open class/);
    assert.match(read(`${FLAGS}ReactNativeFeatureFlagsProvider.kt`), /fun disableViewPreallocationAndroid\(\): Boolean/);
    assert.match(withoutPreallocation(MAIN), /object : com\.facebook\.react\.internal\.featureflags\.ReactNativeNewArchitectureFeatureFlagsDefaults\(\)/);
  });

  // Fails on the upgrade that brings the fix (react-native 60019: a mounted view is skipped): then the plugin can go.
  test('React Native bunu kendisi düzeltince eklenti kaldırılır', () => {
    const cpp = read(`${RN}jni/react/fabric/FabricMountingManager.cpp`);
    const drain = cpp.slice(cpp.indexOf('::drainPreallocateViewsQueue()'), cpp.indexOf('::destroyUnmountedShadowNode('));
    assert.ok(drain.length > 100);
    assert.doesNotMatch(drain, /hasBeenMounted\(\)/, 'React Native düzeltmesi geldi: with-view-preallocation-off kaldırılabilir (docs/CIZIM_HATASI.md)');
  });
});
