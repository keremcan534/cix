// Kimlik ve yüz doğrulaması (server/api/verify.mjs, docs/YUZ_DOGRULAMA.md): the server's answer read defensively (a
// malformed one is no state, a check of another shape is none, never a crash) and what the screen says about it.
// Pure: tests/verify-core.test.ts.

export type VerifyKind = 'id' | 'face';
export type VerifyStatus = 'pending' | 'approved' | 'review' | 'declined' | 'expired';
export type VerifyCheck = { id: number; kind: VerifyKind; status: VerifyStatus; at: string | null; decidedAt: string | null; reasons: string[]; url: string | null };
/** The explicit consent's text as the server sends it; the screen shows it and sends back its version. */
export type VerifyConsent = { version: string; title: string; lines: string[]; accept: string };
export type VerifyState = {
  on: Record<VerifyKind, boolean>;
  id: VerifyCheck | null;
  face: VerifyCheck | null;
  /** The blue badge: my face matched this very profile photo. */
  verified: boolean;
  /** An approved ID check: money out is open when it is required. */
  idVerified: boolean;
  /** Canlı ayarlar require the ID check for money out now (an older server; from 11 Dec 2026 always false). */
  payoutNeedsId: boolean;
  /** Canlı ayarlar require the face check for money out now (owners, 11 Dec 2026: the face check, not the ID). */
  payoutNeedsFace: boolean;
  consent: Record<VerifyKind, VerifyConsent | null>;
  /** The checks to show (an older server sends none: both). */
  kinds: VerifyKind[];
  /** Kadın yüz doğrulaması: my face check showed a woman. */
  womanVerified: boolean;
  /** A "Kadın" account whose face check hasn't shown a woman yet (it may verify again even with a badge). */
  womanNeeded: boolean;
  /** The day the woman check becomes needed ('YYYY-MM-DD'), or null. */
  womanVerifyFrom: string | null;
  /**
   * Cinsiyet doğrulaması (owners, 13 Dec 2026): the face check is a live selfie whose gender is compared with the
   * account's, nothing matched with the profile photo and no badge (an older server: false, the photo match).
   */
  genderCheck: boolean;
  /** Under genderCheck: my gender is verified. */
  genderVerified: boolean;
};

export const VERIFY_KINDS: VerifyKind[] = ['id', 'face'];
const STATUSES: VerifyStatus[] = ['pending', 'approved', 'review', 'declined', 'expired'];
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** Only the provider's page over https opens (never another scheme an answer might carry). */
export const verifyUrl = (v: unknown): string | null => {
  const s = str(v);
  return s && /^https:\/\/[^\s]+$/.test(s) && s.length <= 1000 ? s : null;
};

export function parseCheck(v: unknown): VerifyCheck | null {
  const o = obj(v);
  if (!o) return null;
  const kind = o.kind === 'id' || o.kind === 'face' ? o.kind : null;
  const status = STATUSES.includes(o.status as VerifyStatus) ? (o.status as VerifyStatus) : null;
  const id = typeof o.id === 'number' && Number.isSafeInteger(o.id) ? o.id : null;
  if (!kind || !status || id === null) return null;
  return {
    id,
    kind,
    status,
    at: str(o.at),
    decidedAt: str(o.decidedAt),
    reasons: Array.isArray(o.reasons) ? o.reasons.filter((x): x is string => typeof x === 'string') : [],
    url: status === 'pending' ? verifyUrl(o.url) : null,
  };
}

export function parseConsent(v: unknown): VerifyConsent | null {
  const o = obj(v);
  if (!o) return null;
  const version = str(o.version);
  const title = str(o.title);
  const accept = str(o.accept);
  const lines = Array.isArray(o.lines) ? o.lines.filter((x): x is string => typeof x === 'string' && !!x) : [];
  return version && title && accept && lines.length ? { version, title, lines, accept } : null;
}

/** GET /api/verify; null when it isn't one (an older server has no such call: 404, also null upstream). */
export function parseVerifyState(v: unknown): VerifyState | null {
  const o = obj(v);
  if (!o) return null;
  const on = obj(o.on);
  const consent = obj(o.consent);
  return {
    on: { id: on?.id === true, face: on?.face === true },
    id: parseCheck(o.id),
    face: parseCheck(o.face),
    verified: o.verified === true,
    idVerified: o.idVerified === true,
    payoutNeedsId: o.payoutNeedsId === true,
    payoutNeedsFace: o.payoutNeedsFace === true,
    consent: { id: parseConsent(consent?.id), face: parseConsent(consent?.face) },
    kinds: kindsOf(o.kinds),
    womanVerified: o.womanVerified === true,
    womanNeeded: o.womanNeeded === true,
    womanVerifyFrom: dayOf(o.womanVerifyFrom),
    genderCheck: o.genderCheck === true,
    genderVerified: o.genderVerified === true,
  };
}

/** The kinds to show, in the server's order; anything else (or nothing) is both, as before. */
function kindsOf(v: unknown): VerifyKind[] {
  const xs = Array.isArray(v) ? VERIFY_KINDS.filter((k) => v.includes(k)) : [];
  return xs.length ? xs : [...VERIFY_KINDS];
}
/** A 'YYYY-MM-DD' day, or null. */
export const dayOf = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** The card's title and what it is for. */
export const KIND_TEXT: Record<VerifyKind, { title: string; why: string; done: string }> = {
  id: {
    title: 'Kimlik doğrulaması',
    why: 'Para çekmek ve ajans ödemesi almak için. Kimlik kartının ya da pasaportunun fotoğrafını ve kısa bir canlı selfie çekersin.',
    done: 'Kimliğin doğrulandı. Para çekebilirsin.',
  },
  face: {
    title: 'Yüz doğrulaması',
    why: 'Kısa bir canlı selfie çekersin; yüzün profil fotoğrafınla eşleşirse profilinde mavi rozet görünür.',
    done: 'Profil fotoğrafın doğrulandı; mavi rozetin açık. Fotoğrafını değiştirirsen rozet düşer.',
  },
};

/** The face card's words while it is the gender check. */
export const GENDER_TEXT = {
  title: 'Cinsiyet doğrulaması',
  why: 'Kısa bir canlı selfie çekersin; yüzünden cinsiyetin doğrulanır. Profil fotoğrafınla karşılaştırılmaz.',
  done: 'Cinsiyetin doğrulandı.',
};
/** The card's words for `kind` as the server runs it now. */
export const kindText = (kind: VerifyKind, s: Pick<VerifyState, 'genderCheck'>) => (kind === 'face' && s.genderCheck ? GENDER_TEXT : KIND_TEXT[kind]);
/**
 * Whether `kind` is done for me: the ID check; the gender check (a woman's account whose woman check passed counts,
 * whatever else the answer says: the server refuses her a new one); or the photo match (a woman's showing a woman).
 */
export const kindDone = (kind: VerifyKind, s: VerifyState) => (kind === 'id' ? s.idVerified : s.genderCheck ? s.genderVerified || s.womanVerified : s.verified && !s.womanNeeded);

/**
 * Ben › Kimlik Doğrulamam's red dot (owners, 23 Dec 2026: "yapanda çıkmasın, yapmayanda çıksın"): lit until my gender
 * check has passed. `genderVerified` undefined: not read yet, so no dot flashes for someone who did it; null: an older
 * server, which says only the badge.
 */
export const verifyDot = (p: { verified: boolean; womanVerified?: boolean; genderVerified: boolean | null | undefined }) =>
  !p.womanVerified && (p.genderVerified === undefined ? false : p.genderVerified === null ? !p.verified : !p.genderVerified);

/** What the card says about my latest check of `kind` (null: none yet). */
export function statusText(kind: VerifyKind, c: VerifyCheck | null, verifiedNow: boolean, genderCheck = false): string | null {
  if (verifiedNow) return kindText(kind, { genderCheck }).done;
  if (!c) return null;
  switch (c.status) {
    case 'pending':
      return 'Doğrulama yarım kaldı. Devam etmek için tekrar aç; bitirdiysen sonuç birkaç dakika içinde burada görünür.';
    case 'review':
      // Kadın yüz doğrulaması: the AI couldn't say, the same face may be elsewhere, or the team decides this account.
      if (c.reasons.some((r) => r === 'gender_unsure' || r === 'staff_only' || r === 'possible_duplicate_face')) return 'Ekibimiz inceliyor; sonuç burada yazacak.';
      if (c.reasons.includes('provider_review')) return 'Doğrulaman inceleniyor. Sonuç genelde bir gün içinde burada görünür.';
      return 'Doğrulaman ekibimizde inceleniyor (bazı bilgiler hesabınla uyuşmadı ya da okunamadı). Sonuç burada görünür; sorun olursa Destek’e yaz.';
    case 'declined':
      if (c.reasons.includes('staff_reset')) return 'Doğrulaman yönetim tarafından sıfırlandı. Yeniden doğrulayabilirsin.';
      return 'Doğrulama tamamlanamadı. Aydınlık bir yerde, kimliğin ve yüzün net görünecek şekilde tekrar dene.';
    case 'expired':
      return 'Önceki doğrulama yarıda kaldı. Yeniden başlatabilirsin.';
    case 'approved':
      // An approved face check for an older photo: the badge dropped with the new one.
      if (kind === 'face' && genderCheck) return 'Doğrulaman tamamlandı; sonuç birkaç dakika içinde burada görünür.';
      return kind === 'face' ? 'Profil fotoğrafını değiştirdin; rozet için yeni fotoğrafla tekrar doğrula.' : KIND_TEXT.id.done;
  }
}

/** Whether the card offers to (re)start: not while it waits for staff, not once it is done. */
export const canStart = (kind: VerifyKind, s: VerifyState) => s.on[kind] && !kindDone(kind, s) && s[kind]?.status !== 'review';
/** Why the face check matters to a woman's account (Kadın yüz doğrulaması). */
export const WOMAN_WHY_TEXT = 'Kadın hesaplarda profilinde kadın görünmen ve yayıncılık, para çekme, Hemen Tanış için gerekir.';
/** Whether there is anything to withdraw consent for (a check of that kind exists). */
export const canWithdraw = (kind: VerifyKind, s: VerifyState) => !!s[kind];

/**
 * The Ben tab's strip for a woman's account that hasn't verified (null: none): before the day, until when; after it,
 * that "Kadın" doesn't show. `now` for the tests.
 */
export function womanStrip(gender: string | undefined, verified: boolean | undefined, day: string | null | undefined, now = Date.now()): string | null {
  if (gender !== 'Kadın' || verified || !day) return null;
  const start = Date.parse(`${day}T00:00:00+03:00`);
  if (!Number.isFinite(start)) return null;
  const words = new Date(start).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' });
  return now < start ? `${words} tarihine kadar yüzünü doğrula, yoksa profilinde kadın görünmez.` : 'Profilinde kadın görünmüyor: yüzünü doğrula.';
}

/**
 * The profile's "Doğrulama" card (kullanici/[id]): the blue badge (the photo match); else the gender check (Cinsiyet
 * doğrulaması, owners 14 Dec 2026: the only check for now, a woman's or a man's); else an invitation on my own profile
 * and "not yet" on someone else's. `genderVerified` undefined: an older server, which said only the badge.
 */
export function verifyCard(p: { verified: boolean; genderVerified?: boolean; gender?: string | null; isMe: boolean }): { done: boolean; text: string } {
  if (p.verified) return { done: true, text: 'Gerçek kişi doğrulandı · mavi rozet aktif' };
  if (p.genderVerified) {
    if (p.isMe) return { done: true, text: 'Cinsiyetin doğrulandı' };
    return { done: true, text: p.gender === 'Kadın' ? 'Kadın hesabı doğrulandı' : p.gender === 'Erkek' ? 'Erkek hesabı doğrulandı' : 'Cinsiyeti doğrulandı' };
  }
  return { done: false, text: p.isMe ? (p.genderVerified === false ? 'Kısa bir selfie ile cinsiyetini doğrula' : 'Selfie ile doğrula, mavi rozet al') : 'Bu kullanıcı henüz doğrulanmadı.' };
}
