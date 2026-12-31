// Emülatör engeli (Android): the emulator signs this device shows and a Play Integrity token (android/, DeviceCheck).
// On iOS only Apple's token for the ban mark; the simulator is read from expo-device (lib/device-check). Not on the web. A
// build without this module, or with an older one, reads as null.
import { requireOptionalNativeModule } from 'expo';

export type IntegrityAnswer = { token: string } | { error: string };

const native = requireOptionalNativeModule<{
  signs?(): unknown;
  integrityToken(nonceSource: string): Promise<unknown>;
  drmId?(): Promise<unknown>;
  markToken?(): Promise<unknown>;
}>('SimilarDeviceCheck');

/** The module's signs (short codes), null without the module or when they can't be read. */
export function nativeSigns(): unknown {
  try {
    return native?.signs ? native.signs() : null;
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

/** Android: the hashed DRM id a factory reset leaves; null without it. */
export const nativeDrmId = async (): Promise<unknown> => (native?.drmId ? native.drmId() : null);

/** iPhone: Apple's one-time token for the ban mark; null without it. */
export const nativeMarkToken = async (): Promise<unknown> => (native?.markToken ? native.markToken() : null);
