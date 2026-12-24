// İlişki Merkezi (spec §17; docs/ILISKI_SISTEMI_PLAN.md, Faz 2): the two of us with the Kalp Seviyesi's heart between,
// the level's title, the days, the İlişki Deneyimi (İDP) with the way to the next level and the rights it opens; today's
// İDP by source with each cap (and what each of us did), the latest points, the rights we have (the coming ones marked
// "yakında", never as done), the proposals waiting, the settings and ending it. Opening it counts as today's visit (both
// of us: the visit's İDP). A relationship notice and its push open here. Live mode only. Faz 3: this week's place and
// the award on show. Faz 4: our cover and motto (a change waits for the partner's yes), today's shared tasks, the next
// anniversary (and the one just reached), and the way to Görevler, Anılarımız and Koleksiyonumuz.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { router } from '@/lib/router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KalpHeart } from '@/components/kalp-heart';
import { AwardChip, EndSheet, RelHeart, Sheet } from '@/components/relationship';
import { coverColors } from '@/components/relationship-covers';
import { LoadError } from '@/components/load-error';
import { Text, TextInput } from '@/components/text';
import { Avatar, Header } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { message } from '@/lib/live';
import { liveRespondBond, liveWithdrawBond } from '@/lib/live/bonds';
import { answerProfile, askProfile, markVisit, useHeartSteps, useRelationshipMe } from '@/lib/live/relationships';
import {
  COVERS,
  heartProgressText,
  rankChangeText,
  rankScoreText,
  timeLeft,
  type Anniversaries,
  type Proposal,
  type RankMine,
  type RelProfile,
  type RelTasks,
  type RelToday,
} from '@/lib/relationship-view';
import { useApp } from '@/store';
import { ThemeScope, makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
const dateTr = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
/** The sources the Merkez lists today: those that work now (events come later). */
const LIVE_SOURCES = ['day', 'visit', 'chat', 'call', 'room', 'voice', 'task', 'memory', 'gift'];
const SOURCE_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  visit: 'home-outline',
  chat: 'chatbubbles-outline',
  call: 'call-outline',
  room: 'headset-outline',
  voice: 'mic-outline',
  task: 'checkbox-outline',
  memory: 'images-outline',
  gift: 'gift-outline',
  day: 'calendar-outline',
};

/** The whole screen is the couple's cover, dark in both schemes (owners' redesign, 3 Dec 2026). */
export default function RelationshipCenter() {
  const focused = useIsFocused();
  return (
    <ThemeScope scheme="dark">
      {focused && <StatusBar style="light" />}
      <Center />
    </ThemeScope>
  );
}

function Center() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { me } = useApp();
  const { data, error, reload, on } = useRelationshipMe();
  const [ending, setEnding] = useState(false);
  const [editing, setEditing] = useState(false);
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

  /** Accepting starts a relationship and ends the two's family bonds: said first, as Bağlar does (components/bonds). */
  const answer = (p: Proposal, yes: boolean) => {
    const go = () => void act(p.id, () => liveRespondBond(String(p.id), yes), yes ? 'İlişkiniz başladı 💗' : 'Teklif reddedildi.');
    if (!yes) return go();
    showAlert('İlişkiyi kabul et', `${p.from.name} ile ilişkiniz başlar. Aranızda aile ya da dost bağı varsa kapanır; seviyesi geri gelmez.`, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Kabul et', onPress: go },
    ]);
  };

  const cover = coverColors(rel?.profile?.cover);
  return (
    <View style={[styles.screen, { backgroundColor: cover[2] }]}>
      <LinearGradient colors={cover} locations={[0, 0.38, 0.85]} style={StyleSheet.absoluteFill} />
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
          <View style={styles.empty}>{error ? <LoadError text={error} onRetry={reload} /> : <ActivityIndicator color="#FFD3E8" />}</View>
        ) : (
          <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor="#FFD3E8" />}>
            {rel ? (
              <>
                {/* The stage: the two of us on one thread of light with the heart where it meets, on the cover itself. */}
                <View style={styles.stage}>
                  <View style={styles.couple}>
                    <View style={styles.person}>
                      <View style={styles.faceRing}>
                        <Avatar uri={me.avatar ?? undefined} size={84} name={me.name} />
                      </View>
                      <Text style={styles.name} numberOfLines={1}>
                        {me.name}
                      </Text>
                    </View>
                    <View style={styles.middle}>
                      <LinearGradient colors={['rgba(255,143,192,0)', '#FF8FC0', '#FFFFFF', '#93D8FF', 'rgba(147,216,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.tie} />
                      <View style={styles.heartGlow} />
                      <KalpHeart level={rel.heart.level} size={132} />
                      <View style={styles.lvPill}>
                        <Text style={styles.lvPillText}>Lv.{rel.heart.level}</Text>
                      </View>
                    </View>
                    <Pressable style={styles.person} onPress={() => router.push(`/kullanici/${rel.partner.id}`)} accessibilityRole="button" accessibilityLabel={`${rel.partner.name} profili`}>
                      <View style={styles.faceRing}>
                        <Avatar uri={rel.partner.avatarUrl ?? undefined} size={84} name={rel.partner.name} />
                      </View>
                      <Text style={styles.name} numberOfLines={1}>
                        {rel.partner.name}
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={styles.title}>{rel.heart.title}</Text>
                  {rel.profile?.motto ? <Text style={styles.motto}>“{rel.profile.motto}”</Text> : null}
                  {rel.award && <AwardChip award={rel.award} />}
                  <Pressable onPress={() => setEditing(true)} hitSlop={8} style={({ pressed }) => [styles.editCover, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel="Kapak ve ortak söz">
                    <Ionicons name="color-palette-outline" size={16} color="#FFD3E8" />
                    <Text style={styles.heroDim}>Kapak ve söz</Text>
                  </Pressable>
                </View>

                {/* Kalp yolu: the ten hearts on one thread, the ones we passed lit, ours in the light. */}
                <HeartPath level={rel.heart.level} />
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
                        {rel.nextPrivileges.length > 0 && <Text style={[styles.heroDim, { textAlign: 'left' }]}>{rel.nextPrivileges.map((p) => p.label + (p.ready ? '' : ' (yakında)')).join(', ')}</Text>}
                      </View>
                    </View>
                  )}
                </View>

                {/* The doors: one strip instead of six equal cards. */}
                <View style={styles.quick}>
                  <QuickLink icon="checkbox" tint="#FF7AB5" label="Görevler" onPress={() => router.push('/iliski/gorevler')} />
                  <QuickLink icon="images" tint="#8FD3FF" label="Anılar" onPress={() => router.push('/iliski/anilar')} />
                  <QuickLink icon="diamond" tint="#6FE0CF" label="Koleksiyon" onPress={() => router.push('/iliski/koleksiyon')} />
                  <QuickLink icon="heart-circle" tint="#FF8A8F" label="Seviyeler" onPress={() => router.push('/iliski/seviyeler')} />
                </View>

                {rel.profile?.pending && <PendingProfile p={rel.profile} partner={rel.partner.name} onDone={reload} />}

                {/* Two facts side by side: how long, and where we stand this week. */}
                <View style={styles.pair}>
                  <View style={styles.fact}>
                    <View style={styles.factHead}>
                      <Ionicons name={rel.anniversary?.recent ? 'sparkles' : 'calendar'} size={18} color="#FF8FC0" />
                      <Text style={styles.cardTitle}>{fmt(rel.days)}. gün</Text>
                    </View>
                    <Text style={styles.small}>{factText(rel.anniversary, rel.since)}</Text>
                  </View>
                  {rel.weekRank && <WeekRankCard rank={rel.weekRank} />}
                </View>

                {rel.tasks && <TasksCard t={rel.tasks} />}
                {rel.today && <TodayCard today={rel.today} partner={rel.partner.name} />}

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Ayrıcalıklarınız</Text>
                  <View style={styles.privWrap}>
                    {rel.privileges.map((p) => (
                      <View key={p.key} style={[styles.privChip, !p.ready && styles.privSoon]}>
                        <Ionicons name={p.ready ? 'checkmark-circle' : 'time-outline'} size={18} color={p.ready ? colors.green : colors.textDim} />
                        <Text style={[styles.privText, !p.ready && { color: colors.textDim }]}>{p.label}</Text>
                        {!p.ready && <Text style={styles.soon}>yakında</Text>}
                      </View>
                    ))}
                  </View>
                </View>

                {rel.recent.length > 0 && (
                  <View style={styles.card}>
                    <View style={styles.cardHead}>
                      <Text style={[styles.cardTitle, { flex: 1 }]}>Kazanımlar ve kayıplar</Text>
                      {/* Every row, page by page (iliski/gecmis, GET /api/relationships/xp). */}
                      <Pressable onPress={() => router.push('/iliski/gecmis')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Puan geçmişinin tamamı">
                        <Text style={styles.allLink}>Puan geçmişi ›</Text>
                      </Pressable>
                    </View>
                    {rel.recent.slice(0, 8).map((e) => (
                      <View key={e.id} style={styles.xpRow}>
                        <View style={[styles.xpDot, e.xp < 0 && { backgroundColor: '#FF7A82' }]} />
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

                <View style={styles.foot}>
                  <Text style={styles.small}>
                    {rel.proposedByMe ? 'Teklifi sen gönderdin' : `Teklifi ${rel.partner.name} gönderdi`} ({rel.proposalGift.name})
                  </Text>
                  {rel.note && <Text style={[styles.small, { fontStyle: 'italic', marginTop: 4 }]}>“{rel.note}”</Text>}
                  <Text style={[styles.small, { marginTop: 6 }]}>{"Günlük hedefleri tamamlayınca puan kazanırsınız; tamamlanmayan hedefler her gece puan kaybettirir. Puan düşerse kalp seviyesi de düşer, 0'a inerse ilişki sona erer. Kurallar için Bugünkü deneyim'deki ? işaretine dokunun."}</Text>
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
              <ProposalRow key={p.id} p={p} incoming busy={busy === p.id} onAnswer={(yes) => answer(p, yes)} />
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
        {rel && <ProfileSheet visible={editing} p={rel.profile} partner={rel.partner.name} onClose={() => setEditing(false)} onDone={() => (setEditing(false), reload())} />}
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
    </View>
  );
}

/** Today's shared tasks at a glance (spec §17: Günlük ortak görevler). */
function TasksCard({ t }: { t: RelTasks }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const day = t.tasks.filter((x) => x.period === 'day' && x.ready);
  const done = day.filter((x) => x.done).length;
  return (
    <Pressable onPress={() => router.push('/iliski/gorevler')} style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]} accessibilityRole="button">
      <View style={styles.rowBetween}>
        <Text style={styles.cardTitle}>Bugünün görevleri</Text>
        <Text style={styles.small}>
          {done}/{day.length}
          {t.reward > 0 ? ` · her biri +${t.reward} İDP` : ''}
        </Text>
      </View>
      {day.map((x) => (
        <View key={x.key} style={styles.taskRow}>
          <Ionicons name={x.done ? 'checkmark-circle' : x.locked ? 'lock-closed-outline' : 'ellipse-outline'} size={18} color={x.done ? colors.green : colors.textDim} />
          <Text style={[styles.taskText, x.locked && { color: colors.textDim }]} numberOfLines={1}>
            {x.title}
          </Text>
          <Text style={styles.small}>{x.done ? 'tamam' : x.locked ? 'Lv3' : `${x.progress}/${x.target}`}</Text>
        </View>
      ))}
    </Pressable>
  );
}

/** Under the days: the anniversary just reached, the next one, else since when. */
function factText(a: Anniversaries | null, since: string | null) {
  if (a?.recent) return `${fmt(a.recent)}. gününüz kutlu olsun 💗 Anılarınıza bir kart eklendi.`;
  if (a?.next) return `${fmt(a.next.days)}. güne ${fmt(a.next.left)} gün kaldı`;
  return since ? `${dateTr(since)} tarihinden beri` : 'birlikte';
}

/** A bead of the path: its place on the strip. */
const BEAD = 58;
/** Kalp yolu: every Kalp Seviyesi's heart on one thread, opened at ours; a tap opens Kalp Seviyeleri. */
function HeartPath({ level }: { level: number }) {
  const styles = useStyles();
  const steps = useHeartSteps();
  const { width } = useWindowDimensions();
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const x = Math.max(0, (level - 1) * BEAD + BEAD / 2 - width / 2 + 16);
  return (
    <Pressable onPress={() => router.push('/iliski/seviyeler')} accessibilityRole="button" accessibilityLabel={`Kalp yolu: Lv.${level}. Kalp Seviyelerini aç`}>
      <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} style={styles.path} contentContainerStyle={styles.pathIn} contentOffset={{ x, y: 0 }} onContentSizeChange={() => ref.current?.scrollTo({ x, animated: false })}>
        {steps.map((st, i) => {
          const passed = st.level <= level;
          const mine = st.level === level;
          return (
            <Pressable key={st.level} onPress={() => router.push('/iliski/seviyeler')} style={styles.bead} accessible={false}>
              {i > 0 && <View style={[styles.thread, styles.threadL, passed && styles.threadOn]} />}
              {i < steps.length - 1 && <View style={[styles.thread, styles.threadR, st.level < level && styles.threadOn]} />}
              <View style={[styles.beadHeart, mine && styles.beadMine, !passed && { opacity: 0.38 }]}>
                <KalpHeart level={st.level} size={mine ? 42 : 32} small still />
              </View>
              <Text style={[styles.beadText, mine && { color: '#FFFFFF' }]}>{mine ? 'Buradasınız' : `Lv.${st.level}`}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </Pressable>
  );
}

/** The partner asked for a new cover or motto (or I did and it waits). */
function PendingProfile({ p, partner, onDone }: { p: RelProfile; partner: string; onDone: () => void }) {
  const styles = useStyles();
  const w = p.pending!;
  const what = [w.cover ? `kapak: ${COVERS.find((c) => c.key === w.cover)?.label ?? w.cover}` : null, w.motto !== null ? (w.motto ? `söz: “${w.motto}”` : 'sözü kaldırmak') : null].filter(Boolean).join(', ');
  const answer = async (yes: boolean) => {
    try {
      await answerProfile(yes);
    } catch (e) {
      showAlert('Olmadı', message(e));
    }
    onDone();
  };
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{w.mine ? 'Önerin onay bekliyor' : `${partner} bir değişiklik önerdi`}</Text>
      <Text style={styles.small}>{what}</Text>
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 6 }}>
        {w.mine ? (
          <SmallBtn title="Geri çek" onPress={() => void answer(false)} />
        ) : (
          <>
            <SmallBtn title="Reddet" onPress={() => void answer(false)} />
            <SmallBtn title="Onayla" primary onPress={() => void answer(true)} />
          </>
        )}
      </View>
    </View>
  );
}

/** Kapak ve ortak söz: I pick, the partner approves (spec §17). */
function ProfileSheet({ visible, p, partner, onClose, onDone }: { visible: boolean; p: RelProfile | null; partner: string; onClose: () => void; onDone: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [cover, setCover] = useState<string | null>(null);
  const [motto, setMotto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pickedCover = cover ?? p?.cover ?? 'gul';
  const pickedMotto = motto ?? p?.motto ?? '';
  const send = async () => {
    const change: { cover?: string; motto?: string } = {};
    if (pickedCover !== (p?.cover ?? 'gul') || (!p?.cover && cover)) change.cover = pickedCover;
    if (pickedMotto.trim() !== (p?.motto ?? '')) change.motto = pickedMotto.trim();
    if (!Object.keys(change).length) return onClose();
    setBusy(true);
    try {
      await askProfile(change);
      showAlert('Öneri gönderildi', `${partner} onaylayınca değişir.`);
      setCover(null);
      setMotto(null);
      onDone();
    } catch (e) {
      showAlert('Olmadı', message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={{ gap: 10, paddingBottom: 12 }}>
        <Text style={styles.cardTitle}>Kapak ve ortak söz</Text>
        <Text style={styles.small}>İkinizin Merkezi ve profildeki ilişki kartı bu kapakla görünür. Değişiklik {partner} onaylayınca olur.</Text>
        <View style={styles.coverRow}>
          {COVERS.map((c) => (
            <Pressable key={c.key} onPress={() => setCover(c.key)} style={styles.coverItem} accessibilityRole="button" accessibilityState={{ selected: pickedCover === c.key }}>
              <LinearGradient colors={coverColors(c.key)} style={[styles.coverSwatch, pickedCover === c.key && styles.coverOn]} />
              <Text style={styles.small}>{c.label}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput value={pickedMotto} onChangeText={setMotto} placeholder="Ortak sözünüz (isteğe bağlı)" placeholderTextColor={colors.textDim} maxLength={60} style={styles.input} />
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
          <SmallBtn title="Vazgeç" onPress={onClose} />
          <SmallBtn title="Öner" primary onPress={() => void send()} disabled={busy} />
        </View>
      </View>
    </Sheet>
  );
}

/** This week's place in Çift Sıralaması (spec §17: Haftalık sıra). */
function WeekRankCard({ rank }: { rank: RankMine }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const text = rank.hidden ? 'Sıralamada görünmüyorsunuz' : rank.rank === null ? 'Bu hafta henüz puanınız yok' : `Bu hafta ${rank.rank}. sıradasınız`;
  return (
    <Pressable onPress={() => router.push('/iliski/siralama')} style={({ pressed }) => [styles.fact, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={`Çiftler Sıralaması. ${text}`}>
      <View style={styles.factHead}>
        <Ionicons name="trophy" size={18} color={colors.gold} />
        <Text style={[styles.cardTitle, { flex: 1 }]} numberOfLines={1}>
          {!rank.hidden && rank.rank !== null ? `${rank.rank}. sıra` : 'Sıralama'}
        </Text>
        {!rank.hidden && rank.rank !== null && (
          <Text style={[styles.rankChange, { color: rank.change === null || rank.change === 0 ? colors.textDim : rank.change > 0 ? colors.green : '#FF8A8F' }]}>{rankChangeText(rank.change)}</Text>
        )}
        <Ionicons name="chevron-forward" size={16} color={colors.textDim} />
      </View>
      <Text style={styles.small}>{rank.hidden ? 'İlişki ayarlarından açabilirsiniz.' : rank.rank === null ? text : `Bu hafta ${rankScoreText('week', rank.score)}`}</Text>
    </Pressable>
  );
}

function QuickLink({ icon, tint, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; tint: string; label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.quickItem, pressed && { opacity: 0.85 }]} accessibilityRole="button">
      <View style={[styles.quickIcon, { backgroundColor: `${tint}2E`, borderColor: `${tint}66` }]}>
        <Ionicons name={icon} size={22} color={tint} />
      </View>
      <Text style={styles.quickText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
        {label}
      </Text>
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
    call: `${fmt(today.callMinutes)} dk birebir görüştünüz`,
    gift: 'Birbirinize gönderdiğiniz hediyeler',
    task: 'İkinizin bitirdiği ortak görevler',
    memory: 'Partnerinin onayladığı ortak anı',
    day: 'İkiniz de bugün bir şey yaptıysanız',
  };
  const sources = today.sources.filter((s) => LIVE_SOURCES.includes(s.key) && s.cap > 0);
  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={styles.cardTitle}>Bugünkü deneyim</Text>
          {/* The rules as they are now (iliski/kurallar, the server's text). */}
          {today.help && (
            <Pressable onPress={() => router.push('/iliski/kurallar')} hitSlop={12} accessibilityRole="button" accessibilityLabel="İlişki puanı nasıl işler?">
              <Ionicons name="help-circle-outline" size={20} color="#FFD3E8" />
            </Pressable>
          )}
        </View>
        <Text style={styles.small}>
          {fmt(today.xp)} / {fmt(today.cap)} İDP
        </Text>
      </View>
      <View style={[styles.track, { marginTop: 8 }]}>
        <LinearGradient colors={['#FF8FC0', '#FFD36B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${today.cap ? Math.min(100, Math.round((today.xp * 100) / today.cap)) : 0}%` }]} />
      </View>
      {today.atRisk > 0 && (
        <Text style={styles.atRisk}>Bugün tamamlanmayan hedefler bu gece −{fmt(today.atRisk)} İDP düşürecek.</Text>
      )}
      {sources.map((s) => {
        const done = !s.losing && s.xp >= Math.min(s.goal || s.cap, s.cap);
        return (
          <View key={s.key} style={styles.srcRow}>
            <View style={[styles.srcIcon, done && { backgroundColor: 'rgba(74,222,128,0.18)' }]}>
              <Ionicons name={done ? 'checkmark' : (SOURCE_ICON[s.key] ?? 'sparkles-outline')} size={18} color={done ? colors.green : '#FFD3E8'} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.srcLabel}>{s.label}</Text>
              <Text style={styles.small}>{hint[s.key]}</Text>
              {s.losing && s.loss > 0 && (
                <Text style={styles.srcLoss}>
                  {s.key === 'gift' ? `En az ${fmt(s.goal)} İDP olmazsa` : 'Tamamlanmazsa'} −{fmt(s.loss)}
                </Text>
              )}
            </View>
            <Text style={[styles.srcValue, done && { color: colors.green }]}>
              {fmt(s.xp)}/{fmt(s.cap)}
            </Text>
          </View>
        );
      })}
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

// Everything lies on the couple's cover: light words, glass panels, one colour top to bottom.
const PANEL = 'rgba(255,255,255,0.08)';
const useStyles = makeStyles(({ colors, ink }) => ({
  screen: { flex: 1 },
  body: { padding: 16, paddingTop: 4, gap: 14, paddingBottom: 40 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  stage: { alignItems: 'center', gap: 6 },
  couple: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  person: { flex: 1, alignItems: 'center', gap: 8 },
  faceRing: { borderRadius: 48, padding: 3, borderWidth: 2, borderColor: 'rgba(255,255,255,0.75)', boxShadow: '0 0 20px rgba(255,143,192,0.45)' },
  middle: { width: 122, alignItems: 'center', justifyContent: 'center' },
  tie: { position: 'absolute', left: -40, right: -40, top: 64, height: 3, borderRadius: 2 },
  heartGlow: { position: 'absolute', width: 88, height: 88, borderRadius: 44, backgroundColor: 'rgba(255,120,175,0.22)', boxShadow: '0 0 44px rgba(255,120,175,0.6)' },
  lvPill: { position: 'absolute', bottom: 2, backgroundColor: 'rgba(40,5,25,0.88)', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)' },
  lvPillText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  name: { color: '#FFFFFF', fontWeight: '800', fontSize: 14, maxWidth: 120 },
  title: { color: '#FFFFFF', fontSize: 24, fontWeight: '800', marginTop: 4 },
  heroDim: { color: '#FFDDEB', fontSize: 12.5, lineHeight: 17, textAlign: 'center' },
  path: { marginHorizontal: -16 },
  pathIn: { paddingHorizontal: 16 },
  bead: { width: BEAD, alignItems: 'center', gap: 2 },
  beadHeart: { width: BEAD, height: 54, alignItems: 'center', justifyContent: 'center' },
  beadMine: { backgroundColor: 'rgba(255,255,255,0.14)', width: 54, borderRadius: 27, borderWidth: 1.5, borderColor: '#FFFFFF' },
  beadText: { color: 'rgba(255,255,255,0.75)', fontWeight: '800', fontSize: 11 },
  thread: { position: 'absolute', top: 26, height: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  threadL: { left: 0, width: BEAD / 2 - 18 },
  threadR: { right: 0, width: BEAD / 2 - 18 },
  threadOn: { backgroundColor: '#FF8FC0' },
  progressBox: { alignSelf: 'stretch', gap: 8, backgroundColor: 'rgba(0,0,0,0.24)', borderRadius: 20, padding: 14 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  xpText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13.5 },
  atRisk: { color: '#FF9AA2', fontSize: 12.5, fontWeight: '700', marginTop: 8 },
  srcLoss: { color: '#FF9AA2', fontSize: 11.5, fontWeight: '700', marginTop: 1 },
  todayChip: { color: '#B9E8FF', fontWeight: '800', fontSize: 12, backgroundColor: 'rgba(125,211,252,0.16)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  nextTitle: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  quick: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  quickItem: { flex: 1, alignItems: 'center', gap: 6 },
  quickIcon: { width: 54, height: 54, borderRadius: 27, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  editCover: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  motto: { color: '#FFE3F0', fontSize: 14, fontStyle: 'italic', textAlign: 'center' },
  pair: { flexDirection: 'row', gap: 10 },
  fact: { flex: 1, backgroundColor: PANEL, borderRadius: 20, padding: 14, gap: 4 },
  factHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  taskText: { flex: 1, color: colors.text, fontSize: 13.5, fontWeight: '600' },
  coverRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  coverItem: { alignItems: 'center', gap: 4, width: 70 },
  coverSwatch: { width: 56, height: 40, borderRadius: 12 },
  coverOn: { borderWidth: 3, borderColor: '#FF5FA2' },
  input: { color: colors.text, fontSize: 14.5, backgroundColor: ink(0.06), borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  quickText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  rankChange: { color: colors.green, fontWeight: '800', fontSize: 13 },
  card: { backgroundColor: PANEL, borderRadius: 20, padding: 14, gap: 4 },
  foot: { paddingHorizontal: 4, gap: 4 },
  cardTitle: { color: colors.text, fontWeight: '800', fontSize: 15.5 },
  section: { color: colors.text, fontWeight: '800', fontSize: 15, marginTop: 6 },
  srcRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  srcIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: ink(0.08) },
  srcLabel: { color: colors.text, fontWeight: '700', fontSize: 13.5 },
  srcValue: { color: colors.gold, fontWeight: '800', fontSize: 13 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  allLink: { color: '#FF8FC0', fontWeight: '800', fontSize: 13 },
  xpRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 5 },
  xpDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FF8FC0' },
  xpLabel: { color: colors.text, fontSize: 13.5, flex: 1 },
  xpValue: { color: colors.gold, fontWeight: '800', fontSize: 13.5 },
  privWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  privChip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: ink(0.09) },
  privSoon: { backgroundColor: 'transparent', borderWidth: 1, borderColor: ink(0.14) },
  privText: { color: colors.text, fontSize: 13.5, fontWeight: '600', flexShrink: 1 },
  soon: { color: colors.textDim, fontSize: 11, fontWeight: '800', backgroundColor: ink(0.07), borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  dim: { color: 'rgba(255,255,255,0.78)', fontSize: 13, lineHeight: 18, textAlign: 'center' },
  small: { color: 'rgba(255,255,255,0.78)', fontSize: 12.5, lineHeight: 17 },
  proposal: { flexDirection: 'row', gap: 12, backgroundColor: PANEL, borderRadius: 20, padding: 12 },
  proposalTitle: { color: colors.text, fontWeight: '700', fontSize: 14 },
  smallBtn: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: ink(0.08) },
  smallBtnOn: { backgroundColor: '#FF5FA2' },
  smallBtnText: { color: colors.text, fontWeight: '800', fontSize: 13 },
  rowBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 14 },
  rowBtnText: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 15 },
}));
