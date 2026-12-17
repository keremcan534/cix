// A Mağaza hediyesi's card in a chat (lib/shop-gift-core, server/api/economy.mjs POST /api/shop/gift): "Deniz sana 30
// günlük Parıltı hediye etti 🎁", the note under it, and "Çantamda gör" (the recipient's) that opens Çantam. My own copy
// says what I gave. Nothing here is earnings: the item is only to wear.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from '@/lib/router';
import { Pressable, View } from 'react-native';

import { Text } from '@/components/text';
import { giftLine, type ShopGiftCard } from '@/lib/shop-gift-core';
import { makeStyles, useTheme } from '@/theme';

export function ShopGiftView({ card, from, theirs }: { card: ShopGiftCard; from: string; theirs?: boolean }) {
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  const ink = theirs ? colors.text : '#fff';
  const dim = theirs ? colors.textDim : 'rgba(255,255,255,0.8)';
  const line = giftLine(card, from, !theirs);
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: semantic.action }]}>
          <Ionicons name="gift" size={16} color={semantic.actionInk} />
        </View>
        <Text style={[styles.line, { color: ink }]}>{line}</Text>
      </View>
      {!!card.note && <Text style={[styles.note, { color: dim }]}>“{card.note}”</Text>}
      {theirs && (
        <Pressable onPress={() => router.push('/canta')} hitSlop={6} style={styles.btn} accessibilityRole="link" accessibilityLabel={`${line}. Çantamda gör`}>
          <Text style={[styles.btnText, { color: semantic.action }]}>Çantamda gör</Text>
        </Pressable>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: { gap: 6, minWidth: 180, maxWidth: 240 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  line: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: '600' },
  note: { fontSize: 13, fontStyle: 'italic', lineHeight: 18 },
  btn: { alignSelf: 'stretch', alignItems: 'center', paddingTop: 7, marginTop: 2, borderTopWidth: 1, borderTopColor: colors.border },
  btnText: { fontSize: 13, fontWeight: '700' },
}));
