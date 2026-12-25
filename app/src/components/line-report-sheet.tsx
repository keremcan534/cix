// Şikâyet et on one chat line (owners, 16 Dec 2026): someone advertising another app in a room's chat or in a
// direct message is reported by whoever taps the line. The sheet shows what is reported (the writer's photo, name,
// their public 8-digit ID when this phone knows it, and the line itself), the quick reasons (lib/line-report) one tap
// each, and an optional short note. The caller sends (a room line with lib/live/account liveReport, a DM with
// lib/live/messages reportDm); the server checks the line for ads and may mute the writer, which the reporter is
// never told: they get the same calm thank-you as every other report (components/report-sheet).
// Şikâyet kanıtları (owners, 17 Dec 2026): the same sheet reports a person, room, Anlar post or family
// (components/report-sheet useReport) without a quoted line. A serious reason (Dolandırıcılık, taciz, tehdit) asks
// "Ne oldu?" before it sends (lib/line-report reportProblem), and up to 3 screenshots can go with any report.
// Şikâyet edilen satırlar (owners, 25 Dec 2026): a person's report lists what they wrote, in the room and to the
// reporter, the newest first, and the reporter picks the lines it is about; a report with neither a line, nor an
// explanation, nor a screenshot doesn't go, and the sheet says over Gönder what is missing.
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { Text, TextInput } from '@/components/text';
import { Avatar, Button } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { sheetClosed } from '@/lib/closed-sheet';
import { messageTime } from '@/data/messages-ui';
import { shown } from '@/lib/i18n';
import { message } from '@/lib/live';
import { EXPLAIN_MIN, LINE_REPORT_REASONS, NOTE_MAX, PICKS_MAX, REPORT_PHOTOS_MAX, explainRequired, proofMissing, reportProblem, type PickLine } from '@/lib/line-report';
import type { PickedImage } from '@/lib/live/profile';
import { serverNo } from '@/lib/public-no';
import { afterSheet } from '@/lib/sheet-gap';
import { useSheetMax } from '@/lib/sheet-space';
import { SCRIM, makeStyles, useTheme } from '@/theme';

/** What is reported and how it is sent. `send` throws on failure (the sheet stays open to try again). */
export type LineReport = {
  /** The writer (or the room, post, family reported) as this phone shows them. */
  name: string;
  photo?: string;
  /** Their own 8-digit number (users.public_no); anything else (an id, nothing) shows no ID. */
  publicNo?: string | null;
  /** The line as it was shown; none when a person, room or post is reported as a whole. */
  text?: string;
  /** The sheet's title (default: Mesajı şikâyet et) and its reasons (default: a chat line's). */
  title?: string;
  reasons?: readonly string[];
  /** What the person wrote, to pick from (lib/line-report pickList); none for a line already chosen, a room or a post. */
  lines?: readonly PickLine[];
  /** A picked line, an explanation or a screenshot is needed: what is reported shows nothing by itself. */
  needsProof?: boolean;
  /** A person (their photo shows); false for a room, post or family. */
  person?: boolean;
  /** Screenshots can be attached (a live build: they go to the storage). */
  photos?: boolean;
  send: (reason: string, note: string | undefined, photos: PickedImage[], picked: PickLine[]) => Promise<void>;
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
      {report && <Body key={`${report.title ?? ''}:${report.name}:${report.text ?? ''}`} report={report} onClose={onClose} />}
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
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [allLines, setAllLines] = useState(false);
  const no = serverNo(report.publicNo);
  const reasons = report.reasons ?? LINE_REPORT_REASONS;
  const must = explainRequired(reason);
  const lines = report.lines ?? NO_LINES;
  const proof = report.needsProof ? { lines: lines.length, picked: picked.length, photos: photos.length } : undefined;
  const problem = reportProblem(reason, note, proof);
  // Nothing picked or attached yet: the explanation is what is left to give.
  const wanted = must || proofMissing('', proof);
  // Neither box is "isteğe bağlı" while the report still needs one of them.
  const either = !must && proofMissing('', proof);
  const short = must && note.trim().length < EXPLAIN_MIN;

  const addPhoto = async () => {
    if (busy || photos.length >= REPORT_PHOTOS_MAX) return;
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setPhotos((p) => [...p, { uri: a.uri, mimeType: a.mimeType, width: a.width, height: a.height }].slice(0, REPORT_PHOTOS_MAX));
  };

  const toggle = (key: string) => setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : p.length < PICKS_MAX ? [...p, key] : p));
  // The newest few; a picked one further down stays in sight when the list is short again.
  const shownLines = useMemo(() => (allLines ? lines : lines.filter((l, i) => i < FIRST_LINES || picked.includes(l.key))), [allLines, lines, picked]);

  const close = () => {
    if (!busy) onClose();
  };
  const send = async () => {
    if (!reason || problem || busy) return;
    setBusy(true);
    try {
      await report.send(reason, note, photos, lines.filter((l) => picked.includes(l.key)));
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
          {report.title ?? 'Mesajı şikâyet et'}
        </Text>
        <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 4 }}>
          <View style={styles.card} accessible accessibilityLabel={report.text ? `Şikâyet edilen mesaj. ${report.name}${no ? `, ID ${no}` : ''}: ${report.text}` : `Şikâyet edilen: ${report.name}${no ? `, ID ${no}` : ''}`}>
            <View style={styles.who}>
              {report.person !== false && <Avatar uri={report.photo} size={36} />}
              <View style={{ flexShrink: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {report.name}
                </Text>
                {no && <Text style={styles.dim}>ID {no}</Text>}
              </View>
            </View>
            {!!report.text && (
              <View style={styles.quote}>
                <Text style={styles.quoteText} numberOfLines={4}>
                  {report.text}
                </Text>
              </View>
            )}
          </View>

          <View style={{ gap: 8 }}>
            <Text style={styles.label}>Neden şikâyet ediyorsun?</Text>
            <View style={styles.chips} accessibilityRole="radiogroup">
              {reasons.map((r) => {
                const on = reason === r;
                return (
                  <Pressable
                    key={r}
                    onPress={() => setReason(r)}
                    disabled={busy}
                    style={[styles.chip, on && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, disabled: busy }}
                    accessibilityLabel={shown(r)}
                  >
                    {on && <Ionicons name="checkmark" size={14} color="#fff" />}
                    <Text style={[styles.chipText, on && { color: '#fff' }]}>{shown(r)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {report.lines && (
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>Hangi satırı şikâyet ediyorsun?</Text>
              {lines.length === 0 ? (
                <Text style={styles.dim}>Bu kişinin odada ya da sana yazdığı bir satır bu telefonda yok.</Text>
              ) : (
                <View style={styles.lines}>
                  {shownLines.map((l, i) => {
                    const on = picked.includes(l.key);
                    const full = !on && picked.length >= PICKS_MAX;
                    const when = l.at !== undefined ? messageTime({ time: '', at: new Date(l.at).toISOString() }) : '';
                    const place = l.place === 'room' ? 'Odada yazdı' : 'Sana yazdı';
                    return (
                      <Pressable
                        key={l.key}
                        onPress={() => toggle(l.key)}
                        disabled={busy || full}
                        style={[styles.line, i > 0 && styles.lineNext, on && { backgroundColor: colors.cardAlt }, full && { opacity: 0.5 }]}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on, disabled: busy || full }}
                        accessibilityLabel={`${place}${when ? `, ${when}` : ''}: ${l.text}`}
                      >
                        <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? colors.primary : colors.textDim} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.lineText} numberOfLines={on ? 6 : 2}>
                            {l.text}
                          </Text>
                          <Text style={styles.lineWhen}>{when ? `${place} · ${when}` : place}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                  {lines.length > FIRST_LINES && (
                    <Pressable onPress={() => setAllLines((v) => !v)} style={[styles.line, styles.lineNext, { justifyContent: 'center' }]} accessibilityRole="button">
                      <Text style={[styles.dim, { fontWeight: '600' }]}>{allLines ? 'Daha az göster' : `Önceki satırlar (${lines.length - FIRST_LINES})`}</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          )}

          <View style={{ gap: 6 }}>
            <Text style={styles.label}>{must ? 'Ne oldu? (gerekli)' : either ? 'Ne oldu?' : 'Ne oldu? (isteğe bağlı)'}</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={wanted ? 'Ne oldu, ne zaman? Ne istedi, ne yazdı? Ekibimiz buna bakarak karar verir.' : 'Ekibe eklemek istediğin kısa bir not'}
              placeholderTextColor={colors.textDim}
              multiline
              maxLength={NOTE_MAX}
              editable={!busy}
              style={[styles.input, must && !lines.length && { minHeight: 88 }]}
              accessibilityLabel={must ? `Ne oldu, gerekli, en az ${EXPLAIN_MIN} karakter` : either ? 'Ne oldu?' : 'Ne oldu, isteğe bağlı'}
            />
            {short ? (
              <Text style={styles.dim}>{`En az ${EXPLAIN_MIN} karakter yaz (${note.trim().length}/${EXPLAIN_MIN}).`}</Text>
            ) : (
              note.length > NOTE_MAX - 100 && <Text style={[styles.dim, { alignSelf: 'flex-end' }]}>{`${note.length}/${NOTE_MAX}`}</Text>
            )}
          </View>

          {report.photos && (
            <View style={{ gap: 8 }}>
              {photos.length > 0 && (
                <View style={styles.photos}>
                  {photos.map((p, i) => (
                    <View key={p.uri}>
                      <Image source={{ uri: p.uri }} style={styles.photo} accessibilityLabel={`Ekran görüntüsü ${i + 1}`} />
                      <Pressable
                        onPress={() => setPhotos((xs) => xs.filter((x) => x.uri !== p.uri))}
                        disabled={busy}
                        hitSlop={8}
                        style={styles.photoRemove}
                        accessibilityRole="button"
                        accessibilityLabel={`Ekran görüntüsü ${i + 1} kaldır`}
                      >
                        <Ionicons name="close" size={14} color="#fff" />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
              {photos.length < REPORT_PHOTOS_MAX && (
                <Pressable onPress={() => void addPhoto()} disabled={busy} style={styles.attach} accessibilityRole="button" accessibilityLabel={`Ekran görüntüsü ekle, ${photos.length} / ${REPORT_PHOTOS_MAX}`}>
                  <Ionicons name="image-outline" size={18} color={colors.textDim} />
                  <Text style={styles.dim}>{either ? `Ekran görüntüsü ekle (${photos.length}/${REPORT_PHOTOS_MAX})` : `Ekran görüntüsü ekle (isteğe bağlı · ${photos.length}/${REPORT_PHOTOS_MAX})`}</Text>
                </Pressable>
              )}
            </View>
          )}
        </ScrollView>

        <View style={{ gap: 4, marginTop: 12 }}>
          {!!reason && !!problem && !short && !busy && <Text style={[styles.dim, { textAlign: 'center', paddingBottom: 4 }]}>{problem}</Text>}
          {busy ? (
            <View style={styles.busy} accessibilityLabel="Gönderiliyor">
              <ActivityIndicator color={semantic.actionText} />
              <Text style={styles.dim}>Gönderiliyor…</Text>
            </View>
          ) : (
            <Button title="Gönder" icon="flag-outline" onPress={() => void send()} disabled={!!problem} accessibilityLabel={problem ? `Şikâyeti gönder. ${problem}` : 'Şikâyeti gönder'} />
          )}
          <Pressable style={styles.cancel} onPress={close} disabled={busy} accessibilityRole="button">
            <Text style={[styles.cancelText, { color: colors.textDim }]}>Vazgeç</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoid>
  );
}

const NO_LINES: readonly PickLine[] = [];
/** Lines shown before "Önceki satırlar". */
const FIRST_LINES = 4;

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
  lines: { borderRadius: 12, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 10, paddingVertical: 6 },
  lineNext: { borderTopWidth: 1, borderTopColor: colors.border },
  lineText: { color: colors.text, fontSize: 14, lineHeight: 18 },
  lineWhen: { color: colors.textDim, fontSize: 11 },
  label: { color: colors.textDim, fontWeight: '600', fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  input: { minHeight: 64, maxHeight: 120, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.cardAlt, color: colors.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, textAlignVertical: 'top' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photo: { width: 72, height: 72, borderRadius: 10, backgroundColor: colors.cardAlt },
  photoRemove: { position: 'absolute', top: 4, right: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  attach: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
  busy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48 },
  cancel: { paddingVertical: 12, alignItems: 'center', borderRadius: 14 },
  cancelText: { fontSize: 16, fontWeight: '600' },
}));
