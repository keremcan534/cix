// Live mode account actions (lib/live): Google, Apple (iPhone) and e-mail sign-in, adding an address or checking a number in
// Ayarlar, signing out, deleting the account and reporting someone, the parts Google Play asks for. Screens call
// these only in live mode; the prototype keeps its local flows.
import { Platform } from 'react-native';

import { adMeasure } from '@/lib/ad-measure';
import { showAlert } from '@/lib/alert';
import * as api from '@/lib/api';
import { appleCredential } from '@/lib/apple-sign-in';
import { googleMeasure } from '@/lib/google-measure';
import { googleAvailable, googleIdToken, googleSignOut } from '@/lib/google-sign-in';
import { applyServerUser, liveMode, liveSignIn, message, toServer } from '@/lib/live';
import { noteNewMember } from '@/lib/install-source';
import { deletedText, pendingFrom, setPendingDelete, type PendingDelete, type SignInWay } from '@/lib/delete-wait';
import { stopPush } from '@/lib/push';
import { retrySeconds, reusableCode, type SentCode } from '@/lib/verify-code';
import { cleanNote, evidenceOf, userReportBody, type PersonLine, type ReportedLine } from '@/lib/line-report';
import { uploadPhoto, type PickedImage } from '@/lib/live/profile';
import { isServerId } from '@/data/mock';

/** "Google ile devam et" on the welcome screen: a live build with the client id and the native module. */
export const googleSignInOffered = () => liveMode() && googleAvailable();

/** The server profile as the phone's own profile (`me`): every field from the server, nothing kept from the demo. */
export { profileFromServer } from '@/lib/me-view';

/**
 * A sign-in to an account that waits to be erased: the answer is kept for giris/geri-al, and the refusal goes on. Every
 * sign-in forgets the last one's answer first.
 */
const orWaiting = (way: SignInWay) => (e: unknown): never => {
  setPendingDelete(e instanceof api.ApiError ? pendingFrom(e.data, way) : null);
  throw e;
};

/**
 * Google's account picker, then the server session. Null when the person closed the picker. `needsProfile`:
 * a new account (or one without gender and age yet) goes through the profile screen first.
 */
export async function signInWithGoogle() {
  setPendingDelete(null);
  const token = await googleIdToken();
  if (!token) return null;
  const { user, isNew } = await api.googleSignIn(token, deviceLabel()).catch(orWaiting('google'));
  void adMeasure.signedIn(user.id, isNew);
  void googleMeasure.signedIn(user.id, isNew);
  noteNewMember(user.id, isNew);
  // The balance into the store, like every other sign-in.
  await liveSignIn(user.name);
  return { user, isNew, needsProfile: isNew || !user.gender || user.age === null };
}

/**
 * "Apple ile devam et" (iPhone): Apple's sheet, then the server session. Null when the person closed the sheet.
 * `needsProfile` as for Google.
 */
export async function signInWithApple() {
  setPendingDelete(null);
  const c = await appleCredential();
  if (!c) return null;
  const { user, isNew } = await api.appleSignIn(c.idToken, c.nonce, c.name, deviceLabel()).catch(orWaiting('apple'));
  void adMeasure.signedIn(user.id, isNew);
  void googleMeasure.signedIn(user.id, isNew);
  noteNewMember(user.id, isNew);
  await liveSignIn(user.name);
  return { user, isNew, needsProfile: isNew || !user.gender || user.age === null };
}

/**
 * "Giriş yap" on the welcome screen: this phone's own account again after "Çıkış yap" (one phone, one account).
 * An account that never finished its profile goes through the profile screen first.
 */
export async function signInWithDevice() {
  await forgetEndedSignIn();
  const user = (await liveSignIn('Yeni üye')) as api.ServerMe;
  return { user, needsProfile: !user.gender || user.age === null };
}

/**
 * Before this phone's own account (the welcome screen's device ways, test servers): an e-mail, phone or Google
 * sign-in whose session ended on its own (expired, ended from another phone) is still remembered here, and it
 * would refuse the device key ("yeniden giriş yap"). It is forgotten first, as "Çıkış yap" does. Never fails.
 */
export async function forgetEndedSignIn() {
  try {
    if (await api.signedInWithAccount()) await api.logout();
  } catch {
    // Storage hiccup: the sign-in after this says what went wrong.
  }
}

export type CodeKind = 'email' | 'phone';
/** The session list's name for this phone. */
const deviceLabel = () => (Platform.OS === 'ios' ? 'iPhone' : Platform.OS === 'web' ? 'Web' : 'Android');

// The last code asked for on the welcome screens: going back and asking again for the same address within the
// wait reuses it (the code in the mailbox still works) instead of a refusal to wait.
let lastCode: (SentCode & { kind: CodeKind }) | null = null;

/**
 * Signing in with a code, step 1: a code to the address (or the number, where the server allows phone sign-in).
 * `resend`: the person asked for a new one. `retryAfter` = seconds until another can be asked for.
 */
export async function startSignInCode(kind: CodeKind, target: string, resend = false) {
  const now = Date.now();
  const again = !resend && lastCode?.kind === kind ? reusableCode(lastCode, target, now) : null;
  if (again) return again;
  const r = kind === 'email' ? await api.emailStart(target) : await api.otpStart(target);
  const retryAfter = retrySeconds(r.retryAfter);
  lastCode = { kind, target, challenge: r.challenge, resendAt: now + retryAfter * 1000 };
  return { retryAfter, challenge: r.challenge };
}

/** Step 2: the code opens the session. `needsProfile`: a new account (or one without gender and age) fills its profile first. */
export async function signInWithCode(kind: CodeKind, target: string, code: string, challenge: string) {
  setPendingDelete(null);
  const r = await (kind === 'email' ? api.emailVerify(target, code, challenge, deviceLabel()) : api.otpVerify(target, code, challenge, undefined, deviceLabel())).catch((e: unknown) => {
    // The code was right, so it is used up: the next try asks for a new one.
    if (e instanceof api.ApiError && e.data.code === 'delete_pending') lastCode = null;
    return orWaiting(kind)(e);
  });
  const { user: u, isNew } = r;
  void adMeasure.signedIn(u.id, isNew);
  void googleMeasure.signedIn(u.id, isNew);
  noteNewMember(u.id, isNew);
  lastCode = null;
  // The full account (profile, e-mail) and the balance into the store, like every other sign-in.
  const user = (await liveSignIn(u.name)) as api.ServerMe;
  // Only the phone's code asks for a password: an e-mail, Google or Apple account may set one in Ayarlar.
  return { user, isNew, needsProfile: isNew || !user.gender || user.age === null, needsPassword: 'needsPassword' in r && r.needsPassword };
}

/** "Şifreyle giriş": the app ID or phone number and the password open the session, no code. */
export async function signInWithPassword(login: string, password: string) {
  setPendingDelete(null);
  const { user: u } = await api.passwordSignIn(login, password, deviceLabel()).catch(orWaiting('password'));
  const user = (await liveSignIn(u.name)) as api.ServerMe;
  return { user, needsProfile: !user.gender || user.age === null };
}

/** "Hesabımı geri al": the waiting account comes back and is signed in. */
export async function restoreLiveAccount(p: PendingDelete) {
  const { user: u } = await api.restoreAccount(p.restoreToken, p.provider, deviceLabel());
  setPendingDelete(null);
  const user = (await liveSignIn(u.name)) as api.ServerMe;
  return { user, needsProfile: !user.gender || user.age === null };
}

/** "Çıkış yap" there: the account goes on waiting; Google's picker asks again next time. */
export async function leavePendingDelete(p: PendingDelete) {
  setPendingDelete(null);
  if (p.provider === 'google') await googleSignOut();
}

/** Sets or changes the account's password; the store learns at once that there is one. */
export async function savePassword(password: string, current?: string) {
  applyServerUser({ user: await api.setPassword(password, current) });
}

/** Ayarlar: a code to an address or a number for this account. */
export const startLinkCode = (kind: CodeKind, target: string) => (kind === 'email' ? api.linkEmailStart(target) : api.linkPhoneStart(target));
/** Ayarlar: the code adds the address or checks the number; the store gets the new account at once. */
export async function verifyLinkCode(kind: CodeKind, target: string, code: string, challenge: string) {
  const user = kind === 'email' ? await api.linkEmailVerify(target, code, challenge) : await api.linkPhoneVerify(target, code, challenge);
  applyServerUser({ user });
  return user;
}

/**
 * After "Çıkış yap": a Google, e-mail or phone account's session ends on the server and on the phone, so the
 * next person signs in with their own account. A device account keeps its session (it is this phone's account
 * either way).
 */
export async function liveSignOut() {
  // This phone stops getting the account's notifications (while the session can still say so), a device account's
  // too: signed out, nobody here should see its messages (signing in again registers the phone again).
  const mine = await api.heldSession();
  await stopPush();
  // Signed in again while that was on its way (a slow network): the new session is not this sign-out's to end.
  if ((await api.heldSession()) !== mine) return;
  if (!(await api.signedInWithAccount())) return;
  const google = await api.signedInWithGoogle();
  if ((await api.logout(false, mine)) && google) await googleSignOut();
}

/** Asks the server to delete the account; the caller then clears this phone (store resetAll). */
export async function deleteLiveAccount() {
  const r = await api.deleteAccount();
  await googleSignOut();
  return r;
}

/**
 * Settings → Hesabı sil in a live build: asked twice, then sent to the server (DELETE /api/me), where it waits 7 days. Afterwards
 * `clearPhone` forgets everything on this phone, which lands on the welcome screen.
 */
export function confirmDeleteLiveAccount(clearPhone: () => void) {
  const run = async () => {
    let said: ReturnType<typeof deletedText>;
    try {
      said = deletedText(await deleteLiveAccount());
    } catch (e) {
      showAlert('Hesap silinemedi', `${message(e)}\n\nBiraz sonra tekrar deneyebilirsin.`);
      return;
    }
    clearPhone();
    setTimeout(() => showAlert(said.title, said.body), 500);
  };
  const again = () =>
    showAlert('Emin misin?', 'Hesabın hemen kapanır ve 7 gün sonra silinir. Bu 7 gün içinde giriş yaparsan geri alabilirsin; sonrasında geri getirilemez.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Hesabımı sil', style: 'destructive', onPress: () => void run() },
    ]);
  showAlert(
    'Hesabı sil',
    '7 gün sonra profilin, fotoğrafın, mesajların, takip ve engel listen ile odaların kalıcı olarak silinir; kalan jeton ve elmasların da kullanılamaz. Yasal olarak saklanması gereken ödeme kayıtları, adınla bağı kesilerek tutulur.',
    [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Devam et', style: 'destructive', onPress: () => setTimeout(again, 450) },
    ],
  );
}

/** 'moment' / 'comment': an Anlar post or comment (its server id); 'family': an Aile (its server id). */
export type ReportType = 'user' | 'room' | 'moment' | 'comment' | 'family';
/** True when the report goes to the server: a real person (not me), a real room or an Anlar post in a live build. */
export const reportsToServer = (type: ReportType, id: string) =>
  liveMode() && (type === 'user' ? id !== 'me' && !!toServer(id) : type === 'room' ? isServerId(id) : /^\d{1,18}$/.test(id));

/** Evidence picked or gathered on the phone (owners, 17 Dec 2026): screenshots, from a room its id and the person's lines, and the direct messages picked (their server ids). */
export type ReportExtras = { photos?: readonly PickedImage[]; room?: string; lines?: readonly PersonLine[]; messages?: readonly number[] };

/** The screenshots put in the storage (made smaller, lib/live/profile 'report'), in order; their addresses. */
export async function uploadReportPhotos(photos: readonly PickedImage[] = []) {
  const out: string[] = [];
  for (const p of photos) out.push(await uploadPhoto('report', p));
  return out;
}

/**
 * A report for the moderators' queue (POST /api/report). The same thing reported twice counts once. `line`: a person
 * reported for something they wrote in a room's chat (owners, 16 Dec 2026), that line goes with it (lib/line-report).
 * `extras`: screenshots (uploaded first) and, for a person reported from a room, the room and their last lines there;
 * the server copies the last direct messages between us itself.
 */
export async function liveReport(type: ReportType, id: string, reason: string, note?: string, line?: ReportedLine, extras?: ReportExtras) {
  const target = type === 'user' ? toServer(id) : id;
  if (!target) throw new Error('Bu kişiye şu an ulaşılamıyor');
  const photos = await uploadReportPhotos(extras?.photos);
  const evidence = { room: extras?.room, lines: extras?.lines, messages: extras?.messages, photos };
  if (type === 'user') {
    await api.apiRequest('POST', '/api/report', userReportBody(target, reason, note, line, evidence));
    return;
  }
  const clean = cleanNote(note);
  await api.apiRequest('POST', '/api/report', { type, id: target, reason, ...(clean ? { note: clean } : {}), ...evidenceOf(type, evidence) });
}
