// Yükleme kaynağı (install-source.mjs, docs/YUKLEME_KAYNAGI.md): what Google Play's install referrer says about where an
// install came from. No server module is loaded here: the tests read it alone.
//
// Only what names the source is kept. The networks' click IDs (gclid, ttclid …) only show that there was a click: their
// values are never returned, so never stored. Google doesn't tell the campaign of an install ad's click anyway.

/** Longer than this is not a referrer Google Play passes. */
export const MAX_REFERRER = 4000;
/** 'store': Google Play itself, with no ad's mark. 'other': something else, by `name`. 'unknown': nothing readable. */
export const SOURCES = ['google', 'tiktok', 'invite', 'store', 'other', 'unknown'];
/** Those that are an ad. */
export const AD_SOURCES = ['google', 'tiktok'];

const PAID = /^(cpc|cpm|cpv|cpi|ppc|paid|paid[-_ ]?social|ads?|reklam)$/i;

function decode(s) {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}
/** One line of at most `max` characters; null when nothing is left, or it is Google's "(not set)". */
function clean(v, max = 100) {
  const s = String(v ?? '').replace(/[\u0000-\u001f\u007f\ud800-\udfff]+/g, ' ').trim();
  return !s || /^\(not set\)$/i.test(s) ? null : s.slice(0, max);
}

/** Google Play's referrer → { source, name, campaign }: `name` for 'other' alone, `campaign` (its name or number) when the link carried one. */
export function sourceOf(referrer) {
  const raw = typeof referrer === 'string' && referrer.length <= MAX_REFERRER ? referrer.trim() : '';
  const p = new Map();
  for (const part of (raw.includes('=') ? raw : decode(raw)).split('&')) {
    const at = part.indexOf('=');
    if (at > 0) p.set(decode(part.slice(0, at)).trim().toLowerCase(), decode(part.slice(at + 1)));
  }
  const has = (...keys) => keys.some((k) => clean(p.get(k)));
  const from = clean(p.get('utm_source'));
  const medium = clean(p.get('utm_medium'));
  const campaign = clean(p.get('utm_campaign'));
  const paid = PAID.test(medium ?? '');
  // Only an ad's own mark makes it an ad: a plain link with utm_source=tiktok (a profile, a video's text) is 'other'.
  if (has('gclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid') || (paid && /^google([-_ ]?ads)?$/i.test(from ?? ''))) return { source: 'google', name: null, campaign: campaign ?? clean(p.get('gad_campaignid')) };
  if (has('ttclid') || (paid && /^tiktok/i.test(from ?? '')) || /^tiktok[-_ ]?ads$/i.test(from ?? '')) return { source: 'tiktok', name: null, campaign };
  if (has('kod')) return { source: 'invite', name: null, campaign: null };
  if (/^google-play$/i.test(from ?? '')) return { source: 'store', name: null, campaign: null };
  // Without a source's name, the names of what came (never the values) say what an unknown network sends.
  const name = from ? clean([from, medium].filter(Boolean).join(' / ')) : clean([...p.keys()].filter((k) => !/^utm_/.test(k)).sort().join(', '));
  return name ? { source: 'other', name, campaign } : { source: 'unknown', name: null, campaign: null };
}

/** One person's source for the Kişi kartı (user-card.mjs) and the data copy (my-data.mjs); null when none was written. */
export async function installSourceOf(q, uid) {
  const r = (await q.query('SELECT source, name, campaign, created_at FROM user_install_source WHERE user_id = $1', [uid])).rows[0];
  return r ? { source: r.source, name: r.name, campaign: r.campaign, at: r.created_at } : null;
}
