// Puts the plain Turkish number and letter writing (lib/fast-tr-core) in the place of the system's slow one, for Turkish
// only and only where both write the same; everything else goes to the system as before. Imported once, first thing, by
// the root layout. The web's own is fast.
import { Platform } from 'react-native';

import { isTr, lowerTr, plainLetters, upperTr, wholeTr, writeEnglish } from '@/lib/fast-tr-core';
import { LANG } from '@/lib/i18n';
import { LOCALE_OF } from '@/lib/i18n-core';

// The screens ask for 'tr-TR' dates and numbers: in another language they get that language's. Lower and upper case stay
// Turkish, as names and what people type are searched with them (words on screen: lib/i18n upperWords).
if (LANG !== 'tr') {
  writeEnglish(LANG === 'en');
  const here = LOCALE_OF[LANG];
  const swap = (on: object, name: string) => {
    const own = (on as Record<string, (...a: unknown[]) => string>)[name];
    const value = function (this: unknown, locale?: unknown, ...rest: unknown[]) {
      return own.call(this, isTr(locale) ? here : locale, ...rest);
    };
    Object.defineProperty(on, name, { value, writable: true, configurable: true, enumerable: false });
  };
  swap(Number.prototype, 'toLocaleString');
  for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) swap(Date.prototype, name);
}

if (Platform.OS !== 'web') {
  const number = Number.prototype.toLocaleString;
  const upper = String.prototype.toLocaleUpperCase;
  const lower = String.prototype.toLocaleLowerCase;
  const own = <T extends object>(on: T, name: string, value: unknown) => Object.defineProperty(on, name, { value, writable: true, configurable: true, enumerable: false });
  own(Number.prototype, 'toLocaleString', function (this: number, ...args: Parameters<typeof number>) {
    const fast = args[1] === undefined && isTr(args[0]) ? wholeTr(Number(this)) : null;
    return fast ?? number.apply(this, args);
  });
  own(String.prototype, 'toLocaleUpperCase', function (this: string, ...args: Parameters<typeof upper>) {
    const s = String(this);
    return isTr(args[0]) && plainLetters(s) ? upperTr(s) : upper.apply(s, args);
  });
  own(String.prototype, 'toLocaleLowerCase', function (this: string, ...args: Parameters<typeof lower>) {
    const s = String(this);
    return isTr(args[0]) && plainLetters(s) ? lowerTr(s) : lower.apply(s, args);
  });
}
