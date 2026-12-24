// Asistanlıktan çıkarma isteği (owners, 25 Nov 2026; server/api/agency-assistants.mjs): the owner asks, the assistant
// accepts (it ends), rejects (it stays) or disputes; after a rejection the owner may dispute. A dispute goes to
// management, who talk to both sides and decide in the panel. The assistant answers it, and an offer, under its message
// in SimilarClub Sistem (components/team-inbox); the owner's note sheet is here too.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { Text, TextInput } from '@/components/text';
import { Button } from '@/components/ui';
import { agencyNet, fmtDateTime, runAction, type AssistantRemoval } from '@/lib/agency-net';
import { showAlert } from '@/lib/alert';
import { askStateText, type AskState, type AssistantAsk } from '@/lib/assistant-ask';
import { liveMode } from '@/lib/live';
import { SCRIM, radius, space, useTheme } from '@/theme';

/** The words for a request's state, as the owner reads it on the assistant's card. */
export function removalStateText(r: AssistantRemoval): string | null {
  if (r.status === 'pending') return `${fmtDateTime(r.askedAt)}: çıkarma isteği gönderildi, ${r.assistant.name} henüz cevap vermedi.`;
  if (r.status === 'rejected') return `${r.assistant.name} çıkarma isteğini reddetti; asistanlığı sürüyor. Yönetime itiraz edebilirsin.`;
  if (r.status === 'disputed') return `İtiraz yönetimde (${r.disputedBy === 'owner' ? 'senin itirazın' : `${r.assistant.name} itiraz etti`}). Yönetim iki tarafla iletişime geçecek.`;
  return null;
}

/**
 * The answer to an offer or a removal request, under its message in SimilarClub Sistem (owners, 24 Dec 2026: answered
 * there, nowhere else): Reddet and Onayla, and İtiraz et for a removal; once answered, what I said. `onDone` gets it.
 */
export function AssistantAskActions({ a, onDone }: { a: AssistantAsk; onDone: (state: AskState | null) => void }) {
  const { colors } = useTheme();
  const [note, setNote] = useState(false);
  const said = askStateText(a);
  if (said)
    return (
      <View style={st.said}>
        <Ionicons name={a.state === 'accepted' ? 'checkmark-circle' : a.state === 'disputed' ? 'people-circle' : 'close-circle'} size={16} color={a.state === 'accepted' ? '#16A34A' : colors.textDim} />
        <Text style={[st.saidText, { color: colors.text }]}>{said}</Text>
      </View>
    );
  const offer = a.ask === 'offer';
  const send = async (x: 'accept' | 'reject') => {
    const done = offer ? (x === 'accept' ? 'Artık ajans asistanısın.' : 'Teklifi reddettin.') : x === 'accept' ? 'Asistanlığın sona erdi.' : 'İsteği reddettin; asistanlığın sürüyor.';
    const ok = await runAction(!liveMode(), () => (offer ? agencyNet.answerOffer(a.id, x) : agencyNet.answerRemoval(a.id, x)), done);
    // A refusal (taken back, answered on another phone) reads the list again.
    onDone(ok ? (x === 'accept' ? 'accepted' : 'rejected') : null);
  };
  const answer = (x: 'accept' | 'reject') =>
    showAlert(
      x === 'accept' ? 'Onaylıyor musun?' : 'Reddediyor musun?',
      offer
        ? x === 'accept' ? `${a.agency} ajansının asistanı olursun. Pay sonradan değiştirilmez.` : 'Teklif kapanır.'
        : x === 'accept' ? `${a.agency} ajansındaki asistanlığın biter; bundan sonraki kazançlardan pay yazılmaz. Hesabına geçen elmaslar sende kalır.` : 'Asistanlığın sürer. Ajans sahibi yönetime itiraz edebilir.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        { text: x === 'accept' ? 'Onayla' : 'Reddet', style: !offer && x === 'accept' ? 'destructive' : 'default', onPress: () => void send(x) },
      ],
    );
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button title="Reddet" variant="ghost" small onPress={() => answer('reject')} style={{ flex: 1 }} />
        <Button title="Onayla" variant="tonal" small onPress={() => answer('accept')} style={{ flex: 1 }} />
      </View>
      {!offer && <Button title="İtiraz et" variant="ghost" small icon="flag-outline" onPress={() => setNote(true)} />}
      {note && (
        <NoteSheet
          title="İtiraz et"
          text="Neden itiraz ettiğini kısaca yaz. Konu yönetime geçer; yönetim iki tarafla iletişime geçip karar verir."
          onClose={() => setNote(false)}
          onSend={(t) => runAction(!liveMode(), () => agencyNet.answerRemoval(a.id, 'dispute', t), 'İtirazın yönetime iletildi.', () => (setNote(false), onDone('disputed')))}
        />
      )}
    </View>
  );
}

/** A short note (3–500) for a dispute, on the agency screen's dark sheet. */
export function NoteSheet({ title, text, onClose, onSend }: { title: string; text: string; onClose: () => void; onSend: (note: string) => Promise<unknown> }) {
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (v.trim().length < 3) return showAlert('Açıklama gerekli', 'En az 3 karakter yaz.');
    setBusy(true);
    try {
      await onSend(v.trim());
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoid style={st.wrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Kapat" />
        <View style={st.sheet}>
          <Text style={[st.title, { color: '#fff' }]}>{title}</Text>
          <Text style={[st.body, { color: 'rgba(255,255,255,0.7)' }]}>{text}</Text>
          <TextInput value={v} onChangeText={setV} multiline maxLength={500} placeholder="Açıklama" placeholderTextColor="rgba(255,255,255,0.4)" style={st.input} />
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title="Vazgeç" variant="ghost" small onPress={onClose} style={{ flex: 1 }} />
            <Button title={busy ? 'Gönderiliyor…' : 'Gönder'} variant="tonal" small disabled={busy} onPress={() => void send()} style={{ flex: 1 }} />
          </View>
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

const st = StyleSheet.create({
  said: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  saidText: { fontSize: 13.5, fontWeight: '700' },
  title: { fontSize: 16, fontWeight: '800', flex: 1 },
  body: { fontSize: 13.5, lineHeight: 19 },
  wrap: { flex: 1, justifyContent: 'center', backgroundColor: SCRIM, padding: space.lg },
  sheet: { gap: space.md, padding: space.xl, borderRadius: radius.xl, backgroundColor: '#1B1426', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  input: { minHeight: 90, textAlignVertical: 'top', color: '#fff', fontSize: 15, padding: space.md, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
});
