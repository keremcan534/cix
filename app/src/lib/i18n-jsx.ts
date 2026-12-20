// Sentences with pieces of screen in them, for the words the build puts through the dictionary (lib/i18n, i18n/plugin.js).
import { cloneElement, isValidElement, type ReactNode } from 'react';

import { t, textOf } from '@/lib/i18n';
import { fill } from '@/lib/i18n-core';

/** As `t`, for a sentence with pieces of screen in it ("{0} kabul ediyorum", a link): the pieces stand where the language puts them. */
export function tx(key: string, ...args: ReactNode[]): ReactNode {
  if (args.every((a) => !isPiece(a))) return t(key, ...args.map((a) => (a === null || a === undefined || typeof a === 'boolean' ? '' : a)));
  const out: ReactNode[] = [];
  for (const bit of textOf(key).split(/(\{\d+(?:\|[^}]*)?\})/)) {
    const hole = /^\{(\d+)(\|[^}]*)?\}$/.exec(bit);
    if (!hole) {
      if (bit) out.push(bit);
      continue;
    }
    const a = args[Number(hole[1])];
    if (hole[2]) out.push(fill(bit, args));
    else out.push(isValidElement(a) && a.key === null ? cloneElement(a, { key: `w${hole[1]}` }) : a);
  }
  return out;
}
const isPiece = (a: ReactNode) => typeof a === 'object' && a !== null;
