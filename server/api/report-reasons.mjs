// The reason a report was filed with (the app's Turkish label, social.mjs POST /api/report) → the sanction category
// the automatic step uses (sanction_reasons.code). Both spellings the app has used are listed: older screens send
// "Taciz / hakaret", the report sheet sends "Taciz veya hakaret". Anything unknown counts as 'other'.
const REPORT_REASON = {
  'Taciz / hakaret': 'harassment',
  'Taciz veya hakaret': 'harassment',
  'Uygunsuz içerik': 'inappropriate',
  'Uygunsuz görüntü': 'inappropriate',
  'Uygunsuz ad veya duyuru': 'inappropriate',
  Dolandırıcılık: 'fraud',
  'Sahte profil': 'fake_account',
  'Başkasının fotoğrafı': 'impersonation',
  'Başka uygulama reklamı': 'advertising',
  Spam: 'spam',
  'Spam veya reklam': 'spam',
  'Nefret söylemi': 'hate',
  Tehdit: 'threat',
};

/** Sanction category for a report reason; spacing and letter case don't matter. */
export function reportReasonCode(text) {
  const t = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (REPORT_REASON[t]) return REPORT_REASON[t];
  const lower = t.toLocaleLowerCase('tr');
  for (const [k, v] of Object.entries(REPORT_REASON)) if (k.toLocaleLowerCase('tr') === lower) return v;
  return 'other';
}
