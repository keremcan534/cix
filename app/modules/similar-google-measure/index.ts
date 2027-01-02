// Google ölçümü (Android, docs/GOOGLE_OLCUMU.md): Google Analytics for Firebase behind three calls (android/, GoogleMeasure).
// Not on iOS or the web, and a build without the Firebase file has no measurement. When to call them:
// src/lib/google-measure-core.
import { requireOptionalNativeModule } from 'expo';

import type { GiftKind, MeasureEvent } from '@/lib/google-measure-core';

type Native = { ready(): boolean; allow(on: boolean): Promise<boolean>; log(name: MeasureEvent, kind: GiftKind | null): Promise<boolean> };

const native = requireOptionalNativeModule<Native>('SimilarGoogleMeasure');

/** This build may measure at all: an Android build with the Firebase file in it. */
export function nativeReady(): boolean {
  try {
    return native?.ready() === true;
  } catch {
    return false;
  }
}

export const nativeAllow = async (on: boolean) => (await native?.allow(on)) === true;
export const nativeLog = async (name: MeasureEvent, kind: GiftKind | null) => (await native?.log(name, kind)) === true;
