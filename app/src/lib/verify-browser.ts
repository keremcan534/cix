// The verification page on Android (Yüz doğrulaması Android sorunu, 17 Dec 2026). On the live server a third of
// Android checks never started, most on phones whose own browser is the default (Oppo, Tecno, Huawei, Xiaomi's Mi
// Browser), and owners saw the camera never open, an English message instead. The page now opens in the app's own
// window (components/verify-web: a WebView with the camera granted, as the provider advises), after the app has the
// camera permission; a browser is only the fallback, Chrome first. iPhone the same since 22 Dec 2026: the page used to
// open in Safari's window, where the app itself never asked for the camera, so "Kamera" wasn't even in the app's iPhone
// settings and nobody could finish a check. Pure: tests/verify-browser.test.ts.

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

/** The same on iPhone. */
export const IOS_START_HINT = 'Kamera açılmadıysa: telefonun Ayarlar › Uygulamalar › Similar Club › Kamera iznini aç, sonra tekrar dene.';

/** Phones open the page in the app's own window, after the app has asked for the camera; the web build in the browser. */
export const verifyInApp = (os: string) => os === 'ios' || os === 'android';

/** The app's own words around the provider's page (the app's window): all Turkish. */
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
 * anything else (another app's scheme, intent:, file:, http) is refused. `top` false: a frame inside the page (iPhone
 * asks for those too), which may also be the page's own about: or blob: content.
 */
export function pageNav(url: string, top = true): 'back' | 'load' | 'block' {
  if (typeof url !== 'string') return 'block';
  if (url === VERIFY_RETURN || url.startsWith(`${VERIFY_RETURN}?`) || url.startsWith(`${VERIFY_RETURN}/`)) return 'back';
  if (/^https:\/\/[^\s]+$/i.test(url) || url === 'about:blank') return 'load';
  if (!top && /^(about|blob):/i.test(url)) return 'load';
  return 'block';
}

/**
 * How the window closes on Android (Play, 26 Dec 2026). Since 1.2.9 the page's way back closes it by itself, the moment
 * the camera step ends: the WebView was destroyed while its camera and drawing were still running, and on some Mali
 * phones (realme note 50, vivo V70 FE) the graphics driver then stopped the whole app. So the page is emptied first and
 * the window goes once that has happened: 'open' → 'emptying' (an empty page is loading) → 'empty' → closed.
 */
export type WindowPhase = 'open' | 'emptying' | 'empty';
export const EMPTY_PAGE = 'about:blank';
/** What the window shows: the provider's page, or the empty one while it closes. */
export const pageFor = (url: string, phase: WindowPhase) => (phase === 'open' ? url : EMPTY_PAGE);
/** Whether closing waits for the page to be emptied. iPhone closes at once; so does a page that never loaded. */
export const emptiesFirst = (os: string, failed: boolean) => os === 'android' && !failed;
/** A page finished loading: only the empty one moves the closing on (the provider's may still report itself). */
export const afterLoad = (phase: WindowPhase, url: unknown): WindowPhase => (phase === 'emptying' && url === EMPTY_PAGE ? 'empty' : phase);
/**
 * How long until the window goes (ms). Emptied: the camera still takes a moment to stop (0.2–0.35 s on the emulator;
 * 250 ms was too short in 5 of 8 tries), so a slow phone gets twice that. Nothing answered: it goes anyway.
 */
export const closeWait = (phase: WindowPhase): number | null => (phase === 'open' ? null : phase === 'empty' ? 700 : 1500);

/** The browser the provider tells apps to name in a WebView (a plain mobile Chrome), so its camera step runs. */
export const VERIFY_WEB_UA = 'Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

/**
 * What the window says it is. iPhone: Safari of the phone's own version (the page picks its video format and its iOS
 * camera steps by it; a plain WebView's name has no "Safari" and an Android one would be wrong there).
 */
export function verifyUa(os: string, version?: unknown): string {
  if (os !== 'ios') return VERIFY_WEB_UA;
  const m = typeof version === 'string' ? /^(\d+)\.(\d+)/.exec(version) : null;
  const [major, minor] = m ? [m[1], m[2]] : ['18', '5'];
  return `Mozilla/5.0 (iPhone; CPU iPhone OS ${major}_${minor} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${major}.${minor} Mobile/15E148 Safari/604.1`;
}
