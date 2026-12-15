// The text a share sends out of the app (lib/links): pure, so node --test checks it. Owners, 15 Dec 2026: a shared
// profile carried the account's server id and the old preview site's github.io address; never again.
/** The official site (the store links are on it). */
export const SITE = 'https://similarclub.online';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const FORBIDDEN = /github\.io|github\.com|sslip\.io|similarclub:\/\//i;

/**
 * The text that goes out: the message, the public ID line (e.g. "Similar Club ID: 10100412", or none) and the site.
 * A server id or a development address never goes out, whatever a caller passes.
 */
export function shareText(message: string, idLine?: string | null): string {
  const clean = (s: string) => s.replace(UUID, '').trim();
  const body = [clean(message), idLine ? clean(idLine) : ''].filter((l) => l && !FORBIDDEN.test(l));
  return [...body, `Uygulamayı indir: ${SITE}`].join('\n\n').replace(/\n\n(Similar Club ID|Oda ID)/, '\n$1');
}
