// Live mode (lib/live): my Takip ettiklerim, Takipçilerim and Arkadaşlar from the server. Only my own lists exist: the
// server refuses anyone else's. A new follower's "Yeni takipçi" notice is the server's (Bildirimler, server/api/notices.mjs).
import * as api from '@/lib/api';
import { splitTies, type TieSide } from '@/lib/follow-ties';
import { myServerId, rememberUser, toLocal } from '@/lib/live';

export type FollowPerson = { id: string; name: string; avatarUrl: string | null };

/**
 * One of my three lists (lib/follow-ties), read now from my follows both ways (GET /api/me/friends): someone who
 * follows me back is only under Arkadaşlar. The ids come back as this app's own.
 */
export async function loadMyList(side: TieSide): Promise<FollowPerson[]> {
  const list = (await api.myFriends()).filter((f) => f.id !== myServerId());
  list.forEach(rememberUser);
  return splitTies(list)[side].map((u) => ({ id: toLocal(u.id), name: u.name, avatarUrl: u.avatarUrl }));
}
