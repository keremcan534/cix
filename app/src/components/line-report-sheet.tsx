// Şikâyet et on one chat line (owners, 16 Dec 2026): someone advertising another app in a room's chat or in a
// direct message is reported by whoever taps the line. The sheet shows what is reported (the writer's photo, name,
// their public 8-digit ID when this phone knows it, and the line itself), the quick reasons (lib/line-report) one tap
// each, and an optional short note. The caller sends (a room line with lib/live/account liveReport, a DM with
// lib/live/messages reportDm); the server checks the line for ads and may mute the writer, which the reporter is
// never told: they get the same calm thank-you as every other report (components/report-sheet).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { Text, TextInput } from '@/components/text';
import { Avatar, Button } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { sheetClosed } from '@/lib/closed-sheet';
import { message } from '@/lib/live';
import { LINE_REPORT_REASONS, NOTE_MAX } from '@/lib/line-report';
import { serverNo } from '@/lib/public-no';
import { afterSheet } from '@/lib/sheet-gap';
import { useSheetMax } from '@/lib/sheet-space';
import { SCRIM, makeStyles, useTheme } from '@/theme';

/** What is reported and how it is sent. `send` throws on failure (the sheet stays open to try again). */
export type LineReport = {
  /** The writer as this phone shows them. */
  name: string;
  photo?: string;
  /** Their own 8-digit number (users.public_no); anything else (an id, nothing) shows no ID. */
  publicNo?: string | null;
  /** The line as it was shown. */
  text: string;
  send: (reason: string, note?: string) => Promise<void>;
  /** After the server took it (the safety log). */
  onSent?: (reason: string) => void;
  /** Offered after the thank-you, where the other report flows offer it. */
  onBlock?: () => void;
};

/** Mount it once; a report opens it, `onClose` clears it. */
export function LineReportSheet({ report, onClose }: { report: LineReport | null; onClose: () => void }) {
  if (sheetClosed(!!report)) return null;
  return (
    <Modal visible={!!report} transparent animationType="slide" onRequestClose={onClose}>
      {/* Its own state per report: a second report never starts with the first one's reason or note. */}
      {report && <Body key={`${report.name}:${report.text}`} report={report} onClose={onClose} />}
    </Modal>
  );
}

function Body({ report, onClose }: { report: LineReport; onClose: () => void }) {
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  const { bottom } = useSafeAreaInsets();
  // Over a room it stops at the Balkon line (lib/sheet-space); the body scrolls, the buttons stay reachable.
  const maxHeight = useSheetMax(0.9);
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const no = serverNo(report.publicNo);

  const close = () => {
    if (!busy) onClose();
  };
  const send = async () => {
    if (!reason || busy) return;
    setBusy(true);
    try {
      await report.send(reason, note);
    } catch (e) {
      setBusy(false);
      showAlert('Şikâyet gönderilemedi', `${message(e)}\n\nBiraz sonra tekrar deneyebilirsin.`);
      return;
    }
    report.onSent?.(reason);
    onClose();
    // Never whether the writer was muted: the same thank-you as every report. iPhone: after this sheet has gone.
    const { onBlock, name } = report;
    afterSheet(() =>
      showAlert(
        'Teşekkürler',
        'Şikâyetin ekibimize ulaştı. İnceleyip gereğini yapacağız; kimliğin karşı tarafla paylaşılmaz.',
        onBlock
          ? [
              { text: 'Tamam', style: 'cancel' },
              { text: `${name} kişisini engelle`, style: 'destructive', onPress: onBlock },
            ]
          : undefined,
      ),
    );
  };

  return (
    <KeyboardAvoid style={{ flex: 1 }}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Kapat" />
      <View style={[styles.sheet, { maxHeight, paddingBottom: Math.max(24, bottom + 8) }]}>
        <Text style={styles.title} accessibilityRole="header">
          Mesajı şikâyet et
        </Text>
        <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 4 }}>
          <View style={styles.card} accessible accessibilityLabel={`Şikâyet edilen mesaj. ${report.name}${no ? `, ID ${no}` : ''}: ${report.text}`}>
            <View style={styles.who}>
              <Avatar uri={report.photo} size={36} />
              <View style={{ flexShrink: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {report.name}
                </Text>
                {no && <Text style={styles.dim}>ID {no}</Text>}
              </View>
            </View>
            <View style={styles.quote}>
              <Text style={styles.quoteText} numberOfLines={4}>
                {report.text}
              </Text>
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={styles.label}>Neden şikâyet ediyorsun?</Text>
            <View style={styles.chips} accessibilityRole="radiogroup">
              {LINE_REPORT_REASONS.map((r) => {
                const on = reason === r;
                return (
                  <Pressable
                    key={r}
                    onPress={() => setReason(r)}
                    disabled={busy}
                    style={[styles.chip, on && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, disabled: busy }}
                    accessibilityLabel={r}
                  >
                    {on && <Ionicons name="checkmark" size={14} color="#fff" />}
                    <Text style={[styles.chipText, on && { color: '#fff' }]}>{r}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Not (isteğe bağlı)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Ekibe eklemek istediğin kısa bir not"
              placeholderTextColor={colors.textDim}
              multiline
              maxLength={NOTE_MAX}
              editable={!busy}
              style={styles.input}
              accessibilityLabel="Not, isteğe bağlı"
            />
            {note.length > NOTE_MAX - 100 && <Text style={[styles.dim, { alignSelf: 'flex-end' }]}>{`${note.length}/${NOTE_MAX}`}</Text>}
          </View>
        </ScrollView>

        <View style={{ gap: 4, marginTop: 12 }}>
          {busy ? (
            <View style={styles.busy} accessibilityLabel="Gönderiliyor">
              <ActivityIndicator color={semantic.actionText} />
              <Text style={styles.dim}>Gönderiliyor…</Text>
            </View>
          ) : (
            <Button title="Gönder" icon="flag-outline" onPress={() => void send()} disabled={!reason} accessibilityLabel={reason ? 'Şikâyeti gönder' : 'Şikâyeti gönder, önce bir neden seç'} />
          )}
          <Pressable style={styles.cancel} onPress={close} disabled={busy} accessibilityRole="button">
            <Text style={[styles.cancelText, { color: colors.textDim }]}>Vazgeç</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoid>
  );
}

// The same sheet as components/ActionSheet: no veil behind it (SCRIM), its own edge.
const useStyles = makeStyles(({ colors, edge }) => ({
  backdrop: { flex: 1, backgroundColor: SCRIM },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 4, ...edge.sheet },
  title: { color: colors.text, textAlign: 'center', paddingVertical: 12, fontWeight: '700', fontSize: 16 },
  card: { backgroundColor: colors.cardAlt, borderRadius: 16, padding: 12, gap: 10 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { color: colors.text, fontWeight: '700', fontSize: 15 },
  dim: { color: colors.textDim, fontSize: 12 },
  quote: { borderLeftWidth: 3, borderLeftColor: colors.border, paddingLeft: 10 },
  quoteText: { color: colors.text, fontSize: 14, lineHeight: 20 },
  label: { color: colors.textDim, fontWeight: '600', fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  input: { minHeight: 64, maxHeight: 120, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.cardAlt, color: colors.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, textAlignVertical: 'top' },
  busy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48 },
  cancel: { paddingVertical: 12, alignItems: 'center', borderRadius: 14 },
  cancelText: { fontSize: 16, fontWeight: '600' },
}));
