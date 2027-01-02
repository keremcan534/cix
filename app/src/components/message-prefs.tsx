// The smiley beside Mesajlar's filters: which calls I take and which messages show a notification on my phone. The
// server keeps and enforces the choices (server/api/privacy.mjs); each is saved as soon as it moves (lib/live/privacy).
// Message notifications are no longer offered here (owners, 26 Nov 2026). A man also switches the conversation starts
// sent in his name (owners, 1 Jan 2027: on for everyone, "isteyen kapatsın").
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Switch } from '@/components/luxe-switch';
import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { message } from '@/lib/live';
import { setAutoChoice, useAutoMe } from '@/lib/live/auto-chat';
import { useLivePrivacy, usePrivacySetter } from '@/lib/live/privacy';
import { useApp } from '@/store';
import { makeStyles, SCRIM, useTheme } from '@/theme';

type IconName = keyof typeof Ionicons.glyphMap;
type PrefKey = 'voiceCalls' | 'videoCalls' | 'matchCards' | 'messagePush' | 'pushCloseOnly';

const ROWS: { key: PrefKey; icon: IconName; title: string; sub: string; men?: boolean }[] = [
  // Hemen Tanış's card when a streamer waits (server/api/match-rings.mjs): only men get it, and this is the one way to
  // stop it (owners, 31 Dec 2026: "istemeyen kapatsın"), so it comes first. Also in Ayarlar › Kimler ulaşabilir.
  { key: 'matchCards', icon: 'heart', title: 'Tanışma isteği al', sub: 'Kapalıyken “Biri seninle tanışmak istiyor” kartı çıkmaz.', men: true },
  { key: 'voiceCalls', icon: 'call', title: 'Sesli arama kabul et', sub: 'Kapalıyken kimse seni sesli arayamaz.' },
  { key: 'videoCalls', icon: 'videocam', title: 'Görüntülü arama kabul et', sub: 'Kapalıyken kimse seni görüntülü arayamaz.' },
];

/** Conversation starts in my name (server/api/auto-chat.mjs): a man's, while the owners have them on. */
function OpenerRow() {
  const o = useAutoMe()?.opener;
  const { colors } = useTheme();
  const s = useStyles();
  const [busy, setBusy] = useState(false);
  if (!o?.on) return null;
  const change = (v: boolean) => {
    setBusy(true);
    setAutoChoice('autoOpener', v)
      .catch((e) => showAlert('Kaydedilemedi', message(e)))
      .finally(() => setBusy(false));
  };
  return (
    <View style={s.row}>
      <View style={s.icon}>
        <Ionicons name="sparkles" size={19} color={colors.primaryText} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.rowTitle}>Sohbet başlangıcı</Text>
        <Text style={s.rowSub}>Açıkken senin adına ücretsiz “Merhaba” mesajları gider. Jeton düşmez.</Text>
      </View>
      <Switch value={o.sending} disabled={busy} accessibilityLabel="Sohbet başlangıcı" onValueChange={change} />
    </View>
  );
}

function PrefsSheet({ onClose }: { onClose: () => void }) {
  const { settings, me } = useApp();
  const { colors } = useTheme();
  const s = useStyles();
  const { bottom } = useSafeAreaInsets();
  const set = usePrivacySetter();
  // Another phone may have changed them.
  useLivePrivacy();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: SCRIM }} onPress={onClose} accessibilityLabel="Kapat" />
      <View style={[s.sheet, { paddingBottom: Math.max(bottom, 12) + 8 }]}>
        <View style={s.grip} />
        <Text style={s.title} accessibilityRole="header">
          Arama tercihleri
        </Text>
        {ROWS.filter((r) => !r.men || me.gender === 'Erkek').map((r) => {
          // Only close people's notifications: there is nothing to narrow while message notifications are off.
          const off = r.key === 'pushCloseOnly' && !settings.messagePush;
          return (
            <View key={r.key} style={[s.row, off && { opacity: 0.55 }]}>
              <View style={s.icon}>
                <Ionicons name={r.icon} size={19} color={colors.primaryText} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.rowTitle}>{r.title}</Text>
                <Text style={s.rowSub}>{r.sub}</Text>
              </View>
              <Switch value={settings[r.key]} disabled={off} accessibilityLabel={r.title} onValueChange={(v) => set(r.key, v)} />
            </View>
          );
        })}
        <OpenerRow />
      </View>
    </Modal>
  );
}

/** The smiley that opens the preferences. */
export function MessagePrefsButton({ icon }: { /** Drawn instead of the glossy face (Ana Sayfa's bar: its plum line icons). */ icon?: React.ReactNode } = {}) {
  const [open, setOpen] = useState(false);
  if (icon)
    return (
      <>
        <Pressable onPress={() => setOpen(true)} hitSlop={6} accessibilityRole="button" accessibilityLabel="Arama tercihleri">
          {icon}
        </Pressable>
        {open && <PrefsSheet onClose={() => setOpen(false)} />}
      </>
    );
  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={6} accessibilityRole="button" accessibilityLabel="Arama tercihleri">
        <LinearGradient colors={['#FFE27A', '#FFC531', '#F2A10F']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={smile.face}>
          <View style={[smile.eye, { left: 10 }]} />
          <View style={[smile.eye, { right: 10 }]} />
          <View style={smile.mouth} />
          <View style={smile.shine} />
        </LinearGradient>
      </Pressable>
      {open && <PrefsSheet onClose={() => setOpen(false)} />}
    </>
  );
}

const smile = StyleSheet.create({
  // The design's glossy face, a little bigger than the pills beside it.
  face: { width: 38, height: 38, borderRadius: 19, boxShadow: '0 2px 6px rgba(180,110,0,0.4)' },
  eye: { position: 'absolute', top: 10, width: 4.5, height: 8, borderRadius: 2.5, backgroundColor: '#6B3A00' },
  shine: { position: 'absolute', left: 8, top: 4, width: 11, height: 5, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.4)', transform: [{ rotate: '-20deg' }] },
  // Only the bottom edge is drawn: it thins out toward the corners of the smile.
  mouth: { position: 'absolute', left: 9, top: 18, width: 20, height: 11, borderBottomLeftRadius: 10, borderBottomRightRadius: 10, borderBottomWidth: 2.5, borderColor: '#6B3A00' },
});

const useStyles = makeStyles(({ colors }) => ({
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 8, gap: 4 },
  grip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 8 },
  title: { color: colors.text, fontSize: 18, fontWeight: '900', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardAlt },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  rowSub: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
}));
