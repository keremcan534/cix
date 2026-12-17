// The verification page on Android (Yüz doğrulaması Android sorunu, 17 Dec 2026). On the live server a third of
// Android checks never started, most on phones whose own browser is the default (Oppo, Tecno, Huawei, Xiaomi's Mi
// Browser), and owners saw the camera never open, an English message instead. The page now opens in the app's own
// window (components/verify-web: a WebView with the camera granted, as the provider advises), after the app has the
// camera permission; a browser is only the fallback, Chrome first. Pure: tests/verify-browser.test.ts.

/** Browsers whose Custom Tab runs the provider's live camera step, best first. */
export const GOOD_BROWSERS = [
  'com.android.chrome',
  'com.chrome.beta',
  'com.chrome.dev',
  'com.sec.android.app.sbrowser',
  'com.microsoft.emmx',
  'org.mozilla.firefox',
  'com.brave.browser',
];

type Browsers = { browserPackages?: unknown; servicePackages?: unknown; defaultBrowserPackage?: unknown; preferredBrowserPackage?: unknown };
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

/**
 * The package to open the page in, from expo-web-browser's getCustomTabsSupportingBrowsersAsync answer: the default
 * when it is a good one, else the first good one installed; undefined (the phone decides) when none is.
 */
export function pickBrowser(b: Browsers | null | undefined): string | undefined {
  if (!b || typeof b !== 'object') return undefined;
  const have = new Set([...list(b.browserPackages), ...list(b.servicePackages)]);
  const def = typeof b.defaultBrowserPackage === 'string' ? b.defaultBrowserPackage : undefined;
  if (def && GOOD_BROWSERS.includes(def)) return def;
  return GOOD_BROWSERS.find((p) => have.has(p));
}

/** What POST /api/verify/start records as `client`: platform, app version and browser ("android 1.2.5 com.android.chrome"). */
export function clientText(os: string, version: string | null | undefined, browser: string | undefined): string {
  const v = typeof version === 'string' && /^[0-9][0-9.]{0,19}$/.test(version) ? version : '?';
  const b = browser && /^[a-z0-9._]{1,50}$/i.test(browser) ? browser : os === 'android' ? 'default' : '';
  return [os, v, b].filter(Boolean).join(' ').slice(0, 80);
}

/** Said under a check that was opened but never started, on Android: how to get the camera step to run. */
export const ANDROID_START_HINT = 'Kamera açılmadıysa: telefonun Ayarlar › Uygulamalar › Similar Club › İzinler bölümünden kamera iznini aç, sonra tekrar dene.';

/** The app's own words around the provider's page (Android shows it in the app's window): all Turkish. */
export const VERIFY_WEB_TEXT = {
  title: 'Cinsiyet doğrulaması',
  loading: 'Doğrulama açılıyor…',
  cameraTitle: 'Kamera izni gerekli',
  camera: 'Doğrulama kısa bir canlı selfie ister. Similar Club’a kamera izni ver; izin vermediysen telefonun Ayarlar bölümünden açabilirsin.',
  failed: 'Doğrulama sayfası açılamadı. Bağlantını kontrol edip tekrar dene.',
  retry: 'Tekrar dene',
  browser: 'Tarayıcıda aç',
  close: 'Kapat',
  settings: 'Ayarları aç',
};

/** Where the provider's page sends the person back when it is done (server/api/verify.mjs VERIFY_CALLBACK). */
export const VERIFY_RETURN = 'similarclub://kimlik-dogrulama';
/**
 * What the app's window does with a page the provider's flow opens: the way back closes it ('back'), https pages load,
 * anything else (another app's scheme, intent:, file:, http) is refused.
 */
export function pageNav(url: string): 'back' | 'load' | 'block' {
  if (typeof url !== 'string') return 'block';
  if (url === VERIFY_RETURN || url.startsWith(`${VERIFY_RETURN}?`) || url.startsWith(`${VERIFY_RETURN}/`)) return 'back';
  if (/^https:\/\/[^\s]+$/i.test(url) || url === 'about:blank') return 'load';
  return 'block';
}

/** The browser the provider tells apps to name in a WebView (a plain mobile Chrome), so its camera step runs. */
export const VERIFY_WEB_UA = 'Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
