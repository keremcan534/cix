import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC = new URL('../src/', import.meta.url);

/** The phone's language needs the phone: the tests' own stands in (tests/i18n-device.ts). */
const DEVICE = new URL('./i18n-device.ts', import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (specifier === '@/lib/i18n-device') return next(DEVICE, context);
  if (specifier.startsWith('@/')) {
    const base = new URL(specifier.slice(2), SRC).href;
    for (const ext of ['.ts', '.tsx', '/index.ts']) {
      if (existsSync(fileURLToPath(base + ext))) return next(base + ext, context);
    }
  }
  return next(specifier, context);
}
