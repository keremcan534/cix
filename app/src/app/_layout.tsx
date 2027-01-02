import '@/lib/fast-tr';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { DarkTheme, Stack, ThemeProvider, useRootNavigationState } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { memo, useEffect } from 'react';

import { RootCrashScreen, ScreenCrashScreen } from '@/components/crash-screen';
import { Intro, introReady, preloadIntro, splashGone } from '@/components/fx/intro';
import { ThemeFade } from '@/components/fx/theme-fade';
import { ScreenEnter } from '@/components/fx/screen-enter';
import { MatchLayer } from '@/components/match-layer';
import { CallHost } from '@/components/call-mini';
import { ReadyOfferHost } from '@/components/ready-offer';
import { IncomingCall } from '@/components/incoming-call';
import { IntroScreenHost } from '@/components/intro-screen';
import { InviteLinkJoin } from '@/components/invite-link-join';
import { EventCenterHost } from '@/components/events/event-center';
import { BeautyKeeper } from '@/components/beauty/gate';
import { CallQualityKeeper } from '@/components/call-quality-sheet';
import { NearbyKeeper } from '@/components/nearby-keeper';
import { FeatureGate, RemoteControl } from '@/components/remote-control';
import { ASKS_REVIEW, PlayReview } from '@/components/play-review';
import { RelationshipCelebration } from '@/components/relationship-celebration';
import { ReportWhere } from '@/components/report-where';
import { RoomHost } from '@/components/room/room-host';
import { SanctionLayer } from '@/components/sanction-screen';
import { SharedSongs } from '@/components/shared-songs';
import { UpdatePrompt } from '@/components/update-prompt';
import { ME } from '@/data/mock';
import { prepareAudioMode } from '@/lib/audio-mode';
import { IS_DEMO } from '@/lib/build';
import { adMeasure } from '@/lib/ad-measure';
import { startGoogleMeasure } from '@/lib/google-measure';
import { installCrashGuard, markStarted } from '@/lib/crash-guard';
import { startNativeGc } from '@/lib/native-gc';
import { preloadState } from '@/lib/persist';
import { initReporting, reportingOn } from '@/lib/reporting';
import { watchInstallSource } from '@/lib/install-source';
import { readInstallReferrer } from '@/lib/invite-pending';
import { setNavigationReady } from '@/lib/router';
import { SPLASH_FADE, SPLASH_WAIT } from '@/lib/splash';
import { setupVoice } from '@/lib/voice-setup';
import { liveMode } from '@/lib/live';
import { View } from 'react-native';
import { LiveSync } from '@/lib/live/sync';
import { noteTouch } from '@/lib/room-activity-core';
import { endRoom } from '@/lib/room-session';
import { AppProvider, useApp } from '@/store';
import { colors } from '@/theme';

// Real voice (LiveKit) on web when the server is configured; the simulated engine otherwise. The profile name
// (shared ME object, kept current by the store) names the server account on first sign-in.
setupVoice(() => ME.name);
// Before any room: our sounds' mode is set now, never while a room's voice runs (lib/audio-mode).
prepareAudioMode();

// Crash reports (Sentry) when the build has a DSN; first, so it sees everything after it (lib/reporting).
initReporting();

// Davet bağlantısı: the agency or friend code Google Play passed with this install, read once (lib/invite-pending).
void readInstallReferrer();
// Yükleme kaynağı: a new member's, if it couldn't be sent at the sign-up (lib/install-source).
watchInstallSource();

// Reklam ölçümü: goes on only on a phone whose owner allowed it (lib/ad-measure).
void adMeasure.boot();
// Google ölçümü: the same, with its own permission (lib/google-measure).
startGoogleMeasure();

// A stray error in a timer or a button handler no longer closes the app once it is up (lib/crash-guard).
installCrashGuard();

// What React drew and then replaced is given back to the phone once a minute, not only when the JS engine's own heap
// fills; in a busy room that took minutes and hundreds of MB (lib/native-gc-core).
startNativeGc();

// Keep the splash up until the saved state is loaded, so the app doesn't flash the login screen first. It then fades
// out in SPLASH_FADE (Android's default is 400 ms, iOS cuts; the web has no native splash) over the opening's first
// frame, which is the same picture and holds still meanwhile (components/fx/intro).
SplashScreen.setOptions({ duration: SPLASH_FADE, fade: true });
SplashScreen.preventAutoHideAsync().catch(() => {});
// The opening's first frame and the saved state start loading now, while the fonts do.
preloadIntro();
preloadState();
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const hideSplash = () => {
  markStarted();
  // The opening's layers have drawn (usually within a frame), or it won't play; never longer than SPLASH_WAIT. The
  // splash shows the same picture, so waiting for them is invisible; hiding it first would show bare navy.
  void Promise.race([introReady, delay(SPLASH_WAIT)]).then(() => {
    SplashScreen.hideAsync().catch(() => {});
    splashGone();
  });
};

// An error anywhere above the screens (store, saved state, room layer) shows a way out instead of a closed app.
export const ErrorBoundary = RootCrashScreen;

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.bg, primary: colors.primaryText, border: colors.border },
};

/** Tells lib/router when navigation is up: its waiting navigations run once the root navigation has its state, and
 *  calls wait again from the moment this tree is gone (Android ended the Activity in the background; JS goes on). */
function NavigationReady() {
  const key = useRootNavigationState()?.key;
  useEffect(() => {
    if (!key) return;
    setNavigationReady(true);
    return () => setNavigationReady(false);
  }, [key]);
  return null;
}

export default function RootLayout() {
  // The brand typeface, one file per weight (components/text picks it from fontWeight). A failed load falls back
  // to the system font instead of blocking the app.
  const [fontsLoaded, fontError] = useFonts({
    Jakarta: PlusJakartaSans_400Regular,
    JakartaMedium: PlusJakartaSans_500Medium,
    JakartaSemiBold: PlusJakartaSans_600SemiBold,
    JakartaBold: PlusJakartaSans_700Bold,
    JakartaExtraBold: PlusJakartaSans_800ExtraBold,
  });
  if (!fontsLoaded && !fontError) return <NavigationReady />;
  return (
    <AppProvider onReady={hideSplash}>
      <NavigationReady />
      {reportingOn() && <ReportWhere />}
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        {/* A touch anywhere: the room ranking's AFK check (lib/room-activity-core); the touch goes on as before. */}
        <View style={{ flex: 1 }} onTouchStart={() => noteTouch()}>
          <RootStack />
        </View>
      </ThemeProvider>
      {/* Dark ↔ light: the old background fades off the new look instead of a flash (components/fx/theme-fade). */}
      <ThemeFade />
      {/* Over everything while the first screen draws beneath it: the opening (components/fx/intro). */}
      <Intro />
    </AppProvider>
  );
}

/** The screens' list is built again only on a sign-in or sign-out, not with every change in the store. */
function RootStack() {
  const { loggedIn } = useApp();
  // Signed out: the room is left properly (mic, connection, membership). Here and not in RoomHost's unmount, which
  // also runs when Android rebuilds the app's window in the background (components/room/room-host).
  useEffect(() => {
    if (!loggedIn) endRoom('left');
  }, [loggedIn]);
  return <Screens loggedIn={loggedIn} />;
}

/**
 * iPhone: a screen whose rows, messages or tabs are swiped goes back from the screen's edge only. Since iOS 26 a swipe to
 * the right anywhere on a screen goes back, and it would take theirs (react-native-screens isFullScreenSwipeEffectivelyEnabled).
 */
const EDGE_BACK = { fullScreenGestureEnabled: false } as const;

const Screens = memo(function Screens({ loggedIn }: { loggedIn: boolean }) {
  // The live room and Hemen Tanış live above the stack, so they keep running on every screen.
  return (
    <>
      <Stack
        // Pushed screens slide in from the right on both platforms; screens with their own animation keep it.
        // A screen under the one in front isn't drawn again (ScreenEnter, store HoldApp): the app's shared state changes all
        // the time (coins, messages, a room's seconds) and every screen in the stack used to redraw with it, unseen, on the
        // JS thread. Expo Router's own `freezeOnBlur` does nothing (SDK 58).
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'ios_from_right' }}
        // A screen whose feature the server switched off shows a calm notice instead (components/remote-control).
        screenLayout={({ children }) => (
          <ScreenEnter>
            <FeatureGate>{children}</FeatureGate>
          </ScreenEnter>
        )}
        // A screen that fails to draw is replaced by its own error screen; tabs and the rest keep working.
        unstable_screenErrorBoundary={ScreenCrashScreen}
      >
        {/* Every screen must be listed in one of these groups: a route left out is added unprotected
            and opens from a deep link without signing in (tests/routes.test.ts checks this). */}
        <Stack.Protected guard={loggedIn}>
          <Stack.Screen name="(tabs)" />
          {/* The route only marks where the room is shown full screen; RoomHost renders the room itself. */}
          <Stack.Screen name="oda/[id]" options={{ animation: 'fade' }} />
          <Stack.Screen name="sohbet/[id]" options={EDGE_BACK} />
          <Stack.Screen name="cuzdan" options={{ presentation: 'modal' }} />
          <Stack.Screen name="kullanici/[id]" />
          <Stack.Screen name="arama/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="jeton-hazir" options={{ animation: 'fade' }} />
          <Stack.Screen name="eslesme" />
          <Stack.Screen name="tanis" options={{ animation: 'slide_from_bottom', gestureEnabled: false }} />
          <Stack.Screen name="yayinci/index" />
          <Stack.Screen name="yayinci/cek" />
          <Stack.Screen name="kimlik-dogrulama" />
          <Stack.Screen name="yayinci/mesajlar" />
          <Stack.Screen name="yayinci/performans" />
          <Stack.Screen name="asistan" />
          <Stack.Screen name="ajans/index" />
          <Stack.Screen name="ajans/sohbet" />
          <Stack.Screen name="ajans/ofis" />
          <Stack.Screen name="ajans/coins-bank" />
          <Stack.Screen name="ajans/merkez" />
          <Stack.Screen name="magaza" options={EDGE_BACK} />
          {/* Oyun merkezi and one game full screen (app/oyunlar, app/oyun): empty while the server has the games off. */}
          <Stack.Screen name="oyunlar" />
          {/* No edge swipe back on iPhone: a swipe in the game left it; the game has its own close button. */}
          <Stack.Screen name="oyun" options={{ gestureEnabled: false }} />
          <Stack.Screen name="canta" />
          <Stack.Screen name="bildirimler" />
          <Stack.Screen name="destek" />
          <Stack.Screen name="ayarlar" options={EDGE_BACK} />
          <Stack.Screen name="gorevler" />
          <Stack.Screen name="siralama" options={EDGE_BACK} />
          <Stack.Screen name="vip" options={EDGE_BACK} />
          <Stack.Screen name="rutbe-ayricaliklarim" />
          <Stack.Screen name="aile" options={EDGE_BACK} />
          <Stack.Screen name="gelir/index" />
          <Stack.Screen name="gelir/detay" />
          <Stack.Screen name="gelir/hediye" />
          <Stack.Screen name="gelir/kaynak" />
          <Stack.Screen name="davet" />
          <Stack.Screen name="seviye" />
          <Stack.Screen name="oda-seviye" options={EDGE_BACK} />
          {/* İlişki (docs/ILISKI_SISTEMI_PLAN.md): my relationship, its proposals and its settings. */}
          <Stack.Screen name="iliski/index" />
          <Stack.Screen name="iliski/ayarlar" />
          <Stack.Screen name="iliski/seviyeler" />
          <Stack.Screen name="iliski/siralama" />
          <Stack.Screen name="iliski/gorevler" />
          <Stack.Screen name="iliski/anilar" />
          <Stack.Screen name="iliski/koleksiyon" />
          <Stack.Screen name="iliski/gecmis" />
          <Stack.Screen name="iliski/kurallar" />
          <Stack.Screen name="koruma/index" options={EDGE_BACK} />
          <Stack.Screen name="koruma/kurallar" />
          <Stack.Screen name="kabile/index" />
          <Stack.Screen name="kabile/sohbet" options={EDGE_BACK} />
          <Stack.Screen name="kabile/merkez" />
          <Stack.Screen name="kabile/iliski" />
          <Stack.Screen name="kabile/kasa" />
          <Stack.Screen name="kabile/uyeler" />
          <Stack.Screen name="kabile/ayarlar" />
          <Stack.Screen name="kabile/gecmis" />
          <Stack.Screen name="kabile/hazine" />
          <Stack.Screen name="kabile/anit" />
          <Stack.Screen name="coins-bank" />
          <Stack.Screen name="coins-bank-odeme" />
          <Stack.Screen name="ajans/basvuru" />
          {/* İz önizleme (Yönetim › Hediyeler): the mark kinds on a photo with this phone's drawing; reads only the public
              catalog and changes nothing, so signed in is enough (staff open it from Yönetim). */}
          <Stack.Screen name="iz-onizleme" />
          {/* Staff and demo screens that only have local sample data so far (sample roles, providers, agency stats):
              a live build leaves them out, so a deep link or a typed URL is redirected to an open screen instead. */}
          <Stack.Protected guard={!liveMode()}>
            <Stack.Screen name="yetki" />
            <Stack.Screen name="animasyon-yonetimi" />
            <Stack.Screen name="pk-yonetimi" />
            <Stack.Screen name="ajans/panel" />
            <Stack.Screen name="ajans/ag" />
            <Stack.Screen name="ajans/hesap/[id]" />
            <Stack.Screen name="ajans/yonetim/index" />
            <Stack.Screen name="ajans/yonetim/[id]" />
          </Stack.Protected>
          {/* The server test screen is for preview builds (it is linked only there); a store build leaves it out. */}
          <Stack.Protected guard={IS_DEMO}>
            <Stack.Screen name="sunucu-hesabi" />
          </Stack.Protected>
        </Stack.Protected>
        <Stack.Protected guard={!loggedIn}>
          <Stack.Screen name="giris" />
        </Stack.Protected>
      </Stack>
      {loggedIn && <LiveSync />}
      {loggedIn && <RoomHost />}
      {loggedIn && <MatchLayer />}
      {/* "Google Play'de değerlendir" after a good room visit, under the calls (components/play-review). */}
      {loggedIn && ASKS_REVIEW && <PlayReview />}
      {loggedIn && <IncomingCall />}
      {loggedIn && <CallHost />}
      {loggedIn && liveMode() && <ReadyOfferHost />}
      {/* Etkinlik Merkezi, opened from the Odalar calendar, a room or a notice (components/events/open). */}
      {loggedIn && <EventCenterHost />}
      {/* Kalp Seviyesi kutlaması: our relationship reached a new level (live mode). */}
      {loggedIn && <RelationshipCelebration />}
      {/* Açılış ekranı: the management's event poster once the opening is over (components/intro-screen). */}
      {loggedIn && <IntroScreenHost />}
      {/* Davet bağlantısı: an agency's link joins her to that agency once she is signed in (components/invite-link-join). */}
      {loggedIn && liveMode() && <InviteLinkJoin />}
      {/* A song shared to the app on iPhone goes into Kütüphanem (components/shared-songs). */}
      {loggedIn && liveMode() && <SharedSongs />}
      {/* Over everything, signed in or not: a ban refusal can come from the sign-in screen itself. */}
      <SanctionLayer signedIn={loggedIn} />
      {/* The server's notice and required update, signed in or not. */}
      <RemoteControl />
      {/* Güzellik ve filtre: my camera's settings, ready before a call or a room opens it. */}
      {loggedIn && <BeautyKeeper />}
      {loggedIn && <CallQualityKeeper />}
      {loggedIn && <NearbyKeeper />}
      {/* A newer APK is out: download and install it from inside the app (components/update-prompt). */}
      <UpdatePrompt />
    </>
  );
});
