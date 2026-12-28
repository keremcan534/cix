import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';

// Words are measured in one place and drawn in another. When the two differ by a pixel or two, the last word moved to a
// line that has no room and was lost ("iyi akşamlar" read as "iyi"). modules/similar-text-input/WholeText.kt keeps it.
const APP = resolve(import.meta.dirname, '..');
const OURS = join(APP, 'modules/similar-text-input/android/src/main/java/expo/modules/similartextinput');
const RN = join(APP, 'node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/views');
const read = (...at: string[]) => readFileSync(join(...at), 'utf8');

describe('Android: satırın son kelimesi kaybolmaz', () => {
  test('uygulamanın her yazısı bizim kutumuzla çizilir', () => {
    const pack = read(OURS, 'SafeTextInputPackage.kt');
    assert.match(pack, /getViewManagerNames\([^)]*\): Collection<String> =\s*listOf\(ReactTextInputManager\.REACT_CLASS, ReactTextViewManager\.REACT_CLASS\)/);
    assert.match(pack, /ReactTextViewManager\.REACT_CLASS -> WholeTextManager\(\)/);
  });

  test('yazı da, yazı kutusu da ölçüldüğü gibi çizilir', () => {
    const whole = read(OURS, 'WholeText.kt');
    assert.match(whole, /if \(Build\.VERSION\.SDK_INT >= 35\) view\.useBoundsForWidth = false/);
    assert.match(whole, /override fun createViewInstance\(context: ThemedReactContext\): ReactTextView = WholeTextView\(context\)\.also\(::drawnAsMeasured\)/);
    assert.match(read(OURS, 'SafeTextInputPackage.kt'), /val field = SafeEditText\(context\)\n\s*drawnAsMeasured\(field\)/);
  });

  test('kutu kıl payı dar gelirse kelime saklanmaz, harfler o kadarcık daralır', () => {
    // The owner's phone (28 Dec 2026): a box 2-3 pixels narrower than "iyi akşamlar". Seen on the virtual phone.
    const whole = read(OURS, 'WholeText.kt');
    assert.match(whole, /class WholeTextView\(context: Context\) : ReactTextView\(context\)/);
    assert.match(whole, /override fun onDraw\(canvas: Canvas\) \{\s*keepLastWord\(\)\s*super\.onDraw\(canvas\)/);
  });

  test('React Native ölçümünü değiştirirse bu düzeltme yeniden denenir', () => {
    // It measures without the rule today: the method is looked up and never called. Once it is called, turning the rule
    // off here could cut words again: try "jeton gönder" and "iyi akşamlar" on Android 15+ and then change this test.
    assert.equal(read(RN, 'text/TextLayoutManager.kt').split('setUseBoundsForWidthMethod').length - 1, 1);
    assert.doesNotMatch(read(RN, 'text/ReactTextView.java'), /UseBoundsForWidth/);
    assert.match(read(RN, 'text/ReactTextViewManager.kt'), /public override fun createViewInstance\(context: ThemedReactContext\): ReactTextView =\s*ReactTextView\(context\)/);
  });
});
