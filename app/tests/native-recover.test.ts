/// <reference types="node" />
// A drawing error in Android's own code makes React Native drop the whole app, and Expo's host hands the error to
// expo-updates, which says nothing: only the splash colour stayed on screen, with no crash report (28 Dec 2026, Kazanç
// Detayları; docs/CIZIM_HATASI.md). modules/similar-recover hears the same error. Its Kotlin is read as text here; it
// was run on a virtual phone.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const APP = resolve(import.meta.dirname, '..');
const read = (p: string) => (existsSync(join(APP, p)) ? readFileSync(join(APP, p), 'utf8').replace(/\r\n/g, '\n') : '');
const KT = 'modules/similar-recover/android/src/main/java/expo/modules/similarrecover/';
const pkg = read(`${KT}RecoverPackage.kt`);
const recover = read(`${KT}Recover.kt`);
const screen = read(`${KT}RecoverActivity.kt`);
const manifest = read('modules/similar-recover/android/src/main/AndroidManifest.xml');

describe('Android çizim hatası uygulamayı boş ekranda bırakmaz', () => {
  test('hata Expo’nun aynı kancasından duyulur; geliştirirken karışmaz', () => {
    // Autolinking takes a *Package.kt that imports this very interface; without the line the module is silently left out.
    assert.match(pkg, /^import expo\.modules\.core\.interfaces\.Package$/m);
    assert.match(pkg, /onReactInstanceException\(useDeveloperSupport: Boolean, exception: Exception\)/);
    assert.match(pkg, /if \(!useDeveloperSupport\) Recover\.onError\(/);
    // The hook is still the one Expo calls.
    assert.match(read('node_modules/expo/android/src/main/java/expo/modules/ExpoReactHostFactory.kt'), /handler\.onReactInstanceException\(/);
  });

  test('hata yutulmaz: telefonun kendi çökme yoluna verilir (Play, Sentry), ekran ondan önce istenir', () => {
    const body = recover.slice(recover.indexOf('fun onError('));
    const opens = body.indexOf('startActivity(');
    const gives = body.indexOf('uncaughtException(');
    assert.ok(opens > 0 && gives > opens);
    assert.match(body, /Log\.e\(/);
  });

  test('yalnız uygulama ekrandayken yeniden açılır', () => {
    assert.match(recover, /importance == .*IMPORTANCE_FOREGROUND\b/);
  });

  test('bir kez kendi açılır, art arda hatada ekran gösterir', () => {
    // The stamp is on the phone's storage before the restart; when it can't be written, no restart by itself.
    assert.match(recover, /\.commit\(\)/);
    assert.doesNotMatch(recover, /\.apply\(\)/);
    assert.match(recover, /const val QUIET_MS = 10 \* 60_000L/);
    assert.match(recover, /now - last !in 0 until QUIET_MS/);
  });

  test('ayrı süreçte durur, dışarıdan açılamaz', () => {
    assert.match(manifest, /android:name="expo\.modules\.similarrecover\.RecoverActivity"/);
    assert.match(manifest, /android:process=":toparla"/);
    assert.match(manifest, /android:exported="false"/);
    assert.match(manifest, /android:excludeFromRecents="true"/);
    // The app opens again only after its old process is gone.
    assert.ok(screen.indexOf('gone(') > 0 && screen.indexOf('killProcess(') > 0);
  });

  test('eski sürecin bittiği çekirdeğe sorularak anlaşılır', () => {
    // Android leaves a crashing process out of runningAppProcesses while it still lives (its "keeps stopping" window holds
    // it): the app was then opened inside the dying process and hung. /proc hides
    // a release build's process from its own app too (both seen on the virtual phone, 28 Dec 2026).
    assert.doesNotMatch(screen, /runningAppProcesses|\/proc\//);
    assert.match(screen, /Os\.kill\(pid, 0\)/);
    // Both ways end what is left of it, which also takes the system's window off our screen.
    assert.match(screen, /setContentView\(column\(ProgressBar\(this\)\)\)\n\s+whenGone \{ open\(\) \}/);
    assert.match(screen, /setContentView\(message\(\)\)\n\s+whenGone \{\}/);
  });

  test('ekranın sözleri üç dilde', () => {
    assert.equal(screen.match(/\bpick\(\s*"[^"]+",\s*"[^"]+",\s*"[^"]+",?\s*\)/g)?.length, 3);
  });

  test('ses ayarlarına dokunmaz', () => {
    assert.doesNotMatch(pkg + recover + screen, /AudioManager|WebRTC|livekit/i);
  });

  test('ayrı süreçte uygulamanın kendisi kurulmaz', () => {
    const plugins = JSON.parse(read('app.json')).expo.plugins as unknown[];
    assert.ok(plugins.includes('./plugins/with-recover'));
    const { withEarlyReturn } = createRequire(import.meta.url)('../plugins/with-recover.js');
    const before = 'class MainApplication {\n  override fun onCreate() {\n    super.onCreate()\n    loadReactNative(this)\n  }\n}\n';
    const after = withEarlyReturn(before);
    assert.match(after, /super\.onCreate\(\)\n {4}if \(expo\.modules\.similarrecover\.Recover\.isOwnProcess\(\)\) return\n {4}loadReactNative/);
    assert.equal(withEarlyReturn(after), after);
    assert.throws(() => withEarlyReturn('class MainApplication'), /with-recover/);
  });
});
