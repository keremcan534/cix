// Ajanstan ayrılma (owners, 10 Dec 2026): the small pure rules the screens share (components/agency-net-hub.tsx for the
// streamer, app/ajans/ofis.tsx for the agency). The server decides everything; these only read what it sent.

/** A fee as typed: whole diamonds, at least 1, no upper limit; null when it isn't one. */
export function parseFee(raw: string): number | null {
  const t = raw.replace(/[.\s]/g, '');
  if (!/^\d{1,15}$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

/** Diamonds the streamer still lacks to pay `fee` out of her usable ones (0 when she has enough). */
export function shortBy(fee: number, usable: number): number {
  return Math.max(0, Math.ceil(fee - Math.max(0, usable)));
}

/** The note on a leave request: empty is fine, otherwise 3–300 characters. Returns the trimmed note or an error text. */
export function checkNote(raw: string): { note: string | null } | { error: string } {
  const t = raw.trim();
  if (!t) return { note: null };
  if (t.length < 3) return { error: 'Not en az 3 harf olmalı; istemiyorsan boş bırak.' };
  if (t.length > 300) return { error: 'Not en çok 300 harf olabilir.' };
  return { note: t };
}

const n = (v: number) => v.toLocaleString('tr-TR');
export const feeText = (fee: number) => `${n(fee)} elmas`;

/** Where a streamer stands: no open request (she may ask), one waiting for the agency, or a fee to pay. */
export function leaveStep(leave: { status: string } | null): 'ask' | 'waiting' | 'pay' {
  return leave?.status === 'pending' ? 'waiting' : leave?.status === 'awaiting_payment' ? 'pay' : 'ask';
}

/** Leave requests the agency still has to answer: its office shows them in red. An older server sends none. */
export const waitingLeaves = (counts: { pending_leaves?: number } | undefined) => counts?.pending_leaves ?? 0;
