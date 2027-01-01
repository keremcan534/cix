// Emülatör engeli on the phone: the emulator signs sent with every sign-in and device registration (lib/device-info
// `emu`), and a Play Integrity token at sign-in while the server asks for one (GET /api/config `integrity`,
// lib/remote-control). Never fails or slows a sign-in on its own: no module, no answer in time → nothing or { error }.
import { Platform } from 'react-native';

import { nativeDrmId, nativeIntegrityToken, nativeMarkToken, nativeSigns } from '../../modules/similar-device-check';
import { cleanDrmId, cleanMarkToken, cleanSigns, integrityField, integrityStep, integrityWanted, markWanted, nonceSource, type IntegrityField, type Sign } from '@/lib/device-check-core';

/* eslint-disable @typescript-eslint/no-require-imports */
const Device = (() => {
  try {
    return require('expo-device') as typeof import('expo-device');
  } catch {
    return null;
  }
})();
/* eslint-enable @typescript-eslint/no-require-imports */

/** The signs this device shows now ([] on a real phone). */
export function emulatorSigns(): Sign[] {
  const out: unknown[] = [];
  try {
    if (Platform.OS === 'android') {
      const n = nativeSigns();
      if (Array.isArray(n)) out.push(...n);
      // expo-device's own look at the build (fingerprint, model, hardware): also in builds without the module.
      if (Device?.isDevice === false) out.push('not_device');
    } else if (Platform.OS === 'ios' && Device?.isDevice === false) out.push('ios_simulator');
  } catch {
    // No sign.
  }
  return cleanSigns(out);
}

const TIMEOUT_MS = 8_000;

/** The `integrity` field: only on Android while the server asks for it (the check, or the ban mark); undefined otherwise. */
export async function integrityFor(installId: string): Promise<IntegrityField | undefined> {
  if (!(integrityWanted() || markWanted()) || Platform.OS !== 'android') return undefined;
  const step = integrityStep();
  const late = new Promise<unknown>((resolve) => setTimeout(() => resolve({ error: 'timeout' }), TIMEOUT_MS));
  try {
    return integrityField(await Promise.race([nativeIntegrityToken(nonceSource(installId, step)), late]), step);
  } catch {
    return { error: 'failed', step };
  }
}

/** `ask`'s answer, or null when it fails or takes longer than `ms`. */
async function within(ask: () => Promise<unknown>, ms: number): Promise<unknown> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([ask(), new Promise<null>((resolve) => (t = setTimeout(() => resolve(null), ms)))]);
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

let drm: Promise<string | undefined> | null = null;
/** Android: the hashed DRM id, read once a run (docs/BANLI_TELEFON.md); undefined where there is none. */
export function drmId(): Promise<string | undefined> {
  if (Platform.OS !== 'android') return Promise.resolve(undefined);
  return (drm ??= within(nativeDrmId, 3_000).then(cleanDrmId));
}

/** iPhone: Apple's token for the ban mark while the server asks for it; undefined otherwise. */
export async function markToken(): Promise<string | undefined> {
  if (Platform.OS !== 'ios' || !markWanted()) return undefined;
  return cleanMarkToken(await within(nativeMarkToken, 5_000));
}
