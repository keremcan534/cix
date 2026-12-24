// Kişiselleştirilmiş giriş efekti in Rütbe Ayrıcalıklarım (server/api/rank-custom-entry.mjs): pick a template, a
// colour and a short line, see it as rooms would, send it to staff. What rooms show now and the request waiting (or
// turned down, with why) are the server's. Locked below the right's tier; without a server (the demo) it only previews.
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ENTRY_LOOKS, type EntryFx } from '@/components/fx/entry';
import { LoadError } from '@/components/load-error';
import { Text, TextInput } from '@/components/text';
import { CUSTOM_ENTRY_COLORS, CUSTOM_ENTRY_MAX, CUSTOM_ENTRY_TEMPLATES } from '@/data/rank';
import { nobleInfo } from '@/data/status';
import * as api from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { liveMode, message } from '@/lib/live';
import { parseCustomEntryState, type CustomEntryState, type RankPrivilege } from '@/lib/rank-core';

const GOLD = '#F5D7A1';
const colorsOf = (key: string) => CUSTOM_ENTRY_COLORS.find((c) => c.key === key)?.colors ?? CUSTOM_ENTRY_COLORS[0].colors;

/** The banner as rooms draw it (components/fx/entry), small and still. */
function Preview({ template, color, line, name }: { template: string; color: string; line: string; name: string }) {
  const look = ENTRY_LOOKS[template as EntryFx] ?? ENTRY_LOOKS.vip;
  const [a, b] = colorsOf(color);
  return (
    <LinearGradient colors={[a, b, look.colors[2]]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={s.preview} accessibilityLabel={`Önizleme: ${name}, ${line || 'odaya girdi'}`}>
      <Text style={s.previewMark}>{look.creature ?? look.mark ?? '✨'}</Text>
      <View style={{ flex: 1 }}>
        <Text style={s.previewName} numberOfLines={1}>
          {name}
        </Text>
        <Text style={s.previewLine} numberOfLines={1}>
          {line || 'odaya girdi'}
        </Text>
      </View>
      {!!look.mark && <Text style={s.previewMark}>{look.mark}</Text>}
    </LinearGradient>
  );
}

export function CustomEntryCard({ right, name }: { right: RankPrivilege; name: string }) {
  const live = liveMode();
  const [state, setState] = useState<CustomEntryState | null>(null);
  const [template, setTemplate] = useState(CUSTOM_ENTRY_TEMPLATES[0].key);
  const [color, setColor] = useState(CUSTOM_ENTRY_COLORS[0].key);
  const [line, setLine] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const open = live ? !!state?.open : right.available;
  // Until the server's answer is in, a right I have must not read as locked.
  const unknown = live && !state;
  const need = nobleInfo(right.requiredRank ?? 5)?.name ?? 'Dük';

  useEffect(() => {
    if (!live) return;
    let on = true;
    api
      .customEntry()
      .then((x) => {
        const st = parseCustomEntryState(x);
        if (!on) return;
        if (!st) return setFailed(true);
        setState(st);
        const start = st.draft ?? st.live;
        if (start) {
          setTemplate(start.template);
          setColor(start.color);
          setLine(start.line);
        }
      })
      .catch(() => on && setFailed(true));
    return () => {
      on = false;
    };
  }, [live, tries]);

  const send = async () => {
    if (!open) return showAlert('Kişiselleştirilmiş giriş efekti', `${need} rütbesinde açılır.`, [{ text: 'Tamam', style: 'cancel' }, { text: 'Rütbeni Yükselt', onPress: () => router.push({ pathname: '/vip', params: { tab: 'noble' } }) }]);
    if (line.trim().length < 2) return showAlert('Giriş yazısı', 'En az 2 karakterlik bir yazı yaz.');
    if (!live) return showAlert('Önizleme', 'Bu örnek uygulamada gönderilmez; gerçek hesabında ekip onaylayınca odalarda görünür.');
    setBusy(true);
    try {
      await api.saveCustomEntry({ template, color, line: line.trim() });
      setState(parseCustomEntryState(await api.customEntry()));
      showAlert('Gönderildi', 'Giriş efektin ekibin onayına gönderildi. Onaylanınca odalara girişinde görünür.');
    } catch (e) {
      showAlert('Gönderilemedi', message(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api.removeCustomEntry();
      setState((x) => (x ? { ...x, live: null, draft: null } : x));
    } catch (e) {
      showAlert('Kaldırılamadı', message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={s.card}>
      <Text style={s.title}>Kişiselleştirilmiş giriş efekti</Text>
      <Text style={s.dim}>{open ? 'Şablonunu, rengini ve yazını seç. Ekip onaylayınca odalara girişinde bu görünür.' : unknown ? 'Yükleniyor…' : `${need} rütbesinde açılır.`}</Text>
      {unknown && failed && <LoadError text="Giriş efektin okunamadı" onRetry={() => (setFailed(false), setTries((n) => n + 1))} />}
      {state?.live && (
        <Text style={s.state}>
          ✓ Odalarda görünen: {CUSTOM_ENTRY_TEMPLATES.find((t) => t.key === state.live?.template)?.name} · “{state.live.line}”
        </Text>
      )}
      {state?.draft?.status === 'pending' && <Text style={s.state}>⏳ Yeni isteğin ekibin onayını bekliyor.</Text>}
      {state?.draft?.status === 'rejected' && <Text style={s.warn}>Onaylanmadı{state.draft.reason ? `: ${state.draft.reason}` : ''}. Düzenleyip yeniden gönderebilirsin.</Text>}
      <Preview template={template} color={color} line={line.trim()} name={name} />
      <View style={[s.wrap, !open && { opacity: 0.45 }]}>
        {CUSTOM_ENTRY_TEMPLATES.map((t) => (
          <Pressable key={t.key} onPress={() => setTemplate(t.key)} style={[s.chip, template === t.key && s.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: template === t.key }} accessibilityLabel={`Şablon ${t.name}`}>
            <Text style={s.chipText}>
              {ENTRY_LOOKS[t.key as EntryFx]?.creature ?? ''} {t.name}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={[s.wrap, !open && { opacity: 0.45 }]}>
        {CUSTOM_ENTRY_COLORS.map((c) => (
          <Pressable key={c.key} onPress={() => setColor(c.key)} accessibilityRole="radio" accessibilityState={{ selected: color === c.key }} accessibilityLabel={`Renk ${c.name}`}>
            <LinearGradient colors={c.colors} style={[s.swatch, color === c.key && s.swatchOn]} />
          </Pressable>
        ))}
      </View>
      <TextInput
        value={line}
        onChangeText={(v) => setLine(v.replace(/\n/g, ' ').slice(0, CUSTOM_ENTRY_MAX))}
        placeholder="Örn. Selamlar, ben geldim"
        placeholderTextColor="rgba(245,215,161,0.45)"
        maxLength={CUSTOM_ENTRY_MAX}
        editable={open}
        style={s.input}
        accessibilityLabel="Giriş yazısı"
      />
      <Text style={s.count}>
        {line.length}/{CUSTOM_ENTRY_MAX}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable onPress={send} disabled={busy || unknown} style={[s.btn, { flex: 1 }]} accessibilityRole="button" accessibilityLabel="Onaya gönder">
          {busy ? <ActivityIndicator color="#3B2A12" /> : <Text style={s.btnText}>{open || unknown ? 'Onaya gönder' : 'Rütbeni Yükselt'}</Text>}
        </Pressable>
        {(state?.live || state?.draft) && (
          <Pressable onPress={remove} disabled={busy} style={s.ghost} accessibilityRole="button" accessibilityLabel="Giriş efektimi kaldır">
            <Text style={s.ghostText}>Kaldır</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: 18, padding: 14, gap: 10 },
  title: { color: GOLD, fontSize: 16, fontWeight: '900' },
  dim: { color: 'rgba(245,215,161,0.75)', fontSize: 13, lineHeight: 18 },
  state: { color: '#7BE0B0', fontSize: 13, fontWeight: '700' },
  warn: { color: '#FFD7A8', fontSize: 13, lineHeight: 18, backgroundColor: 'rgba(229,72,77,0.18)', borderRadius: 12, padding: 10 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 14 },
  previewMark: { fontSize: 22 },
  previewName: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  previewLine: { color: 'rgba(255,255,255,0.9)', fontSize: 12.5, fontWeight: '700' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 2, borderColor: 'transparent' },
  chipOn: { borderColor: GOLD, backgroundColor: 'rgba(245,215,161,0.12)' },
  chipText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: 'transparent' },
  swatchOn: { borderColor: '#FFFFFF' },
  input: { color: '#FFFFFF', fontSize: 15, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(245,215,161,0.35)', paddingHorizontal: 12, paddingVertical: 10, backgroundColor: 'rgba(0,0,0,0.2)' },
  count: { color: 'rgba(245,215,161,0.6)', fontSize: 11.5, textAlign: 'right', marginTop: -6 },
  btn: { backgroundColor: GOLD, borderRadius: 999, paddingVertical: 11, alignItems: 'center' },
  btnText: { color: '#3B2A12', fontWeight: '900', fontSize: 14 },
  ghost: { borderWidth: 1, borderColor: GOLD, borderRadius: 999, paddingVertical: 11, paddingHorizontal: 16 },
  ghostText: { color: GOLD, fontWeight: '800', fontSize: 14 },
});
