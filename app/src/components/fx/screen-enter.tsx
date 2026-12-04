// Every pushed screen passes through here (the root stack's screenLayout). It gives the screen its color scheme
// and background, and on the web its entrance: phones animate pushes natively (the root layout's `animation`),
// the web swaps screens instantly, so each screen fades and slides in here.
import { useIsFocused, useRoute } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';

import { isDarkRoute } from '@/components/fx/dark-routes';
import { oneOnOneOpen } from '@/lib/live';
import { MotionScope } from '@/lib/motion-scope';
import { HoldApp, useSettings } from '@/store';
import { ThemeScope, themes, useTheme } from '@/theme';

/** These keep working while something is in front of them (a call counts its minutes, a room's own page waits for it). */
const NEVER_HELD = new Set(['arama/[id]', 'tanis', 'oda/[id]']);

export function ScreenEnter({ children }: { children: ReactNode }) {
  const settings = useSettings();
  const route = useRoute();
  const app = useTheme();
  // Screens drawn dark in both modes: see fx/dark-routes.
  const scheme = isDarkRoute(route.name, oneOnOneOpen()) ? 'dark' : app.scheme;
  // A dark screen in the light app keeps a light status bar while it is on top (the app's own bar is dark there).
  const focused = useIsFocused();
  const ownBar = scheme !== app.scheme && focused;
  const still = Platform.OS !== 'web' || settings.reduceMotion;
  const [t] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (still) return;
    Animated.timing(t, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [still, t]);
  // The background is painted at once and only the content fades in, so a light screen never flashes the
  // navigator's dark backdrop.
  const translateX = t.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  return (
    <ThemeScope scheme={scheme}>
      {/* A screen left behind keeps its views: its ornaments rest, and it isn't drawn again, until it is in front. */}
      <MotionScope on={focused}>
        <HoldApp on={!focused && !NEVER_HELD.has(route.name)}>
          <View style={{ flex: 1, backgroundColor: themes[scheme].colors.bg }}>
            {still ? children : <Animated.View style={{ flex: 1, opacity: t, transform: [{ translateX }] }}>{children}</Animated.View>}
          </View>
        </HoldApp>
      </MotionScope>
      {ownBar && <StatusBar style="light" />}
    </ThemeScope>
  );
}
