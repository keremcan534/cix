// Sign in with Apple on the iPhone: Apple's sheet gives an identity token, which our server checks
// (POST /api/auth/apple, lib/live/account). App Store guideline 4.8 asks for it wherever Google sign-in is offered.
// iPhone only: Android and the web never offer it (the native module exists only in an iOS build, and
// isAvailableAsync is false elsewhere).
//
// Every sign-in makes a random nonce: Apple gets its SHA-256 and puts it in the token, the server gets the
// original and checks the two match. Apple gives the name only on the first sign-in; it is sent then and names a
// new account. The one-use authorization code goes along too: with it the server can take the permission back at Apple
// when the account is erased (App Store guideline 5.1.1(v)). The address may be hidden (a private relay address) or missing; the server copes with both.
import { getRandomBytes, digestStringAsync, CryptoDigestAlgorithm } from 'expo-crypto';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform } from 'react-native';

/** True when this phone can show "Apple ile devam et" (an iOS build on iOS 13 or later). Never throws. */
export async function appleAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Random bytes as URL-safe letters (6 bits each). */
const nonceText = (bytes: Uint8Array) => {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (const b of bytes) out += abc[b & 63];
  return out;
};

/** The first name Apple gave (or the family name, or the nickname), trimmed; '' when none. */
function nameOf(full: AppleAuthentication.AppleAuthenticationFullName | null | undefined): string {
  const pick = [full?.givenName, full?.familyName, full?.nickname].find((v) => typeof v === 'string' && v.trim());
  return typeof pick === 'string' ? pick.trim().slice(0, 40) : '';
}

/**
 * Apple's sheet: the identity token, the nonce to send with it, the first-time name and the code ('' when Apple gave
 * none: the sign-in works without it). Null when the person
 * closed the sheet.
 */
export async function appleCredential(): Promise<{ idToken: string; nonce: string; name: string; code: string } | null> {
  if (!(await appleAvailable())) throw new Error('Apple ile giriş bu telefonda yok.');
  const nonce = nonceText(getRandomBytes(32));
  const hashed = (await digestStringAsync(CryptoDigestAlgorithm.SHA256, nonce)).toLowerCase();
  try {
    const c = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (typeof c?.identityToken !== 'string' || !c.identityToken) throw new Error('Apple giriş bilgisini vermedi. Biraz sonra tekrar dene.');
    return { idToken: c.identityToken, nonce, name: nameOf(c.fullName), code: typeof c.authorizationCode === 'string' ? c.authorizationCode : '' };
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && /CANCEL/i.test(code)) return null;
    throw e instanceof Error ? e : new Error(String(e));
  }
}
