// Koleksiyonumuz (spec §17, §20, §25; docs/ILISKI_SISTEMI_PLAN.md, Faz 4): Yüzüklerimiz (the proposal's gift and the
// ring gifts the two sent each other while together, from the server's gift records), the hearts of the Kalp Seviyeleri
// reached (the rest still to come), the Çift Sıralaması awards and the anniversaries. Read only: rings are bought and
// sent as gifts (their prices are the panel's), never made here.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KalpHeart } from '@/components/kalp-heart';
import { AwardChip } from '@/components/relationship';
import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Header, Screen } from '@/components/ui';
import { message } from '@/lib/live';
import { loadCollection, useHeartSteps, useRelationshipMe } from '@/lib/live/relationships';
import { type Collection } from '@/lib/relationship-view';
import { makeStyles, useTheme } from '@/theme';

const dateTr = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

export default function RelationshipCollection() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { data, error: meError, reload } = useRelationshipMe();
  const steps = useHeartSteps();
  const rel = data?.relationship ?? null;
  const [c, setC] = useState<Collection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // Read once the account is known (useRelationshipMe has the same wait).
  const ready = !!data;
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadCollection()
      .then((x) => alive && setC(x))
      .catch((e) => alive && setError(message(e)));
    return () => {
      alive = false;
    };
  }, [ready, tick]);
  const gifts = data?.rules.proposalGifts ?? [];
  const giftOf = (id: string) => gifts.find((g) => g.id === id) ?? null;
  const level = rel?.heart.level ?? 0;
  const marks = rel?.anniversary?.days ?? [7, 30, 100, 180, 365, 500, 1000];
  const reached = new Set(c?.anniversaries.map((a) => a.days) ?? []);

  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header title="Koleksiyonumuz" />
        {!c ? (
          <View style={styles.empty}>{error || (!data && meError) ? <LoadError text={error ?? meError ?? ''} onRetry={() => (setError(null), data ? setTick((n) => n + 1) : reload())} /> : <ActivityIndicator color={colors.textDim} />}</View>
        ) : (
          <ScrollView contentContainerStyle={styles.body}>
            <Text style={styles.section}>Yüzüklerimiz</Text>
            <View style={styles.card}>
              {rel && (
                <View style={styles.row}>
                  <Ionicons name="diamond-outline" size={22} color={colors.gold} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title}>{rel.proposalGift.name}</Text>
                    <Text style={styles.small}>İlişkinizi başlatan teklif · {rel.proposedByMe ? 'sen gönderdin' : `${rel.partner.name} gönderdi`}</Text>
                  </View>
                </View>
              )}
              {c.rings.map((r, i) => {
                const g = giftOf(r.gift);
                return (
                  <View key={`${r.gift}:${r.at}:${i}`} style={styles.row}>
                    {g?.icon ? <Image source={{ uri: g.icon }} style={styles.ringIcon} /> : <Text style={styles.emoji}>{g?.emoji ?? '💍'}</Text>}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.title}>
                        {g?.name ?? 'Yüzük'}
                        {r.count > 1 ? ` ×${r.count}` : ''}
                      </Text>
                      <Text style={styles.small}>
                        {r.from === 'me' ? `Sen gönderdin` : `${rel?.partner.name ?? 'Partnerin'} gönderdi`} · {dateTr(r.at)}
                      </Text>
                    </View>
                  </View>
                );
              })}
              {c.rings.length === 0 && <Text style={styles.small}>Birbirinize gönderdiğiniz yüzük hediyeleri burada sergilenir (Hediyeler › Çift rafı).</Text>}
            </View>

            <Text style={styles.section}>Kalplerimiz</Text>
            <View style={[styles.card, styles.grid]}>
              {steps.map((s) => (
                <View key={s.level} style={[styles.heartCell, s.level > level && { opacity: 0.3 }]}>
                  <KalpHeart level={s.level} size={40} small still />
                  <Text style={styles.cellText} numberOfLines={1}>
                    Lv.{s.level}
                  </Text>
                </View>
              ))}
            </View>

            <Text style={styles.section}>Ödüllerimiz</Text>
            <View style={styles.card}>
              {c.awards.length === 0 ? (
                <Text style={styles.small}>Çift Sıralaması’nda haftanın ilk 10’una ya da ayın ilk 3’üne girince rozetiniz burada kalır.</Text>
              ) : (
                c.awards.map((a, i) => (
                  <View key={`${a.board}:${i}`} style={styles.row}>
                    <AwardChip award={a} />
                    <Text style={[styles.small, { flex: 1, textAlign: 'right' }]}>{a.board === 'week' ? 'Haftalık' : 'Aylık'} · {a.rank}.</Text>
                  </View>
                ))
              )}
            </View>

            <Text style={styles.section}>Bizim Hikâyemiz</Text>
            <View style={styles.card}>
              {c.story.length === 0 ? (
                <Text style={styles.small}>Ortak görevlerle açılan beş bölüm: İlk Karşılaşma, Birlikte İlk Adımlar, Güzel Anılar, Kalpten Kalbe, Sonsuz Hikâye.</Text>
              ) : (
                c.story.map((s) => (
                  <View key={s.chapter} style={styles.row}>
                    <Ionicons name="book" size={18} color="#FF5FA2" />
                    <Text style={styles.title}>
                      {s.chapter}. {s.title}
                    </Text>
                  </View>
                ))
              )}
            </View>

            <Text style={styles.section}>Yıldönümlerimiz</Text>
            <View style={[styles.card, styles.grid]}>
              {marks.map((d) => (
                <View key={d} style={[styles.dayCell, !reached.has(d) && { opacity: 0.35 }]}>
                  <Ionicons name={reached.has(d) ? 'calendar' : 'calendar-outline'} size={20} color={reached.has(d) ? '#FF5FA2' : colors.textDim} />
                  <Text style={styles.cellText}>{d.toLocaleString('tr-TR')}. gün</Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  body: { padding: 16, gap: 10, paddingBottom: 40 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  dim: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  section: { color: colors.text, fontWeight: '800', fontSize: 15, marginTop: 6 },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 14, gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: colors.text, fontWeight: '800', fontSize: 14 },
  small: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  ringIcon: { width: 34, height: 34 },
  emoji: { fontSize: 26, width: 34, textAlign: 'center' },
  heartCell: { width: '18%', alignItems: 'center', gap: 2 },
  dayCell: { width: '23%', alignItems: 'center', gap: 4, paddingVertical: 6 },
  cellText: { color: colors.text, fontSize: 11.5, fontWeight: '700' },
}));
