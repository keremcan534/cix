// Every address that opens the app from outside (a similarclub:// link, an app link) passes here before Expo Router
// opens it: a call screen's waits for the person to tap "Ara" (lib/call-link). Everything else opens as it is.
import { guardExternalLink } from '@/lib/call-link';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return guardExternalLink(path);
}
