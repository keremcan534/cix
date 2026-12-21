// Emülatör engeli on the phone: the emulator signs sent with every sign-in and device registration (lib/device-info
// `emu`), and a Play Integrity token at sign-in while the server asks for one (GET /api/config `integrity`,
// lib/remote-control). Never fails or slows a sign-in on its own: no module, no answer in time → nothing or { error }.
import { Platform } from 'react-native';

import { nativeIntegrityToken, nativeSigns } from '../../modules/similar-device-check';
import { cleanSigns, integrityField, integrityStep, integrityWanted, nonceSource, type IntegrityField, type Sign } from '@/lib/device-check-core';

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

/** The sign-in's `integrity` field: only on Android while the server asks for it; undefined otherwise. */
export async function integrityFor(installId: string): Promise<IntegrityField | undefined> {
  if (!integrityWanted() || Platform.OS !== 'android') return undefined;
  const step = integrityStep();
  const late = new Promise<unknown>((resolve) => setTimeout(() => resolve({ error: 'timeout' }), TIMEOUT_MS));
  try {
    return integrityField(await Promise.race([nativeIntegrityToken(nonceSource(installId, step)), late]), step);
  } catch {
    return { error: 'failed', step };
  }
}
