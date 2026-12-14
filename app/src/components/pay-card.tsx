// A Coins Bank's card in a chat (lib/pay-info, server/api/coins-bank-pay.mjs): its WhatsApp number with "WhatsApp'tan
// yaz" (wa.me: the WhatsApp app when installed, else its web page) and "Numarayı kopyala", or its payment details
// (Ad Soyad, banka, IBAN in groups of four, note) with "IBAN'ı kopyala". A copy says "Kopyalandı" on the button for a
// moment. The card is the copy of what was sent then: a later change of the bank's details doesn't touch it.
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';

import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { payCardView, type PayCard } from '@/lib/pay-info';
import { makeStyles, useTheme } from '@/theme';

/** WhatsApp's own green, so the button reads as WhatsApp at a glance (not a theme colour). */
const WA_GREEN = '#25D366';

export function PayCardView({ card, theirs }: { card: PayCard; theirs?: boolean }) {
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  const view = payCardView(card);
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const copy = async (key: string, value: string, what: string) => {
    try {
      await Clipboard.setStringAsync(value);
      setCopied(key);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), 2000);
    } catch {
      showAlert(what, value);
    }
  };
  const open = (url: string) => Linking.openURL(url).catch(() => showAlert('WhatsApp açılamadı', 'Numarayı kopyalayıp WhatsApp’ta kendin arayabilirsin.'));
  const wa = card.kind === 'whatsapp';
  const ink = theirs ? colors.text : '#fff';
  const dim = theirs ? colors.textDim : 'rgba(255,255,255,0.75)';
  return (
    <View style={[styles.card, theirs && styles.cardTheirs]} accessible={false}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: wa ? WA_GREEN : semantic.money }]}>
          <Ionicons name={wa ? 'logo-whatsapp' : 'card'} size={18} color={wa ? '#fff' : semantic.moneyInk} />
        </View>
        <Text style={[styles.title, { color: ink }]}>{view.title}</Text>
      </View>
      {view.rows.map((r) => (
        <View key={r.label} style={styles.row}>
          <Text style={[styles.label, { color: dim }]}>{r.label}</Text>
          <Text style={[styles.value, { color: ink }, r.label === 'IBAN' && styles.iban]} selectable>
            {r.value}
          </Text>
        </View>
      ))}
      <View style={styles.actions}>
        {view.actions.map((a) => {
          const done = copied === a.key;
          if (a.key === 'whatsapp')
            return (
              <Pressable key={a.key} onPress={() => void open(a.value)} style={[styles.btn, { backgroundColor: WA_GREEN }]} accessibilityRole="link" accessibilityLabel={`${a.label}: ${view.rows[0].value}`}>
                <Ionicons name="logo-whatsapp" size={15} color="#fff" />
                <Text style={[styles.btnText, { color: '#fff' }]}>{a.label}</Text>
              </Pressable>
            );
          const main = a.key === 'copy_iban';
          return (
            <Pressable
              key={a.key}
              onPress={() => void copy(a.key, a.value, main ? 'IBAN' : 'Numara')}
              style={[styles.btn, main ? { backgroundColor: semantic.money } : [styles.ghost, { borderColor: dim }]]}
              accessibilityRole="button"
              accessibilityLabel={done ? 'Kopyalandı' : a.label}>
              <Ionicons name={done ? 'checkmark-circle' : 'copy-outline'} size={15} color={main ? semantic.moneyInk : ink} />
              <Text style={[styles.btnText, { color: main ? semantic.moneyInk : ink }]}>{done ? 'Kopyalandı' : a.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors, dark }) => ({
  card: { marginTop: 2, marginBottom: 2, padding: 10, borderRadius: 12, gap: 6, backgroundColor: 'rgba(0,0,0,0.22)', minWidth: 230 },
  cardTheirs: { backgroundColor: dark ? 'rgba(0,0,0,0.25)' : colors.cardAlt },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  icon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800' },
  row: { gap: 1 },
  label: { fontSize: 11, fontWeight: '600' },
  value: { fontSize: 14, fontWeight: '700' },
  iban: { letterSpacing: 0.5, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  ghost: { borderWidth: 1, backgroundColor: 'transparent' },
  btnText: { fontSize: 13, fontWeight: '800' },
}));
