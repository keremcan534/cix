import { Redirect } from 'expo-router';

import { LiveFamilyHistory } from '@/components/family-settings';
import { KABILE_ROUTES } from '@/data/kabile';
import { liveMode } from '@/lib/live';

// Aile › Aile geçmişi (Faz 1): the server's family; the demo build has no such screen and goes back to Aile.
export default function KabileHistory() {
  return liveMode() ? <LiveFamilyHistory /> : <Redirect href={KABILE_ROUTES.profile} />;
}
