// Gizlilik as a VIP / Rütbe right (owners, 26 Nov 2026; server/api/privacy.mjs PRIVACY_PERKS, levels.mjs): an
// account without the right doesn't see the choice at all. A live build has the server's list (GET /api/me/privacy
// `perks`); the demo works it out from its own VIP level and Rütbe tier with the default levels below.

/** Which right each Gizlilik choice needs. */
export const PRIVACY_PERK_OF = {
  showCurrentRoom: 'privacy_room',
  globalHideName: 'privacy_global',
  showOnline: 'privacy_online',
  showLastSeen: 'privacy_online',
  profileMarks: 'privacy_marks',
  marksFrom: 'privacy_marks',
  profilePublic: 'privacy_profile',
  // VIP ayrıcalıklarım (owners, 16 Dec 2026): rights that worked on their own, now choices, on at first.
  silentVisit: 'silent_visit',
  vipIcon: 'badge',
  vipFrame: 'frame',
  // Yankı's "Ana Sayfa'da öne çıkma" (owners, 16 Dec 2026).
  discoverBoost: 'discover_boost',
} as const;
/** The choices that are on at first and need their right to be on (Ayarlar › VIP ayrıcalıklarım; privacy.mjs ON_PERKS). */
export const ON_CHOICES = ['silentVisit', 'vipIcon', 'vipFrame', 'discoverBoost'] as const;
export type OnChoice = (typeof ON_CHOICES)[number];
export type PrivacyPerkKey = keyof typeof PRIVACY_PERK_OF;
export type PrivacyPerk = (typeof PRIVACY_PERK_OF)[PrivacyPerkKey];

/** Where a right opens: VIP level, Rütbe tier and Yankı level (null or none: that system doesn't give it). */
export type PerkAt = { vip: number | null; noble: number | null; charm?: number | null };
/** Where each right opens by default (the server's Seviye ayarları may move them): VIP level and Rütbe tier. */
export const PRIVACY_PERK_DEFAULTS: Record<PrivacyPerk, PerkAt> = {
  privacy_room: { vip: 2, noble: 1 },
  privacy_global: { vip: 3, noble: 2 },
  privacy_online: { vip: 4, noble: 3 },
  privacy_marks: { vip: 5, noble: 3 },
  privacy_profile: { vip: 6, noble: 4 },
  silent_visit: { vip: 7, noble: 3 },
  // The VIP icon and ring are VIP's (Rütbe has its own switches in Rütbe Ayrıcalıklarım).
  badge: { vip: 1, noble: null },
  frame: { vip: 1, noble: null },
  discover_boost: { vip: null, noble: null, charm: 1 },
};

/** The demo's rights from its VIP level and Rütbe tier. */
export function demoPrivacyPerks(vipLevel: number, nobleTier: number, charmLevel = 0): Set<string> {
  return new Set(
    Object.entries(PRIVACY_PERK_DEFAULTS)
      .filter(([, at]) => (at.vip !== null && vipLevel >= at.vip) || (at.noble !== null && nobleTier > 0 && nobleTier >= at.noble) || (at.charm != null && charmLevel >= at.charm))
      .map(([k]) => k),
  );
}

/**
 * Whether a choice shows. `perks` undefined: an older server that doesn't say (every choice, as before); null: not
 * read yet (none, so nothing flashes and then goes).
 */
export function privacyShown(perks: Set<string> | null | undefined, key: PrivacyPerkKey): boolean {
  // An older server doesn't keep these as choices: their switches would be refused there.
  if (perks === undefined) return !(ON_CHOICES as readonly string[]).includes(key);
  return !!perks && perks.has(PRIVACY_PERK_OF[key]);
}

/** The rights from a server answer: undefined when it sends none (older server); malformed entries are dropped. */
export function perksFromServer(v: unknown): Set<string> | undefined {
  return Array.isArray(v) ? new Set(v.filter((x): x is string => typeof x === 'string')) : undefined;
}

/**
 * Where each right opens as the server says (GET /api/me/privacy `perkLevels`), over the defaults; a malformed entry
 * keeps its default.
 */
export function perkLevelsFromServer(v: unknown): Record<string, PerkAt> {
  const out: Record<string, PerkAt> = { ...PRIVACY_PERK_DEFAULTS };
  if (!v || typeof v !== 'object') return out;
  const lvl = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);
  for (const [k, at] of Object.entries(v as Record<string, unknown>)) {
    if (!at || typeof at !== 'object') continue;
    const a = at as Record<string, unknown>;
    out[k] = { vip: lvl(a.vip), noble: lvl(a.noble), ...(lvl(a.charm) !== null && { charm: lvl(a.charm) }) };
  }
  return out;
}

/** A locked row's words: "VIP 7 ya da Kont ile açılır" (`tierName`: a Rütbe tier's name). */
export function lockLine(at: PerkAt | undefined, tierName: (tier: number) => string | undefined): string {
  const parts = [at?.vip != null && `VIP ${at.vip}`, at?.noble != null && tierName(at.noble), at?.charm != null && `Yankı ${at.charm}`].filter(Boolean);
  return parts.length ? `${parts.join(' ya da ')} ile açılır` : 'Şu an kapalı';
}
