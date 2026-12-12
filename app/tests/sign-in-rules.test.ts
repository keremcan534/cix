// The login screen's rule for Google beside Apple (lib/sign-in-rules): App Store guideline 4.8 binds only the App Store
// build on the iPhone; the build installed outside the store, where Apple sign-in can't work, shows Google alone.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { googleNeedsApple } from '@/lib/sign-in-rules';

test('Google iPhone’da yalnız App Store sürümünde Apple ister; mağaza dışı sürümde ve Android’de tek başına görünür', () => {
  assert.equal(googleNeedsApple('ios', '1'), true, 'App Store sürümü');
  assert.equal(googleNeedsApple('ios', undefined), false, 'mağaza dışı iPhone sürümü (ios.yml)');
  assert.equal(googleNeedsApple('ios', '0'), false);
  assert.equal(googleNeedsApple('android', '1'), false, 'Android');
  assert.equal(googleNeedsApple('web', '1'), false);
});

test('App Store’a giden yapılandırma kuralı açar, mağaza dışı iPhone derlemesi açmaz', () => {
  const eas = JSON.parse(readFileSync(new URL('../eas.json', import.meta.url), 'utf8'));
  assert.equal(eas.build.production.env.EXPO_PUBLIC_IOS_APP_STORE, '1');
  const ios = readFileSync(new URL('../../.github/workflows/ios.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(ios, /EXPO_PUBLIC_IOS_APP_STORE/);
  // The screen asks the rule, not the platform alone.
  const screen = readFileSync(new URL('../src/app/giris/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /!googleNeedsApple\(Platform\.OS\) \|\| appleOn/);
  assert.doesNotMatch(screen, /Platform\.OS !== 'ios' \|\| appleOn/);
});
