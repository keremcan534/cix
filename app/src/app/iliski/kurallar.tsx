// İlişki Merkezi › "?" (owners, 6 Dec 2026; docs/ILISKI_PUAN_KURALLARI.md): how the points work, as the server has the
// rules now (GET /api/relationships/me today.help, written from Canlı ayarlar): what earns, what each night takes, the
// level going down, the end at 0 and after the quiet days. Live mode only; without the text there is nothing to show.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from '@/lib/router';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Header, Screen } from '@/components/ui';
import { useRelationshipMe } from '@/lib/live/relationships';
import { makeStyles, useTheme } from '@/theme';

export default function RelationshipRules() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { data, error, reload } = useRelationshipMe();
  const help = data?.relationship?.today?.help ?? null;

  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header title={help?.title ?? 'İlişki puanı nasıl işler?'} />
        {!data ? (
          <View style={styles.empty}>{error ? <LoadError text={error} onRetry={reload} /> : <ActivityIndicator color={colors.textDim} />}</View>
        ) : !help ? (
          <View style={styles.empty}>
            <Text style={styles.dim}>Kurallar şu an gösterilemiyor. Biraz sonra tekrar deneyin.</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.body}>
            {help.sections.map((s) => (
              <View key={s.title} style={styles.card}>
                <Text style={styles.cardTitle}>{s.title}</Text>
                {s.lines.map((l) => (
                  <View key={l} style={styles.line}>
                    <View style={styles.dot} />
                    <Text style={styles.text}>{l}</Text>
                  </View>
                ))}
              </View>
            ))}
            <Pressable onPress={() => router.push('/iliski/gecmis')} style={styles.link} accessibilityRole="button" accessibilityLabel="Puan geçmişi">
              <Ionicons name="time-outline" size={18} color="#FFD3E8" />
              <Text style={styles.linkText}>Puan geçmişini aç</Text>
            </Pressable>
          </ScrollView>
        )}
      </SafeAreaView>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  dim: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 16, gap: 8 },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  line: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FF8FC0', marginTop: 7 },
  text: { flex: 1, color: colors.text, fontSize: 13.5, lineHeight: 20 },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 999, backgroundColor: 'rgba(255,95,162,0.16)' },
  linkText: { color: '#FFD3E8', fontWeight: '800', fontSize: 14 },
}));
