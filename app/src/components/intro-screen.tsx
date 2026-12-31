// Açılış ekranı (owners, 30 Nov 2026; docs/ACILIS_EKRANI.md): once the opening (components/fx/intro) is over, the
// management's event poster fills the screen for a few seconds, like other social apps announce their big events:
// the picture, optionally the event's title, days and a big countdown over it, and an "N Atla" button in the top
// right that counts down each second. At 0, on Atla or on the phone's back button it fades away onto the home screen;
// a tap on the poster opens its link (an event, a ranking…). The poster comes from Duyuru ve etkinlik › Açılış Ekranı
// (server/api/intro-screens.mjs); the rules (reading the answer, the countdown, how often) are in lib/intro-screen.
//
// It never makes the opening wait: the answer and the picture load while the opening plays. When the opening ends the
// poster shows only if its picture is already in hand (or within a short grace); otherwise this start shows none.
// The last answer is kept, so the next start can draw it at once while the server is asked again; a fresh "none"
// wins over a kept one. Only a signed-in live build asks, once per start, never over a room or a call opened from
// a notification.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname, type Href } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Image, Platform, Pressable, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { openingEndedAt, whenOpeningOver } from '@/components/fx/intro';
import { afterShown, countdownText, daysText, introOf, mayShow, pickIntro, shownOf, spotCorner, spotScale, type IntroArt, type IntroScreen } from '@/lib/intro-screen';
import { liveMode } from '@/lib/live';
import { fetchIntro, introSeen } from '@/lib/live/intro-screen';
import { noticeHref } from '@/lib/notice-links';

/** The app's own posters (Açılış Ekranı's ready pictures). */
const ART: Record<IntroArt, ImageSourcePropType> = {
  'cok-yakinda': require('../../assets/acilis/cok-yakinda.webp'),
  sahne: require('../../assets/acilis/sahne.webp'),
};
const KEPT_KEY = 'similarclub:intro-screen';
const SHOWN_KEY = 'similarclub:intro-screen-shown';
/** After the opening ends, how long the answer and the picture may still take before this start shows none. */
const GRACE_MS = 1200;
/** A poster that opens later than this after the opening (a sign-in in this run) is left for the next start. */
const LATE_MS = 4000;
const FADE_MS = 240;
const NATIVE = Platform.OS !== 'web';
/** Screens a notification may open straight into: a poster over them would hide what the person came for. */
const BUSY = /^\/(?:oda|arama|sohbet)\//;

/** Once per start of the app (a store reset remounts the tree). */
let asked = false;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const readJson = (key: string) =>
  AsyncStorage.getItem(key)
    .then((v) => (v ? (JSON.parse(v) as unknown) : null))
    .catch(() => null);

/** The picture's source, and whether it is ready to draw (an address is fetched into the image cache first). */
const sourceOf = (s: IntroScreen): ImageSourcePropType => (s.imageUrl ? { uri: s.imageUrl } : ART[s.art as IntroArt]);
const prefetched = new Map<string, Promise<boolean>>();
function prepare(s: IntroScreen): Promise<boolean> {
  if (!s.imageUrl) return Promise.resolve(Boolean(s.art && ART[s.art as IntroArt]));
  let p = prefetched.get(s.imageUrl);
  if (!p) {
    p = Image.prefetch(s.imageUrl).then(
      (ok) => ok !== false,
      () => false,
    );
    prefetched.set(s.imageUrl, p);
  }
  return p;
}

/** Mounted once for the signed-in app (app/_layout): decides at the opening's end, then draws the poster. */
export function IntroScreenHost() {
  const [poster, setPoster] = useState<IntroScreen | null>(null);
  const pathname = usePathname();
  const where = useRef(pathname);
  useEffect(() => {
    where.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (asked || !liveMode()) return;
    const ended = openingEndedAt();
    if (ended !== null && Date.now() - ended > LATE_MS) return;
    asked = true;
    let gone = false;
    const kept = readJson(KEPT_KEY).then((v) => {
      const k = introOf(v);
      if (k) void prepare(k);
      return k;
    });
    let fresh: IntroScreen | null | undefined;
    const answered = fetchIntro().then(
      (f) => {
        fresh = f;
        if (f) void prepare(f);
        (f ? AsyncStorage.setItem(KEPT_KEY, JSON.stringify(f)) : AsyncStorage.removeItem(KEPT_KEY)).catch(() => {});
      },
      () => {},
    );
    const cancel = whenOpeningOver(() => {
      void (async () => {
        const until = Date.now() + GRACE_MS;
        await Promise.race([answered, delay(GRACE_MS)]);
        const s = pickIntro(fresh, await kept);
        if (!s || gone || BUSY.test(where.current ?? '')) return;
        const shown = shownOf(await readJson(SHOWN_KEY));
        if (!mayShow(s, shown)) return;
        const ready = await Promise.race([prepare(s), delay(Math.max(0, until - Date.now())).then(() => false)]);
        if (!ready || gone || BUSY.test(where.current ?? '')) return;
        AsyncStorage.setItem(SHOWN_KEY, JSON.stringify(afterShown(s, shown))).catch(() => {});
        introSeen(s.id, 'view');
        setPoster(s);
      })();
    });
    return () => {
      gone = true;
      cancel();
    };
  }, []);

  if (!poster) return null;
  return <IntroPoster s={poster} onClose={() => setPoster(null)} />;
}

/** The poster itself: full screen over everything, fading in and out. Exported for the preview screen and tests. */
export function IntroPoster({ s, onClose }: { s: IntroScreen; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [left, setLeft] = useState(s.seconds);
  const [fade] = useState(() => new Animated.Value(0));
  const closing = useRef(false);
  const href = noticeHref(s.link ?? undefined, true);
  const days = s.showText ? daysText(s) : '';
  const count = countdownText(s.countdownTo);
  const canSkip = s.seconds - left >= s.skipAfter;
  // A countdown placed by hand waits for its own size and the screen's (the poster is still fading in then).
  const [screen, setScreen] = useState<{ width: number; height: number } | null>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const corner = s.countdownSpot && screen && box ? spotCorner(s.countdownSpot, screen, box, insets) : null;

  const close = useCallback(
    (then?: () => void) => {
      if (closing.current) return;
      closing.current = true;
      Animated.timing(fade, { toValue: 0, duration: FADE_MS, easing: Easing.in(Easing.quad), useNativeDriver: NATIVE }).start(() => {
        onClose();
        then?.();
      });
    },
    [fade, onClose],
  );
  const skip = useCallback(() => {
    if (closing.current) return;
    introSeen(s.id, 'skip');
    close();
  }, [close, s.id]);

  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: FADE_MS, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }).start();
  }, [fade]);
  useEffect(() => {
    if (left <= 0) {
      close();
      return;
    }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left, close]);
  useEffect(() => {
    // Android's back button: the same as Atla (once it works), never past the poster.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canSkip) skip();
      return true;
    });
    return () => sub.remove();
  }, [canSkip, skip]);

  const open = () => {
    if (!href || closing.current) return;
    introSeen(s.id, 'click');
    close(() => router.push(href as Href));
  };
  const scale = fade.interpolate({ inputRange: [0, 1], outputRange: [1.04, 1] });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { opacity: fade }]} accessibilityViewIsModal onLayout={(e) => setScreen(e.nativeEvent.layout)}>
      <Pressable style={StyleSheet.absoluteFill} onPress={open} disabled={!href} accessibilityRole={href ? 'button' : 'image'} accessibilityLabel={[s.title, days, count ? `${s.countdownLabel} ${count[0]} ${count[1]}` : ''].filter(Boolean).join(', ')}>
        <Animated.Image source={sourceOf(s)} style={[styles.cover, { transform: [{ scale }] }]} resizeMode="cover" accessibilityIgnoresInvertColors />
        {s.showText && <LinearGradient pointerEvents="none" colors={['rgba(10,4,24,0.78)', 'rgba(10,4,24,0.35)', 'rgba(10,4,24,0)']} locations={[0, 0.55, 1]} style={[styles.topShade, { height: insets.top + 260 }]} />}
        {count && s.countdownSize === 'big' && !s.countdownSpot && <LinearGradient pointerEvents="none" colors={['rgba(10,4,24,0)', 'rgba(10,4,24,0.45)', 'rgba(10,4,24,0)']} style={styles.midShade} />}

        <View pointerEvents="none" style={[styles.words, { paddingTop: insets.top + 58 }]}>
          {s.showText && (
            <>
              <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1}>
                {s.title}
              </Text>
              {!!days && (
                <LinearGradient colors={['rgba(255,231,168,0)', '#FFE7A8', '#FFE7A8', 'rgba(255,231,168,0)']} locations={[0, 0.18, 0.82, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.daysBand}>
                  <Text style={styles.days} maxFontSizeMultiplier={1}>
                    {days}
                  </Text>
                </LinearGradient>
              )}
            </>
          )}
        </View>

        {count && !s.countdownSpot && (
          <View pointerEvents="none" style={styles.count}>
            <Countdown s={s} count={count} k={1} />
          </View>
        )}
        {count && s.countdownSpot && screen && (
          <View pointerEvents="none" style={[styles.spot, { maxWidth: screen.width - 16 }, corner ?? styles.unplaced]} onLayout={(e) => setBox(e.nativeEvent.layout)}>
            <Countdown s={s} count={count} k={spotScale(screen.height)} />
          </View>
        )}

        {href && (
          <View pointerEvents="none" style={[styles.go, { bottom: insets.bottom + 34 }]}>
            <Text style={styles.goText} maxFontSizeMultiplier={1}>
              Ayrıntılar için dokun ›
            </Text>
          </View>
        )}
      </Pressable>

      <Pressable
        onPress={skip}
        disabled={!canSkip}
        hitSlop={12}
        style={({ pressed }) => [styles.skip, { top: insets.top + 12 }, !canSkip && styles.skipWait, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        accessibilityLabel={canSkip ? `Atla, ${left} saniye` : `${left} saniye`}
      >
        <Text style={styles.skipText} maxFontSizeMultiplier={1}>
          {left} Atla
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/** The countdown: its line, then the number with its unit under it (big) or beside it on a dark plate (small). `k` shrinks its letters. */
function Countdown({ s, count, k }: { s: IntroScreen; count: [number, string]; k: number }) {
  if (s.countdownSize === 'small') {
    return (
      <View style={styles.plate}>
        {!!s.countdownLabel && (
          <Text style={[styles.plateLabel, { fontSize: 14 * k, lineHeight: 19 * k }]} numberOfLines={2} maxFontSizeMultiplier={1}>
            {s.countdownLabel}
          </Text>
        )}
        <Text style={[styles.plateCount, { fontSize: 30 * k, lineHeight: 37 * k }]} numberOfLines={1} maxFontSizeMultiplier={1}>
          {count[0]} {count[1]}
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.big}>
      {!!s.countdownLabel && (
        <View style={styles.labelRow}>
          <LinearGradient colors={['rgba(255,231,168,0)', '#FFE7A8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.rule} />
          <Text style={[styles.label, { fontSize: 18 * k, lineHeight: 23 * k }]} numberOfLines={2} maxFontSizeMultiplier={1}>
            {s.countdownLabel}
          </Text>
          <LinearGradient colors={['#FFE7A8', 'rgba(255,231,168,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.rule} />
        </View>
      )}
      <Text style={[styles.number, { fontSize: 150 * k, lineHeight: 160 * k }]} maxFontSizeMultiplier={1}>
        {count[0]}
      </Text>
      <Text style={[styles.unit, { fontSize: 30 * k }]} maxFontSizeMultiplier={1}>
        {count[1]}
      </Text>
    </View>
  );
}

const GOLD = '#FFD36B';
const styles = StyleSheet.create({
  root: { zIndex: 1000, elevation: 1000, backgroundColor: '#12061A', overflow: 'hidden' },
  cover: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, width: '100%', height: '100%' },
  topShade: { position: 'absolute', top: 0, left: 0, right: 0 },
  midShade: { position: 'absolute', left: 0, right: 0, top: '34%', height: '30%' },
  words: { position: 'absolute', top: 0, left: 24, right: 24, alignItems: 'center', gap: 10 },
  title: {
    color: '#FFE39A',
    fontSize: 40,
    lineHeight: 46,
    fontWeight: '800',
    textAlign: 'center',
    textShadowColor: 'rgba(107,58,6,0.95)',
    textShadowOffset: { width: 0, height: 3 },
    textShadowRadius: 6,
  },
  daysBand: { paddingHorizontal: 34, paddingVertical: 5 },
  days: { color: '#3B2300', fontSize: 16, fontWeight: '800', letterSpacing: 0.5 },
  count: { position: 'absolute', left: 0, right: 0, top: '36%', alignItems: 'center' },
  spot: { position: 'absolute', alignItems: 'center' },
  unplaced: { left: 0, top: 0, opacity: 0 },
  big: { alignItems: 'center' },
  plate: {
    maxWidth: 330,
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingVertical: 9,
    borderRadius: 18,
    backgroundColor: 'rgba(20,8,40,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,231,168,0.6)',
  },
  plateLabel: { color: '#FFF4D6', fontWeight: '700', textAlign: 'center' },
  plateCount: { color: GOLD, fontWeight: '800' },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 24, marginBottom: 4 },
  rule: { height: 2, width: 36, borderRadius: 1 },
  label: {
    flexShrink: 1,
    color: '#FFF4D6',
    fontWeight: '700',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  number: {
    color: GOLD,
    fontWeight: '800',
    textShadowColor: 'rgba(138,82,8,0.95)',
    textShadowOffset: { width: 0, height: 5 },
    textShadowRadius: 10,
  },
  unit: {
    marginTop: -8,
    color: '#FFE39A',
    fontWeight: '800',
    textShadowColor: 'rgba(107,58,6,0.95)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },
  go: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(20,8,40,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,231,168,0.7)',
  },
  goText: { color: '#FFF4D6', fontSize: 14, fontWeight: '700' },
  skip: {
    position: 'absolute',
    right: 14,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.38)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  skipWait: { opacity: 0.6 },
  skipText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});
