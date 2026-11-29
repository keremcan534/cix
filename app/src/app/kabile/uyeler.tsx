import { Redirect } from 'expo-router';

import { LiveFamilyMembers } from '@/components/family-members';
import { KABILE_ROUTES } from '@/data/kabile';
import { liveMode } from '@/lib/live';

// Aile › Üyeler (Faz 1): the server's family; the demo build has no such screen and goes back to Aile.
export default function KabileMembers() {
  return liveMode() ? <LiveFamilyMembers /> : <Redirect href={KABILE_ROUTES.profile} />;
}
