// An animated sticker on the phones: the Lottie animation itself (lottie-react-native). Still: its first frame (the
// emoji panel shows a whole page of them at once); once: plays and stops (a chat); loop: over and over (on a mic).
// `source` may also be { uri } (an animation the server keeps, Yönetim › Emojiler): LottieView loads it from there.
// LottieView writes the whole animation out as text each time it is drawn, so it is drawn again only when something of
// it changed (the memo and the one style object).
import LottieView, { type AnimationObject } from 'lottie-react-native';
import { memo, useMemo } from 'react';
import { View } from 'react-native';

import type { LottieStickerProps } from './lottie-sticker';

export const LottieSticker = memo(function LottieSticker({ source, size, play, label, stillAt, onPlayed }: LottieStickerProps) {
  const box = useMemo(() => ({ width: size, height: size }), [size]);
  return (
    <View accessible={!!label} accessibilityLabel={label} style={box}>
      <LottieView source={source as AnimationObject} autoPlay={play !== 'still'} loop={play === 'loop'} onAnimationFinish={onPlayed} {...(play === 'still' && stillAt ? { progress: stillAt } : null)} style={box} />
    </View>
  );
});
