// Davet bağlantısı (owners, 8 Dec 2026): a woman who came with an agency's link is that agency's streamer as soon as
// she is signed in; she never opens "Ajansa katıl". The code is the one the link or Google Play left on this phone
// (lib/invite-pending); the server joins at once for a link (POST /api/agency/join, method 'link') and decides
// everything else: a man's account, one already in an agency, a "Kadın" account before her face check. Mounted
// while signed in, live mode only. A friend's code has done its job at sign-up and is forgotten here.
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { showAlert } from '@/lib/alert';
import { AgencyJoinedDialog } from '@/components/earn-verify-card';
import { agencyNet } from '@/lib/agency-net';
import { joinedNote, parseEarnVerify } from '@/lib/earn-verify';
import { ApiError, rawMessage } from '@/lib/api';
import { joinOutcome } from '@/lib/invite-link';
import { clearPendingInvite, onPendingInvite, pendingInvite, retryPendingInvite } from '@/lib/invite-pending';
import type { PendingInvite } from '@/lib/invite-link';
import { ME } from '@/data/mock';

/** After the sign-up's own welcome note has been read. */
const AFTER_SIGN_IN_MS = 2500;

export function InviteLinkJoin() {
  const busy = useRef(false);
  // Joined without the gender check: her earnings wait for it (server earning-rule.mjs).
  const [joined, setJoined] = useState<{ agency: string; note: string } | null>(null);

  useEffect(() => {
    let alive = true;
    const run = async (p: PendingInvite | null) => {
      if (!alive || !p || busy.current) return;
      if (p.kind === 'friend') return clearPendingInvite();
      busy.current = true;
      try {
        const r = await agencyNet.join(p.code, 'link');
        clearPendingInvite();
        const name = r.membership?.agency.name;
        const note = joinedNote(parseEarnVerify(r.verify));
        if (name && note && alive) setJoined({ agency: name, note });
        else if (name) showAlert('Ajansa katıldın 🎉', `${name} ajansına yayıncı olarak katıldın.`);
      } catch (e) {
        const err = e instanceof ApiError ? { status: e.status, code: typeof e.data.code === 'string' ? e.data.code : undefined, message: rawMessage(e) } : null;
        const what = joinOutcome(err, ME.gender);
        if (what !== 'keep') clearPendingInvite();
        if (what === 'tell') showAlert('Ajans daveti', e instanceof Error ? e.message : 'Ajansa katılınamadı.');
      } finally {
        busy.current = false;
      }
    };
    const t = setTimeout(() => void pendingInvite().then(run), AFTER_SIGN_IN_MS);
    const off = onPendingInvite((p) => void run(p));
    // Back to the front (her face check may have finished in the browser): a kept code is tried again.
    const front = AppState.addEventListener('change', (s) => s === 'active' && retryPendingInvite());
    return () => {
      alive = false;
      clearTimeout(t);
      off();
      front.remove();
    };
  }, []);

  return joined && <AgencyJoinedDialog agency={joined.agency} note={joined.note} onClose={() => setJoined(null)} />;
}
