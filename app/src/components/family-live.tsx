// Aile in a live build (lib/live/family → server/api/families.mjs, family-more.mjs, family-manage.mjs): Keşfet (the
// families by tab, search by name, Aile ID or invite code, my invites, founding one), another family's page (its
// profile, the way in and its conditions), Aile Merkezi (my family: emblem, level, this week, the quick tiles, the
// announcement, who is online); the family chat is components/family-chat-live (Aile Faz 2). Üyeler, Aile ayarları and Aile geçmişi are
// their own screens (family-members, family-settings); Görevler and Uyum Köşesi are in family-center-live; Aile kur
// is family-found. Everything shown is the server's answer; nothing is kept on the phone. The demo build keeps
// app/aile's sample families. The screens follow docs/aile-tasarim.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Image, Pressable, ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FoundFamily } from '@/components/family-found';
import { BrandLoader } from '@/components/fx/brand-loader';
import { Sheet } from '@/components/relationship';
import { FamilyRoomsCard } from '@/components/family-rooms-live';
import { FamilyRankingOr } from '@/components/family-rank-live';
import { PieceArt } from '@/components/family-eco-live';
import { FamilyCard, FamilyEmblem, FamilyTag, LevelChip, MiniStat, RankBadge, accessLine } from '@/components/family-ui';
import { SCENES } from '@/components/fx/scenes';
import { Backdrop } from '@/components/fx/surface';
import { Icon3D, type Icon3DName } from '@/components/Icon3D';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { useReport } from '@/components/report-sheet';
import { LoadError } from '@/components/load-error';
import { Text, TextInput } from '@/components/text';
import { Avatar, Card, GradientButton, Header } from '@/components/ui';
import { colorOf } from '@/data/family-look';
import { KABILE_CREATE_COST, KABILE_ROUTES } from '@/data/kabile';
import { FAMILY_XP } from '@/data/rules';
import { ago } from '@/lib/admin-format';
import { showAlert } from '@/lib/alert';
import { shown } from '@/lib/i18n';
import { languageName } from '@/lib/profile-more';
import { message, myServerId, rememberUser } from '@/lib/live';
import { followRoute } from '@/data/presence';
import * as fam from '@/lib/live/family';
import { makeStyles, useTheme, inMyTone } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
const openProfile = (id: string) => (id === myServerId() ? router.push('/(tabs)/profil') : router.push(`/kullanici/${id}`));
const timeText = (iso: string) =>
  new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
const TABS: [fam.FamilyTab, string][] = [
  ['suggested', 'Sana önerilen'],
  ['weekly', 'Haftanın'],
  ['rising', 'Yükselen'],
  ['new', 'Yeni kurulan'],
  ['friends', 'Arkadaşların'],
];
const TAB_HINT: Record<fam.FamilyTab, string> = {
  suggested: 'Dilin, ilgi alanların ve takip ettiklerin',
  weekly: 'Bu hafta en çok üyesi aktif olanlar',
  rising: 'Bu hafta en çok yeni üye alanlar',
  new: 'Son 30 günde kurulanlar',
  friends: 'Takip ettiklerinin aileleri',
};

/** Aileler: my family when I have one, else Keşfet (with founding and a family's page). */
export function LiveFamilies() {
  const [detail, setDetail] = useState<fam.FamilyDetail | null>(null);
  const [failed, setFailed] = useState(false);
  // /aile?id=… (someone's family from their profile) opens that family's page, unless it is mine.
  const { id: asked } = useLocalSearchParams<{ id?: string }>();
  const [preview, setPreview] = useState<string | null>(asked ?? null);
  const [founding, setFounding] = useState(false);
  const load = useCallback(
    () =>
      fam.family().then(
        (d) => (setFailed(false), setDetail(d)),
        () => setFailed(true),
      ),
    [],
  );
  // Read again whenever the screen comes back (a rank, a member or the family itself may have changed elsewhere).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const back = useCallback(() => setPreview(null), []);
  const retry = () => (setFailed(false), void load());
  // From my family: the week's families (the ranking), then back.
  const [ranking, setRanking] = useState(false);
  // Android's back goes one step back here, as the arrow at the top does: it left Aileler, with a half-filled form. A
  // family opened from its link (?id=) goes back where it was opened.
  const step = founding ? 'found' : preview && preview !== detail?.family?.id ? (preview === asked ? null : 'preview') : ranking ? 'ranking' : null;
  useFocusEffect(
    useCallback(() => {
      if (!step) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (step === 'found') setFounding(false);
        else if (step === 'preview') setPreview(null);
        else setRanking(false);
        return true;
      });
      return () => sub.remove();
    }, [step]),
  );
  const price = KABILE_CREATE_COST;

  if (founding) return <FoundFamily price={price} onBack={() => setFounding(false)} onDone={() => (setFounding(false), void load())} />;
  if (preview && preview !== detail?.family?.id) return <FamilyView id={preview} onBack={back} onJoined={() => (setPreview(null), void load())} />;
  // With rivalry on (Aile Faz 4) the prestige lists and Aile Mücadelesi; otherwise the week's families as before.
  if (detail?.family && ranking)
    return (
      <FamilyRankingOr
        may={detail.may}
        mineId={detail.family.id}
        onBack={() => setRanking(false)}
        onOpen={(id) => (id === detail.family?.id ? setRanking(false) : setPreview(id))}
        fallback={<FamilyList loading={false} failed={false} onRetry={retry} onOpen={setPreview} onJoined={load} mine={detail.family.id} onBack={() => setRanking(false)} />}
      />
    );
  if (detail?.family) return <MyFamily detail={detail} reload={() => (setPreview(null), void load())} onRanking={() => setRanking(true)} />;
  return <FamilyList loading={!detail && !failed} failed={failed} onRetry={retry} onOpen={setPreview} onJoined={load} onFound={() => setFounding(true)} offer={detail?.offer ?? null} />;
}

/** An offer to me to lead a family: accept leads it, decline ends it. */
function OfferCard({ offer, onDone }: { offer: fam.FamilyOffer; onDone: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const answer = async (accept: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await fam.answerTransfer(accept);
      if (accept) showAlert('Artık ailenin reisisin', `${offer.family.name} ailesinin reisi sensin.`);
      onDone();
    } catch (e) {
      showAlert('Olmadı', message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card style={[{ gap: 10 }, styles.goldCard]}>
      <View style={styles.row}>
        <Icon3D name="crown" size={34} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{offer.from.name} seni reis yapmak istiyor</Text>
          <Text style={styles.dim}>
            {offer.family.name} ailesi · Son cevap: {timeText(offer.expiresAt)}
          </Text>
        </View>
      </View>
      <View style={styles.pillRow}>
        <Pressable style={[styles.pill, { backgroundColor: colors.cardAlt }]} onPress={() => void answer(false)} accessibilityLabel="Reislik teklifini reddet">
          <Text style={styles.name}>Reddet</Text>
        </Pressable>
        <Pressable style={[styles.pill, { backgroundColor: colors.primary }]} onPress={() => void answer(true)} accessibilityLabel="Reislik teklifini kabul et">
          <Text style={styles.pillText}>Kabul et</Text>
        </Pressable>
      </View>
    </Card>
  );
}

/** Joins a family by its way in (open: at once; approve: a request), saying what happened. */
async function joinFamily(f: fam.LiveFamily, onJoined: () => void, note?: string) {
  try {
    const r = await fam.join(f.id, true, note);
    if (r.joined) return onJoined();
    if (r.requested) showAlert('Başvurun gönderildi', 'Ailenin yöneticileri kabul edince aileye katılırsın.');
  } catch (e) {
    showAlert('Katılamadın', message(e));
  }
}

/**
 * Aileler: Keşfet's tabs, search (name, Aile ID or an invite code), my invites and founding one. `mine`: opened from my
 * own family as the week's ranking (no founding, no invites; my family's row stands out and goes back).
 */
function FamilyList({
  loading,
  failed,
  onRetry,
  onOpen,
  onJoined,
  onFound,
  offer,
  mine,
  onBack,
}: {
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onOpen: (id: string) => void;
  onJoined: () => void;
  onFound?: () => void;
  offer?: fam.FamilyOffer | null;
  mine?: string;
  onBack?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  // Invites from a family's managers: accepting joins at once.
  const [invs, setInvs] = useState<fam.FamilyInvite[]>([]);
  useEffect(() => {
    if (mine) return;
    fam.invites().then(
      (l) => setInvs(l),
      () => undefined,
    );
  }, [mine]);
  const answerInvite = async (i: fam.FamilyInvite, accept: boolean) => {
    try {
      const r = await fam.answerInvite(i.family.id, accept);
      setInvs((l) => l.filter((x) => x.family.id !== i.family.id));
      if (r.joined) onJoined();
    } catch (e) {
      showAlert(accept ? 'Katılamadın' : 'Olmadı', message(e));
    }
  };
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<fam.FamilyTab>(mine ? 'weekly' : 'suggested');
  // Of which tab or search the list is: another one's families never stand under this one's name.
  const [got, setGot] = useState<{ key: string; families: fam.LiveFamily[] } | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const key = q ? `q:${q}` : tab;
  const list = got && got.key === key ? got.families : null;
  // An invite code typed in the search: the family it opens.
  const [byCode, setByCode] = useState<{
    code: string;
    family: fam.LiveFamily;
  } | null>(null);
  // What founding a family costs now (the server's; the compiled one until it answers or on an older server).
  const [price, setPrice] = useState(KABILE_CREATE_COST);

  useEffect(() => {
    let on = true;
    const code = fam.isCode(q) ? q.trim() : null;
    const t = setTimeout(
      () => {
        fam.families(code ? '' : q, q ? undefined : tab).then(
          (r) => {
            if (!on) return;
            setGot({ key, families: r.families });
            setLost(null);
            if (typeof r.foundPrice === 'number' && Number.isSafeInteger(r.foundPrice) && r.foundPrice >= 0) setPrice(r.foundPrice);
          },
          () => on && setLost(key),
        );
        if (code)
          fam.linkInfo(code).then(
            (r) => on && setByCode({ code, family: r.family }),
            () => on && setByCode(null),
          );
        else setByCode(null);
      },
      q ? 350 : 0,
    );
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [q, tab, key, tries]);

  const joinCode = async () => {
    if (!byCode) return;
    try {
      await fam.joinByLink(byCode.code);
      onJoined();
    } catch (e) {
      showAlert('Katılamadın', message(e));
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header title={mine ? 'Aile sıralaması' : 'Aileler'} onBack={onBack} />
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{
            padding: 16,
            gap: 12,
            paddingBottom: onFound ? 110 : 40,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.search}>
            <Ionicons name="search" size={18} color={colors.textDim} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Aile adı, Aile ID ya da davet kodu"
              placeholderTextColor={colors.textDim}
              style={styles.searchInput}
              maxLength={24}
              autoCorrect={false}
            />
          </View>
          {offer && <OfferCard offer={offer} onDone={onJoined} />}
          {byCode && (
            <Card style={[{ gap: 10 }, styles.pinkCard]}>
              <Text style={styles.label}>Davet kodu · {byCode.code.toUpperCase()}</Text>
              <FamilyCard f={byCode.family} onPress={() => onOpen(byCode.family.id)} />
              <GradientButton title="Davet koduyla katıl" onPress={() => void joinCode()} />
            </Card>
          )}
          {invs.map((i) => (
            <Card key={i.family.id} style={[styles.row, styles.pinkCard]}>
              <Icon3D name="envelope" size={34} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {i.family.name} seni çağırıyor
                </Text>
                <Text style={styles.dim} numberOfLines={1}>
                  {i.by.name} davet etti · Lv.{i.family.level} · {i.family.members}/{i.family.capacity} üye
                </Text>
              </View>
              <Pressable hitSlop={8} onPress={() => void answerInvite(i, false)} accessibilityLabel={`${i.family.name} davetini reddet`}>
                <Ionicons name="close" size={20} color={colors.textDim} />
              </Pressable>
              <Pressable style={[styles.pill, { backgroundColor: colors.primary }]} onPress={() => void answerInvite(i, true)} accessibilityLabel={`${i.family.name} davetini kabul et`}>
                <Text style={styles.pillText}>Katıl</Text>
              </Pressable>
            </Card>
          ))}
          {!q && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {TABS.map(([id, label]) => (
                <Pressable key={id} onPress={() => setTab(id)} style={[styles.seg, tab === id && styles.segOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === id }}>
                  <Text style={[styles.segText, tab === id && styles.segTextOn]}>{label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {failed && (
            <Pressable onPress={onRetry} style={styles.notice}>
              <Text style={styles.dim}>Ailen yüklenemedi. Tekrar denemek için dokun.</Text>
            </Pressable>
          )}
          <View style={styles.sectionHead}>
            <Text style={styles.big}>{q ? 'Arama' : TABS.find((t) => t[0] === tab)?.[1]}</Text>
            {!q && <Text style={styles.hint}>{TAB_HINT[tab]}</Text>}
          </View>
          {!loading && list === null && lost === key ? (
            <LoadError text="Aileler okunamadı" onRetry={() => (setLost(null), setTries((n) => n + 1))} />
          ) : loading || list === null ? (
            <Text style={styles.dim}>Yükleniyor…</Text>
          ) : list.length === 0 ? (
            <Text style={styles.dim}>{q ? 'Bu adla ya da numarayla aile yok.' : tab === 'friends' ? 'Takip ettiklerin henüz bir ailede değil.' : 'Burada henüz aile yok. İlkini sen kur.'}</Text>
          ) : (
            list.map((f, i) => (
              <FamilyCard
                key={f.id}
                f={f}
                rank={mine ? i + 1 : undefined}
                mine={f.id === mine}
                onPress={() => (f.id === mine ? onBack?.() : onOpen(f.id))}
                onJoin={mine ? undefined : () => void joinFamily(f, onJoined)}
              />
            ))
          )}
          <Text style={[styles.dim, { textAlign: 'center' }]}>Bir kişi aynı anda yalnızca bir ailede olabilir. Aile para kazandırmaz; birlikte vakit geçirmek içindir.</Text>
        </ScrollView>
        {onFound && !loading && !failed && (
          <LinearGradient colors={[inMyTone('rgba(22,14,18,0)'), inMyTone('rgba(22,14,18,0.94)')]} style={styles.dock} pointerEvents="box-none">
            <GradientButton title={`Kendi aileni kur · ${price > 0 ? `${fmt(price)} jeton` : 'ücretsiz'}`} icon="add" onPress={onFound} />
          </LinearGradient>
        )}
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

/** Another family's page: its profile, the way in and its conditions, who leads and who is in it. */
function FamilyView({ id, onBack, onJoined }: { id: string; onBack: () => void; onJoined: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const report = useReport();
  const [d, setD] = useState<fam.FamilyDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    fam.family(id).then(setD, (e) => (showAlert('Aile açılamadı', message(e)), onBack()));
  }, [id, onBack]);
  const f = d?.family;

  const act = async () => {
    if (!f || !d) return;
    setBusy(true);
    try {
      if (d.requested) {
        await fam.join(f.id, false);
        setD({ ...d, requested: false });
      } else {
        const r = await fam.join(f.id, true, note.trim() || undefined);
        if (r.joined) return onJoined();
        setD({ ...d, requested: !!r.requested });
        if (r.requested) showAlert('Başvurun gönderildi', 'Ailenin yöneticileri kabul edince aileye katılırsın.');
      }
    } catch (e) {
      showAlert('Olmadı', message(e));
    } finally {
      setBusy(false);
    }
  };
  const canAct = !!f && (d?.requested || f.access === 'open' || f.access === 'approve') && f.status === 'active' && !f.disbandAt;

  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header
        title={f?.name ?? 'Aile'}
        onBack={onBack}
        right={
          f ? (
            <Pressable hitSlop={10} onPress={() => report.start({ type: 'family', id: f.id, name: f.name }, () => undefined)} accessibilityLabel="Aileyi şikâyet et">
              <Ionicons name="flag-outline" size={21} color={colors.text} />
            </Pressable>
          ) : undefined
        }
      />
      {report.sheet}
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {!f || !d ? (
            <Text style={styles.dim}>Yükleniyor…</Text>
          ) : (
            <>
              <Hero f={f} />
              {!!f.description && (
                <Card>
                  <Text style={styles.body}>{f.description}</Text>
                </Card>
              )}
              {!!f.announcement && (
                <Card style={styles.goldCard}>
                  <Text style={styles.label}>📌 Duyuru</Text>
                  <Text style={styles.body}>{f.announcement}</Text>
                </Card>
              )}
              <Card style={{ gap: 8 }}>
                <Text style={styles.title}>Katılım</Text>
                <Text style={styles.dim}>{accessLine(f)}</Text>
                {f.access === 'approve' && !d.requested && (
                  <TextInput
                    value={note}
                    onChangeText={setNote}
                    maxLength={200}
                    placeholder="Başvuru notu (isteğe bağlı): kendini kısaca anlat"
                    placeholderTextColor={colors.textDim}
                    style={styles.input}
                  />
                )}
                {canAct ? (
                  <GradientButton title={busy ? 'Bekle…' : d.requested ? 'Başvuruyu geri al' : f.access === 'open' ? 'Aileye katıl' : 'Başvur'} onPress={busy ? undefined : act} />
                ) : (
                  <Text style={[styles.dim, { color: colors.text }]}>
                    {f.disbandAt
                      ? 'Bu aile dağılıyor.'
                      : f.status !== 'active'
                        ? 'Bu aile şu an yeni üye alamıyor.'
                        : f.access === 'invite'
                          ? 'Bu aile yalnız davetle üye alıyor: bir yöneticisinden davet ya da davet kodu iste.'
                          : 'Bu aile şu an yeni üye almıyor.'}
                  </Text>
                )}
              </Card>
              {/* Someone else's family: its card only (level and member count), never who its members are (owners, 17 Dec
                  2026; the server sends no list to someone outside it either). */}
              <Card style={styles.rowBetween}>
                <MiniStat value={`Lv.${f.level}`} label={f.levelName ?? 'aile seviyesi'} tone={colors.gold} />
                <MiniStat value={`${f.members}/${f.capacity}`} label="üye" />
              </Card>
            </>
          )}
        </ScrollView>
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

/** The top of a family's page: cover, emblem, name, tag, Aile ID, category and slogan. */
function Hero({ f }: { f: fam.LiveFamily }) {
  const styles = useStyles();
  return (
    <View style={styles.hero}>
      {/* No cover yet: the family's own color, dark, so every family's page has its look. */}
      {f.coverUrl ? (
        <Image source={{ uri: f.coverUrl }} style={styles.heroCover} />
      ) : (
        <LinearGradient colors={[colorOf(f.color).colors[1], '#160E12']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.heroCover} />
      )}
      <LinearGradient colors={[inMyTone('rgba(22,14,18,0.05)'), inMyTone('rgba(22,14,18,0.85)')]} style={styles.heroShade} />
      <View style={styles.heroBody}>
        {/* Faz 5: the frame the family wears rings its emblem. */}
        {f.equipped.frame ? (
          <LinearGradient colors={f.equipped.frame.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.frame}>
            <FamilyEmblem emblem={f.emblem} color={f.color} size={70} />
          </LinearGradient>
        ) : (
          <FamilyEmblem emblem={f.emblem} color={f.color} size={78} />
        )}
        <View style={{ flex: 1, gap: 3 }}>
          <View style={styles.rowTight}>
            <Text style={styles.heroName} numberOfLines={1}>
              {f.name}
            </Text>
            <FamilyTag tag={f.tag} />
            {f.equipped.badge && <PieceArt art={f.equipped.badge.art} colors={f.equipped.badge.colors} size={24} />}
          </View>
          <Text style={styles.heroMeta} numberOfLines={1}>
            Aile ID {f.id}
            {f.category ? ` · ${shown(f.category)}` : ''} · {languageName(f.language)}
          </Text>
          {!!f.slogan && (
            <Text style={styles.slogan} numberOfLines={2}>
              “{f.slogan}”
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

/** A tile of Aile Merkezi's quick access. */
function Quick({ icon, label, badge, onPress }: { icon: Icon3DName; label: string; badge?: number; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={styles.quickTile} accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge} yeni` : label}>
      <Icon3D name={icon} size={42} />
      <Text style={styles.quickLabel} numberOfLines={1}>
        {label}
      </Text>
      {!!badge && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Aile Merkezi (docs/aile-tasarim/merkez.jpg): my family at a glance and the doors to everything else. */
function MyFamily({ detail, reload, onRanking }: { detail: fam.FamilyDetail; reload: () => void; onRanking: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const f = detail.family!;
  const may = detail.may;
  // This week, the family room, highlights (family-more.mjs), read again whenever the screen comes back.
  const [ov, setOv] = useState<fam.FamilyOverview | null>(null);
  useFocusEffect(
    useCallback(() => {
      fam.overview().then(
        (o) => setOv(o),
        () => undefined,
      );
    }, []),
  );
  // Aile Faz 3 on (levelName set): the experience between its level's steps; otherwise the gift power's.
  const grown = !!f.levelName;
  const next = grown ? f.xpNext : (FAMILY_XP[f.level] ?? null);
  const from = grown ? (f.xpFrom ?? 0) : (FAMILY_XP[f.level - 1] ?? 0);
  const value = grown ? f.xp : f.power;
  const progress = next ? Math.min(1, Math.max(0, (value - from) / (next - from))) : 1;
  const openRoom = () =>
    ov?.room
      ? router.push(`/oda/${ov.room.id}`)
      : showAlert(
          'Aile odası kapalı',
          detail.myRank === 'reis' ? 'Bir oda açtığında o oda aile odası olur; üyeler buradan girer.' : 'Aile odası, aile reisinin açık odasıdır. Reis odasını açınca buradan girebilirsin.',
        );
  const doneToday = ov ? ov.tasks.filter((t) => t.points > 0).length : 0;
  // Online now with me: the server's count (a newer one), else the list it sent (at most 20).
  const online = (ov?.onlineCount ?? ov?.online?.length ?? 0) + 1;
  const [people, setPeople] = useState(false);
  const leave = () =>
    detail.myRank === 'reis' && detail.members.length > 1
      ? showAlert('Aile Reisi ayrılamaz', 'Ayrılmadan önce reisliği birine devret (Üyeler’de birine dokun) ya da Aile ayarları’ndan aileyi dağıt.', [
          { text: 'Vazgeç', style: 'cancel' },
          {
            text: 'Üyeler',
            onPress: () => router.push(KABILE_ROUTES.uyeler),
          },
        ])
      : showAlert(
          'Aileden ayrıl',
          `${f.name} ailesinden ayrılmak istiyor musun?${detail.leaveHours ? `\n\nAyrılınca ${detail.leaveHours} saat hiçbir aileye katılamazsın.` : ''}${detail.leaveDays ? `\n\nYayıncı olduğun için ${detail.leaveDays} gün başka bir aileye katılamazsın.` : ''}`,
          [
            { text: 'Vazgeç', style: 'cancel' },
            {
              text: 'Ayrıl',
              style: 'destructive',
              onPress: () => void fam.leave().then(reload, (e) => showAlert('Ayrılamadın', message(e))),
            },
          ],
        );
  const share = () =>
    void Share.share({
      message: `${f.name} ailesine katıl! Similar Club'da Aileler’i aç ve "${f.name}" ya da Aile ID ${f.id} ara.`,
    });

  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header
        title="Ailem"
        right={
          <View style={styles.rowTight}>
            <Pressable hitSlop={10} onPress={share} accessibilityLabel="Aileyi paylaş">
              <Ionicons name="share-social-outline" size={22} color={colors.text} />
            </Pressable>
            <Pressable hitSlop={10} onPress={() => router.push(KABILE_ROUTES.ayarlar)} accessibilityLabel="Aile ayarları">
              <Ionicons name="settings-outline" size={22} color={colors.text} />
            </Pressable>
          </View>
        }
      />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
        <Hero f={f} />
        {detail.offer && <OfferCard offer={detail.offer} onDone={reload} />}
        {f.status !== 'active' && (
          <Card style={[styles.row, styles.goldCard]}>
            <Ionicons name="alert-circle" size={20} color={colors.gold} />
            <Text style={[styles.dim, { flex: 1, color: colors.text }]}>
              {f.status === 'suspended'
                ? 'Aile yönetim tarafından askıya alındı: sohbet ve değişiklikler şimdilik kapalı.'
                : 'Aile yönetim tarafından kısıtlandı: listelerde görünmez ve yeni üye alamaz.'}
            </Text>
          </Card>
        )}
        {f.disbandAt && (
          <Card style={[styles.row, styles.goldCard]}>
            <Ionicons name="time-outline" size={20} color={colors.gold} />
            <Text style={[styles.dim, { flex: 1, color: colors.text }]}>
              Aile {timeText(f.disbandAt)} tarihinde dağılacak.
              {detail.myRank === 'reis' ? ' Aile ayarları’ndan vazgeçebilirsin.' : ''}
            </Text>
          </Card>
        )}
        <Card style={{ gap: 10 }}>
          <View style={styles.rowBetween}>
            <View style={styles.rowTight}>
              <LevelChip level={f.level} />
              <Text style={styles.title}>{f.levelName ?? 'Aile seviyesi'}</Text>
              {f.activity && <Text style={styles.activityChip}>{fam.ACTIVITY_NAME[f.activity]}</Text>}
            </View>
            <Text style={styles.dim}>{next ? `Sonraki: Lv.${f.level + 1}` : 'En yüksek seviye'}</Text>
          </View>
          <View style={styles.bar}>
            <LinearGradient colors={[inMyTone('#FF5FA2'), '#F6BD60']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.barFill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.dim}>
              <Text style={{ color: colors.gold, fontWeight: '800' }}>{fmt(value)}</Text>
              {next ? ` / ${fmt(next)}` : ''} {grown ? 'aile deneyimi' : 'aile gücü'}
            </Text>
            <Text style={styles.dim}>Kapasite {f.capacity}</Text>
          </View>
          <View style={styles.sep} />
          <View style={styles.rowBetween}>
            <MiniStat value={`${f.members}/${f.capacity}`} label="üye" />
            {/* The members online (me included); a tap opens everyone, online and offline (the owners, 15 Dec 2026:
                no longer under the family by itself). */}
            <Pressable onPress={() => setPeople(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${online} üye çevrim içi. Üyeleri gör`}>
              <MiniStat value={ov?.online ? String(online) : '–'} label="çevrim içi ›" tone={colors.green} />
            </Pressable>
            <MiniStat value={ov ? `#${ov.rank}` : '–'} label="bu hafta" tone={colors.gold} />
            <MiniStat value={ov ? String(ov.active) : '–'} label="aktif üye" />
          </View>
        </Card>
        <View style={styles.quickGrid}>
          <Quick icon="chat" label="Sohbet" badge={detail.unread || undefined} onPress={() => router.push(KABILE_ROUTES.sohbet)} />
          <Quick icon="mic" label="Aile odası" badge={ov?.room?.listeners} onPress={openRoom} />
          <Quick icon="tasks" label="Görevler" badge={ov ? ov.tasks.length - doneToday : undefined} onPress={() => router.push(KABILE_ROUTES.merkez)} />
          <Quick icon="group" label="Üyeler" badge={detail.requests.length} onPress={() => router.push(KABILE_ROUTES.uyeler)} />
          <Quick icon="trophy" label="Sıralama" onPress={onRanking} />
          {f.eco ? (
            // Faz 5: Hazine and Birlik Anıtı in the shortcuts (Uyum Köşesi stays reachable from the chat, decision 9).
            <>
              <Quick icon="diamond" label="Hazine" onPress={() => router.push(KABILE_ROUTES.hazine)} />
              <Quick icon="tent" label="Birlik Anıtı" onPress={() => router.push(KABILE_ROUTES.anit)} />
            </>
          ) : (
            <>
              <Quick icon="userAdd" label={may.members || may.link ? 'Davet et' : 'Paylaş'} onPress={may.members || may.link ? () => router.push(KABILE_ROUTES.uyeler) : share} />
              <Quick icon="heart" label="Uyum Köşesi" onPress={() => router.push(KABILE_ROUTES.iliski)} />
            </>
          )}
          <Quick icon="crown" label="Ayarlar" onPress={() => router.push(KABILE_ROUTES.ayarlar)} />
        </View>
        <FamilyRoomsCard may={may} />
        <Card style={[{ gap: 6 }, styles.goldCard]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.title, { color: colors.gold }]}>📌 Duyuru</Text>
            {may.announce && (
              <Pressable hitSlop={10} onPress={() => router.push(KABILE_ROUTES.ayarlar)} accessibilityLabel="Duyuruyu düzenle">
                <Ionicons name="create-outline" size={18} color={colors.textDim} />
              </Pressable>
            )}
          </View>
          <Text style={styles.body}>{f.announcement || (may.announce ? 'Henüz duyuru yok. Ailene bir not yaz.' : 'Henüz duyuru yok.')}</Text>
        </Card>
        {ov && (
          <Card style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <Text style={styles.title}>Bu hafta</Text>
              <Pressable onPress={onRanking} hitSlop={14} accessibilityRole="button" accessibilityLabel={`Bu hafta ${ov.rank}. sıradasınız. Aile sıralamasını gör`}>
                <Text style={styles.rankChip}>Sıra #{ov.rank} ›</Text>
              </Pressable>
            </View>
            <Text style={styles.dim}>
              Senin katkın bu hafta <Text style={{ color: colors.gold, fontWeight: '800' }}>{fmt(ov.me.gifts + ov.me.points)}</Text> · bugün {doneToday}/{ov.tasks.length} görev
            </Text>
            {ov.highlights.map((h, i) => (
              <Pressable key={h.id} style={styles.row} onPress={() => openProfile(h.id)} accessibilityLabel={`${i + 1}. ${h.name}, ${fmt(h.contribution)} katkı`}>
                <Text style={styles.pos}>{i + 1}</Text>
                <Avatar uri={h.avatarUrl ?? undefined} name={h.name} size={32} />
                <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>
                  {h.name}
                </Text>
                <Text style={styles.dim}>{fmt(h.contribution)} katkı</Text>
              </Pressable>
            ))}
          </Card>
        )}
        <Card style={{ gap: 6 }}>
          <Text style={styles.title}>Aile kuralları</Text>
          {[
            'Bir kişi aynı anda yalnızca bir ailede olabilir; aile ajansını ve kazancını değiştirmez.',
            'Her rütbe yalnızca kendinden alttakiler için karar verir; Aile Reisi aileyi devretmeden ayrılamaz.',
            ...(detail.leaveHours ? [`Aileden kendi isteğinle ayrılan ${detail.leaveHours} saat başka bir aileye katılamaz.`] : []),
            'Günlük görevler katkı puanı verir, jeton vermez. Hafta Pazartesi 00:00’da (Türkiye saati) yenilenir.',
            'Aile sohbetinde telefon, adres ya da sosyal medya hesabı paylaşılmaz.',
          ].map((r) => (
            <View key={r} style={[styles.row, { alignItems: 'flex-start', paddingVertical: 2, gap: 8 }]}>
              <Ionicons name="checkmark-circle-outline" size={16} color={colors.textDim} style={{ marginTop: 1 }} />
              <Text style={[styles.dim, { flex: 1 }]}>{r}</Text>
            </View>
          ))}
        </Card>
        <Pressable onPress={leave} style={styles.leave} accessibilityRole="button">
          <Text style={styles.leaveText}>Aileden ayrıl</Text>
        </Pressable>
      </ScrollView>
      <MembersSheet visible={people} onClose={() => setPeople(false)} fallback={ov?.online ?? []} />
    </SafeAreaView>
  );
}

type Presence = { online: fam.PresenceMember[]; offline: fam.PresenceMember[] };

/**
 * Aile's "çevrim içi" window: the members online now (in a room first, with Git) and below them the offline ones,
 * with when each was last on where their privacy allows. Read each time it opens; an older server (no /presence)
 * shows the overview's online list alone.
 */
function MembersSheet({ visible, onClose, fallback }: { visible: boolean; onClose: () => void; fallback: NonNullable<fam.FamilyOverview['online']> }) {
  const styles = useStyles();
  // undefined: loading; null: an older server; false: failed.
  const [data, setData] = useState<Presence | null | false | undefined>(undefined);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    fam.presence().then(
      (r) => alive && setData(r),
      () => alive && setData((d) => (d ? d : false)),
    );
    return () => {
      alive = false;
    };
  }, [visible, tries]);
  const online = data === null ? fallback.map((m) => ({ ...m, lastSeenAt: null })) : data ? data.online : [];
  const offline = data ? data.offline : [];
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text style={styles.big}>Aile üyeleri</Text>
      {data === undefined ? (
        <View style={{ paddingVertical: 30, alignItems: 'center' }}>
          <BrandLoader size={24} />
        </View>
      ) : data === false ? (
        <Pressable onPress={() => (setData(undefined), setTries((n) => n + 1))} style={{ paddingVertical: 24 }} accessibilityRole="button">
          <Text style={[styles.dim, { textAlign: 'center' }]}>Üyeler şu an yüklenemedi. Tekrar denemek için dokun.</Text>
        </Pressable>
      ) : (
        <ScrollView style={{ marginTop: 8 }} contentContainerStyle={{ gap: 4, paddingBottom: 8 }}>
          <Text style={styles.label}>ÇEVRİM İÇİ · {online.length}</Text>
          {online.length ? online.map((m) => <OnlineRow key={m.id} m={m} onGo={onClose} />) : <Text style={styles.dim}>Şu an senden başka çevrim içi üye yok.</Text>}
          {offline.length > 0 && (
            <>
              <Text style={[styles.label, { marginTop: 12 }]}>ÇEVRİM DIŞI · {offline.length}</Text>
              {offline.map((m) => (
                <OnlineRow key={m.id} m={m} offline onGo={onClose} />
              ))}
            </>
          )}
        </ScrollView>
      )}
    </Sheet>
  );
}

/** A member: online (where they are, and a way to join them in their room) or offline (when they were last on). */
function OnlineRow({ m, offline, onGo }: { m: NonNullable<fam.FamilyOverview['online']>[number] & { lastSeenAt?: string | null }; offline?: boolean; onGo?: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const room = offline ? null : m.room;
  const profile = () => (onGo?.(), openProfile(m.id));
  return (
    <View style={styles.row}>
      <Pressable onPress={profile} accessibilityLabel={`${m.name} profili`} style={offline && { opacity: 0.6 }}>
        <Avatar uri={m.avatarUrl ?? undefined} name={m.name} size={36} />
      </Pressable>
      <Pressable onPress={profile} style={{ flex: 1 }} accessibilityRole="button">
        <Text style={styles.name} numberOfLines={1}>
          {m.name}
        </Text>
        <Text style={[styles.dim, room && { color: colors.gold }]} numberOfLines={1}>
          {offline ? (m.lastSeenAt ? `Son görülme ${ago(m.lastSeenAt)}` : 'Çevrim dışı') : room ? `${room.title || 'Bir oda'} odasında` : 'Çevrim içi'}
        </Text>
      </Pressable>
      {room && (
        <Pressable
          style={[styles.pill, { backgroundColor: colors.primary }]}
          // Joining them: the room hears "…, <them>’i takip ederek geldi" while they are still there (lib/follow-room).
          onPress={() => (onGo?.(), rememberUser({ id: m.id, name: m.name, avatarUrl: m.avatarUrl }), router.push(followRoute(room.id, m.id)))}
          accessibilityRole="button"
          accessibilityLabel={`${m.name} odasına git`}
        >
          <Text style={styles.pillText}>Git</Text>
        </Pressable>
      )}
    </View>
  );
}

// Aile sohbeti (Aile Faz 2) lives in components/family-chat-live.
export { LiveFamilyChat } from '@/components/family-chat-live';

const useStyles = makeStyles(({ colors, semantic, surface }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontWeight: '800', fontSize: 15 },
  big: { color: colors.text, fontWeight: '800', fontSize: 17 },
  name: { color: colors.text, fontWeight: '600', fontSize: 14 },
  label: {
    color: colors.textDim,
    fontWeight: '700',
    fontSize: 12,
    letterSpacing: 0.4,
  },
  body: { color: colors.text, fontSize: 14, lineHeight: 20 },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  hint: { color: semantic.actionText, fontSize: 12, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  rowTight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pos: { color: colors.textDim, fontWeight: '800', width: 18 },
  input: {
    backgroundColor: colors.cardAlt,
    borderRadius: 14,
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.cardAlt,
    borderRadius: 16,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: surface.rim,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    paddingVertical: 12,
  },
  seg: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.cardAlt,
  },
  segOn: { backgroundColor: semantic.action },
  segText: { color: colors.textDim, fontWeight: '700', fontSize: 13 },
  segTextOn: { color: semantic.actionInk },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  notice: { backgroundColor: colors.card, borderRadius: 14, padding: 12 },
  goldCard: { borderWidth: 1, borderColor: 'rgba(246,189,96,0.3)' },
  pinkCard: { borderWidth: 1, borderColor: 'rgba(255,95,162,0.35)' },
  pill: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  pillText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  pillRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 18,
  },
  hero: {
    borderRadius: 22,
    overflow: 'hidden',
    minHeight: 150,
    backgroundColor: 'rgba(255,255,255,0.04)',
    justifyContent: 'flex-end',
  },
  heroCover: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  heroShade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  heroBody: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 14,
    padding: 14,
    paddingTop: 40,
  },
  heroName: { color: '#fff', fontWeight: '800', fontSize: 22, flexShrink: 1 },
  heroMeta: { color: 'rgba(255,255,255,0.8)', fontSize: 12.5 },
  // The hero is dark in both schemes: its texts are light in both.
  slogan: { color: '#FFC2DC', fontSize: 13, fontStyle: 'italic' },
  bar: {
    width: '100%',
    height: 8,
    backgroundColor: colors.cardAlt,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: { height: 8, borderRadius: 4 },
  sep: { height: 1, backgroundColor: surface.hairline },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickTile: {
    width: '23.3%',
    flexGrow: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: surface.rim,
  },
  quickLabel: { color: colors.text, fontWeight: '700', fontSize: 11.5 },
  badge: {
    position: 'absolute',
    top: 6,
    right: 8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: semantic.socialFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontWeight: '800', fontSize: 10.5 },
  rankChip: { color: colors.gold, fontWeight: '800', fontSize: 13 },
  frame: { width: 82, height: 88, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  activityChip: { color: colors.green, fontWeight: '800', fontSize: 11.5, borderWidth: 1, borderColor: colors.green, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1, overflow: 'hidden' },
  leave: { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 20 },
  leaveText: { color: semantic.danger, fontWeight: '700' },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  bubble: {
    maxWidth: '78%',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  author: {
    color: colors.textDim,
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 2,
  },
  msgText: { color: colors.text, fontSize: 15, lineHeight: 20 },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quick: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 6,
  },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.card,
  },
}));
