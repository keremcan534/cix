/// <reference types="node" />
// The release build (R8) renames every class, field and method no rule keeps (plugins/with-android-release-build). Native
// code that looks a class up by its name then finds nothing, logs a line and does nothing: "Ham mikrofon", DJ modu's
// input and the mic let go for other apps never worked in a release APK until Dec 2026 (docs/DENETIM.md). A debug build
// doesn't show it, so every such name in our modules is checked against the rules here.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const APP = resolve(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(APP, p), 'utf8').replace(/\r\n/g, '\n');

/** Class names a rule keeps whole: themselves and every member, as a lookup by name also asks for fields and methods. */
function keptBy(rules: string): (name: string) => boolean {
  const patterns = [...rules.matchAll(/^-keep (?:public )?(?:class|interface) ([\w.$*]+) \{ \*; \}$/gm)].map(
    (m) => new RegExp(`^${m[1].split('**').map((part) => part.split('*').map((s) => s.replace(/[.$]/g, '\\$&')).join('[^.]*')).join('.*')}$`),
  );
  return (name) => patterns.some((p) => p.test(name));
}

/** A class looked up by a name that is put together: what it is when it runs, read by hand. */
const BUILT: Record<string, string[]> = {
  // The frames the voice engine hands to the beauty filter and the masks: livekit.org.webrtc.VideoFrame.
  'frameClass.getName() + "$Buffer"': ['livekit.org.webrtc.VideoFrame$Buffer'],
  'frameClass.getName() + "$I420Buffer"': ['livekit.org.webrtc.VideoFrame$I420Buffer'],
  'name + "$Buffer"': ['livekit.org.webrtc.VideoFrame$Buffer'],
  'name + "$I420Buffer"': ['livekit.org.webrtc.VideoFrame$I420Buffer'],
  'name.substring(0, name.lastIndexOf(\'.\') + 1) + "JavaI420Buffer"': ['livekit.org.webrtc.JavaI420Buffer'],
};

/** The first argument of a call whose opening bracket is just before `from`. */
function firstArgument(src: string, from: number): string {
  let depth = 0;
  let quote = '';
  for (let i = from; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if ((c === ')' || c === ',') && depth === 0) return src.slice(from, i).trim();
    else if (c === ')') depth--;
  }
  return src.slice(from);
}

function lookups(src: string): string[] {
  return [...src.matchAll(/\b(?:forName|loadClass|findClass)\(/g)].flatMap((m) => {
    const arg = firstArgument(src, m.index + m[0].length);
    const literal = /^"([\w.$]+)"$/.exec(arg)?.[1];
    if (literal) return [literal];
    assert.ok(BUILT[arg], `adı burada bilinmeyen bir sınıf aranıyor: ${arg} (BUILT listesine, gerçekte hangi sınıf olduğuyla yaz)`);
    return BUILT[arg];
  });
}

const files = readdirSync(join(APP, 'modules'), { recursive: true, encoding: 'utf8' })
  .map((f) => `modules/${f.replaceAll('\\', '/')}`)
  .filter((f) => /\/android\/src\/main\/.*\.(java|kt)$/.test(f));
const found = files.flatMap((file) => lookups(read(file)).map((name) => ({ file, name })));
const rules = read('plugins/with-android-release-build.js');

describe('yayın derlemesinde adıyla aranan sınıflar', () => {
  test('hepsinin adı ve içi korunur', () => {
    const kept = keptBy(rules);
    const lost = found.filter(({ name }) => !kept(name)).map(({ file, name }) => `${name} (${file})`);
    assert.deepEqual(lost, [], 'plugins/with-android-release-build.js içine -keep satırı gerekir');
    // The search itself works: the features known to look classes up are in it.
    for (const f of ['PhoneNoiseSuppressor.java', 'AiDenoise.java', 'DjInput.java', 'OtherMics.kt', 'MicStartGuard.kt', 'BeautyEffect.java', 'MaskEffect.java']) {
      assert.ok(found.some(({ file }) => file.endsWith(`/${f}`)), f);
    }
  });

  test('ses motorunun içi de: kayıt aygıtı ve kaydedici, aranan nesneden ulaşılır', () => {
    // DjInput, OtherMics and MicStartGuard go on from the module to its recorder's private fields, never by class name.
    const kept = keptBy(rules);
    for (const name of ['livekit.org.webrtc.audio.JavaAudioDeviceModule', 'livekit.org.webrtc.audio.WebRtcAudioRecord', 'livekit.org.webrtc.audio.JavaAudioDeviceModule$AudioRecordErrorCallback']) {
      assert.ok(kept(name), name);
    }
  });

  test('korunmayan bir sınıf yakalanır', () => {
    const before = keptBy(rules.replace(/^-keep class com\.oney\.WebRTCModule\.WebRTCModuleOptions .*$/m, ''));
    assert.equal(before('com.oney.WebRTCModule.WebRTCModuleOptions'), false, 'hatanın olduğu hâl');
    const kept = keptBy('-keep class a.b.** { *; }\n-keep class a.C { *; }\n-keep class a.d.* { *; }\n-keepnames class a.E { *; }\n-keep class a.F\n');
    assert.deepEqual(['a.b.X', 'a.b.c.X$Y', 'a.C', 'a.d.X'].filter((n) => !kept(n)), []);
    assert.deepEqual(['a.CC', 'a.C$D', 'a.d.e.X', 'a.E', 'a.F', 'xa.b.X'].filter(kept), []);
  });

  test('paketlerimizdeki sınıflar hâlâ o adla duruyor', () => {
    // A package update that renames or moves one breaks the lookup as silently as R8 does.
    const roots = ['@livekit/react-native-webrtc', '@livekit/react-native'].map((p) => `node_modules/${p}/android/src/main/java/`);
    const ours = [...new Set(found.map(({ name }) => name))].filter((n) => /^com\.(oney|livekit)\./.test(n));
    assert.ok(ours.length >= 5);
    for (const name of ours) {
      const path = name.replaceAll('.', '/');
      assert.ok(roots.some((r) => ['java', 'kt'].some((ext) => existsSync(join(APP, `${r}${path}.${ext}`)))), name);
    }
    const options = read(`${roots[0]}com/oney/WebRTCModule/WebRTCModuleOptions.java`);
    assert.match(options, /public AudioDeviceModule audioDeviceModule;/);
    assert.match(options, /public static WebRTCModuleOptions getInstance\(\)/);
  });
});

describe('ilk kez gerçekten çalışan özellikler (Aralık 2026)', () => {
  const java = (m: string, f: string) => read(`modules/similar-${m}/android/src/main/java/expo/modules/similar${m.replace('-', '')}/${f}`);

  test('DJ modu kapanınca giriş gerçekten geri verilir', () => {
    // JavaAudioDeviceModule.setPreferredInputDevice(null) throws inside WebRTC (it reads the id of what it is given):
    // the DJ's input stayed picked in every room after. Its recorder takes null.
    const src = java('dj-input', 'DjInput.java');
    assert.match(src, /getDeclaredMethod\("setPreferredDevice", AudioDeviceInfo\.class\)/);
    assert.doesNotMatch(src, /getMethod\("setPreferredInputDevice"/);
    assert.equal(read('src/lib/livekit-engine.ts').match(/preferDjInput\(-1\)/g)?.length, 2, 'kapatınca ve odadan çıkınca');
  });

  test('Android 10’dan eski telefonda telefonun gürültü engelleyicisine dokunulmaz', () => {
    // LiveKit doesn't use it there: once switched on after "Ham mikrofon" it would run next to WebRTC's own in every room.
    assert.match(java('denoise', 'PhoneNoiseSuppressor.java'), /SDK_INT < Build\.VERSION_CODES\.Q\) return false;/);
  });
});
