// Rütbe Emojileri on the phone (lib/rank-emoji-core; server/api/rank-emoji.mjs): the list with what my Rütbe opens,
// read when the emoji panel opens, and a room's send, which the server checks and announces to the room itself.
import * as api from '@/lib/api';
import { focusStore } from '@/lib/live/focus-store';
import { liveMode } from '@/lib/live';
import { parseRankEmoji } from '@/lib/rank-emoji-core';

const store = focusStore(async () => parseRankEmoji(await api.rankEmoji()));
/** The 20 with my state (null until read, and always without a server: then there is no Rütbe tab). */
export const useRankEmoji = (on = true) => store.useData(on);
export const refreshRankEmoji = store.refresh;

/**
 * Sends one in a room (`seat`: over my mic, else as my chat line). The server checks my Rütbe and tells everyone in
 * the room, me too; throws its sentence when refused ("… Kont ve üzeri rütbelerde açılır").
 */
export async function sendRankEmoji(room: string, id: string, seat: boolean) {
  if (!liveMode()) throw new Error('Rütbe emojileri yalnız canlı odalarda gönderilir');
  await api.roomRankEmoji(room, id, seat);
}
