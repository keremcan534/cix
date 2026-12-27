// Aile › Üyeler (docs/aile-tasarim/uyeler.jpg): the members by rank with each rank's quota, a member's menu by what my
// rank may do (give a rank below mine, hand the family over, put someone out with a reason), the requests with their
// notes, and inviting: the people I follow and the family's invite code. The server checks every step again.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { RankBadge } from '@/components/family-ui';
import { Backdrop } from '@/components/fx/surface';
import { SCENES } from '@/components/fx/scenes';
import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Avatar, Card, GradientButton, Header } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import * as api from '@/lib/api';
import { raw, shown, upperWords } from '@/lib/i18n';
import { message, myServerId } from '@/lib/live';
import * as fam from '@/lib/live/family';
import { makeStyles, useTheme } from '@/theme';

type Tab = 'members' | 'requests' | 'invite';
const openProfile = (id: string) => (id === myServerId() ? router.push('/(tabs)/profil') : router.push(`/kullanici/${id}`));
const dayText = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
const KICK_REASONS = raw(['Aile kurallarına uymadı', 'Uzun süredir aileye uğramıyor', 'Aileye zarar veren davranış']);

export function LiveFamilyMembers() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [d, setD] = useState<fam.FamilyDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>('members');
  const [menu, setMenu] = useState<fam.FamilyMember | null>(null);
  const [kicking, setKicking] = useState<fam.FamilyMember | null>(null);
  const load = useCallback(
    () =>
      fam.family().then(
        (x) => (setFailed(false), setD(x)),
        () => setFailed(true),
      ),
    [],
  );
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const me = myServerId();
  const rankName = (r: fam.FamilyRank) => d?.ranks.find((x) => x.id === r)?.name ?? fam.RANK_NAME[r];

  const run = async (what: string, p: Promise<unknown>, done?: string) => {
    try {
      await p;
      if (done) showAlert(done);
      await load();
    } catch (e) {
      showAlert(what, message(e));
    }
  };

  if (!d || !d.family) {
    return (
      <SafeAreaView style={styles.safe}>
        <Backdrop scene={SCENES.family} />
        <Header title="Üyeler" />
        <View style={{ padding: 24, gap: 12 }}>
          <Text style={styles.dim}>{failed ? 'Yüklenemedi. İnternet bağlantını kontrol et.' : d ? 'Bir ailede değilsin.' : 'Yükleniyor…'}</Text>
          {failed && <GradientButton title="Tekrar dene" onPress={() => void load()} />}
        </View>
      </SafeAreaView>
    );
  }

  const options: SheetOption[] = menu
    ? [
        {
          label: 'Profili gör',
          icon: 'person-outline',
          onPress: () => openProfile(menu.id),
        },
        ...fam.ranksToGive(d, menu.rank).map((r) => ({
          label: `${rankName(r)} yap`,
          icon: (fam.rankStep(r) < fam.rankStep(menu.rank) ? 'arrow-up-circle-outline' : 'arrow-down-circle-outline') as keyof typeof Ionicons.glyphMap,
          onPress: () => void run('Rütbe verilemedi', fam.setRank(menu.id, r)),
        })),
        ...(d.may.transfer && menu.id !== me
          ? [
              {
                label: 'Reisliği devret',
                icon: 'ribbon-outline' as const,
                onPress: () =>
                  showAlert('Reisliği devret', `${menu.name} kabul ederse ailenin reisi olur; sen kontenjana göre Reis Yardımcısı ya da bir alt rütbe olursun. Kabul edene kadar reis sensin.`, [
                    { text: 'Vazgeç', style: 'cancel' },
                    {
                      text: 'Teklif et',
                      onPress: () => void run('Devir teklifi gönderilemedi', fam.transfer(menu.id), `${menu.name} kişisine teklif gönderildi.`),
                    },
                  ]),
              },
            ]
          : []),
        ...(menu.id !== me && fam.mayActOn(d.may, 'kick', d.myRank, menu.rank)
          ? [
              {
                label: 'Aileden çıkar',
                icon: 'close-circle-outline' as const,
                destructive: true,
                onPress: () => setKicking(menu),
              },
            ]
          : []),
      ]
    : [];
  const kickOptions: SheetOption[] = kicking
    ? KICK_REASONS.map((reason) => ({
        label: shown(reason),
        icon: 'alert-circle-outline' as const,
        destructive: true,
        onPress: () => void run('Çıkarılamadı', fam.kick(kicking.id, reason)),
      }))
    : [];

  const groups = fam.RANKS.map((r) => ({
    rank: r,
    people: d.members.filter((m) => m.rank === r),
  })).filter((g) => g.people.length > 0 || (g.rank !== 'uye' && g.rank !== 'kidemli'));
  const tabs: [Tab, string][] = [
    ['members', `Üyeler · ${d.members.length}`],
    ...(d.may.members ? ([['requests', `Başvurular${d.requests.length ? ` · ${d.requests.length}` : ''}`]] as [Tab, string][]) : []),
    ...(d.may.members || d.may.link ? ([['invite', 'Davet']] as [Tab, string][]) : []),
  ];

  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header title="Üyeler" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}>
        {tabs.length > 1 && (
          <View style={styles.tabs}>
            {tabs.map(([id, label]) => (
              <Pressable key={id} onPress={() => setTab(id)} style={[styles.tab, tab === id && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === id }}>
                <Text style={[styles.tabText, tab === id && { color: colors.text }]} numberOfLines={1}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        {d.transfer && (
          <Card style={styles.notice}>
            <Ionicons name="ribbon-outline" size={20} color={colors.gold} />
            <Text style={[styles.dim, { flex: 1 }]}>
              {d.transfer.to.name} kişisine reislik teklifin bekliyor (son: {dayText(d.transfer.expiresAt)}).
            </Text>
            <Pressable onPress={() => void run('Geri alınamadı', fam.cancelTransfer())} hitSlop={8}>
              <Text style={styles.link}>Geri al</Text>
            </Pressable>
          </Card>
        )}

        {tab === 'members' &&
          groups.map((g) => {
            const q = d.quotas[g.rank];
            return (
              <View key={g.rank} style={{ gap: 6 }}>
                <View style={styles.groupHead}>
                  <Text style={styles.groupTitle}>{upperWords(rankName(g.rank))}</Text>
                  <Text style={styles.dim}>{q?.max ? `${q.used}/${q.max}` : g.people.length}</Text>
                </View>
                <Card style={{ paddingVertical: 4 }}>
                  {g.people.length === 0 ? (
                    <Text style={[styles.dim, { paddingVertical: 8 }]}>Henüz kimse yok.</Text>
                  ) : (
                    g.people.map((m, i) => (
                      <Pressable
                        key={m.id}
                        onPress={() => setMenu(m)}
                        style={[styles.row, i > 0 && styles.rowSep]}
                        accessibilityRole="button"
                        accessibilityLabel={`${m.name}, ${rankName(m.rank)}. Seçenekler`}
                      >
                        <Avatar uri={m.avatarUrl ?? undefined} name={m.name} size={40} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.name} numberOfLines={1}>
                            {m.id === me ? `${m.name} (sen)` : m.name}
                          </Text>
                          <Text style={styles.dim} numberOfLines={1}>
                            {dayText(m.joinedAt)} tarihinden beri
                          </Text>
                        </View>
                        <RankBadge rank={m.rank} name={rankName(m.rank)} />
                      </Pressable>
                    ))
                  )}
                </Card>
              </View>
            );
          })}

        {tab === 'requests' &&
          (d.requests.length === 0 ? (
            <Text style={styles.dim}>Bekleyen başvuru yok.</Text>
          ) : (
            d.requests.map((r) => (
              <Card key={r.id} style={{ gap: 8 }}>
                <Pressable onPress={() => openProfile(r.id)} style={styles.row}>
                  <Avatar uri={r.avatarUrl ?? undefined} name={r.name} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{r.name}</Text>
                    <Text style={styles.dim}>{dayText(r.at)}</Text>
                  </View>
                </Pressable>
                {!!r.note && <Text style={styles.note}>“{r.note}”</Text>}
                <View style={styles.pillRow}>
                  <Pressable
                    style={[styles.pill, { backgroundColor: colors.cardAlt }]}
                    onPress={() => void run('Reddedilemedi', fam.answer(r.id, false))}
                    accessibilityLabel={`${r.name} başvurusunu reddet`}
                  >
                    <Text style={styles.name}>Reddet</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.pill, { backgroundColor: colors.primary }]}
                    onPress={() => void run('Kabul edilemedi', fam.answer(r.id, true))}
                    accessibilityLabel={`${r.name} başvurusunu kabul et`}
                  >
                    <Text style={styles.pillText}>Kabul et</Text>
                  </Pressable>
                </View>
              </Card>
            ))
          ))}

        {tab === 'invite' && <InvitePanel detail={d} />}
      </ScrollView>
      <ActionSheet visible={!!menu} title={menu ? `${menu.name} · ${rankName(menu.rank)}` : undefined} options={options} onClose={() => setMenu(null)} />
      <ActionSheet visible={!!kicking} title={kicking ? `${kicking.name}: çıkarma gerekçesi` : undefined} options={kickOptions} onClose={() => setKicking(null)} />
    </SafeAreaView>
  );
}

/** Inviting: the family's invite code to share (link permission), and one-tap invites to the people I follow. */
function InvitePanel({ detail }: { detail: fam.FamilyDetail }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const f = detail.family!;
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [noCode, setNoCode] = useState(false);
  const [tries, setTries] = useState(0);
  const [people, setPeople] = useState<api.UserCard[] | null>(null);
  const [sent, setSent] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!detail.may.link) return;
    fam.link().then(setCode, () => setNoCode(true));
  }, [detail.may.link, tries]);
  useEffect(() => {
    if (!detail.may.members) return;
    let on = true;
    const inFamily = new Set(detail.members.map((m) => m.id));
    Promise.all([api.followList('following').catch(() => []), api.followList('followers').catch(() => [])]).then(([a, b]) => {
      if (!on) return;
      const seen = new Set<string>();
      setPeople([...a, ...b].filter((u) => !inFamily.has(u.id) && !seen.has(u.id) && (seen.add(u.id), true)));
    });
    return () => {
      on = false;
    };
  }, [detail.may.members, detail.members]);
  const renew = () => fam.link(true).then(setCode, (e) => showAlert('Yeni kod alınamadı', message(e)));
  const share = () =>
    code &&
    void Share.share({
      message: `${f.name} ailesine katıl! Similar Club'da Aileler’i aç, arama kutusuna davet kodunu yaz: ${code.code}`,
    });
  const send = async (u: api.UserCard) => {
    try {
      await fam.invite(u.id);
      setSent((s) => new Set(s).add(u.id));
    } catch (e) {
      showAlert('Davet gönderilemedi', message(e));
    }
  };
  return (
    <View style={{ gap: 12 }}>
      {detail.may.link && (
        <Card style={{ gap: 10 }}>
          <Text style={styles.h3}>Davet kodu</Text>
          {f.access === 'closed' ? (
            <Text style={styles.dim}>Aile şu an geçici kapalı; davet kodu yalnız aile yeni üye alırken çalışır.</Text>
          ) : code ? (
            <>
              <Text style={styles.code} selectable>
                {code.code}
              </Text>
              <Text style={styles.dim}>Kodu alan kişi Aileler’de arama kutusuna yazıp başvurmadan katılır (ailenin koşullarına uyuyorsa). {dayText(code.expiresAt)} tarihine kadar geçerli.</Text>
              <View style={styles.pillRow}>
                <Pressable style={[styles.pill, { backgroundColor: colors.cardAlt }]} onPress={() => void renew()} accessibilityLabel="Yeni kod al: eskisi çalışmaz">
                  <Text style={styles.name}>Yeni kod</Text>
                </Pressable>
                <Pressable style={[styles.pill, { backgroundColor: colors.primary }]} onPress={share} accessibilityLabel="Kodu paylaş">
                  <Text style={styles.pillText}>Paylaş</Text>
                </Pressable>
              </View>
            </>
          ) : noCode ? (
            <LoadError text="Davet kodu okunamadı" onRetry={() => (setNoCode(false), setTries((n) => n + 1))} />
          ) : (
            <Text style={styles.dim}>Yükleniyor…</Text>
          )}
        </Card>
      )}
      {detail.may.members && (
        <Card style={{ gap: 4 }}>
          <Text style={styles.h3}>Takip ettiklerin ve takipçilerin</Text>
          <Text style={styles.dim}>Daveti kabul eden aileye katılır; başka bir ailedeyse davet gitmez.</Text>
          {people === null ? (
            <Text style={styles.dim}>Yükleniyor…</Text>
          ) : people.length === 0 ? (
            <Text style={styles.dim}>Davet edebileceğin kimse yok. Önce birini takip et.</Text>
          ) : (
            people.map((u) => (
              <View key={u.id} style={styles.row}>
                <Avatar uri={u.avatarUrl ?? undefined} name={u.name} size={36} />
                <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>
                  {u.name}
                </Text>
                <Pressable
                  disabled={sent.has(u.id)}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: sent.has(u.id) ? colors.cardAlt : colors.primary,
                    },
                  ]}
                  onPress={() => void send(u)}
                  accessibilityLabel={sent.has(u.id) ? `${u.name} davet edildi` : `${u.name} kişisini davet et`}
                >
                  <Text style={sent.has(u.id) ? styles.name : styles.pillText}>{sent.has(u.id) ? 'Davet edildi' : 'Davet et'}</Text>
                </Pressable>
              </View>
            ))
          )}
        </Card>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors, semantic, surface }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  h3: { color: colors.text, fontWeight: '800', fontSize: 14 },
  name: { color: colors.text, fontWeight: '700', fontSize: 14 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  link: { color: semantic.actionText, fontWeight: '800', fontSize: 13 },
  note: {
    color: colors.text,
    fontSize: 13.5,
    fontStyle: 'italic',
    lineHeight: 19,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  rowSep: { borderTopWidth: 1, borderTopColor: surface.hairline },
  groupHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    paddingHorizontal: 2,
  },
  groupTitle: {
    color: semantic.tonalText,
    fontWeight: '800',
    fontSize: 12.5,
    letterSpacing: 0.4,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.cardAlt,
    borderRadius: 14,
    padding: 4,
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10 },
  tabOn: { backgroundColor: colors.card },
  tabText: { color: colors.textDim, fontWeight: '700', fontSize: 13 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  pillText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  pillRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  code: {
    color: colors.gold,
    fontWeight: '900',
    fontSize: 28,
    letterSpacing: 4,
    textAlign: 'center',
  },
}));
