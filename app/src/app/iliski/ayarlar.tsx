// İlişki ayarları (spec §27): eight switches, each partner's own. Wherever others see the relationship the stricter
// of the two partners' choices counts, so a switch that is on here can still be off in public: the line under it then
// says the partner turned it off. Saved one at a time on the server (PATCH /api/relationships/prefs); the partner's
// open screens read it again at once (the live line's 'relationship').
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Header, Screen } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { message } from '@/lib/live';
import { loadRelationshipPrefs, saveRelationshipPref, useRelationshipMe } from '@/lib/live/relationships';
import { PREF_ROWS, type RelPrefs } from '@/lib/relationship-view';
import { makeStyles, useTheme } from '@/theme';

export default function RelationshipSettings() {
  const styles = useStyles();
  const { colors, ink } = useTheme();
  const { data } = useRelationshipMe();
  const [state, setState] = useState<{ prefs: RelPrefs; shared: RelPrefs } | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<keyof RelPrefs | null>(null);
  const load = useCallback(() => {
    loadRelationshipPrefs()
      .then((x) => (setState(x), setFailed(false)))
      .catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);
  // The partner changed something: the screen hook reloads `data`; the switches follow.
  useEffect(load, [data, load]);
  const partner = data?.relationship?.partner.name ?? null;

  const toggle = async (key: keyof RelPrefs, value: boolean) => {
    if (!state || saving) return;
    setSaving(key);
    setState({ ...state, prefs: { ...state.prefs, [key]: value } });
    try {
      setState(await saveRelationshipPref(key, value));
    } catch (e) {
      setState(state);
      showAlert('Kaydedilmedi', message(e));
    } finally {
      setSaving(null);
    }
  };

  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header title="İlişki Ayarları" />
        {!state ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
            {failed ? <LoadError text="İlişki ayarların okunamadı" onRetry={() => (setFailed(false), load())} /> : <ActivityIndicator color={colors.textDim} />}
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.note}>
              <Text style={styles.noteText}>Herkese görünen yerlerde ikinizin tercihinden kısıtlayıcı olan geçerlidir.</Text>
            </View>
            <View style={styles.card}>
              {PREF_ROWS.map(([key, title, sub], i) => {
                const partnerOff = !!partner && state.prefs[key] && !state.shared[key] && key !== 'notify';
                return (
                  <View key={key} style={[styles.row, i > 0 && styles.sep]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.title}>{title}</Text>
                      {partnerOff ? <Text style={[styles.sub, { color: '#7DD3FC' }]}>{partner} kapattı: herkese kapalı</Text> : sub ? <Text style={styles.sub}>{sub}</Text> : null}
                    </View>
                    <Switch value={state.prefs[key]} onValueChange={(v) => void toggle(key, v)} disabled={saving !== null} trackColor={{ true: '#15803D', false: ink(0.18) }} thumbColor="#fff" accessibilityLabel={title} />
                  </View>
                );
              })}
            </View>
            <Text style={styles.foot}>İlişki; konumunu, özel mesajlarını, bakiyeni, görüşmelerini, gizli çevrim içi durumunu ve cihaz bilgini partnerine göstermez.</Text>
          </ScrollView>
        )}
      </SafeAreaView>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors, ink }) => ({
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  note: { backgroundColor: 'rgba(125,211,252,0.10)', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(125,211,252,0.25)', padding: 12 },
  noteText: { color: colors.text, fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: colors.card, borderRadius: 18, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  sep: { borderTopWidth: 1, borderTopColor: ink(0.08) },
  title: { color: colors.text, fontWeight: '700', fontSize: 14.5 },
  sub: { color: colors.textDim, fontSize: 12, lineHeight: 16 },
  foot: { color: colors.textDim, fontSize: 12, lineHeight: 17, paddingHorizontal: 4 },
}));
