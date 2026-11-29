// Özel kullanıcı adı stili (the owners' şartname §10): a name in the style its owner picked from what their Rütbe tier
// opens (data/rank NAME_STYLES): a color, a gradient (drawn as GoldText's bands), the tier's emblem before it, or a light
// glow. Readability first: the letters keep their weight and a dark shadow; with no style it is the plain name.
import { View, type StyleProp, type TextStyle } from 'react-native';

import { Art } from '@/components/Art';
import { Text } from '@/components/text';
import { GoldText } from '@/components/vip/gold-text';
import { nameStyleOf } from '@/data/rank';
import { nobleInfo } from '@/data/status';

const stopsOf = (n: number) => Array.from({ length: n }, (_, i) => (i + 1) / n);

export function RankName({
  children,
  styleKey,
  tier = 0,
  style,
  numberOfLines = 1,
}: {
  children: string;
  styleKey: string | null | undefined;
  tier?: number;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  const st = nameStyleOf(styleKey);
  if (!st || tier < st.minTier) {
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {children}
      </Text>
    );
  }
  if (st.kind === 'gradient') {
    return <GoldText style={style} bands={st.colors} stops={stopsOf(st.colors.length)} shadow="rgba(0,0,0,0.55)" numberOfLines={numberOfLines}>{children}</GoldText>;
  }
  if (st.kind === 'emblem') {
    const t = nobleInfo(tier);
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1 }}>
        {t?.art ? <Art name={t.art} size={14} /> : null}
        <Text style={[style, { color: t?.colors[0] ?? undefined, flexShrink: 1 }]} numberOfLines={numberOfLines}>
          {children}
        </Text>
      </View>
    );
  }
  if (st.kind === 'glow') {
    return (
      <Text style={[style, { color: st.colors[0], textShadowColor: st.colors[1], textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 } }]} numberOfLines={numberOfLines}>
        {children}
      </Text>
    );
  }
  return (
    <Text style={[style, { color: st.colors[0] }]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}
