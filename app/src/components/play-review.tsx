// "Similar Club'ı Google Play'de değerlendir" (owners, 2 Jan 2027): our own card after a good room visit, with
// "Değerlendir" (our page in Google Play) and "Daha sonra"; the rules are in lib/play-review-core. It took the place of
// Google's own window, which may not be opened from a button. Only for the app installed from Google Play: the preview and
// Huawei APKs (they carry a build number) have no page to rate there, and the App Store allows only its own window.
import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { Button, GradientButton } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { APP_BUILD } from '@/lib/app-update';
import { IS_DEMO } from '@/lib/build';
import { heldCall } from '@/lib/live/call-session';
import { afterGoodVisit, askNow, calmPath, dayOf, NEW_REVIEW, noteDay, rateNow, reviewOf, type ReviewState } from '@/lib/play-review-core';
import { getSession, watchSession } from '@/lib/room-session';
import { makeStyles, radius, SCRIM, space, useTheme } from '@/theme';

export const ASKS_REVIEW = Platform.OS === 'android' && !IS_DEMO && APP_BUILD === 0;
const KEY = 'similarclub:play-review';

const load = async () => {
  try {
    const v = await AsyncStorage.getItem(KEY);
    try {
      return reviewOf(v ? JSON.parse(v) : null);
    } catch {
      return NEW_REVIEW;
    }
  } catch {
    return null;
  }
};
const save = (s: ReviewState) => AsyncStorage.setItem(KEY, JSON.stringify(s));
const PAGE = 'com.similarclub.app';
/** The Play app; on a phone where it is switched off, the same page in the browser. */
const store = () => Linking.openURL(`market://details?id=${PAGE}`).catch(() => Linking.openURL(`https://play.google.com/store/apps/details?id=${PAGE}`));

/** Mounted once for the signed-in app (app/_layout), under the call screens: a call that comes in covers the card. */
export function PlayReview() {
  const pathname = usePathname();
  const where = useRef(pathname);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    where.current = pathname;
  }, [pathname]);

  useEffect(() => {
    const today = () => void noteDay({ load, save }, dayOf(new Date())).catch(() => {});
    const calm = () => AppState.currentState === 'active' && !getSession().session && !heldCall() && calmPath(where.current);
    today();
    const front = AppState.addEventListener('change', (s) => s === 'active' && today());
    const stop = afterGoodVisit(
      () => getSession().session,
      watchSession,
      () => void askNow({ load, save, calm, show: () => setOpen(true) }, Date.now()).catch(() => {}),
    );
    return () => {
      front.remove();
      stop();
    };
  }, []);

  const later = useCallback(() => setOpen(false), []);
  const rate = () => {
    setOpen(false);
    rateNow({ load, save, store }).catch(() => showAlert('Google Play açılamadı', 'İnternetini kontrol edip daha sonra yeniden dene.'));
  };
  // A notice may open a chat or a room under it: the card waits for a tab to come back.
  return open && calmPath(pathname) ? <ReviewCard onRate={rate} onLater={later} /> : null;
}

/** The card itself. Exported for the picture of it. */
export function ReviewCard({ onRate, onLater }: { onRate: () => void; onLater: () => void }) {
  const { colors, edge } = useTheme();
  const s = useStyles();
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onLater();
      return true;
    });
    return () => sub.remove();
  }, [onLater]);
  return (
    <View style={[StyleSheet.absoluteFill, s.wrap]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onLater} accessibilityLabel="Kapat" />
      <View style={[s.card, edge.card]} accessibilityViewIsModal>
        <View style={s.logo}>
          <Image source={LOGO} style={s.logoArt} resizeMode="contain" accessibilityIgnoresInvertColors />
        </View>
        <Text style={s.title} accessibilityRole="header">
          Similar Club’ı Google Play’de değerlendir
        </Text>
        <Text style={s.text}>Yorumun, yeni insanların bizi bulmasına yardım eder.</Text>
        <View style={s.stars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {[0, 1, 2, 3, 4].map((i) => (
            <Ionicons key={i} name="star-outline" size={24} color={colors.gold} />
          ))}
        </View>
        <GradientButton title="Değerlendir" icon="logo-google-playstore" onPress={onRate} style={s.wide} />
        <Button title="Daha sonra" variant="ghost" onPress={onLater} style={s.wide} />
      </View>
    </View>
  );
}

const LOGO = require('../../assets/brand/logo.png');

const useStyles = makeStyles(({ colors }) => ({
  wrap: { alignItems: 'center', justifyContent: 'center', backgroundColor: SCRIM, padding: space.xl },
  card: { width: '100%', maxWidth: 320, alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.xl, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  logo: { width: 52, height: 52, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#020A1E' },
  logoArt: { width: 42, height: 42 },
  title: { color: colors.text, fontSize: 16, lineHeight: 21, fontWeight: '800', textAlign: 'center', marginTop: 10 },
  text: { color: colors.textDim, fontSize: 13, lineHeight: 18, textAlign: 'center', marginTop: 5 },
  stars: { flexDirection: 'row', gap: 6, marginVertical: space.md },
  wide: { alignSelf: 'stretch' },
}));
