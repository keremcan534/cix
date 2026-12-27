// Kalp Seviyeleri (spec §8–§10; docs/ILISKI_SISTEMI_PLAN.md, Faz 2): the ten levels from İlk Kıvılcım to Efsanevi Aşk,
// each with its heart, title, the İDP it needs and the rights it opens (the coming ones marked "yakında"); our level is
// marked and the ones below it done. The steps and titles are the panel's (Canlı ayarlar), the hearts its designs or
// the app's own. Only the current level's heart moves (spec §14: not every heart at once).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KalpHeart } from '@/components/kalp-heart';
import { Text } from '@/components/text';
import { Header, Screen } from '@/components/ui';
import { loadHeartLevels, useHeartSteps, useRelationshipMe } from '@/lib/live/relationships';
import { type HeartStep, type RelPrivilege } from '@/lib/relationship-view';
import { makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');

export default function HeartLevels() {
  const styles = useStyles();
  const { colors } = useTheme();
  const known = useHeartSteps();
  const { data } = useRelationshipMe();
  const [levels, setLevels] = useState<{ steps: HeartStep[]; privileges: RelPrivilege[][] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    loadHeartLevels()
      .then((l) => alive && setLevels(l))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);
  const steps = levels?.steps ?? known;
  const heart = data?.relationship?.heart ?? null;

  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header title="Kalp Seviyeleri" />
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.intro}>
            Birlikte geçirdiğiniz her an İlişki Deneyimi (İDP) kazandırır: ziyaret, mesajlaşma, aynı odada ve sesli sohbette vakit, hediyeler. Puan biriktikçe kalbiniz büyür, yeni ayrıcalıklar açılır. Tamamlanmayan günlük hedefler her gece puan düşürür; puan 0’a inerse ilişki biter.
          </Text>
          {!levels && !failed && <ActivityIndicator color={colors.textDim} style={{ marginVertical: 8 }} />}
          {steps.map((s, i) => {
            const mine = heart?.level === s.level;
            const done = !!heart && heart.level > s.level;
            const rights = levels?.privileges[i] ?? [];
            return (
              <View key={s.level} style={[styles.row, mine && styles.rowMine]}>
                {/* Ours: the level's full heart (its ring and sparkles), moving; the others plain and still. */}
                <View style={styles.heartBox}>
                  <KalpHeart level={s.level} size={mine ? 84 : 52} still={!mine} small={!mine} />
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={styles.titleRow}>
                    <Text style={styles.lv}>Lv.{s.level}</Text>
                    <Text style={styles.title} numberOfLines={1}>
                      {s.title}
                    </Text>
                    {mine && <Text style={styles.here}>Siz buradasınız</Text>}
                    {done && <Ionicons name="checkmark-circle" size={16} color={colors.green} />}
                  </View>
                  <Text style={styles.xp}>{s.xp === 0 ? 'Başlangıç' : `${fmt(s.xp)} İDP`}</Text>
                  {rights.map((p) => (
                    <Text key={p.key} style={[styles.right, !p.ready && { color: colors.textDim }]}>
                      • {p.label}
                      {p.ready ? '' : ' (yakında)'}
                    </Text>
                  ))}
                  {mine && heart?.next && (
                    <Text style={styles.left}>
                      Sonraki seviyeye {fmt(heart.next.xp - heart.xp)} İDP kaldı
                    </Text>
                  )}
                </View>
              </View>
            );
          })}
        </ScrollView>
      </SafeAreaView>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors, ink }) => ({
  body: { padding: 16, gap: 10, paddingBottom: 40 },
  intro: { color: colors.textDim, fontSize: 13, lineHeight: 19, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 18, padding: 12, borderWidth: 1, borderColor: 'transparent' },
  rowMine: { borderColor: '#FF5FA2', backgroundColor: ink(0.06) },
  heartBox: { width: 60, height: 52, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lv: { color: colors.primaryText, fontWeight: '800', fontSize: 13 },
  title: { color: colors.text, fontWeight: '800', fontSize: 15, flexShrink: 1 },
  here: { color: '#2A0A18', backgroundColor: '#FF8FC0', fontWeight: '800', fontSize: 11, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  xp: { color: colors.gold, fontWeight: '700', fontSize: 12.5 },
  right: { color: colors.text, fontSize: 12.5, lineHeight: 17 },
  left: { color: colors.primaryText, fontSize: 12.5, fontWeight: '700', marginTop: 2 },
}));
