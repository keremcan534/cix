// İlişki Merkezi (spec §17; docs/ILISKI_SISTEMI_PLAN.md, Faz 2): the two of us with the Kalp Seviyesi's heart between,
// the level's title, the days, the İlişki Deneyimi (İDP) with the way to the next level and the rights it opens; today's
// İDP by source with each cap (and what each of us did), the latest points, the rights we have (the coming ones marked
// "yakında", never as done), the proposals waiting, the settings and ending it. Opening it counts as today's visit (both
// of us: the visit's İDP). A relationship notice and its push open here. Live mode only.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KalpHeart } from '@/components/kalp-heart';
import { AwardChip, EndSheet, RelHeart } from '@/components/relationship';
import { Text } from '@/components/text';
import { Avatar, Header, Screen } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { message } from '@/lib/live';
import { liveRespondBond, liveWithdrawBond } from '@/lib/live/bonds';
import { markVisit, useRelationshipMe } from '@/lib/live/relationships';
import { heartProgressText, rankChangeText, rankScoreText, timeLeft, type Proposal, type RankMine, type RelToday } from '@/lib/relationship-view';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
const dateTr = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
/** The sources the Merkez lists today: those that work now (tasks, games, memories and events come later). */
const LIVE_SOURCES = ['visit', 'chat', 'room', 'voice', 'gift', 'day'];
const SOURCE_ICON: Record<string, keyof typeof Ionicons.glyphMap> = { visit: 'home-outline', chat: 'chatbubbles-outline', room: 'headset-outline', voice: 'mic-outline', gift: 'gift-outline', day: 'calendar-outline' };

export default function RelationshipCenter() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { me } = useApp();
  const { data, error, reload, on } = useRelationshipMe();
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const rel = data?.relationship ?? null;
  // Today's visit: once a screen open, when there is a relationship (the server counts each partner once a day).
  const visited = useRef(false);
  useEffect(() => {
    if (!rel || visited.current) return;
    visited.current = true;
    void markVisit().then(() => setTimeout(reload, 900));
  }, [rel, reload]);

  const act = async (id: number, run: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try {
      await run();
      showAlert(done);
    } catch (e) {
      showAlert('Olmadı', message(e));
    } finally {
      setBusy(null);
      reload();
    }
  };

  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header
          title={rel ? 'İlişki Merkezi' : 'İlişkim'}
          right={
            rel ? (
              <Pressable onPress={() => router.push('/iliski/ayarlar')} hitSlop={10} accessibilityRole="button" accessibilityLabel="İlişki ayarları">
                <Ionicons name="settings-outline" size={22} color={colors.text} />
              </Pressable>
            ) : undefined
          }
        />
        {!on ? (
          <View style={styles.empty}>
            <Text style={styles.dim}>İlişki için hesabınla giriş yapmalısın.</Text>
          </View>
        ) : !data ? (
          <View style={styles.empty}>{error ? <Text style={styles.dim}>{error}</Text> : <ActivityIndicator color={colors.textDim} />}</View>
        ) : (
          <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.textDim} />}>
            {rel ? (
              <>
                <LinearGradient colors={['#9E0A62', '#5E1146', '#3A0F2C']} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={styles.hero}>
                  <View style={styles.couple}>
                    <View style={styles.person}>
                      <Avatar uri={me.avatar ?? undefined} size={78} name={me.name} />
                      <Text style={styles.name} numberOfLines={1}>
                        {me.name}
                      </Text>
                    </View>
                    <View style={styles.middle}>
                      <LinearGradient colors={['#FF8FC0', '#FF4F8B', '#93D8FF']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.tie} />
                      <KalpHeart level={rel.heart.level} size={128} />
                      <View style={styles.lvPill}>
                        <Text style={styles.lvPillText}>Lv.{rel.heart.level}</Text>
                      </View>
                    </View>
                    <Pressable style={styles.person} onPress={() => router.push(`/kullanici/${rel.partner.id}`)} accessibilityRole="button" accessibilityLabel={`${rel.partner.name} profili`}>
                      <Avatar uri={rel.partner.avatarUrl ?? undefined} size={78} name={rel.partner.name} />
                      <Text style={styles.name} numberOfLines={1}>
                        {rel.partner.name}
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={styles.title}>{rel.heart.title}</Text>
                  {rel.award && <AwardChip award={rel.award} />}
                  <Text style={styles.heroDim}>
                    {fmt(rel.days)}. gün{rel.since ? ` · ${dateTr(rel.since)} tarihinden beri` : ''}
                  </Text>
                  <View style={styles.progressBox}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.xpText}>{heartProgressText(rel.heart)}</Text>
                      {rel.today && rel.today.xp > 0 ? <Text style={styles.todayChip}>Bugün +{fmt(rel.today.xp)}</Text> : null}
                    </View>
                    <View style={styles.track}>
                      <LinearGradient colors={['#7DD3FC', '#FF5FA2']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${rel.heart.progress}%` }]} />
                    </View>
                    {rel.heart.next && (
                      <View style={styles.nextRow}>
                        <KalpHeart level={rel.heart.next.level} size={30} small />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.nextTitle}>
                            Lv.{rel.heart.next.level} {rel.heart.next.title}: {fmt(rel.heart.next.xp - rel.heart.xp)} İDP kaldı
                          </Text>
                          {rel.nextPrivileges.length > 0 && <Text style={[styles.heroDim, { textAlign: 'left' }]}>{rel.nextPrivileges.map((p) => p.label + (p.ready ? '' : ' (yakında)')).join(' · ')}</Text>}
                        </View>
                      </View>
                    )}
                  </View>
                </LinearGradient>

                <View style={styles.quick}>
                  <QuickLink icon="heart-circle-outline" label="Kalp Seviyeleri" onPress={() => router.push('/iliski/seviyeler')} />
                  <QuickLink icon="podium-outline" label="Sıralama" onPress={() => router.push('/iliski/siralama')} />
                  <QuickLink icon="shield-checkmark-outline" label="Ayarlar" onPress={() => router.push('/iliski/ayarlar')} />
                </View>

                {rel.weekRank && <WeekRankCard rank={rel.weekRank} />}

                {rel.today && <TodayCard today={rel.today} partner={rel.partner.name} />}

                {rel.recent.length > 0 && (
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>Son kazanılan deneyim</Text>
                    {rel.recent.slice(0, 8).map((e) => (
                      <View key={e.id} style={styles.xpRow}>
                        <Text style={styles.xpLabel} numberOfLines={1}>
                          {e.label}
                          {e.coins && e.coins > 0 ? ` (${fmt(e.coins)} jeton)` : ''}
                        </Text>
                        <Text style={[styles.xpValue, e.xp < 0 && { color: '#FF7A82' }]}>
                          {e.xp > 0 ? '+' : ''}
                          {fmt(e.xp)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Ayrıcalıklarınız</Text>
                  {rel.privileges.map((p) => (
                    <View key={p.key} style={styles.privRow}>
                      <Ionicons name={p.ready ? 'checkmark-circle' : 'time-outline'} size={18} color={p.ready ? colors.green : colors.textDim} />
                      <Text style={[styles.privText, !p.ready && { color: colors.textDim }]}>{p.label}</Text>
                      {!p.ready && <Text style={styles.soon}>yakında</Text>}
                    </View>
                  ))}
                </View>

                <View style={styles.card}>
                  <Text style={styles.small}>
                    {rel.proposedByMe ? 'Teklifi sen gönderdin' : `Teklifi ${rel.partner.name} gönderdi`} · {rel.proposalGift.name}
                  </Text>
                  {rel.note && <Text style={[styles.small, { fontStyle: 'italic', marginTop: 4 }]}>“{rel.note}”</Text>}
                  <Text style={[styles.small, { marginTop: 6 }]}>İlişkinizde puan hareketsizlikten düşmez; ilişki kendiliğinden bitmez. Para harcamadan da büyür: birlikte geçirdiğiniz zaman sayılır.</Text>
                </View>
              </>
            ) : (
              <View style={styles.card}>
                <View style={{ alignItems: 'center', gap: 8 }}>
                  <RelHeart size={64} />
                  <Text style={styles.cardTitle}>Henüz bir ilişkin yok</Text>
                  <Text style={[styles.small, { textAlign: 'center' }]}>Birinin profilinde Bağlar › Bağ kur › Çift ile ilişki teklifi gönderebilirsin. Teklif ücretsiz de olabilir.</Text>
                </View>
              </View>
            )}

            {data.incoming.length > 0 && <Text style={styles.section}>Sana gelen teklifler</Text>}
            {data.incoming.map((p) => (
              <ProposalRow key={p.id} p={p} incoming busy={busy === p.id} onAnswer={(yes) => void act(p.id, () => liveRespondBond(String(p.id), yes), yes ? 'İlişkiniz başladı 💗' : 'Teklif reddedildi.')} />
            ))}
            {data.outgoing.length > 0 && <Text style={styles.section}>Gönderdiğin teklif</Text>}
            {data.outgoing.map((p) => (
              <ProposalRow key={p.id} p={p} busy={busy === p.id} onWithdraw={() => void act(p.id, () => liveWithdrawBond(String(p.id)), p.price > 0 ? 'Teklif geri çekildi, jetonun iade edildi.' : 'Teklif geri çekildi.')} />
            ))}

            {rel && (
              <Pressable onPress={() => setEnding(true)} style={({ pressed }) => [styles.rowBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button">
                <Ionicons name="heart-dislike-outline" size={20} color="#FF7A82" />
                <Text style={[styles.rowBtnText, { color: '#FF7A82' }]}>İlişkiyi bitir</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
              </Pressable>
            )}
          </ScrollView>
        )}
        {rel && (
          <EndSheet
            id={rel.id}
            visible={ending}
            onClose={() => setEnding(false)}
            onEnded={() => {
              setEnding(false);
              reload();
              showAlert('İlişki bitti', `${rel.partner.name} ile ilişkiniz bitti.`);
            }}
          />
        )}
      </SafeAreaView>
    </Screen>
  );
}

/** This week's place in Çift Sıralaması (spec §17: Haftalık sıra). */
function WeekRankCard({ rank }: { rank: RankMine }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const text = rank.hidden ? 'Sıralamada görünmüyorsunuz' : rank.rank === null ? 'Bu hafta henüz puanınız yok' : `Bu hafta ${rank.rank}. sıradasınız`;
  return (
    <Pressable onPress={() => router.push('/iliski/siralama')} style={({ pressed }) => [styles.card, styles.rankCard, pressed && { opacity: 0.85 }]} accessibilityRole="button">
      <Ionicons name="trophy-outline" size={22} color={colors.gold} />
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>{text}</Text>
        <Text style={styles.small}>{rank.hidden ? 'İlişki ayarlarından açabilirsiniz.' : `Haftalık puan: ${rankScoreText('week', rank.score)}`}</Text>
      </View>
      {!rank.hidden && rank.rank !== null && (
        <Text style={[styles.rankChange, { color: rank.change === null || rank.change === 0 ? colors.textDim : rank.change > 0 ? colors.green : '#E5484D' }]}>{rankChangeText(rank.change)}</Text>
      )}
      <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
    </Pressable>
  );
}

function QuickLink({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.quickItem, pressed && { opacity: 0.85 }]} accessibilityRole="button">
      <Ionicons name={icon} size={22} color={colors.primaryText} />
      <Text style={styles.quickText}>{label}</Text>
    </Pressable>
  );
}

/** Today's İDP: the day's total and cap, each source with its cap, what each of us did. */
function TodayCard({ today, partner }: { today: RelToday; partner: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const hint: Record<string, string> = {
    visit: `Sen ${today.visit.me ? '✓' : '—'} · ${partner} ${today.visit.partner ? '✓' : '—'}`,
    chat: `Sen ${Math.min(today.messages.me, today.messages.need)}/${today.messages.need} · ${partner} ${Math.min(today.messages.partner, today.messages.need)}/${today.messages.need} mesaj`,
    room: `${fmt(today.roomMinutes)} dk birlikte · her ${today.unitMinutes} dk`,
    voice: `${fmt(today.voiceMinutes)} dk birlikte konuştunuz`,
    gift: 'Birbirinize gönderdiğiniz hediyeler',
    day: 'İkiniz de bugün bir şey yaptıysanız',
  };
  const sources = today.sources.filter((s) => LIVE_SOURCES.includes(s.key) && s.cap > 0);
  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <Text style={styles.cardTitle}>Bugünkü deneyim</Text>
        <Text style={styles.small}>
          {fmt(today.xp)} / {fmt(today.cap)} İDP
        </Text>
      </View>
      <View style={[styles.track, { marginTop: 8, backgroundColor: colors.border }]}>
        <View style={[styles.fill, { width: `${today.cap ? Math.min(100, Math.round((today.xp * 100) / today.cap)) : 0}%`, backgroundColor: '#FF5FA2' }]} />
      </View>
      {sources.map((s) => (
        <View key={s.key} style={styles.srcRow}>
          <Ionicons name={SOURCE_ICON[s.key] ?? 'sparkles-outline'} size={18} color={s.xp >= s.cap ? colors.green : colors.textDim} />
          <View style={{ flex: 1 }}>
            <Text style={styles.srcLabel}>{s.label}</Text>
            <Text style={styles.small}>{hint[s.key]}</Text>
          </View>
          <Text style={[styles.srcValue, s.xp >= s.cap && { color: colors.green }]}>
            {fmt(s.xp)}/{fmt(s.cap)}
          </Text>
        </View>
      ))}
    </View>
  );
}

function ProposalRow({ p, incoming, busy, onAnswer, onWithdraw }: { p: Proposal; incoming?: boolean; busy: boolean; onAnswer?: (yes: boolean) => void; onWithdraw?: () => void }) {
  const styles = useStyles();
  const other = incoming ? p.from : p.to;
  const left = timeLeft(p.expiresAt);
  return (
    <View style={styles.proposal}>
      <Pressable onPress={() => router.push(`/kullanici/${other.id}`)} accessibilityRole="button" accessibilityLabel={`${other.name} profili`}>
        <Avatar uri={other.avatarUrl ?? undefined} size={46} name={other.name} />
      </Pressable>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.proposalTitle} numberOfLines={2}>
          {incoming ? `${other.name} sana ilişki teklif etti` : `${other.name} kişisine teklifin`}
        </Text>
        <Text style={styles.small} numberOfLines={2}>
          {p.gift.name}
          {p.price > 0 ? ` · ${fmt(p.price)} jeton` : ' · ücretsiz'}
          {left ? ` · ${left} kaldı` : ''}
        </Text>
        {p.note && (
          <Text style={[styles.small, { fontStyle: 'italic' }]} numberOfLines={3}>
            “{p.note}”
          </Text>
        )}
        <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 6 }}>
          {incoming ? (
            <>
              <SmallBtn title="Reddet" onPress={() => onAnswer?.(false)} disabled={busy} />
              <SmallBtn title="Kabul et" primary onPress={() => onAnswer?.(true)} disabled={busy} />
            </>
          ) : (
            <SmallBtn title="Geri çek" onPress={() => onWithdraw?.()} disabled={busy} />
          )}
        </View>
      </View>
    </View>
  );
}

function SmallBtn({ title, onPress, primary, disabled }: { title: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.smallBtn, primary && styles.smallBtnOn, (pressed || disabled) && { opacity: 0.7 }]} accessibilityRole="button">
      <Text style={[styles.smallBtnText, primary && { color: '#2A0A18' }]}>{title}</Text>
    </Pressable>
  );
}

// The hero is the relationship's deep pink in both schemes, its words light on it.
const useStyles = makeStyles(({ colors, ink }) => ({
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  hero: { borderRadius: 24, padding: 16, alignItems: 'center', gap: 4, borderWidth: 1, borderColor: 'rgba(255,143,192,0.25)' },
  couple: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  person: { flex: 1, alignItems: 'center', gap: 6 },
  middle: { width: 118, alignItems: 'center', justifyContent: 'center' },
  tie: { position: 'absolute', left: -26, right: -26, top: 62, height: 4, borderRadius: 2 },
  lvPill: { position: 'absolute', bottom: 2, backgroundColor: '#5A0E33', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)' },
  lvPillText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  name: { color: '#FFFFFF', fontWeight: '800', fontSize: 14, maxWidth: 120 },
  title: { color: '#FFFFFF', fontSize: 24, fontWeight: '800', marginTop: 4 },
  heroDim: { color: '#F3C6DD', fontSize: 12.5, lineHeight: 17, textAlign: 'center' },
  progressBox: { alignSelf: 'stretch', marginTop: 10, gap: 8, backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: 16, padding: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  xpText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13.5 },
  todayChip: { color: '#B9E8FF', fontWeight: '800', fontSize: 12, backgroundColor: 'rgba(125,211,252,0.16)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  nextTitle: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  quick: { flexDirection: 'row', gap: 10 },
  quickItem: { flex: 1, alignItems: 'center', gap: 6, backgroundColor: colors.card, borderRadius: 16, paddingVertical: 14 },
  quickText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  rankCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rankChange: { color: colors.green, fontWeight: '800', fontSize: 13 },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 14, gap: 4 },
  cardTitle: { color: colors.text, fontWeight: '800', fontSize: 15.5 },
  section: { color: colors.text, fontWeight: '800', fontSize: 15, marginTop: 6 },
  srcRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: ink(0.07) },
  srcLabel: { color: colors.text, fontWeight: '700', fontSize: 13.5 },
  srcValue: { color: colors.gold, fontWeight: '800', fontSize: 13 },
  xpRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 7, borderTopWidth: 1, borderTopColor: ink(0.07) },
  xpLabel: { color: colors.text, fontSize: 13.5, flex: 1 },
  xpValue: { color: colors.gold, fontWeight: '800', fontSize: 13.5 },
  privRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  privText: { color: colors.text, fontSize: 13.5, fontWeight: '600', flex: 1 },
  soon: { color: colors.textDim, fontSize: 11, fontWeight: '800', backgroundColor: ink(0.07), borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  small: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  proposal: { flexDirection: 'row', gap: 12, backgroundColor: colors.card, borderRadius: 18, padding: 12 },
  proposalTitle: { color: colors.text, fontWeight: '700', fontSize: 14 },
  smallBtn: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: ink(0.08) },
  smallBtnOn: { backgroundColor: '#FF5FA2' },
  smallBtnText: { color: colors.text, fontWeight: '800', fontSize: 13 },
  rowBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 14 },
  rowBtnText: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 15 },
}));
