// Puts the plain Turkish number and letter writing (lib/fast-tr-core) in the place of the system's slow one, for Turkish
// only and only where both write the same; everything else goes to the system as before. Imported once, first thing, by
// the root layout. The web's own is fast.
import { Platform } from 'react-native';

import { isTr, lowerTr, plainLetters, upperTr, wholeTr } from '@/lib/fast-tr-core';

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
