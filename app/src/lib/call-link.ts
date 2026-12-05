// A call screen address that came from outside the app (a link in another app or on a web page, a QR code): Expo Router
// hands every such address to app/+native-intent before it opens anything. In-app buttons ask before a paid call
// (components/one-on-one-bar callPair); a link must not ring someone, turn the camera on or answer a call by itself, so
// it opens the call screen with `dis=1` and nothing to pick up or answer, and that screen shows the person and an "Ara"
// button first (components/live-call). Pure, so node --test can check it (tests/call-link.test.ts).
import type { Pair, CallMode } from '@/lib/live/one-on-one';

const CALL_SCREEN = /^\/arama(?:\/|$)/i;

/** The path of a link: after the host for http(s), the whole rest for the app's own scheme (similarclub://arama/…). */
function pathOf(url: string) {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^?#]*)(\?[^#]*)?/i.exec(url) ?? /^()([^?#]*)(\?[^#]*)?/.exec(url);
  if (!m) return null;
  const [, scheme, rest, query = ''] = m;
  const raw = /^https?$/i.test(scheme) ? rest.replace(/^[^/]*/, '') : rest;
  let path = `/${raw.replace(/^\/+/, '')}`;
  try {
    path = decodeURIComponent(path);
  } catch {
    // A malformed escape: matched as it is.
  }
  return { path, query };
}

/**
 * The address to open for one that came from outside: a call screen's with `dis=1`, no call to pick up or answer, and
 * no price (only the price the screen shows before "Ara" goes with the call).
 */
export function guardExternalLink(url: string): string {
  const p = pathOf(url);
  if (!p || !CALL_SCREEN.test(p.path)) return url;
  const q = new URLSearchParams(p.query.slice(1));
  q.delete('call');
  q.delete('answer');
  q.delete('price');
  q.set('dis', '1');
  return `${p.path.replace(/\/+$/, '')}?${q.toString()}`;
}

const fmt = (n: number) => n.toLocaleString('tr-TR');

/**
 * What a minute of this call costs me as this phone shows it: its price when I pay it, else 0 (free for me, or the pair
 * not read yet). Sent with the call (lib/live/one-on-one startCall): a price that moved since is refused, never charged.
 */
export function myMinutePrice(pair: Pair | null, mode: CallMode): number {
  const gate = pair?.calls[mode];
  return pair && gate && (gate.iPay ?? pair.iPay) && gate.price > 0 ? gate.price : 0;
}

/** A call screen's `price` param (a whole number of coins), or undefined for none or a malformed one. */
export function priceParam(v: string | string[] | undefined): number | undefined {
  return typeof v === 'string' && /^\d{1,9}$/.test(v) ? Number(v) : undefined;
}

/** What the call screen says before a call a link asked for: closed and why, its price per minute, or a plain question. */
export function askFirstLine(pair: Pair | null, mode: CallMode): { text: string; open: boolean } {
  const gate = pair?.calls[mode];
  if (!pair || !gate) return { text: 'Bu arama bir bağlantıdan açıldı. Aramak istiyor musun?', open: true };
  if (!gate.open) return { text: gate.why ?? 'Bu kişiyi şu an arayamazsın.', open: false };
  if ((gate.iPay ?? pair.iPay) && gate.price > 0) return { text: `Bu arama ücretlidir; dakika başına ${fmt(gate.price)} jeton ücret kesilir. Aramak istiyor musun?`, open: true };
  return { text: 'Aramak istiyor musun?', open: true };
}
