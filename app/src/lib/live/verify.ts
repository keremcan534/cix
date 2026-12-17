// Kimlik ve yüz doğrulaması on the server (server/api/verify.mjs): my state, opening the provider's page in the
// browser under the consent the screen showed, asking again on the way back, and withdrawing consent. The provider's
// page sends the person back to the app (similarclub://kimlik-dogrulama); the screen asks the server then.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import * as api from '@/lib/api';
import { message } from '@/lib/live';
import { retryPendingInvite } from '@/lib/invite-pending';
import { useSteady } from '@/lib/use-steady';
import { clientText, pickBrowser } from '@/lib/verify-browser';
import { parseCheck, parseVerifyState, verifyUrl, type VerifyCheck, type VerifyKind, type VerifyState } from '@/lib/verify-core';

const readOrThrow = (v: unknown): VerifyState => {
  const s = parseVerifyState(v);
  if (!s) throw new Error('Doğrulama bilgisi okunamadı. Tekrar dene.');
  return s;
};

/** My checks, the badge and the consent texts. An older server has no such call: null. */
export async function loadVerify(): Promise<VerifyState | null> {
  try {
    return readOrThrow(await api.verifyState());
  } catch (e) {
    if (e instanceof api.ApiError && e.status === 404) return null;
    throw e;
  }
}

/**
 * Opens a session for `kind` under consent `version`: { url } to open, or { check } when it is already decided or
 * waits for staff (no page). A changed consent text comes back as { consentChanged } with the new state to show.
 */
export async function startVerify(kind: VerifyKind, version: string, client?: string): Promise<{ url: string | null; check: VerifyCheck | null; consentChanged?: true }> {
  try {
    const r = await api.verifyStart(kind, version, client);
    return { url: verifyUrl(r.url), check: parseCheck(r.check) };
  } catch (e) {
    if (e instanceof api.ApiError && e.status === 409 && (e.data as { code?: string }).code === 'consent_changed') return { url: null, check: null, consentChanged: true };
    throw e;
  }
}

/** Where the provider's page sends the person back (server/api/verify.mjs VERIFY_CALLBACK). */
const RETURN_URL = 'similarclub://kimlik-dogrulama';

/**
 * Android: the browser the provider's page opens in (lib/verify-browser pickBrowser: Chrome first, never a phone
 * maker's own browser when a good one is installed); undefined elsewhere, or when the phone can't say. Asked each time:
 * the person may have installed Chrome after the hint.
 */
export async function verifyBrowser(): Promise<string | undefined> {
  if (Platform.OS !== 'android') return undefined;
  try {
    const b = await import('expo-web-browser');
    return pickBrowser(await b.getCustomTabsSupportingBrowsersAsync());
  } catch {
    return undefined;
  }
}

/** What POST /api/verify/start records as `client` (platform, app version, browser), so staff can tell phones apart. */
export async function verifyClient(browser: string | undefined): Promise<string> {
  let version: string | null = null;
  try {
    version = (await import('expo-application')).nativeApplicationVersion;
  } catch {
    version = null;
  }
  return clientText(Platform.OS, version, browser);
}

/**
 * Opens the provider's page in a window over the app (Chrome Custom Tab / Safari view; expo-web-browser), which closes
 * when the page sends the person back or with its X; resolves then. `pkg`: Android's browser package to open it in
 * (verifyBrowser); if that one won't open, the phone's own choice. A build without the module: the phone's browser.
 */
export async function openVerifyPage(url: string, pkg?: string): Promise<void> {
  // Linking comes with the file's own import: loading react-native later (a dynamic import) read every export of it, and on
  // iOS one of them throws ("Cannot read property 'default' of undefined"), so the check never opened (15 Dec 2026).
  let browser: typeof import('expo-web-browser') | null = null;
  try {
    browser = await import('expo-web-browser');
  } catch {
    browser = null;
  }
  if (!browser?.openAuthSessionAsync) {
    await Linking.openURL(url);
    return;
  }
  if (pkg) {
    try {
      await browser.openAuthSessionAsync(url, RETURN_URL, { showInRecents: true, browserPackage: pkg });
      return;
    } catch {
      // Gone since it was picked, or it refused: the phone's own choice below.
    }
  }
  try {
    await browser.openAuthSessionAsync(url, RETURN_URL, { showInRecents: true });
  } catch {
    await Linking.openURL(url);
  }
}

/** Back from the provider's page: the state as the server reads it from the provider now. */
export async function refreshVerify(kind: VerifyKind): Promise<VerifyState> {
  await api.verifyRefresh(kind);
  return readOrThrow(await api.verifyState());
}

/** Consent withdrawn for `kind`: my checks and the provider's copy go; resolves with the state after. */
export async function withdrawVerify(kind: VerifyKind): Promise<VerifyState> {
  await api.verifyWithdraw(kind);
  return readOrThrow(await api.verifyState());
}

/**
 * Kimlik Doğrulamam's state (app/kimlik-dogrulama): read once when the screen opens, and again when the provider's link
 * brings it back with another `status`; then the provider is asked for each check (back from its page, or a check left
 * open: the webhook may be late), and for the kind whose page was opened when the app comes back to the front.
 * `verified`: my badge as the app shows it; `setVerified` runs only when the server's answer differs.
 */
export function useVerifyState(live: boolean, status: string | undefined, verified: boolean, setVerified: (verified: boolean) => void) {
  const [state, setState] = useState<VerifyState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The kind whose page was opened: asked again when the app comes back.
  const opened = useRef<VerifyKind | null>(null);
  // My badge as last known here: the app's, or the one just handed to it (the next answer can come before the app drew).
  const badge = useRef(verified);
  useEffect(() => {
    badge.current = verified;
  }, [verified]);

  // The same function on every draw (lib/use-steady; it runs on answers, after the draw). The reads below depend on it:
  // setVerified is the store's updateMe, new on every draw of the app, and each answer drew the app again, so the
  // screen read the server (and asked the provider) in an endless loop while it was open.
  const show = useSteady((s: VerifyState | null) => {
    setState(s);
    // Davet bağlantısı: an agency code kept for her face check joins as soon as the check counts.
    if (s?.verified && !s.womanNeeded) retryPendingInvite();
    // My own badge on the Ben tab and my profile follows the server's answer; an unchanged one draws nothing again.
    if (!s || s.verified === badge.current) return;
    badge.current = s.verified;
    setVerified(s.verified);
  });

  const load = useCallback(async () => {
    try {
      show(await loadVerify());
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoaded(true);
    }
  }, [show]);

  const back = useCallback(
    async (kind: VerifyKind) => {
      try {
        show(await refreshVerify(kind));
      } catch {
        // The next visit asks again; what was shown stays.
      }
    },
    [show],
  );

  useEffect(() => {
    if (!live) return;
    let alive = true;
    loadVerify()
      .then((s) => {
        if (!alive) return;
        show(s);
        setError(null);
        // Back through the provider's link (?verificationSessionId=…&status=…), or a check left open (the webhook may
        // be late): ask the provider now.
        for (const k of s?.kinds ?? []) if (status || s?.[k]?.status === 'pending') back(k);
      })
      .catch((e) => alive && setError(message(e)))
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [live, show, back, status]);

  useEffect(() => {
    if (!live) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active' || !opened.current) return;
      const k = opened.current;
      opened.current = null;
      back(k);
    });
    return () => sub.remove();
  }, [live, back]);

  /** The provider's page for `kind` is opening in the browser: it is asked for when the app comes back. */
  const pageOpened = useCallback((kind: VerifyKind) => {
    opened.current = kind;
  }, []);

  /** The provider's page closed inside the app (its in-app window): asked for now, not on the next return to the front. */
  const pageClosed = useCallback(
    (kind: VerifyKind) => {
      if (opened.current === kind) opened.current = null;
      back(kind);
    },
    [back],
  );

  return { state, loaded, error, load, show, pageOpened, pageClosed };
}
