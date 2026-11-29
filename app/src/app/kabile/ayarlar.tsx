import { Redirect } from 'expo-router';

import { LiveFamilySettings } from '@/components/family-settings';
import { KABILE_ROUTES } from '@/data/kabile';
import { liveMode } from '@/lib/live';

// Aile › Aile ayarları (Faz 1): the server's family; the demo build has no such screen and goes back to Aile.
export default function KabileSettings() {
  return liveMode() ? <LiveFamilySettings /> : <Redirect href={KABILE_ROUTES.profile} />;
}
