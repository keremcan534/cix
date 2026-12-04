// Live mode (lib/live): Ayarlar › Bildirimler's switches (Sosyal, Takip ettiğin odalar, Davetler, Ajans) and
// "Bildirimleri ertele" are kept on the account (server/api/notify-prefs.mjs), which stops the pushes of a muted
// category on every phone. Read after signing in (LiveSync) and when Ayarlar opens; a change shows at once and goes
// back, with a note, if the server refuses it. A server without the route (an older one) leaves them on this phone,
// where they still filter the in-app list as before. The demo keeps them in the store only.
import { useEffect, useRef } from 'react';

import * as api from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { liveMode, message } from '@/lib/live';
import { TYPE_OF, parseNotify, type NotifySwitch, type ServerNotify } from '@/lib/notify-prefs';
import { useApp, type Settings } from '@/store';

/** Where the server's choices go: the store's setSetting and patchNotifyTypes (the other switches stay as they are). */
type Sink = { put: <K extends keyof Settings>(k: K, v: Settings[K]) => void; types: (p: Partial<Settings['notifyTypes']>) => void };

function apply(n: ServerNotify, to: Sink) {
  to.put('notifySocial', n.social);
  to.types({ live: n.live, invite: n.invites, agency: n.agency });
  to.put('snoozeUntil', n.snoozeUntil);
}

/** Reads my choices from the server into the store; an older server or a malformed answer changes nothing. */
export async function loadNotifyPrefs(to: Sink) {
  if (!liveMode()) return;
  const n = parseNotify(await api.notifyPrefs());
  if (n) apply(n, to);
}

/** Ayarlar's setters: live, shown at once and saved on the server; the demo, the store only. Reads once per opening. */
export function useNotifySetter() {
  const { settings, setSetting, patchNotifyTypes } = useApp();
  const cur = useRef(settings);
  useEffect(() => {
    cur.current = settings;
  });
  // The newest change on its way: an older answer doesn't put a switch back.
  const seq = useRef(0);

  useEffect(() => {
    if (!liveMode()) return;
    let alive = true;
    const n = seq.current;
    const fresh = () => alive && n === seq.current;
    void loadNotifyPrefs({ put: (k, v) => fresh() && setSetting(k, v), types: (p) => fresh() && patchNotifyTypes(p) }).catch(() => {});
    return () => {
      alive = false;
    };
    // Once per opening; setSetting only writes into the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = (patch: Parameters<typeof api.setNotifyPrefs>[0], back: () => void) => {
    if (!liveMode()) return;
    const n = ++seq.current;
    api
      .setNotifyPrefs(patch)
      .then((raw) => {
        const got = parseNotify(raw);
        if (got && n === seq.current) apply(got, { put: setSetting, types: patchNotifyTypes });
      })
      .catch((e: unknown) => {
        // An older server keeps them on this phone, as before.
        if (n !== seq.current || (e instanceof api.ApiError && e.status === 404)) return;
        back();
        showAlert('Ayar kaydedilemedi', message(e));
      });
  };

  const setSwitch = (k: NotifySwitch, on: boolean) => {
    const before = cur.current;
    if (k === 'social') setSetting('notifySocial', on);
    else patchNotifyTypes({ [TYPE_OF[k]]: on });
    save({ [k]: on }, () => (k === 'social' ? setSetting('notifySocial', before.notifySocial) : patchNotifyTypes({ [TYPE_OF[k]]: before.notifyTypes[TYPE_OF[k]] })));
  };

  /** `hours` 0 ends the snooze. */
  const snooze = (hours: number) => {
    const before = cur.current.snoozeUntil;
    setSetting('snoozeUntil', hours ? Date.now() + hours * 3_600_000 : 0);
    save({ snoozeHours: hours }, () => setSetting('snoozeUntil', before));
  };

  return { setSwitch, snooze };
}
