// The card about earnings waiting for the gender check (lib/earn-verify): on top of Yayıncı Merkezi and Gelir, and,
// without a button, over the agency owner's list, where an unverified streamer's row carries UnverifiedTag. And what
// someone who has just joined an agency by its link reads (AgencyJoinedDialog).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { Button, GradientButton } from '@/components/ui';
import { earnCard, type EarnCard, type EarnVerify } from '@/lib/earn-verify';
import { router } from '@/lib/router';
import { SCRIM, makeStyles, radius, space, useTheme } from '@/theme';

const goVerify = () => router.push('/kimlik-dogrulama');

/** The streamer's own card. */
export function EarnVerifyCard({ v }: { v: EarnVerify }) {
  const s = useStyles();
  const card = earnCard(v);
  return (
    <NoticeCard card={card}>
      {card.figures && (
        <View style={s.figures}>
          <Figure label="Bugün yazılmayan" n={v.today} />
          <Figure label="Toplam yazılmayan" n={v.total} />
        </View>
      )}
      {!!card.action && <GradientButton title={card.action} icon="camera" onPress={goVerify} />}
    </NoticeCard>
  );
}

function Figure({ label, n }: { label: string; n: number }) {
  const s = useStyles();
  return (
    <View style={{ flex: 1 }} accessible accessibilityLabel={`${label}: ${n.toLocaleString('tr-TR')} elmas`}>
      <Text style={s.label}>{label}</Text>
      <Text style={s.n} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        💎 {n.toLocaleString('tr-TR')}
      </Text>
    </View>
  );
}

/** A state in its colour: danger red, a day to come gold, staff's turn blue. */
export function NoticeCard({ card, children }: { card: EarnCard; children?: React.ReactNode }) {
  const { semantic } = useTheme();
  const s = useStyles();
  const c = card.tone === 'danger' ? semantic.danger : card.tone === 'gold' ? semantic.moneyText : semantic.diamondText;
  return (
    <View style={[s.card, { borderColor: `${c}80` }]}>
      {/* The colour over the page's own ground: the agency office has a photo behind. */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: `${c}1A` }]} />
      <View style={s.head}>
        <View style={[s.tile, { backgroundColor: `${c}2E` }]}>
          <Ionicons name={card.icon} size={20} color={c} />
        </View>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text style={s.title}>{card.title}</Text>
          <Text style={s.text}>{card.text}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}

/** The mark of an unverified streamer in her agency's list. */
export function UnverifiedTag() {
  const { semantic } = useTheme();
  const s = useStyles();
  const c = semantic.danger;
  return (
    <View style={[s.tag, { backgroundColor: `${c}1F`, borderColor: `${c}80` }]}>
      <Ionicons name="alert-circle" size={12} color={c} />
      <Text style={[s.tagText, { color: c }]}>Doğrulanmadı</Text>
    </View>
  );
}

/** "Ajansa katıldın": the agency, and that her earnings wait for the check. */
export function AgencyJoinedDialog({ agency, note, onClose }: { agency: string; note: string; onClose: () => void }) {
  const { edge } = useTheme();
  const s = useStyles();
  // Closed first, then the page opens: iOS shows nothing over a modal still going away.
  const [open, setOpen] = useState(true);
  const leave = (then?: () => void) => {
    setOpen(false);
    setTimeout(() => {
      onClose();
      then?.();
    }, 250);
  };
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => leave()}>
      <View style={s.wrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => leave()} accessibilityLabel="Kapat" />
        <View style={[s.dialog, edge.card]} accessibilityViewIsModal>
          <Text style={s.dialogTitle}>Ajansa katıldın 🎉</Text>
          <Text style={s.dialogText}>{agency} ajansına yayıncı olarak katıldın.</Text>
          <Text style={s.dialogText}>{note}</Text>
          <GradientButton title="Şimdi doğrula" icon="camera" onPress={() => leave(goVerify)} />
          <Button title="Sonra" variant="ghost" onPress={() => leave()} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors, surface }) => ({
  card: { overflow: 'hidden', backgroundColor: colors.bg, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: space.md },
  head: { flexDirection: 'row', gap: space.md },
  tile: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  text: { color: colors.text, fontSize: 14, lineHeight: 20, opacity: 0.9 },
  figures: { flexDirection: 'row', gap: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: surface.hairline, paddingTop: space.md },
  label: { color: colors.textDim, fontSize: 13 },
  n: { color: colors.text, fontSize: 17, fontWeight: '800' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2, marginTop: 4 },
  tagText: { fontSize: 12, fontWeight: '700' },
  wrap: { flex: 1, justifyContent: 'center', backgroundColor: SCRIM, padding: space.xl },
  dialog: { backgroundColor: colors.card, borderRadius: radius.xl, padding: space.xl, gap: space.md },
  dialogTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  dialogText: { color: colors.text, fontSize: 15, lineHeight: 21 },
}));
