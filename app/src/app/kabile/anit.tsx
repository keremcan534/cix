import { Redirect } from 'expo-router';

import { LiveFamilyMonument } from '@/components/family-eco-live';
import { KABILE_ROUTES } from '@/data/kabile';
import { liveMode } from '@/lib/live';

// Aile › Birlik Anıtı (Faz 5): the server's family; the demo build has no such screen and goes back to Aile.
export default function KabileAnit() {
  return liveMode() ? <LiveFamilyMonument /> : <Redirect href={KABILE_ROUTES.profile} />;
}
