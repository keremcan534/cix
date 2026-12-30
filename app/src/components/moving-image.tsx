// A picture that may move: an animated WebP (a shop frame's moving picture, a Hareketli halka voice wave, a bond's
// or the İlişki heart's moving design). React Native's own Image on iOS plays only GIFs: an animated WebP stands on its
// first frame there (owners, 14 Dec 2026: "Apple'da çerçeveler gözükmüyor"). On iOS this draws with expo-image
// (SDWebImage), which plays animated WebP, as other apps do; Android keeps React Native's Image (Fresco), which
// already plays them. Only for pictures that may move: still ones stay on the plain Image.
import { Image as ExpoImage } from 'expo-image';
import { Image, Platform, type ImageStyle, type StyleProp } from 'react-native';

/** A bundled picture (require) or one address: what the moving pictures are. */
type Source = number | { uri: string };
type Props = {
  source: Source;
  style?: StyleProp<ImageStyle>;
  resizeMode?: 'contain' | 'cover';
  pointerEvents?: 'none' | 'auto';
  accessibilityIgnoresInvertColors?: boolean;
  /** iPhone: the picture is on screen. Until then its place is empty: whoever has a still one keeps it there. */
  onDisplay?: () => void;
};

/** Whether this phone draws moving pictures with expo-image (iOS) rather than React Native's Image. */
export const MOVES_WITH_EXPO_IMAGE = Platform.OS === 'ios';

export function MovingImage({ source, style, resizeMode = 'contain', pointerEvents, accessibilityIgnoresInvertColors, onDisplay }: Props) {
  if (!MOVES_WITH_EXPO_IMAGE) return <Image source={source} style={style} resizeMode={resizeMode} pointerEvents={pointerEvents} accessibilityIgnoresInvertColors={accessibilityIgnoresInvertColors} />;
  return <ExpoImage source={source} style={style} contentFit={resizeMode} autoplay cachePolicy="memory-disk" transition={0} onDisplay={onDisplay} pointerEvents={pointerEvents} accessibilityIgnoresInvertColors={accessibilityIgnoresInvertColors} />;
}
