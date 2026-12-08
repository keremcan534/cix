// Every address that opens the app from outside (a similarclub:// link, an app link) passes here before Expo Router
// opens it: a call screen's waits for the person to tap "Ara" (lib/call-link); a davet bağlantısı (similarclub://k/KOD,
// the older similarclub://ajans/katil?kod=KOD) keeps its code and opens the app's start (lib/invite-pending).
import { guardExternalLink } from '@/lib/call-link';
import { inviteOfPath } from '@/lib/invite-link';
import { savePendingInvite } from '@/lib/invite-pending';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const invite = inviteOfPath(path);
  if (invite) {
    savePendingInvite(invite);
    return '/';
  }
  return guardExternalLink(path);
}
