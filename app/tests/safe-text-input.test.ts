import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import { gunzipSync } from 'node:zlib';

const APP = resolve(import.meta.dirname, '..');
const { withPackage } = createRequire(import.meta.url)(join(APP, 'plugins/with-safe-text-input.js')) as { withPackage: (source: string) => string };
const OURS = 'add(0, expo.modules.similartextinput.SafeTextInputPackage())';

/** MainApplication.kt as `expo prebuild` writes it, out of the installed Expo's own template. */
function template(): string {
  const tar = gunzipSync(readFileSync(join(APP, 'node_modules/expo/template.tgz'))).toString('utf8');
  const at = tar.indexOf('class MainApplication : Application()');
  assert.ok(at > 0, 'şablonda MainApplication yok');
  return tar.slice(at, tar.indexOf('\0', at));
}

describe('yazı kutusu: parmak üstündeyken Shift açılınca uygulama kapanmaz', () => {
  test('bizimki, kurulu Expo şablonunda listenin başına girer, bir kez', () => {
    const once = withPackage(template());
    assert.match(once, /PackageList\(this\)\.packages\.apply \{\s*add\(0, expo\.modules\.similartextinput\.SafeTextInputPackage\(\)\)/);
    assert.equal(withPackage(once), once);
    assert.equal(once.split(OURS).length, 2);
  });

  test('liste bulunamazsa derleme durur', () => {
    assert.throws(() => withPackage('class MainApplication'), /bulunamadı/);
  });

  test('eklenti açık, paketin adı modüldekiyle aynı', () => {
    const plugins = JSON.parse(readFileSync(join(APP, 'app.json'), 'utf8')).expo.plugins as unknown[];
    assert.ok(plugins.includes('./plugins/with-safe-text-input'));
    const src = readFileSync(join(APP, 'modules/similar-text-input/android/src/main/java/expo/modules/similartextinput/SafeTextInputPackage.kt'), 'utf8');
    assert.match(src, /^package expo\.modules\.similartextinput$/m);
    assert.match(src, /^class SafeTextInputPackage : ReactPackage, ViewManagerOnDemandReactPackage/m);
  });

  test('React Native kutuyu değiştirirse kopyamız da gözden geçirilir', () => {
    // SafeTextInputManager.createViewInstance repeats these lines: another set of them there needs the same here.
    const rn = readFileSync(join(APP, 'node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/views/textinput/ReactTextInputManager.kt'), 'utf8');
    const body = /override fun createViewInstance\([^)]*\): ReactEditText \{([\s\S]*?)\n {2}\}/.exec(rn)?.[1] ?? '';
    const lines = body.replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ').trim();
    assert.equal(
      lines,
      'val editText = ReactEditText(context) val inputType = editText.inputType editText.inputType = inputType and (InputType.TYPE_TEXT_FLAG_MULTI_LINE.inv()) editText.returnKeyType = "done" editText.layoutParams = ViewGroup.LayoutParams( ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, ) return editText',
    );
  });
});
