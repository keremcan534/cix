// "Hesabı sil": the account waits 7 days before it is erased (server account-wait.mjs, docs/HESAP_SILME.md). A sign-in to
// a waiting account is answered with its day and a one-use key instead of a session, and giris/geri-al asks the person:
// take it back, or leave it. Pure helpers (unit tested), and the answer kept between the two screens.

export type SignInWay = 'phone' | 'password' | 'email' | 'google' | 'apple';
/** A waiting account the person just signed in to: `now` is the server's clock when it answered. */
export type PendingDelete = { eraseAt: string | null; now: number; restoreToken: string; provider: SignInWay };

const DAY = 86_400_000;
const timeOf = (v: unknown) => (typeof v === 'string' ? Date.parse(v) : NaN);

/** The refusal's data as a waiting account; null when it is anything else (or has no key to answer with). */
export function pendingFrom(data: unknown, provider: SignInWay): PendingDelete | null {
  const d = (data ?? {}) as { code?: unknown; eraseAt?: unknown; serverNow?: unknown; restoreToken?: unknown };
  if (d.code !== 'delete_pending' || typeof d.restoreToken !== 'string' || !d.restoreToken) return null;
  const now = timeOf(d.serverNow);
  return { eraseAt: Number.isNaN(timeOf(d.eraseAt)) ? null : (d.eraseAt as string), now: Number.isNaN(now) ? Date.now() : now, restoreToken: d.restoreToken, provider };
}

/** "Hesabın 5 gün sonra silinecek": days rounded up; a day that can't be read is not made up. */
export function waitTitle(eraseAt: unknown, now = Date.now()): string {
  const left = timeOf(eraseAt) - now;
  if (Number.isNaN(left)) return 'Hesabın silinmeyi bekliyor';
  const days = Math.ceil(left / DAY);
  return days > 1 ? `Hesabın ${days} gün sonra silinecek` : 'Hesabın 24 saat içinde silinecek';
}

/** What is said once "Hesabı sil" went through: a server that waits names the days, an older one has erased it already. */
export function deletedText(r: { deleted?: boolean; eraseAt?: unknown }, now = Date.now()): { title: string; body: string } {
  if (Number.isNaN(timeOf(r.eraseAt))) return { title: 'Hesabın silindi', body: 'Kişisel bilgilerin kaldırıldı. Burada geçirdiğin zaman için teşekkürler.' };
  return { title: waitTitle(r.eraseAt, now), body: 'O güne kadar kimse seni görmez. Fikrini değiştirirsen aynı hesapla giriş yapıp geri alabilirsin.' };
}

let pending: PendingDelete | null = null;
export const setPendingDelete = (p: PendingDelete | null) => void (pending = p);
export const pendingDelete = () => pending;
