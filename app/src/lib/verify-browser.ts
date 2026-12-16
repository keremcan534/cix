// Which browser opens the verification page on Android (Yüz doğrulaması Android sorunu, 17 Dec 2026). On the live
// server a third of Android checks never started, most on phones whose own browser is the default (Oppo, Tecno,
// Huawei, Xiaomi's Mi Browser): their Custom Tabs open the provider's page but its camera step doesn't run. A browser
// known to run it goes first when the phone has one; else the phone's own choice. Pure: tests/verify-browser.test.ts.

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
export const ANDROID_START_HINT = 'Sayfa açılmadıysa ya da kamera çalışmadıysa: telefonunda Google Chrome yüklü ve güncel olsun, Chrome’un kamera izni açık olsun; sonra tekrar dene.';
