// Ortak görevler (spec §18; docs/ILISKI_SISTEMI_PLAN.md, Faz 4): today's and this week's shared tasks, each with its
// target, our progress, each partner's part and its reward. The server decides when one is done (from what it records:
// visits, messages, time in a room together, approved memories), never this phone; a task needs both partners, gives
// its İDP once and counts for Çift Sıralaması. A task whose source isn't built yet is marked "yakında".
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from '@/lib/router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Header, Screen } from '@/components/ui';
import { useRelationshipMe } from '@/lib/live/relationships';
import { taskProgressText, type RelStory, type RelTask } from '@/lib/relationship-view';
import { makeStyles, useTheme } from '@/theme';

export default function RelationshipTasks() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { data, error, reload } = useRelationshipMe();
  const rel = data?.relationship ?? null;
  const t = rel?.tasks ?? null;
  const day = t?.tasks.filter((x) => x.period === 'day') ?? [];
  const week = t?.tasks.filter((x) => x.period === 'week') ?? [];
  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header title="Ortak Görevler" />
        {!data ? (
          <View style={styles.empty}>{error ? <LoadError text={error} onRetry={reload} /> : <ActivityIndicator color={colors.textDim} />}</View>
        ) : !rel || !t ? (
          <View style={styles.empty}>
            <Text style={styles.dim}>Görevler bir ilişkiyle başlar.</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.textDim} />}>
            <Text style={styles.intro}>
              Görevler ikinizle tamamlanır; tek taraf yetmez. Her görev bir kez {t.reward > 0 ? `+${t.reward} İDP` : 'tamamlanır'} getirir ve Çift Sıralaması’nda sayılır. Günlük görevler her gece 00:00’da, haftalıklar pazartesi yenilenir.
            </Text>
            {!t.on && <Text style={styles.off}>Görevler şu an kapalı.</Text>}
            {rel.story && <StoryCard story={rel.story} />}
            <Text style={styles.section}>Bugün · {day.filter((x) => x.done).length}/{day.filter((x) => x.ready).length}</Text>
            {day.map((x) => (
              <TaskCard key={x.key} t={x} partner={rel.partner.name} reward={t.reward} />
            ))}
            <Text style={styles.section}>Bu hafta · {week.filter((x) => x.done).length}/{week.filter((x) => x.ready).length}</Text>
            {week.map((x) => (
              <TaskCard key={x.key} t={x} partner={rel.partner.name} reward={t.reward} />
            ))}
          </ScrollView>
        )}
      </SafeAreaView>
    </Screen>
  );
}

/** Bizim Hikâyemiz (spec §19): the chapters the couple's tasks open, once each; nothing is lost by a quiet week. */
function StoryCard({ story }: { story: RelStory }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const next = story.chapters.find((c) => !c.open);
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Ionicons name="book-outline" size={20} color={colors.primaryText} />
        <Text style={[styles.title, { flex: 1 }]}>Bizim Hikâyemiz</Text>
        <Text style={styles.small}>{story.done.toLocaleString('tr-TR')} görev</Text>
      </View>
      {story.chapters.map((c) => (
        <View key={c.chapter} style={styles.row}>
          <Ionicons name={c.open ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={c.open ? colors.green : colors.textDim} />
          <Text style={[styles.small, { flex: 1, color: c.open ? colors.text : colors.textDim }]}>
            {c.chapter}. {c.title}
          </Text>
          <Text style={styles.small}>{c.open ? 'açıldı' : `${c.need} görev`}</Text>
        </View>
      ))}
      <Text style={styles.small}>{next ? `Sonraki bölüm için ${Math.max(0, next.need - story.done)} görev kaldı. Her bölüm anılarınıza bir kart ekler.` : 'Hikâyenizin bütün bölümleri açık.'}</Text>
    </View>
  );
}

function TaskCard({ t, partner, reward }: { t: RelTask; partner: string; reward: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const pct = Math.min(100, Math.round((t.progress * 100) / t.target));
  const parts = t.me !== null && t.partner !== null ? `Sen ${t.me.toLocaleString('tr-TR')} · ${partner} ${t.partner.toLocaleString('tr-TR')}` : null;
  const memory = t.key === 'memory' || t.key === 'week_story';
  return (
    <View style={[styles.card, (t.locked || !t.ready) && { opacity: 0.6 }]}>
      <View style={styles.row}>
        <Ionicons name={t.done ? 'checkmark-circle' : t.locked ? 'lock-closed-outline' : !t.ready ? 'time-outline' : 'ellipse-outline'} size={22} color={t.done ? colors.green : colors.textDim} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.title}>{t.title}</Text>
          <Text style={styles.small}>{t.text}</Text>
        </View>
        <Text style={[styles.value, t.done && { color: colors.green }]}>{t.ready ? taskProgressText(t) : 'yakında'}</Text>
      </View>
      {t.ready && !t.locked && (
        <>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${pct}%`, backgroundColor: t.done ? colors.green : '#FF5FA2' }]} />
          </View>
          <View style={styles.row}>
            <Text style={[styles.small, { flex: 1 }]}>{parts ?? 'Birlikte geçen süre'}</Text>
            {reward > 0 && <Text style={styles.reward}>{t.done ? `+${reward} İDP alındı` : `+${reward} İDP`}</Text>}
          </View>
        </>
      )}
      {t.locked && <Text style={styles.small}>Anı defteri Kalp Seviyesi 3’te açılır.</Text>}
      {memory && !t.locked && t.ready && !t.done && (
        <Pressable onPress={() => router.push('/iliski/anilar')} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>Anı yaz ›</Text>
        </Pressable>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors, ink }) => ({
  body: { padding: 16, gap: 10, paddingBottom: 40 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  dim: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  intro: { color: colors.textDim, fontSize: 13, lineHeight: 19 },
  off: { color: '#E5484D', fontWeight: '700', fontSize: 13 },
  section: { color: colors.text, fontWeight: '800', fontSize: 15, marginTop: 6 },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 14, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: colors.text, fontWeight: '800', fontSize: 14.5 },
  small: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  value: { color: colors.gold, fontWeight: '800', fontSize: 13.5 },
  track: { height: 6, borderRadius: 3, backgroundColor: ink(0.08), overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  reward: { color: colors.primaryText, fontWeight: '800', fontSize: 12.5 },
  link: { color: colors.primaryText, fontWeight: '800', fontSize: 13 },
}));
