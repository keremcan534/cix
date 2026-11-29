// İlişki (the owners' "SimilarClub — Master Relationship System v1.0", 29 Nov 2026; docs/ILISKI_SISTEMI_PLAN.md): the
// rules, pure. A relationship is an active Çift bond (bonds.mjs, kind 'cift') that has its two relationship_members rows
// (151): one per person, so nobody has two. Every number is Canlı ayarlar's (live-registry.mjs, group "İlişki"); the
// defaults are the owners' decisions of 29 Nov 2026.

const GROUP = 'İlişki';
const n = (field, label, def, min, max, unit, help) => ({ group: GROUP, field, label, default: def, bounds: { min, max, step: 1 }, unit, help, text: (a, b) => `${label}: ${a} → ${b}${unit}.` });
const onOff = (field, label, help) => ({ group: GROUP, field, label, default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: `${help} 1: açık, 0: kapalı.`, text: (a, b) => `${label}: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.` });

/** Canlı ayarlar entries (live-registry.mjs roomEntries): key → { field, label, default, bounds, unit, help, text }. */
export const REL_AMOUNTS = {
  rel_answer_hours: n('relAnswerHours', 'Teklif geçerlilik süresi', 24, 1, 168, ' sa', 'İlişki teklifi bu kadar saat içinde kabul edilmezse düşer; ücretli teklif hediyesinin jetonu gönderene döner.'),
  rel_refuse_cooldown_days: n('relRefuseCooldownDays', 'Ret sonrası aynı kişiye bekleme', 3, 0, 60, ' gün', 'Reddedilen teklif bu kadar gün aynı kişiye yeniden gönderilemez (0: hemen gönderilebilir).'),
  rel_min_age: n('relMinAge', 'En küçük yaş', 18, 18, 99, ' yaş', 'İki tarafın da profilinde doğum tarihi olmalı ve bu yaşı geçmiş olmalı.'),
  rel_min_account_days: n('relMinAccountDays', 'Hesabın en az yaşı', 3, 0, 365, ' gün', 'İki hesap da en az bu kadar gün önce açılmış olmalı (sahte partner hesaplarına karşı).'),
  rel_note_max: n('relNoteMax', 'Teklif mesajı: en uzun', 120, 0, 300, ' karakter', 'Teklifle gönderilebilecek isteğe bağlı mesajın en çok uzunluğu (0: mesaj yok).'),
  rel_free_proposal: onOff('relFreeProposal', 'Ücretsiz teklif (İlk Bağ)', 'Teklif hediye seçmeden, jetonsuz gönderilebilir.'),
};

/** The rules from a Canlı ayarlar snapshot (its fields), the defaults where one is missing. */
export function relRulesOf(s) {
  return Object.fromEntries(Object.values(REL_AMOUNTS).map((x) => [x.field, Number.isSafeInteger(s?.[x.field]) ? s[x.field] : x.default]));
}
export const REL_DEFAULTS = relRulesOf(null);

/** A proposal sent without a gift (İlk Bağ): no coins, no diamonds. Kept in bonds.proposal_gift. */
export const FREE_PROPOSAL = 'free';
/** The name the free proposal goes by. */
export const FREE_PROPOSAL_NAME = 'İlk Bağ';
/** The app's own proposal gift (Kalbim Seninle in the panel today): a proposal from an app that sends no gift uses it. */
export const DEFAULT_PROPOSAL_GIFT = 'bag-cift';

/**
 * Why `who` may not take part in a relationship now, or null: a missing or too young birth date, an account younger
 * than the rule. `who`: { birth_date, created_at }; `ageOf` is core.mjs's. The codes go to the app.
 */
export function eligibility(who, rules, ageOf, now = new Date()) {
  if (!who?.birth_date) return { code: 'age_needed' };
  if (ageOf(who.birth_date, now) < rules.relMinAge) return { code: 'too_young' };
  const days = (now.getTime() - new Date(who.created_at).getTime()) / 86_400_000;
  if (days < rules.relMinAccountDays) return { code: 'account_new', days: Math.max(1, Math.ceil(rules.relMinAccountDays - days)) };
  return null;
}

/** Whole Türkiye days from `since` to `now`, the first day counted as day 1 (the relationship's day counter). */
export function relationshipDays(since, now = new Date()) {
  if (!since) return 0;
  const day = (d) => {
    const t = new Date(new Date(d).getTime() + 3 * 3_600_000);
    return Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
  };
  return Math.max(1, Math.round((day(now) - day(since)) / 86_400_000) + 1);
}

/**
 * The relationship as other people may see it: the stricter of the two partners' choices wins (spec §27). `a`, `b`:
 * each partner's preferences row (null: the defaults, everything on but shared memories).
 */
export const PREF_KEYS = ['show_profile', 'show_ranking', 'show_level', 'show_days', 'share_memories', 'mic_effect', 'entry_effect', 'notify'];
export const PREF_FIELDS = { show_profile: 'showProfile', show_ranking: 'showRanking', show_level: 'showLevel', show_days: 'showDays', share_memories: 'shareMemories', mic_effect: 'micEffect', entry_effect: 'entryEffect', notify: 'notify' };
export const PREF_DEFAULTS = { show_profile: true, show_ranking: true, show_level: true, show_days: true, share_memories: false, mic_effect: true, entry_effect: true, notify: true };
export const prefsOf = (row) => Object.fromEntries(PREF_KEYS.map((k) => [PREF_FIELDS[k], typeof row?.[k] === 'boolean' ? row[k] : PREF_DEFAULTS[k]]));
/** Both partners' choices together: a public showing needs both (notify is each person's own and stays theirs). */
export function sharedPrefs(a, b) {
  const pa = prefsOf(a);
  const pb = prefsOf(b);
  return Object.fromEntries(Object.keys(pa).map((k) => [k, pa[k] && pb[k]]));
}
