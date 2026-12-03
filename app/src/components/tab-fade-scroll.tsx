// A horizontal strip of tabs that says it scrolls: a soft fade stands at its right edge while more tabs wait there.
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

export function TabFadeScroll({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const [x, setX] = useState(0);
  const [width, setWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const moreRight = width > 0 && contentWidth - (x + width) > 4;
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.content}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onContentSizeChange={(w) => setContentWidth(w)}
        onScroll={(e) => setX(e.nativeEvent.contentOffset.x)}
        scrollEventThrottle={32}
      >
        {children}
      </ScrollView>
      {moreRight && <LinearGradient colors={[`${colors.bg}00`, `${colors.bg}B3`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.fade} pointerEvents="none" />}
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 4, padding: 4 },
  fade: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 32 },
});
