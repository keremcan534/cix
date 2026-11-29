import { Redirect } from 'expo-router';

import { LiveFamilyTreasury } from '@/components/family-eco-live';
import { KABILE_ROUTES } from '@/data/kabile';
import { liveMode } from '@/lib/live';

// Aile › Aile Hazinesi ve koleksiyon (Faz 5): the server's family; the demo build has no such screen and goes back to Aile.
export default function KabileHazine() {
  return liveMode() ? <LiveFamilyTreasury /> : <Redirect href={KABILE_ROUTES.profile} />;
}
