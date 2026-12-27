// Aile sıralaması and Aile Mücadelesi in a live build with rivalry on (lib/live/family → server/api/family-compete.mjs,
// Aile Faz 4): my family's weekly prestige (100 points in seven parts) and its place, the lists (Haftanın, Ayın,
// Yükselen, Yeni, En Aktif, En Başarılı Görev, Ülkende, Genel), and the challenge: the one running with its live table,
// invites to answer, our own to take back, an invite to another family by its Aile ID, and the finished ones (a dispute
// within its hours). Rewards are experience, prestige and badges, never coins. With rivalry off (or an older server)
// the caller shows the earlier week's list instead.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FamilyEmblem, FamilyTag } from '@/components/family-ui';
import { SCENES } from '@/components/fx/scenes';
import { Backdrop } from '@/components/fx/surface';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { LoadError } from '@/components/load-error';
import { Text, TextInput } from '@/components/text';
import { Card, Header } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { ApiError } from '@/lib/api';
import { raw } from '@/lib/i18n';
import { message } from '@/lib/live';
import * as fam from '@/lib/live/family';
import { makeStyles, useTheme, inMyTone } from '@/theme';

const fmt = (n: number, d = 0) => n.toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });
const MEDAL = ['#F6BD60', '#C0C7D2', '#D08A4E'];
const STATUS_TEXT: Record<fam.Challenge['status'], string> = {
  pending: 'Davet bekliyor',
  scheduled: 'Yarın başlıyor',
  live: 'Sürüyor',
  done: 'Bitti',
  disputed: 'İtiraz edildi',
  void: 'Geçersiz',
  declined: 'Reddedildi',
  cancelled: 'İptal',
};
/** The last day of a challenge (its end is the day after). */
const lastDay = (endsOn: string | null) => {
  if (!endsOn) return '';
  const d = new Date(`${endsOn}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
};
const dayText = (s: string | null) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : '');

type Tab = fam.RankBoard | 'challenge';

/** The ranking with rivalry on; `fallback` (the earlier week's list) with it off or an older server. */
export function FamilyRankingOr({ fallback, ...props }: { may: fam.FamilyMay; mineId: string; onBack: () => void; onOpen: (id: string) => void; fallback: React.ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [on, setOn] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  // An older server has no such address (404): the earlier list. A lost read keeps what is shown, or says so.
  const load = useCallback(
    () =>
      fam.prestige().then(
        (p) => (setOn(p.on), setFailed(false)),
        (e) => (e instanceof ApiError && e.status === 404 ? setOn(false) : setFailed(true)),
      ),
    [],
  );
  useFocusEffect(useCallback(() => void load(), [load]));
  if (on === null)
    return (
      <SafeAreaView style={styles.safe}>
        <Backdrop scene={SCENES.family} />
        <Header title="Aile sıralaması" onBack={props.onBack} />
        <View style={{ padding: 16 }}>{failed ? <LoadError text="Aile sıralaması okunamadı" onRetry={() => (setFailed(false), void load())} /> : <ActivityIndicator color={colors.textDim} />}</View>
      </SafeAreaView>
    );
  return on ? <FamilyRanking {...props} /> : <>{fallback}</>;
}

/** The ranking screen (rivalry on). */
export function FamilyRanking({ may, mineId, onBack, onOpen }: { may: fam.FamilyMay; mineId: string; onBack: () => void; onOpen: (id: string) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [tab, setTab] = useState<Tab>('week');
  const [p, setP] = useState<fam.Prestige | null>(null);
  // With its board: a slow answer never fills another board's tab.
  const [got, setList] = useState<{ board: Tab; rows: fam.RankRow[]; mine: fam.RankRow | null } | null>(null);
  const list = got?.board === tab ? got : null;
  const [lost, setLost] = useState<Tab | null>(null);
  const [ch, setCh] = useState<Awaited<ReturnType<typeof fam.challenges>> | null>(null);
  const load = useCallback(
    (t: Tab) => {
      fam.prestige().then(setP, () => undefined);
      setLost(null);
      if (t === 'challenge') fam.challenges().then(setCh, () => setLost(t));
      else {
        fam.rankings(t).then(
          (r) => setList({ board: t, rows: r.rows, mine: r.mine }),
          () => setLost(t),
        );
      }
    },
    [],
  );
  useFocusEffect(
    useCallback(() => {
      load(tab);
    }, [load, tab]),
  );
  const pick = (t: Tab) => setTab(t);
  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header title="Aile sıralaması" onBack={onBack} />
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {p && <PrestigeCard p={p} />}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {([...fam.RANK_BOARDS, 'challenge'] as Tab[]).map((t) => (
              <Pressable key={t} onPress={() => pick(t)} style={[styles.seg, tab === t && styles.segOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}>
                <Text style={[styles.segText, tab === t && styles.segTextOn]}>{t === 'challenge' ? '⚔️ Mücadele' : fam.BOARD_NAME[t]}</Text>
              </Pressable>
            ))}
          </ScrollView>
          {tab === 'challenge' ? (
            ch ? (
              <Challenges data={ch} may={may} mineId={mineId} reload={() => load('challenge')} />
            ) : lost === tab ? (
              <LoadError text="Aile Mücadelesi okunamadı" onRetry={() => load(tab)} />
            ) : (
              <ActivityIndicator color={colors.textDim} />
            )
          ) : !list && lost === tab ? (
            <LoadError text="Aile sıralaması okunamadı" onRetry={() => load(tab)} />
          ) : !list ? (
            <ActivityIndicator color={colors.textDim} />
          ) : (
            <Card style={{ gap: 4, paddingHorizontal: 10 }}>
              {list.rows.length === 0 && <Text style={[styles.dim, { padding: 8 }]}>Bu listede henüz aile yok.</Text>}
              {list.rows.map((r) => (
                <RankLine key={r.id} r={r} board={tab} mine={r.id === mineId} onPress={() => onOpen(r.id)} />
              ))}
              {list.mine && !list.rows.some((r) => r.id === mineId) && (
                <>
                  <View style={styles.sep} />
                  <RankLine r={list.mine} board={tab} mine onPress={() => undefined} />
                </>
              )}
            </Card>
          )}
          <Text style={[styles.dim, { textAlign: 'center' }]}>Sıralama dakikada bir hesaplanır. VIP ya da ajans puan vermez; hediye en çok %10 etkiler.</Text>
        </ScrollView>
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

function PrestigeCard({ p }: { p: fam.Prestige }) {
  const styles = useStyles();
  return (
    <LinearGradient colors={[inMyTone('#3B0D3A'), '#1F0A2A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      <View style={styles.rowBetween}>
        <View>
          <Text style={styles.heroDim}>Bu haftaki prestij</Text>
          <Text style={styles.heroBig}>
            {fmt(p.app, 1)}
            <Text style={styles.heroDim}> / 100</Text>
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          {p.rank !== null && <Text style={styles.rankBig}>#{p.rank}</Text>}
          <Text style={styles.heroDim}>Geçen hafta {fmt(p.last, 1)}</Text>
        </View>
      </View>
      {p.parts.map((x) => (
        <View key={x.id} style={styles.part}>
          <Text style={styles.partName}>{x.name}</Text>
          <View style={styles.partBar}>
            <View style={[styles.partFill, { width: `${Math.round((x.max ? x.value / x.max : 0) * 100)}%` }]} />
          </View>
          <Text style={styles.partValue}>
            {fmt(x.value, 1)}/{x.max}
          </Text>
        </View>
      ))}
      <View style={styles.rowBetween}>
        <Text style={styles.heroDim}>
          Toplam prestij <Text style={styles.heroStrong}>{fmt(p.prestige)}</Text>
        </Text>
        {p.badges.length > 0 && <Text style={styles.heroDim}>🏅 {p.badges.length} rozet</Text>}
      </View>
    </LinearGradient>
  );
}

function RankLine({ r, board, mine, onPress }: { r: fam.RankRow; board: fam.RankBoard; mine: boolean; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={[styles.line, mine && styles.lineMine]} accessibilityRole="button" accessibilityLabel={`${r.rank}. ${r.name}, ${fam.boardValue(board, r.value)}`}>
      <View style={[styles.pos, r.rank <= 3 && { backgroundColor: MEDAL[r.rank - 1] }]}>
        <Text style={[styles.posText, r.rank <= 3 && { color: inMyTone('#3B0D3A') }]}>{r.rank}</Text>
      </View>
      <FamilyEmblem emblem={r.emblem} color={r.color} size={38} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>
            {r.name}
          </Text>
          <FamilyTag tag={r.tag} small />
        </View>
        <Text style={styles.dim} numberOfLines={1}>
          Lv.{r.level}
          {r.levelName ? ` ${r.levelName}` : ''} · {r.members} üye
        </Text>
      </View>
      <Text style={[styles.value, { color: board === 'rising' && r.value < 0 ? colors.textDim : colors.gold }]}>{fam.boardValue(board, r.value)}</Text>
    </Pressable>
  );
}

function Side({ s, won }: { s: fam.ChallengeSide; won: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.side}>
      <FamilyEmblem emblem={s.emblem} color={s.color} size={44} />
      <Text style={styles.name} numberOfLines={1}>
        {s.name}
      </Text>
      <Text style={styles.score}>{s.score === null ? '–' : fmt(s.score)}</Text>
      {won && <Text style={styles.won}>Kazandı</Text>}
    </View>
  );
}

function Challenges({ data, may, mineId, reload }: { data: Awaited<ReturnType<typeof fam.challenges>>; may: fam.FamilyMay; mineId: string; reload: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [to, setTo] = useState('');
  const [days, setDays] = useState(3);
  const [busy, setBusy] = useState(false);
  // The moment the list was read: a dispute is offered while its hours last.
  const [now] = useState(() => Date.now());
  const run = async (f: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await f();
      if (done) showAlert(done);
      reload();
    } catch (e) {
      showAlert('Olmadı', message(e));
    } finally {
      setBusy(false);
    }
  };
  const c = data.current;
  const dispute = (x: fam.Challenge) =>
    showAlert('İtiraz', 'Karşı ailenin puanlarında hile olduğunu düşünüyorsan bildir; yönetim inceler ve karar verir.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Hile şüphesi', onPress: () => void run(() => fam.disputeChallenge(x.id, raw('Karşı ailenin puanlarında hile şüphesi var, incelenmesini istiyoruz.')), 'İtirazın yönetime iletildi.') },
    ]);
  return (
    <View style={{ gap: 14 }}>
      {!data.on && (
        <Card>
          <Text style={styles.dim}>Aile Mücadelesi şu an kapalı.</Text>
        </Card>
      )}
      {c && (
        <Card style={{ gap: 10 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>⚔️ Aile Mücadelesi</Text>
            <Text style={[styles.status, c.status === 'live' && { color: colors.green, borderColor: colors.green }]}>{STATUS_TEXT[c.status]}</Text>
          </View>
          <View style={styles.versus}>
            <Side s={c.from} won={false} />
            <Text style={styles.vs}>VS</Text>
            <Side s={c.to} won={false} />
          </View>
          <Text style={[styles.dim, { textAlign: 'center' }]}>
            {dayText(c.startsOn)} – {lastDay(c.endsOn)} · {c.days} gün
          </Text>
          {c.status === 'live' && c.from.parts && c.to.parts && (
            <View style={{ gap: 4 }}>
              {Object.keys(fam.CHALLENGE_PART_NAME).map((k) => (
                <View key={k} style={styles.rowBetween}>
                  <Text style={styles.partLeft}>{fmt(c.from.parts?.[k] ?? 0)}</Text>
                  <Text style={styles.dim}>{fam.CHALLENGE_PART_NAME[k]}</Text>
                  <Text style={styles.partRight}>{fmt(c.to.parts?.[k] ?? 0)}</Text>
                </View>
              ))}
            </View>
          )}
          {c.status === 'scheduled' && may.challenge && (
            <Pressable onPress={() => void run(() => fam.cancelChallenge(c.id), 'Mücadele iptal edildi')} style={styles.ghost} accessibilityRole="button">
              <Text style={styles.ghostText}>Başlamadan iptal et</Text>
            </Pressable>
          )}
        </Card>
      )}
      {data.incoming.map((x) => (
        <Card key={x.id} style={{ gap: 10 }}>
          <Text style={styles.title}>
            {x.from.name} ailesi sizi {x.days} günlük mücadeleye davet etti
          </Text>
          {may.challenge ? (
            <View style={styles.row}>
              <Pressable onPress={() => void run(() => fam.answerChallenge(x.id, true), 'Kabul edildi: yarın 00:00’da başlıyor.')} style={[styles.btn, { backgroundColor: colors.primary }]} accessibilityRole="button">
                <Text style={styles.btnText}>Kabul et</Text>
              </Pressable>
              <Pressable onPress={() => void run(() => fam.answerChallenge(x.id, false))} style={styles.ghost} accessibilityRole="button">
                <Text style={styles.ghostText}>Reddet</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.dim}>Aile Reisi ya da Reis Yardımcısı cevap verebilir.</Text>
          )}
        </Card>
      ))}
      {data.outgoing.map((x) => (
        <Card key={x.id} style={styles.rowBetween}>
          <Text style={[styles.dim, { flex: 1 }]}>
            {x.to.name} ailesinin cevabı bekleniyor ({x.days} gün).
          </Text>
          {may.challenge && (
            <Pressable onPress={() => void run(() => fam.cancelChallenge(x.id))} style={styles.ghost} accessibilityRole="button">
              <Text style={styles.ghostText}>Geri al</Text>
            </Pressable>
          )}
        </Card>
      ))}
      {may.challenge && data.on && !c && data.outgoing.length === 0 && (
        <Card style={{ gap: 10 }}>
          <Text style={styles.title}>Mücadeleye davet et</Text>
          <Text style={styles.dim}>Rakip ailenin Aile ID’sini yaz. Kabul ederlerse ertesi gün 00:00’da başlar; görevler, aktif üyeler, oda ve sohbet sayılır, hediye en çok %10.</Text>
          <TextInput value={to} onChangeText={(v) => setTo(v.replace(/\D/g, ''))} placeholder="Aile ID" keyboardType="number-pad" style={styles.input} placeholderTextColor={colors.textDim} maxLength={12} />
          <View style={styles.row}>
            {[1, 3, 7].map((d) => (
              <Pressable key={d} onPress={() => setDays(d)} style={[styles.seg, days === d && styles.segOn]} accessibilityRole="radio" accessibilityState={{ checked: days === d }}>
                <Text style={[styles.segText, days === d && styles.segTextOn]}>{d} gün</Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            disabled={!to || to === mineId}
            onPress={() => void run(() => fam.inviteChallenge(to, days).then(() => setTo('')), 'Davet gönderildi')}
            style={[styles.btn, { backgroundColor: to && to !== mineId ? colors.primary : colors.cardAlt, alignSelf: 'flex-start' }]}
            accessibilityRole="button"
          >
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Davet gönder</Text>}
          </Pressable>
        </Card>
      )}
      {data.history.length > 0 && (
        <Card style={{ gap: 8 }}>
          <Text style={styles.title}>Geçmiş mücadeleler</Text>
          {data.history.map((x) => {
            const us = x.mine === 'from' ? x.from : x.to;
            const them = x.mine === 'from' ? x.to : x.from;
            const won = x.winner === mineId;
            const canDispute = may.challenge && x.status === 'done' && !!x.disputeUntil && new Date(x.disputeUntil).getTime() > now;
            return (
              <View key={x.id} style={styles.histRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{them.name}</Text>
                  <Text style={styles.dim}>
                    {STATUS_TEXT[x.status]}
                    {x.status === 'done' || x.status === 'disputed' ? ` · ${fmt(us.score ?? 0)}–${fmt(them.score ?? 0)}` : ''}
                  </Text>
                </View>
                {(x.status === 'done' || x.status === 'disputed') && <Text style={[styles.value, { color: won ? colors.green : x.winner ? colors.textDim : colors.gold }]}>{won ? 'Galibiyet' : x.winner ? 'Yenilgi' : 'Beraberlik'}</Text>}
                {canDispute && (
                  <Pressable onPress={() => dispute(x)} hitSlop={8} accessibilityRole="button" accessibilityLabel="İtiraz et">
                    <Ionicons name="flag-outline" size={18} color={colors.textDim} />
                  </Pressable>
                )}
              </View>
            );
          })}
        </Card>
      )}
      <Pressable onPress={() => router.push('/kabile/sohbet')} style={styles.ghost} accessibilityRole="link">
        <Text style={styles.ghostText}>Ailene haber ver</Text>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles(({ colors, semantic, surface }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontWeight: '800', fontSize: 15 },
  name: { color: colors.text, fontWeight: '700', fontSize: 14, flexShrink: 1 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sep: { height: 1, backgroundColor: surface.hairline, marginVertical: 4 },
  hero: { borderRadius: 22, padding: 16, gap: 8 },
  heroDim: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5 },
  heroBig: { color: '#fff', fontWeight: '900', fontSize: 34 },
  heroStrong: { color: '#F6BD60', fontWeight: '800' },
  rankBig: { color: '#F6BD60', fontWeight: '900', fontSize: 22 },
  part: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  partName: { color: 'rgba(255,255,255,0.85)', fontSize: 12, width: 112 },
  partBar: { flex: 1, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  partFill: { height: 7, borderRadius: 4, backgroundColor: '#FF5FA2' },
  partValue: { color: '#fff', fontSize: 11.5, fontWeight: '700', width: 52, textAlign: 'right' },
  seg: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.cardAlt },
  segOn: { backgroundColor: semantic.action },
  segText: { color: colors.textDim, fontWeight: '700', fontSize: 13 },
  segTextOn: { color: semantic.actionInk },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 14 },
  lineMine: { backgroundColor: 'rgba(255,95,162,0.12)' },
  pos: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardAlt },
  posText: { color: colors.text, fontWeight: '900', fontSize: 13 },
  value: { fontWeight: '800', fontSize: 13 },
  versus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  vs: { color: colors.gold, fontWeight: '900', fontSize: 18 },
  side: { alignItems: 'center', gap: 4, flex: 1 },
  score: { color: colors.text, fontWeight: '900', fontSize: 26 },
  won: { color: colors.green, fontWeight: '800', fontSize: 12 },
  status: { color: colors.textDim, fontWeight: '800', fontSize: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2, overflow: 'hidden' },
  partLeft: { color: colors.text, fontWeight: '800', width: 56 },
  partRight: { color: colors.text, fontWeight: '800', width: 56, textAlign: 'right' },
  btn: { borderRadius: 999, paddingHorizontal: 18, height: 38, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 13.5 },
  ghost: { alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 8 },
  ghostText: { color: semantic.actionText, fontWeight: '700', fontSize: 13 },
  input: { backgroundColor: colors.cardAlt, borderRadius: 14, color: colors.text, fontSize: 16, paddingHorizontal: 14, paddingVertical: 10 },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
}));
