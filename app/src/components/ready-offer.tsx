// "Jetonun hazır" by itself (lib/live/call-ready): when the coins came after the wallet was left (a late purchase, a
// Coins Bank's sale, the app opened again), it opens over a main tab, never over a room, a chat or a call. In the
// wallet the wallet opens it (app/cuzdan).
import { usePathname } from 'expo-router';

import { useReadyOffer } from '@/lib/live/call-ready';
import { isOpen, useCall } from '@/lib/live/one-on-one';
import { router } from '@/lib/router';
import { useApp } from '@/store';

const TABS = ['/', '/anlar', '/kesfet', '/mesajlar', '/profil'];

export function ReadyOfferHost() {
  const { coins } = useApp();
  const path = usePathname();
  const call = useCall();
  useReadyOffer(TABS.includes(path) && !isOpen(call), coins, () => router.push('/jeton-hazir'));
  return null;
}
