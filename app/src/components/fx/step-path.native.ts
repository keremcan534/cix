// A path drawn again on each step of a clock (lib/step-clock). Skia's own usePathValue writes a value it also listens to,
// so it built its path and drew its canvas again on every refresh of the screen, whether anything had changed or not.
import { Skia, type SkPath, type SkPathBuilder } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { useAnimatedReaction, useSharedValue, type SharedValue } from 'react-native-reanimated';

export function useStepPath(time: SharedValue<number>, draw: (p: SkPathBuilder) => void): SharedValue<SkPath> {
  const first = useMemo(() => ({ builder: Skia.PathBuilder.Make(), path: Skia.Path.Make() }), []);
  const builder = useSharedValue(first.builder);
  const path = useSharedValue<SkPath>(first.path);
  useAnimatedReaction(
    () => time.value,
    () => {
      builder.value.reset();
      draw(builder.value);
      path.value = builder.value.build();
    },
  );
  return path;
}
