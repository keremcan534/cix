// Coins Bank › Ödeme bilgilerim (owners, 14 Dec 2026): a Coins Bank's WhatsApp number and up to 5 IBANs (Ad Soyad,
// IBAN, banka, not), saved on the server (server/api/coins-bank-pay.mjs) and sent into a chat as a card with the wallet
// button next to the message box (components/chat-thread). Checked here as the server checks them (lib/pay-info):
// each field says what to fix under it once it was left; the server has the last word.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { LoadError } from '@/components/load-error';
import { Text, TextInput } from '@/components/text';
import { Button, Card, Header } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { coinsBankPay, saveCoinsBankPay } from '@/lib/api';
import { message } from '@/lib/live';
import { useIsCoinsBank } from '@/lib/live/admin';
import { BANK_MAX, HOLDER_MAX, IBAN_MAX, NOTE_MAX, bankOfIban, formatIban, formatPhone, holderError, ibanError, normalizeWhatsapp, parsePayInfo } from '@/lib/pay-info';
import { makeStyles, useTheme } from '@/theme';

type Row = { key: string; id?: string; holder: string; iban: string; bank: string; note: string };
let keys = 0;
const rowOf = (x?: Partial<Row>): Row => ({ key: `r${++keys}`, holder: '', iban: '', bank: '', note: '', ...x });

export default function CoinsBankPayScreen() {
  const bank = useIsCoinsBank();
  const styles = useStyles();
  const [state, setState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [whatsapp, setWhatsapp] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const fetchInfo = () =>
    coinsBankPay()
      .then((r) => {
        const info = parsePayInfo(r);
        setWhatsapp(info.whatsapp ? formatPhone(info.whatsapp) : '');
        setRows(info.ibans.length ? info.ibans.map((x) => rowOf({ id: x.id, holder: x.holder, iban: formatIban(x.iban), bank: x.bank, note: x.note })) : [rowOf()]);
        setState('ready');
      })
      .catch(() => setState('failed'));
  const load = () => {
    setState('loading');
    void fetchInfo();
  };
  useEffect(() => {
    if (bank) void fetchInfo();
  }, [bank]);

  const touch = (k: string) => setTouched((t) => (t.has(k) ? t : new Set(t).add(k)));
  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // A row left wholly empty is not an IBAN: it is dropped on save.
  const filled = rows.filter((r) => r.holder.trim() || r.iban.trim() || r.bank.trim() || r.note.trim());
  const waError = whatsapp.trim() && !normalizeWhatsapp(whatsapp) ? 'Numara geçerli değil; ülke koduyla yaz (ör. +90 5xx xxx xx xx).' : null;
  const rowErrors = (r: Row) => ({ holder: holderError(r.holder), iban: ibanError(r.iban) });
  const firstError = waError ?? filled.map((r) => rowErrors(r).holder ?? rowErrors(r).iban).find(Boolean) ?? null;

  const save = () => {
    if (busy) return;
    setTouched(new Set(['wa', ...rows.flatMap((r) => [`${r.key}:holder`, `${r.key}:iban`])]));
    if (firstError) return showAlert('Kaydedilemedi', firstError);
    setBusy(true);
    saveCoinsBankPay({ whatsapp: whatsapp.trim(), ibans: filled.map((r) => ({ ...(r.id ? { id: r.id } : {}), holder: r.holder, iban: r.iban, bank: r.bank, note: r.note })) })
      .then((r) => {
        const info = parsePayInfo(r);
        setWhatsapp(info.whatsapp ? formatPhone(info.whatsapp) : '');
        setRows(info.ibans.length ? info.ibans.map((x) => rowOf({ id: x.id, holder: x.holder, iban: formatIban(x.iban), bank: x.bank, note: x.note })) : [rowOf()]);
        setTouched(new Set());
        showAlert('Kaydedildi', 'Sohbette mesaj kutusunun yanındaki cüzdan düğmesiyle gönderebilirsin.');
      })
      .catch((e) => showAlert('Kaydedilemedi', message(e)))
      .finally(() => setBusy(false));
  };

  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Ödeme bilgilerim" />
      {!bank ? (
        <Text style={[styles.dim, { padding: 16 }]}>Bu sayfa yalnız Coins Bank hesapları içindir.</Text>
      ) : state === 'failed' ? (
        <LoadError text="Ödeme bilgilerin okunamadı." onRetry={load} />
      ) : state === 'loading' ? (
        <Text style={[styles.dim, { padding: 16 }]}>Yükleniyor…</Text>
      ) : (
        <KeyboardAvoid style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.dim}>Bir kez kaydet, sohbette cüzdan düğmesiyle tek dokunuşla gönder. Gönderdiğin bilgi o anki haliyle mesajda kalır.</Text>
            <Card style={{ gap: 8 }}>
              <Title icon="logo-whatsapp" text="WhatsApp numarası" />
              <Field
                label="Numara (isteğe bağlı)"
                value={whatsapp}
                onChange={setWhatsapp}
                onBlur={() => touch('wa')}
                placeholder="+90 5xx xxx xx xx"
                keyboardType="phone-pad"
                error={touched.has('wa') ? waError : null}
                hint={!waError && normalizeWhatsapp(whatsapp) ? `Gönderilecek: ${formatPhone(normalizeWhatsapp(whatsapp)!)}` : 'Türkiye numarasında +90 kendiliğinden eklenir.'}
              />
            </Card>
            {rows.map((r, i) => {
              const e = rowErrors(r);
              const guess = bankOfIban(r.iban);
              return (
                <Card key={r.key} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Title icon="card" text={rows.length > 1 ? `IBAN ${i + 1}` : 'IBAN'} />
                    </View>
                    {(rows.length > 1 || r.holder || r.iban) && (
                      <Pressable onPress={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [rowOf()]))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`IBAN ${i + 1} kaldır`}>
                        <Text style={styles.remove}>Kaldır</Text>
                      </Pressable>
                    )}
                  </View>
                  <Field label="Ad Soyad (hesap sahibi)" value={r.holder} onChange={(v) => set(r.key, { holder: v })} onBlur={() => touch(`${r.key}:holder`)} placeholder="Hesap sahibinin adı soyadı" maxLength={HOLDER_MAX} error={touched.has(`${r.key}:holder`) ? e.holder : null} autoCapitalize="words" />
                  <Field label="IBAN" value={r.iban} onChange={(v) => set(r.key, { iban: v })} onBlur={() => (touch(`${r.key}:iban`), !e.iban && set(r.key, { iban: formatIban(r.iban) }))} placeholder="TR00 0000 0000 0000 0000 0000 00" maxLength={42} error={touched.has(`${r.key}:iban`) ? e.iban : null} autoCapitalize="characters" />
                  <Field label="Banka (isteğe bağlı)" value={r.bank} onChange={(v) => set(r.key, { bank: v })} placeholder={guess || 'Banka adı'} maxLength={BANK_MAX} hint={!r.bank.trim() && guess ? `Boş bırakırsan "${guess}" yazılır.` : undefined} />
                  <Field label="Not (isteğe bağlı)" value={r.note} onChange={(v) => set(r.key, { note: v })} placeholder="Ör. Açıklamaya ID'ni yaz" maxLength={NOTE_MAX} />
                </Card>
              );
            })}
            {rows.length < IBAN_MAX && <Button title="IBAN ekle" icon="add" small variant="tonal" onPress={() => setRows((rs) => [...rs, rowOf()])} />}
            <Button title={busy ? 'Kaydediliyor…' : 'Kaydet'} icon="save-outline" onPress={save} disabled={busy} />
          </ScrollView>
        </KeyboardAvoid>
      )}
    </SafeAreaView>
  );
}

function Title({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.title}>
      <Ionicons name={icon} size={16} color={colors.primaryText} />
      <Text style={styles.titleText}>{text}</Text>
    </View>
  );
}

function Field(p: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  error?: string | null;
  hint?: string;
  maxLength?: number;
  keyboardType?: 'phone-pad';
  autoCapitalize?: 'words' | 'characters';
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{p.label}</Text>
      <TextInput
        value={p.value}
        onChangeText={p.onChange}
        onBlur={p.onBlur}
        placeholder={p.placeholder}
        placeholderTextColor={colors.textDim}
        maxLength={p.maxLength}
        keyboardType={p.keyboardType}
        autoCapitalize={p.autoCapitalize ?? 'sentences'}
        autoCorrect={false}
        style={[styles.input, !!p.error && { borderColor: colors.red }]}
        accessibilityLabel={p.label}
      />
      {p.error ? <Text style={[styles.dim, { color: colors.red }]}>{p.error}</Text> : p.hint ? <Text style={styles.dim}>{p.hint}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  body: { padding: 16, gap: 12, paddingBottom: 48 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  titleText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  label: { color: colors.text, fontSize: 13, fontWeight: '600' },
  dim: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  remove: { color: colors.red, fontWeight: '700', fontSize: 13 },
  input: { backgroundColor: colors.cardAlt, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, color: colors.text, fontSize: 14, borderWidth: 1, borderColor: colors.border },
}));
