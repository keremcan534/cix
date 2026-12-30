// Yayıncı görevleri (owners, 30 Dec 2026): Görev Merkezi for a streamer: Günlük, Haftalık and Aylık, a row per task with its
// progress and diamonds. The server counts and pays (server/api/host-tasks.mjs); the screen shows its answer.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon3D } from '@/components/Icon3D';
import { Text } from '@/components/text';
import { GradientButton } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { TASK_PERIODS, daysLeft, listed, progressText, readyCount, readyIn, sums, taskTitle, type HostTask, type HostTasks, type TaskArea, type TaskPeriod } from '@/lib/host-tasks';
import { message } from '@/lib/live';
import { claimLiveHostTask, useLiveHostTasks } from '@/lib/live/call-log';
import { router } from '@/lib/router';
import { makeStyles, useTheme } from '@/theme';

const LABEL: Record<TaskPeriod, string> = { day: 'Günlük', week: 'Haftalık', month: 'Aylık' };
const LOOK: Record<TaskArea, { icon: keyof typeof Ionicons.glyphMap; tint: string; go: () => void }> = {
  mic: { icon: 'mic', tint: '#E0408A', go: () => router.push('/oda/yeni') },
  cam: { icon: 'videocam', tint: '#7C5CFC', go: () => router.push('/oda/yeni') },
  voice: { icon: 'call', tint: '#16A34A', go: () => router.push('/(tabs)/mesajlar') },
  video: { icon: 'camera', tint: '#0EA5E9', go: () => router.push('/(tabs)/mesajlar') },
  match: { icon: 'flash', tint: '#E08A00', go: () => router.push('/eslesme') },
  msg: { icon: 'chatbubble-ellipses', tint: '#2F6FED', go: () => router.push('/(tabs)/mesajlar') },
  gift: { icon: 'gift', tint: '#DB3B4B', go: () => router.push('/oda/yeni') },
  moment: { icon: 'aperture', tint: '#0D9488', go: () => router.push('/(tabs)/anlar') },
};
const RULES = [
  'Mikrofon ve kamera, odada yanında başka biri varken sayılır. Susturulmuş mikrofon sayılmaz.',
  'Aramada yalnız karşı tarafın jetonuyla konuşulan dakikalar sayılır.',
  'Mesajda sana önce yazanlara kendi elinle yazdığın cevaplar sayılır.',
  'Aynı kişi aynı dönemde bir kez sayılır. Ücretsiz hediyeler sayılmaz.',
  'Görev elmasları haftalık bonusa eklenmez.',
  'Almayı unuttuğun ödül, süre bitince kendiliğinden hesabına yatar.',
];

/** The three tabs and their tasks. `timer`: the day's countdown (it ticks on its own); `onPaid`: the reward moment. */
export function HostTasksPanel({ data, timer, onPaid }: { data: HostTasks; timer: ReactNode; onPaid: (title: string, amount: number) => void }) {
  const { colors, semantic } = useTheme();
  const s = useStyles();
  const [tab, setTab] = useState<TaskPeriod>('day');
  const [busy, setBusy] = useState<string | null>(null);
  const [rules, setRules] = useState(false);
  const p = data[tab];
  const sum = sums(p);
  const left = daysLeft(p.end);

  const claim = (t: HostTask) => {
    if (busy) return;
    setBusy(t.id);
    void claimLiveHostTask(t.id, p.start)
      .then((paid) => paid && onPaid(taskTitle(t), t.reward))
      .catch((e) => showAlert('Ödül alınamadı', message(e)))
      .finally(() => setBusy(null));
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={s.tabs} accessibilityRole="tablist">
        {TASK_PERIODS.map((k) => {
          const on = k === tab;
          const n = readyIn(data[k]);
          return (
            <Pressable key={k} onPress={() => setTab(k)} style={[s.tab, on && s.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[s.tabText, on && s.tabTextOn]} numberOfLines={1}>
                {LABEL[k]}
              </Text>
              {n > 0 && (
                <View style={s.badge} accessibilityLabel={`${n} ödül hazır`}>
                  <Text style={s.badgeText}>{n}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>

      <View style={s.between}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}>
          <Icon3D name="diamond" size={18} />
          <Text style={s.sum} numberOfLines={1}>
            {sum.taken.toLocaleString('tr-TR')}
            <Text style={s.dim}> / {sum.all.toLocaleString('tr-TR')} elmas</Text>
          </Text>
        </View>
        {tab === 'day' ? timer : <Text style={s.dim}>{left === 0 ? 'Son gün' : `${left} gün kaldı`}</Text>}
      </View>

      {p.min > 0 && (
        <View style={[s.condition, p.met && s.conditionMet]}>
          <View style={s.between}>
            <Text style={[s.conditionText, { flex: 1 }]}>
              {p.met
                ? 'Kazanç şartı tamam, ödüller açık.'
                : tab === 'week'
                  ? `Ödüller için bu hafta ${p.min.toLocaleString('tr-TR')} elmas kazan`
                  : `Ödüller için bu ay ${p.min.toLocaleString('tr-TR')} elmas kazan`}
            </Text>
            {p.met ? <Ionicons name="checkmark-circle" size={18} color={semantic.successText} /> : <Text style={s.count}>{p.earned.toLocaleString('tr-TR')}</Text>}
          </View>
          {!p.met && (
            <View style={s.track}>
              <View style={[s.fill, { width: `${Math.min(100, (p.earned / p.min) * 100)}%` }]} />
            </View>
          )}
        </View>
      )}

      <View style={s.card}>
        {listed(p).map((t, i) => {
          const look = LOOK[t.area];
          const title = taskTitle(t);
          const full = t.done >= t.goal;
          return (
            <View key={t.id} style={[s.row, i > 0 && s.sep, t.state === 'taken' && { opacity: 0.55 }]}>
              <View style={[s.icon, { backgroundColor: `${look.tint}1F` }]}>
                <Ionicons name={look.icon} size={17} color={look.tint} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <Text style={s.title} numberOfLines={2}>
                  {title}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                    <Icon3D name="diamond" size={13} />
                    <Text style={s.reward}>{t.reward.toLocaleString('tr-TR')}</Text>
                  </View>
                  <View style={[s.track, { flex: 1 }]}>
                    <View style={[s.fill, { width: `${(t.done / t.goal) * 100}%` }, full && { backgroundColor: semantic.success }]} />
                  </View>
                  <Text style={s.count}>{progressText(t)}</Text>
                </View>
              </View>
              {t.state === 'taken' ? (
                <View style={s.end} accessibilityLabel={`${title}, ödülü alındı`}>
                  <Ionicons name="checkmark" size={20} color={semantic.successText} />
                </View>
              ) : t.state === 'ready' ? (
                <Pressable style={[s.end, s.take, busy === t.id && { opacity: 0.5 }]} onPress={() => claim(t)} disabled={!!busy} accessibilityRole="button" accessibilityLabel={`${title}, ödülünü al`}>
                  <Text style={s.takeText}>Al</Text>
                </Pressable>
              ) : full ? (
                // Done, but the period's earning isn't there yet.
                <View style={s.end} accessibilityLabel={`${title}, kazanç şartı bekleniyor`}>
                  <Ionicons name="lock-closed" size={16} color={colors.textDim} />
                </View>
              ) : (
                <GradientButton small title="Git" onPress={look.go} accessibilityLabel={`${title}, git`} />
              )}
            </View>
          );
        })}
        {p.tasks.length === 0 && <Text style={[s.dim, { paddingVertical: 10 }]}>Şu an bu bölümde görev yok.</Text>}
      </View>

      <View style={s.card}>
        <Pressable style={[s.between, { paddingVertical: 10 }]} onPress={() => setRules((x) => !x)} accessibilityRole="button" accessibilityState={{ expanded: rules }}>
          <Text style={s.title}>Nasıl sayılır?</Text>
          <Ionicons name={rules ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textDim} />
        </Pressable>
        {rules && (
          <View style={{ gap: 6, paddingBottom: 12 }}>
            {RULES.map((r) => (
              <Text key={r} style={s.dim}>
                • {r}
              </Text>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

/** Yayıncı Merkezi's way to them: one slim row, only for who has tasks. */
export function HostTasksRow() {
  const data = useLiveHostTasks();
  const { colors } = useTheme();
  const s = useStyles();
  if (!data) return null;
  const n = readyCount(data);
  return (
    <Pressable style={[s.card, s.link]} onPress={() => router.push('/gorevler')} accessibilityRole="button" accessibilityLabel="Görevlerim">
      <Icon3D name="tasks" size={26} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.title}>Görevlerim</Text>
        <Text style={s.dim} numberOfLines={1}>
          {n > 0 ? `${n} ödül hazır` : 'Günlük, haftalık ve aylık görevlerle elmas kazan'}
        </Text>
      </View>
      {n > 0 && (
        <View style={s.badge}>
          <Text style={s.badgeText}>{n}</Text>
        </View>
      )}
      <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, semantic, lift }) => ({
  tabs: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 999, padding: 4, gap: 4, ...lift },
  tab: { flex: 1, minHeight: 36, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6 },
  tabOn: { backgroundColor: colors.primary },
  tabText: { color: colors.textDim, fontWeight: '700', fontSize: 14, flexShrink: 1 },
  tabTextOn: { color: '#fff' },
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.danger },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sum: { color: colors.text, fontWeight: '800', fontSize: 16, flexShrink: 1 },
  condition: { backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, gap: 7, ...lift },
  conditionMet: { paddingVertical: 7 },
  conditionText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  card: { backgroundColor: colors.card, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 2, ...lift },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  icon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontWeight: '700', fontSize: 14 },
  reward: { color: colors.text, fontWeight: '700', fontSize: 12.5 },
  count: { color: colors.textDim, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.cardAlt, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: semantic.action },
  end: { minWidth: 58, minHeight: 34, alignItems: 'center', justifyContent: 'center' },
  take: { backgroundColor: semantic.successFill, borderRadius: 999, paddingHorizontal: 16 },
  takeText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 18, fontWeight: '500' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
}));
