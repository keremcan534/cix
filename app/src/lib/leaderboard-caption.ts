// The Sıralama screen's line under the boards: which period and what is counted. A live build's Odalar board is the
// rooms open now, by the people in them now: the server keeps no per-period count of a room's visitors (presence_log
// is too large to sum on each read), so that board shows no Günlük / Haftalık / Aylık and says what its number is.
import { periodLabel } from '@/lib/tr';

export type CaptionPeriod = 'daily' | 'weekly' | 'monthly';

/** The live Odalar board counts the people in each room now, whatever the period. */
export const isNowBoard = (live: boolean, board: string) => live && board === 'oda';

/** Whether the screen offers Günlük / Haftalık / Aylık on this board. */
export const showsPeriods = (live: boolean, board: string) => !isNowBoard(live, board);

/** The line under the boards. */
export function boardCaption(live: boolean, board: string, how: string, period: CaptionPeriod, now: Date | number = new Date()): string {
  if (isNowBoard(live, board)) return 'Ölçüt: Şu an odada · Açık odalar, içindeki kişi sayısına göre (anlık)';
  return `${periodLabel(period, now)} · Ölçüt: ${how} · İade edilen hediyeler ve sahte etkileşimler hariç`;
}
