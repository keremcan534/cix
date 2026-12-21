// Ajans ödeme talebinin ödeme bilgisi (owners, 21 Dec 2026: "yayıncılardaki gibi IBAN ve hesap sahibi"): where the
// centre sends an agency payout, typed as on Para çek (app/yayinci/cek.tsx): IBAN or another account, and the
// holder's name, with the same checks (lib/withdraw-rules checkPayAccount; the server checks again). The last details
// the server kept (GET /api/agency/payouts lastPayTo) are filled in, so they are typed once. Used by Gelir's Ajans
// komisyonu card (components/agency-payout-card) and the agency office's Ödemeler (app/ajans/ofis).
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Text, TextInput } from '@/components/text';
import type { PayTo } from '@/lib/agency-net';
import { checkPayAccount, formatIban, maskAccount } from '@/lib/withdraw-rules';
import { makeStyles, useTheme } from '@/theme';

type Method = PayTo['method'];
const METHODS: [Method, string][] = [
  ['iban', 'IBAN'],
  ['other', 'Diğer'],
];

/** The form's state, filled from `last` once it is known (a later answer doesn't overwrite what was typed). */
export function usePayToForm(last: PayTo | null | undefined) {
  const [method, setMethod] = useState<Method>('iban');
  const [holder, setHolder] = useState('');
  const [account, setAccount] = useState('');
  // Filled while rendering, once (React's "adjusting state when a prop changes"), not in an effect.
  const [filled, setFilled] = useState(false);
  if (!filled && last) {
    setFilled(true);
    setMethod(last.method);
    setHolder(last.holder);
    setAccount(last.account);
  }
  /** What to send, or the problem to show. */
  const check = (): { payTo: PayTo; error: null } | { payTo: null; error: string } => {
    const shown = method === 'iban' ? formatIban(account) : account;
    const error = checkPayAccount({ method, holder, account: shown });
    return error ? { payTo: null, error } : { payTo: { method, holder: holder.trim().replace(/\s+/g, ' '), account: shown.trim() }, error: null };
  };
  return { method, setMethod, holder, setHolder, account, setAccount, check };
}
export type PayToForm = ReturnType<typeof usePayToForm>;

/** "Sukru Ozturk · TR33 •••• 1326": a request's details in a list line. */
export const payToLine = (p: PayTo) => `${p.holder} · ${maskAccount(p.method, p.account)}`;

export function PayoutAccountFields({ form }: { form: PayToForm }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <View style={s.chips}>
        {METHODS.map(([k, label]) => (
          <Pressable key={k} onPress={() => form.setMethod(k)} style={[s.chip, form.method === k && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: form.method === k }}>
            <Text style={[s.chipText, form.method === k && s.chipTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.label}>Hesap sahibi</Text>
      <TextInput value={form.holder} onChangeText={form.setHolder} placeholder="Ad Soyad" placeholderTextColor={colors.textDim} style={s.input} maxLength={80} />
      {form.method === 'iban' ? (
        <>
          <Text style={s.label}>IBAN</Text>
          <TextInput value={formatIban(form.account)} onChangeText={form.setAccount} autoCapitalize="characters" autoCorrect={false} style={s.input} placeholder="Ülke kodu ile, ör. GB82 WEST 1234 …" placeholderTextColor={colors.textDim} />
        </>
      ) : (
        <>
          <Text style={s.label}>Hesap bilgisi</Text>
          <TextInput value={form.account} onChangeText={form.setAccount} autoCapitalize="none" autoCorrect={false} maxLength={120} style={s.input} placeholder="Ödemenin gideceği hesap (ör. hesap no, e-posta)" placeholderTextColor={colors.textDim} />
        </>
      )}
      <Text style={s.dim}>Ödeme bu hesaba gönderilir. Hesap sahibi ajans sahibinin kimliğindeki adla aynı olmalı.</Text>
    </View>
  );
}

// Para çek's fields (app/yayinci/cek.tsx), on a card here: filled with cardAlt like the chips, not lifted.
const useStyles = makeStyles(({ colors }) => ({
  label: { color: colors.textDim, fontWeight: '600', marginBottom: -4 },
  input: { backgroundColor: colors.cardAlt, borderRadius: 14, color: colors.text, fontSize: 16, paddingHorizontal: 16, paddingVertical: 13 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.cardAlt },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  chipTextOn: { color: '#fff' },
}));
