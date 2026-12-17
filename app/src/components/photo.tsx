// A person's or a room's picture with a fallback for when there is none, or when it can't be loaded (no blank
// hole on the screen). Sample people and rooms carry no stock photos (no real people's faces): a face falls back
// to NoFace (the one look of a person without a photo, everywhere), a cover to one of the app's own sea scenes, picked steadily from `seed`
// so the same room keeps the same picture.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, PixelRatio, Platform, StyleSheet, View, type ImageProps, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';

import { SCENES } from '@/components/fx/scenes';
import { failedTry, freshTry, retryAfter, showsImage, type ImageTry } from '@/lib/image-retry';
import { smallPhoto } from '@/lib/small-photo';
import { useSettings } from '@/store';
import { tonedThemes, useTheme } from '@/theme';

/** Whether a network picture fades in: not on iOS, where the load's end may never come (FadeImage). */
export const FADES_IN = Platform.OS !== 'ios';
/** The latest a picture stays see-through waiting for its load's end. */
export const FADE_LATEST_MS = 1500;

/**
 * A picture from the network that fades in once it is there instead of popping in (a fifth of a second). It
 * starts when the load ends either way, so a picture never stays hidden; "Animasyonları azalt" shows it at once.
 */
export function FadeImage({ style, onLoadEnd, ...rest }: Omit<ImageProps, 'style'> & { style?: StyleProp<ImageStyle> }) {
  const { reduceMotion } = useSettings();
  // iOS (Fabric) now and then never sends the load's end for a picture it already holds (a seat drawn again, a face
  // that came back): the picture stayed see-through, an empty disc on a seat (owners' iPhone, 14 Dec 2026). There it
  // shows at once, and everywhere a picture whose end never came shows after FADE_LATEST_MS anyway.
  const [o] = useState(() => new Animated.Value(reduceMotion || !FADES_IN ? 1 : 0));
  const shown = useRef(false);
  const show = () => {
    if (shown.current) return;
    shown.current = true;
    Animated.timing(o, { toValue: 1, duration: 220, useNativeDriver: Platform.OS !== 'web' }).start();
  };
  useEffect(() => {
    const t = setTimeout(show, FADE_LATEST_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.Image
      // Decoded at about the size it is drawn: an 800 px room cover in an 84 dp box, a 640 px face in a 44 dp ring
      // were decoded whole on Android (megabytes each, every row that scrolls in).
      resizeMethod="resize"
      {...rest}
      style={[style, { opacity: o }]}
      onLoadEnd={() => {
        show();
        onLoadEnd?.();
      }}
    />
  );
}

/**
 * A network picture that failed is tried again (lib/image-retry: after 3 s, then 20 s) before its fallback stays; a
 * new address starts over. `show`: draw the picture now (else the fallback); `key` mounts it again for a retry.
 */
export function useImageRetry(uri: string | undefined) {
  const [t, setT] = useState<ImageTry>(() => freshTry(uri));
  const cur = t.uri === uri ? t : freshTry(uri);
  useEffect(() => {
    if (!cur.waiting) return;
    const ms = retryAfter(cur.fails);
    if (ms === null) return;
    const fails = cur.fails;
    const timer = setTimeout(() => setT((p) => (p.uri === uri && p.fails === fails ? { ...p, waiting: false } : p)), ms);
    return () => clearTimeout(timer);
  }, [uri, cur.waiting, cur.fails]);
  // The key changes only for a retry: a new address keeps the picture mounted, as before.
  return { show: showsImage(t, uri), key: `try-${cur.fails}`, onError: () => setT((p) => failedTry(p, uri)) };
}

/**
 * The one look of a person with no photo (or one that can't load), on every screen (owners, 15 Dec 2026: "çok farklı
 * gösteriyor her yerde": a pink bust on the profile cover, pink in the chat header, turquoise in the room). A dark disc
 * with the person glyph centred at half its size, in the dark scheme's colours whatever the screen's scheme and in my
 * tone (pink, or blue for an Erkek account), like every other accent I see. The caller's style gives its size and shape
 * (borderRadius); without a number for its size it measures itself.
 */
export function NoFace({ size, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  const { tone } = useTheme();
  const dark = tonedThemes[tone].dark;
  const flat = StyleSheet.flatten(style) ?? {};
  const given = size ?? (typeof flat.width === 'number' ? flat.width : typeof flat.height === 'number' ? flat.height : undefined);
  const [measured, setMeasured] = useState(0);
  const side = given ?? measured;
  return (
    <View
      style={[{ alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, style, { backgroundColor: dark.colors.cardAlt }]}
      onLayout={given === undefined ? (e) => setMeasured(Math.min(e.nativeEvent.layout.width, e.nativeEvent.layout.height)) : undefined}
    >
      {side > 0 && <Ionicons name="person" size={Math.max(12, Math.round(side * 0.5))} color={dark.semantic.actionText} />}
    </View>
  );
}

const COVERS = Object.values(SCENES).map((s) => s.photo);
const FILL = { width: '100%', height: '100%' } as const;

/** The larger side of a box given in numbers; undefined where either side is the layout's to decide. */
const boxOf = (f: ImageStyle) => (typeof f.width === 'number' && typeof f.height === 'number' ? Math.max(f.width, f.height) : undefined);
const pick = (seed = '') => {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COVERS[h % COVERS.length];
};

type Props = Omit<ImageProps, 'source' | 'style'> & { uri?: string; kind: 'face' | 'cover'; seed?: string; style?: StyleProp<ImageStyle> };

export function Photo({ uri, kind, seed, style, onError, ...rest }: Props) {
  // An address that failed to load shows the fallback while it waits for its next try, and for good after the last.
  const img = useImageRetry(uri);
  const flat = StyleSheet.flatten(style) ?? {};
  if (uri && img.show) {
    return (
      <FadeImage
        key={img.key}
        source={{ uri: smallPhoto(uri, boxOf(flat), PixelRatio.get()) }}
        style={style}
        {...rest}
        onError={(e) => {
          img.onError();
          onError?.(e);
        }}
      />
    );
  }
  // A bundled picture brings its own size (a whole screen wide): it fills the box it is given instead, or a box sized
  // by flex alone (the mini room card's cover) would spill out of its frame. It is decoded at about that box's size:
  // the sea scenes are 900 x 1600, 5.5 MB each when decoded whole, and a room list showed up to seven of them in
  // 84 dp boxes (emulator, Dec 2026: 59 MB of bitmaps on the list; docs/DENETIM.md › Bellek).
  if (kind === 'cover') return <Image source={pick(seed)} style={[FILL, style]} resizeMode="cover" resizeMethod="resize" {...rest} />;
  return <NoFace style={style as StyleProp<ViewStyle>} />;
}
