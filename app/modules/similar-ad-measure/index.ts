// Reklam ölçümü (Android, docs/REKLAM_OLCUMU.md): TikTok's App Events SDK behind four calls (android/, TikTokMeasure).
// Not on iOS or the web, and an APK without this module has no measurement. When to call them: src/lib/ad-measure-core.
import { requireOptionalNativeModule } from 'expo';

type Native = { ready(): boolean; freshInstall(): boolean; start(install: boolean): Promise<boolean>; registration(): Promise<boolean>; stop(): Promise<void> };

const native = requireOptionalNativeModule<Native>('SimilarAdMeasure');

/** This build may measure at all: a store build with TikTok's key in it. */
export function nativeReady(): boolean {
  try {
    return native?.ready() === true;
  } catch {
    return false;
  }
}

/** The app was installed as this very version, not updated to it. */
export function nativeFreshInstall(): boolean {
  try {
    return native?.freshInstall() === true;
  } catch {
    return false;
  }
}

export const nativeStart = async (install: boolean) => (await native?.start(install)) === true;
export const nativeRegistration = async () => (await native?.registration()) === true;
export const nativeStop = async () => void (await native?.stop());
