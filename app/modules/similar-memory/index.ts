// Bellek (Android): gives the memory allocator's free pages back to the phone. After a busy room the app's live native
// memory falls, but the allocator keeps the freed pages and Android (and Google Play's memory metric) still counts them
// (docs/DENETIM.md › Bellek). lib/native-gc calls it after a room or a call ended and on going to the background.
// iOS, the web and APKs built before it (a newer JS bundle on an older APK) have no module: nothing happens there.
import { requireOptionalNativeModule } from 'expo';

export type FreePagesResult = { how: 'all' | 'purge' | 'none'; ms: number };

const native = requireOptionalNativeModule<{ purge(): Promise<unknown> }>('SimilarMemory');

/** This build can give free pages back. */
export const freePagesAvailable = !!native;

/** Gives them back, off the JS thread; null where it can't. Never throws. */
export async function giveBackFreePages(): Promise<FreePagesResult | null> {
  if (!native) return null;
  try {
    const r = (await native.purge()) as { how?: unknown; ms?: unknown } | null;
    const how = r?.how === 'all' || r?.how === 'purge' ? r.how : 'none';
    return { how, ms: typeof r?.ms === 'number' && Number.isFinite(r.ms) ? r.ms : 0 };
  } catch {
    return null;
  }
}
