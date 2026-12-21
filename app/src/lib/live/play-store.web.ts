// Web: no Google Play Billing (play-store.ts is the phone's). The wallet says purchases are in the Android app.
import type { PlayChoice } from '@/lib/card-choice';
import type { StoreAdapter } from '@/lib/live/billing-core';
import type { SubsStore } from '@/lib/live/vip-core';

export function playStore(): StoreAdapter | null {
  return null;
}

export function appStore(): StoreAdapter | null {
  return null;
}

export function playSubs(): SubsStore | null {
  return null;
}

export function appSubs(): SubsStore | null {
  return null;
}

/** No Google Play billing choice on the web (play-store.ts). */
export const playChoice = async (): Promise<PlayChoice | null> => null;
export const playLinkToken = async (): Promise<string | null> => null;
export const playLinkOut = async (_token: string, _url: string): Promise<boolean> => false;
