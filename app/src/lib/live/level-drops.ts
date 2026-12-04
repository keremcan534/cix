// Live mode (lib/live): my level drops (VIP, Cömertlik, Yankı going down after days without activity; server/api/
// levels-admin.mjs) in the Bildirimler list. LiveSync reads GET /api/levels/drops now and then and when the live line
// says one happened, and tells me about the ones newer than the last time this phone looked (lib/level-drop-notices).
// An older server without the route, or a malformed answer, tells nothing.
import AsyncStorage from '@react-native-async-storage/async-storage';

import * as api from '@/lib/api';
import { dropNotices, parseDrops } from '@/lib/level-drop-notices';
import { myServerId } from '@/lib/live';
import type { Notice } from '@/store';

const seenKey = (me: string) => `canli:seviye-dusus-son:${me}`;

export async function checkLevelDrops(notify: (n: Omit<Notice, 'id' | 'time' | 'read'>) => void) {
  const me = myServerId();
  if (!me) return;
  const drops = parseDrops(await api.myLevelDrops());
  if (myServerId() !== me) return;
  const saved = await AsyncStorage.getItem(seenKey(me)).catch(() => null);
  const n = saved === null ? NaN : Number(saved);
  const { notices, mark } = dropNotices(drops, Number.isFinite(n) ? n : null);
  notices.forEach(notify);
  const next = String(mark);
  if (next !== saved) await AsyncStorage.setItem(seenKey(me), next).catch(() => {});
}
