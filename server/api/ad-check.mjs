// Reklam şikâyeti's check (ad-reports.mjs): is a reported chat line another app's ad? Pure, so a test can read it
// without the server: the list is Canlı ayarlar › Reklam şikâyeti (live-registry.mjs ad_terms), passed in.
import { checkText, normalizeText } from './contact-filter.mjs';

const plain = (s) => normalizeText(String(s ?? '')).replace(/[^a-z0-9]+/g, ' ').trim();

/** The list's words, each as it is matched: its plain form, and squashed (no gaps) when it is long enough. */
export function adTermsOf(list) {
  return String(list ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((term) => {
      const p = plain(term);
      const sq = p.replace(/ /g, '');
      return { term, plain: p, squashed: sq.length >= 5 ? sq : null };
    })
    .filter((x) => x.plain);
}

/**
 * Is this line an ad? { source: 'list', hit: <the list's word> } when a word of the list starts a word of the line
 * (Turkish endings allowed: "apk" in "apkyı"), or a long one is there written with gaps ("b.e.n.z.e.r"); else
 * { source: 'filter', hit: <category> } when the contact filter refuses it; else null.
 */
export function adHit(text, terms) {
  const p = plain(text);
  if (!p) return null;
  const spaced = ` ${p} `;
  const squashed = p.replace(/ /g, '');
  for (const t of terms) if (spaced.includes(` ${t.plain}`) || (t.squashed && squashed.includes(t.squashed))) return { source: 'list', hit: t.term };
  const f = checkText(String(text));
  return f.ok ? null : { source: 'filter', hit: f.category };
}
