// Emülatör engeli (Android): the emulator signs this device shows and a Play Integrity token (android/, DeviceCheck).
// Not on iOS or the web: there lib/device-check reads expo-device instead. An APK without this module reads as null.
import { requireOptionalNativeModule } from 'expo';

export type IntegrityAnswer = { token: string } | { error: string };

const native = requireOptionalNativeModule<{ signs(): unknown; integrityToken(nonceSource: string): Promise<unknown> }>('SimilarDeviceCheck');

/** The module's signs (short codes), null without the module or when they can't be read. */
export function nativeSigns(): unknown {
  try {
    return native ? native.signs() : null;
  } catch {
    return null;
  }
}

/** This build can ask Play for an integrity token. */
export const integrityAvailable = () => native !== null;

/** Play's answer for a nonce made from `nonceSource`; { error } without the module or when Play gives none. */
export async function nativeIntegrityToken(nonceSource: string): Promise<unknown> {
  if (!native) return { error: 'no_module' };
  try {
    return await native.integrityToken(nonceSource);
  } catch {
    return { error: 'failed' };
  }
}
