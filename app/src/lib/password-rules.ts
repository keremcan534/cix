// Hesap şifresi (docs/SIFRE.md): what the phone checks before it asks the server, and where a sign-in goes next. Pure, so
// the node tests load it. The server decides (server/api/password.mjs): its list of too easy ones is not copied here.

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 64;

const length = (s: string) => [...s].length;

/** What is wrong with a new password and its repeat, in screen order; null when it can be sent. */
export function newPasswordProblem(password: string, again: string): { field: 'password' | 'again'; text: string } | null {
  const bad = (text: string) => ({ field: 'password' as const, text });
  if (!password) return bad('Yeni şifreni yaz.');
  if (length(password) < PASSWORD_MIN) return bad('Şifren en az 8 karakter olmalı.');
  if (length(password) > PASSWORD_MAX) return bad('Şifren en çok 64 karakter olabilir.');
  if (password !== password.trim()) return bad('Şifrenin başında ve sonunda boşluk olmasın.');
  if (!/[^\d\s]/.test(password)) return bad('Yalnız rakam olmasın, harf de ekle.');
  if (!again) return { field: 'again', text: 'Şifreni bir kez daha yaz.' };
  if (again !== password) return { field: 'again', text: 'İki şifre aynı değil.' };
  return null;
}

/** "Şifreyle giriş" can be tried: an ID (8 digits) or a phone number, and a password. The server reads which it is. */
export const canTryPassword = (login: string, password: string) => login.replace(/\D/g, '').length >= 8 && password.length > 0;

/** The screen after a code: a password to set (none yet, or "Şifremi unuttum"), then the profile, then the app. */
export const afterCode = (r: { needsPassword: boolean; needsProfile: boolean }, renewing: boolean): 'sifre' | 'profil' | 'app' =>
  r.needsPassword || renewing ? 'sifre' : r.needsProfile ? 'profil' : 'app';
