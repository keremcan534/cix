import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Art, type ArtName } from '@/components/Art';
import { EarnVerifyCard } from '@/components/earn-verify-card';
import { LeaveFoot } from '@/components/leave-foot';
import { Card, GradientButton, Header } from '@/components/ui';
import { AGENCIES } from '@/data/agency';
import { hostLevel } from '@/data/economy';
// usd: at the server's diamond value (Canlı ayarlar › diamonds_per_usd), not the compiled 1.000 💎 = $1.
import { liveRules, liveUsd as usd } from '@/lib/live/catalog-live';
import { diamondValueTl } from '@/lib/coins-bank';
import { userById } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { IS_DEMO } from '@/lib/build';
import { liveMode, oneOnOneOpen } from '@/lib/live';
import { useAutoMe } from '@/lib/live/auto-chat';
import { commissionLine, dashboardAgency, dashboardWeek, hostDashboard, levelPoints, withdrawalCount, type AgencyCommission } from '@/lib/host-center';
import { useLiveCallStats, useLiveHostBonus, useLiveWeek } from '@/lib/live/call-log';
import { bonusSteps, demoHostBonus, type HostBonus } from '@/lib/host-bonus';
import { WEEK_DAYS, type WeekDays } from '@/lib/week';
import { useLiveEarnings, useLiveLedger } from '@/lib/live/earnings';
import { diamondIncome, giftOfReason, ledgerTime, type LedgerEntry } from '@/lib/ledger-view';
import { refreshMyCommission, useMyAgencyCommission, useMyServerAgency } from '@/lib/live/me-stats';
import { agencyScreensHidden } from '@/lib/me-view';
import { useServerWithdrawals } from '@/lib/live/withdraw';
import { offersCashOut } from '@/lib/withdraw-rules';
import { RULES, pct } from '@/data/rules';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';
import { Icon3D } from '@/components/Icon3D';
import { MessageToolsCard } from '@/components/message-tools-card';
import { shown as inLang } from '@/lib/i18n';

/**
 * "Bu hafta": the app's week (owners, 24 Nov 2026), Monday 00:00 to Sunday 23:59:59, Türkiye time. Live: the
 * server's days (lib/live/call-log useLiveWeek), null until read (never the phone's tally); the demo lays its own
 * tally on the week.
 */
function useWeek(tally: number[]): WeekDays | null {
  const server = useLiveWeek(liveMode());
  return dashboardWeek(liveMode(), server, tally);
}
const NO_DAYS = [0, 0, 0, 0, 0, 0, 0];

/** Yayıncı haftalık bonusu: live, the server's (null until read: no card); the demo counts its own week. */
function useHostBonus(weekTotal: number, agency: boolean, held: boolean): HostBonus | null {
  const server = useLiveHostBonus(liveMode());
  return liveMode() ? server : demoHostBonus(weekTotal, agency, held);
}

const PERKS: { icon: string; art?: ArtName; title: string; text: string }[] = [
  { icon: '🎁', art: 'finans-hediyelerden-kazan', title: 'Hediyelerden kazan', text: 'Gelen her hediye elmasa dönüşür.' },
  { icon: '📹', art: 'finans-ucretli-aramalar', title: 'Ücretli aramalar', text: 'Görüntülü aramalarda dakika başı kazan.' },
  { icon: '🏦', art: 'finans-haftalik-odeme-banka', title: 'Haftalık ödeme', text: 'Elmaslarını banka hesabına çek.' },
];
/** Calls are promised as a way to earn only where this build has them (the demo's, or the server's: oneOnOneOpen). */
const perks = () => PERKS.filter((p) => p.art !== 'finans-ucretli-aramalar' || oneOnOneOpen());

/** The picture for an earning row by its source; other sources keep the emoji. */
const EARNING_ART: Partial<Record<string, ArtName>> = { Hediye: 'finans-hediyelerden-kazan', Arama: 'finans-ucretli-aramalar' };

export default function HostCenter() {
  const { isHost, becomeHost, me } = useApp();
  const { colors, gradientDeep } = useTheme();
  const styles = useStyles();
  // Live: a streamer the server already counts (as Ben shows this row) sees her dashboard, never the pitch.
  const auto = useAutoMe();

  if (!hostDashboard(liveMode(), isHost, auto?.tools)) {
    return (
      <SafeAreaView style={styles.safe}>
        <Header title="Yayıncı Merkezi" />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
          {/* The server may count her a streamer already (an agency, the centre): her message tools are here. */}
          <MessageToolsCard />
          <LinearGradient colors={gradientDeep} style={styles.hero}>
            <Icon3D name="mic" size={64} />
            <Text style={styles.heroTitle}>Yayıncı ol, kazanmaya başla</Text>
            <Text style={styles.heroText}>{oneOnOneOpen() ? 'Oda aç, sohbet et, hediyeler ve aramalardan elmas kazan.' : 'Oda aç, sohbet et, hediyelerden elmas kazan.'}</Text>
          </LinearGradient>
          {perks().map((p) => (
            <Card key={p.title} style={styles.perk}>
              {p.art ? <Art name={p.art} size={36} /> : <Text style={{ fontSize: 28 }}>{p.icon}</Text>}
              <View style={{ flex: 1 }}>
                <Text style={styles.perkTitle}>{p.title}</Text>
                <Text style={styles.dim}>{p.text}</Text>
              </View>
            </Card>
          ))}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Text style={styles.dim}>Şartlar: 18+, gerçek kişi doğrulaması</Text>
            <Ionicons
              name={me.verified ? 'checkmark-circle' : 'close-circle'}
              size={16}
              color={me.verified ? colors.green : colors.textDim}
              accessibilityLabel={me.verified ? 'Doğrulandı' : 'Doğrulanmadı'}
            />
          </View>
          <GradientButton
            title="Yayıncı başvurusu yap"
            icon="mic"
            onPress={() => {
              if (me.verified) return becomeHost();
              // 18+ and real-person checks are a payout requirement, so a store build never skips them.
              if (!IS_DEMO)
                return showAlert('Doğrulama gerekli', 'Yayıncı olmak için önce gerçek kişi doğrulamasını (canlı selfie) tamamlamalısın; kazancını çekmek için de bu doğrulama istenebilir. Ben › Kimlik Doğrulamam’da.', [
                  { text: 'Vazgeç', style: 'cancel' },
                  { text: 'Doğrulamaya git', onPress: () => router.push('/kimlik-dogrulama') },
                ]);
              showAlert('Doğrulama gerekli', 'Yayıncı olmak için önce gerçek kişi doğrulaması yapmalısın. Bu demo sürümünde başvurun yine de onaylandı.');
              becomeHost();
            }}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return <Dashboard />;
}

function Dashboard() {
  const app = useApp();
  const { totalDiamonds, charmXp, weekly, earnings, agencyId, withdrawals, me } = app;
  // Live mode: the server's balance and its two parts (summed over every lock), the store's until it answers.
  const live = liveMode();
  const server = useLiveEarnings();
  const fromServer = live && server.status === 'ready';
  const diamonds = fromServer ? server.diamonds : app.diamonds;
  const free = fromServer ? server.withdrawable : app.withdrawableDiamonds;
  const locked = fromServer ? server.locked : app.lockedDiamonds;
  // Men's accounts don't take money out (server streamer-rule.mjs).
  const withdrawState = useServerWithdrawals();
  const cashOut = offersCashOut(live, withdrawState);
  // Live: the server's requests (null until read); the phone's demo list stays empty in a live build.
  const requests = withdrawalCount(live, withdrawState, withdrawals.length);
  // The join window runs from sign-up; once it has passed the host is already on the management account.
  const [joinedDays] = useState(() => (me.joinedAt ? Math.floor((Date.now() - new Date(me.joinedAt).getTime()) / 86_400_000) : 0));
  const joinDaysLeft = Math.max(0, RULES.hostAgencyJoinDays - joinedDays);
  // Live: the diamonds received in gifts as the server counts them (the same on every phone), not this phone's tally.
  const points = levelPoints(live, charmXp, totalDiamonds);
  const { current, next } = hostLevel(points);
  const progress = next ? (points - current.min) / (next.min - current.min) : 1;
  const week = useWeek(weekly);
  const days = week?.days ?? NO_DAYS;
  const max = Math.max(...days, 1);
  const weekTotal = days.reduce((a, b) => a + b, 0);
  // Live: my agency as the server has it (as Ben's pill), undefined while it is read; the demo's sample agency otherwise.
  const serverAgency = useMyServerAgency(live);
  const agency = dashboardAgency(live, serverAgency, AGENCIES.find((a) => a.id === agencyId));
  // Live: my agency's rate this week as the server has it (its weekly level); none from an older server, never a compiled 40%.
  const serverCommission = useMyAgencyCommission(live);
  const rateNow = commissionLine(live, serverCommission, RULES.agencyCommission, 0);
  // A woman who streams for an agency sees none of its screens (/ajans takes her home): live, its card links nowhere.
  const agencyOpens = !live || !agencyScreensHidden(me.gender, serverAgency?.role);
  const bonus = useHostBonus(weekTotal, !!agency, joinDaysLeft === 0);
  // Son kazançlar, live: the server's wallet rows (as Gelir), not the phone's record of balance changes.
  const history = useLiveLedger(live);
  const income = live ? diamondIncome(history.rows).slice(0, 15) : [];
  const { colors, semantic, gradient } = useTheme();
  const styles = useStyles();

  // Otomatik Mesajlarım and Mesaj Performansım: a woman streamer the server says may use them (as MessageToolsCard).
  const tools = !!useAutoMe()?.tools;
  // The agency box: what the agency card said (its rule, or the days left to join one), with the way on.
  const agencyInfo = () =>
    showAlert(
      agency ? `🏢 Ajans: ${agency.name}` : 'Ajanssız yayıncı',
      agency
        ? `${RULES.agencyHostInactiveDays} gün çevrimiçi olmazsan ajanstan düşersin. Döndüğünde ${RULES.hostAgencyJoinDays} gün içinde bir ajansa katılabilirsin; katılmazsan yönetim yayıncısı olursun. Kazancın etkilenmez.`
        : `Kayıttan itibaren ${RULES.hostAgencyJoinDays} gün içinde bir ajansa katılmazsan yönetim hesabına (platform) bağlanırsın: kazancını almaya ve para çekmeye sorunsuz devam edersin, sadece senin üzerinden ajans komisyonu oluşmaz. ${joinDaysLeft > 0 ? `Kalan süre: ${joinDaysLeft} gün.` : 'Bu süre doldu: yönetim yayıncısısın. Bir ajansa artık kodla katılamazsın, yalnız ajansın ve merkezin onayladığı transfer talebiyle geçebilirsin.'}`,
      [
        { text: 'Kapat', style: 'cancel' },
        // Joining is Ben › Yayıncı ol only (owners, 29 Nov 2026); a streamer past her days still asks for a transfer.
        ...(agency && agencyOpens ? [{ text: 'Ajansa git', onPress: () => router.push('/ajans') }] : []),
        ...(!agency && joinDaysLeft <= 0 ? [{ text: 'Transfer talebi oluştur', onPress: () => router.push('/ajans') }] : []),
      ],
    );

  const exchange = () =>
    // Diamonds turn into coins only in the main Coins Bank account (lib/coins-bank); hosts cash out instead.
    // Only the withdrawable part: locked diamonds (lib/diamond-locks) wait for their lock.
    showAlert('Anında bozdur', `Coins Bank çekilebilir elmasını resmi değerinden hemen öder: ${free.toLocaleString('tr-TR')} elmas ≈ ${Math.floor(diamondValueTl(free, liveRules())).toLocaleString('tr-TR')} TL. Senden ücret kesilmez.${locked > 0 ? `\n\n${locked.toLocaleString('tr-TR')} elmasın kilidi henüz açılmadı.` : ''}`, [
      { text: 'Kapat', style: 'cancel' },
      { text: "Coins Bank'a git", onPress: () => router.push('/coins-bank') },
    ]);

  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Yayıncı Merkezi" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {live && server.verify && <EarnVerifyCard v={server.verify} />}
        <LinearGradient colors={['#0EA5E9', '#D02E78']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.balance}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.balanceLabel}>Elmas bakiyesi</Text>
              <Text style={styles.balanceN} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
                💎 {diamonds.toLocaleString('tr-TR')}
              </Text>
              <Text style={styles.balanceLabel}>≈ {usd(diamonds)}</Text>
            </View>
            {/* Otomatik Mesajlarım, Mesaj Performansım and the agency card, as small boxes (owners, 21 Dec 2026). */}
            <View style={styles.boxes}>
              {tools && (
                <Pressable style={styles.box} onPress={() => router.push('/yayinci/mesajlar')} accessibilityRole="button" accessibilityLabel="Otomatik Mesajlarım">
                  <Ionicons name="chatbubbles-outline" size={19} color="#fff" />
                  <Text style={styles.boxText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                    Mesajlar
                  </Text>
                </Pressable>
              )}
              {tools && (
                <Pressable style={styles.box} onPress={() => router.push('/yayinci/performans')} accessibilityRole="button" accessibilityLabel="Mesaj Performansım">
                  <Ionicons name="stats-chart-outline" size={19} color="#fff" />
                  <Text style={styles.boxText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                    Performans
                  </Text>
                </Pressable>
              )}
              {agency !== undefined && (
                <Pressable style={[styles.box, { borderColor: agency ? colors.green : colors.gold }]} onPress={agencyInfo} accessibilityRole="button" accessibilityLabel={agency ? `Ajans: ${agency.name}` : 'Ajanssız yayıncı'}>
                  <Ionicons name="business-outline" size={19} color="#fff" />
                  <Text style={styles.boxText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                    {agency ? 'Ajans' : 'Ajanssız'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
          <View style={styles.balanceSplit}>
            <View style={styles.balancePart}>
              <Ionicons name="lock-open" size={13} color="#fff" />
              <Text style={styles.balancePartText}>{cashOut ? 'Çekilebilir' : 'Kullanılabilir'} {free.toLocaleString('tr-TR')}</Text>
            </View>
            <View style={styles.balancePart}>
              <Ionicons name="lock-closed" size={13} color="#fff" />
              <Text style={styles.balancePartText}>Kilitli {locked.toLocaleString('tr-TR')}</Text>
            </View>
          </View>
          {cashOut && (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Pressable style={styles.balanceBtn} onPress={() => router.push('/yayinci/cek')}>
                <Ionicons name="cash-outline" size={18} color="#fff" />
                <Text style={styles.balanceBtnText}>Para çek</Text>
              </Pressable>
              {/* Live: /coins-bank is the server's Coins Bank, where the diamonds are sold to a bank. */}
              <Pressable style={styles.balanceBtn} onPress={exchange}>
                <Ionicons name="flash-outline" size={18} color="#fff" />
                <Text style={styles.balanceBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  Anında bozdur
                </Text>
              </Pressable>
            </View>
          )}
        </LinearGradient>

        <Card style={{ gap: 10 }}>
          <View style={styles.rowBetween}>
            <Text style={[styles.cardTitle, { flex: 1, marginRight: 8 }]}>
              Yayıncı seviyesi: Lv.{current.level} {current.name}
            </Text>
            <Text style={[styles.dim, { flexShrink: 0 }]}>{points.toLocaleString('tr-TR')} 💎</Text>
          </View>
          <View style={styles.track}>
            <LinearGradient colors={gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${progress * 100}%` }]} />
          </View>
          <Text style={styles.dim}>
            {next ? `Lv.${next.level} ${next.name} için ${(next.min - points).toLocaleString('tr-TR')} elmas kaldı` : 'En yüksek seviyedesin 🎉'}
          </Text>
        </Card>

        <Card style={{ gap: 12 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Bu hafta</Text>
            <Text style={{ color: semantic.diamondText, fontWeight: '700' }}>💎 {week ? weekTotal.toLocaleString('tr-TR') : '—'}</Text>
          </View>
          {/* Live: the server's days only; until they come, no chart (never the phone's own tally). */}
          {!week ? (
            <Text style={styles.dim}>Bu haftanın kazancı yükleniyor…</Text>
          ) : (
          <View style={styles.chart}>
            {week.days.map((v, i) => (
              <View key={i} style={styles.barCol}>
                <Text style={styles.barValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                  {v >= 1000 ? `${(v / 1000).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}k` : v}
                </Text>
                <View style={[styles.bar, { height: Math.max(4, (v / max) * 110) }, i === week.today && { backgroundColor: semantic.action }]} />
                <Text style={styles.barLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {i === week.today ? 'Bugün' : WEEK_DAYS[i]}
                </Text>
              </View>
            ))}
          </View>
          )}
        </Card>

        {bonus?.on && <BonusCard b={bonus} joinDaysLeft={joinDaysLeft} unverified={server.verify?.blocked === true} />}

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Stat label="Bugünkü kazanç" value={week ? `💎 ${week.days[week.today].toLocaleString('tr-TR')}` : '—'} />
          <Stat label="Para çekme" value={requests === null ? '—' : `${requests} talep`} />
        </View>

        {agency && (
        <Pressable onPress={() => router.push('/ajans')} disabled={!agencyOpens}>
          <Card style={styles.perk}>
            <Text style={{ fontSize: 28 }}>{agency.logo}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.perkTitle}>{agency.name}</Text>
              <Text style={styles.dim}>
                {rateNow
                  ? `Ajansa ${rateNow.name ? `${rateNow.name} seviyesiyle ` : ''}${pct(rateNow.rate)} komisyon ayrıca ödenir — senden kesilmez`
                  : 'Ajans komisyonu ayrıca ödenir — senden kesilmez'}
              </Text>
            </View>
            {agencyOpens && <Ionicons name="chevron-forward" size={18} color={colors.textDim} />}
          </Card>
        </Pressable>
        )}

        <Analytics week={week} hasAgency={live ? !!agency : !!agencyId} commission={serverCommission} />

        <Card style={{ gap: 4 }}>
          <Text style={[styles.cardTitle, { marginBottom: 6 }]}>Son kazançlar</Text>
          {live ? (
            history.status === 'error' && history.rows.length === 0 ? (
              <Text style={styles.dim} onPress={history.reload}>
                Kazançların sunucudan okunamadı. Yeniden denemek için dokun.
              </Text>
            ) : history.status !== 'ready' && history.rows.length === 0 ? (
              <Text style={styles.dim}>Yükleniyor…</Text>
            ) : income.length === 0 ? (
              <Text style={styles.dim}>{oneOnOneOpen() ? 'Henüz kazanç yok. Bir oda aç veya aramayı bekle — gelen hediyeler burada görünür.' : 'Henüz kazanç yok. Bir oda aç — gelen hediyeler burada görünür.'}</Text>
            ) : (
              income.map((e) => <ServerEarning key={e.id} e={e} />)
            )
          ) : earnings.length === 0 ? (
            <Text style={styles.dim}>{oneOnOneOpen() ? 'Henüz kazanç yok. Bir oda aç veya aramayı bekle — gelen hediyeler burada görünür.' : 'Henüz kazanç yok. Bir oda aç — gelen hediyeler burada görünür.'}</Text>
          ) : (
            earnings.slice(0, 15).map((e) => (
              <View key={e.id} style={styles.earning}>
                {EARNING_ART[e.source] ? <Art name={EARNING_ART[e.source]!} size={23} /> : <Text style={{ fontSize: 18 }}>⭐</Text>}
                <Text style={{ color: colors.text, flex: 1 }}>
                  {inLang(e.source)}
                  {e.fromId ? ` · ${userById(e.fromId).name}` : ''}
                </Text>
                <Text style={styles.dim}>{e.time}</Text>
                <Text style={{ color: semantic.diamondText, fontWeight: '700', width: 70, textAlign: 'right' }}>+{e.amount}</Text>
              </View>
            ))
          )}
        </Card>

        <GradientButton title="Yayın aç" icon="radio" onPress={() => router.push('/oda/yeni')} />
        {/* Her agency's screens are closed to her, so the way to ask to leave is here, last and small. */}
        {agency && !agencyOpens && <LeaveFoot onLeft={() => void refreshMyCommission().catch(() => {})} />}
      </ScrollView>
    </SafeAreaView>
  );
}

/** One of the server's wallet rows that brought diamonds (Son kazançlar, live): the gift and who sent it, or the reason. */
function ServerEarning({ e }: { e: LedgerEntry }) {
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  const gift = giftOfReason(e.reason);
  return (
    <View style={styles.earning}>
      {gift ? <Art name="finans-hediyelerden-kazan" size={23} /> : <Text style={{ fontSize: 18 }}>⭐</Text>}
      <Text style={{ color: colors.text, flex: 1 }} numberOfLines={1}>
        {gift ? `Hediye · ${e.counterparty ? userById(e.counterparty).name : 'Similar Club'}` : e.shown}
      </Text>
      <Text style={styles.dim}>{ledgerTime(e.createdAt)}</Text>
      <Text style={{ color: semantic.diamondText, fontWeight: '700', width: 70, textAlign: 'right' }}>+{e.amount.toLocaleString('tr-TR')}</Text>
    </View>
  );
}

/**
 * Yayıncı analizi. Live: only what the server counts (its week, its paid calls); the phone's earning rows (balance
 * changes it happened to see, with no sender) are left out. `week` null: the server's week is not read yet.
 */
function Analytics({ week, hasAgency, commission: serverCommission }: { week: WeekDays | null; hasAgency: boolean; commission: AgencyCommission | null }) {
  const { earnings, weekly } = useApp();
  const { colors } = useTheme();
  const styles = useStyles();
  const sum = (src: string) => earnings.filter((e) => e.source === src).reduce((x, e) => x + e.amount, 0);
  // Live: this week's paid calls and matches from the server (lib/live/call-log). Their diamonds reached this phone
  // as diamonds like a gift's, so they come out of the gift figure instead of being counted twice.
  const live = liveMode();
  const server = useLiveCallStats(live && oneOnOneOpen());
  if (!week)
    return (
      <Card style={{ gap: 8 }}>
        <View style={styles.titleRow}>
          <Art name="finans-yayinci-analizi" size={20} />
          <Text style={styles.cardTitle}>Yayıncı analizi (bu hafta)</Text>
        </View>
        <Text style={styles.dim}>Bu haftanın rakamları yükleniyor…</Text>
      </Card>
    );
  const serverCalls = live ? (server?.diamonds ?? 0) : 0;
  // Live: the server's week holds every diamond of the week (gifts, paid minutes, assistant shares): less the calls.
  const gifts = live ? Math.max(0, week.days.reduce((a, b) => a + b, 0) - serverCalls) : Math.max(0, sum('Hediye') + weekly.slice(0, 6).reduce((a, b) => a + b, 0) - serverCalls);
  // Live: no such figures on the server for this card; the phone's rows are not shown as earnings.
  const ownerBonus = live ? 0 : sum('Oda sahibi bonusu');
  const familyBonus = live ? 0 : sum('Aile bonusu');
  const callBonus = live ? serverCalls : sum('Arama bonusu') + sum('Arama');
  const net = gifts + ownerBonus + familyBonus + callBonus;
  // Live: at the server's rate for my agency this week (none without it); the demo: the app's own.
  const commission = hasAgency ? commissionLine(live, serverCommission, RULES.agencyCommission, gifts) : null;
  // Only figures the app actually records: this week's daily diamonds and the earning rows. Stream time and
  // audience numbers need the server's room logs, so they are left out rather than estimated.
  const fmt = (n: number) => n.toLocaleString('tr-TR');
  const weekTotal = week.days.reduce((a, b) => a + b, 0);
  const activeDays = week.days.filter((v) => v > 0).length;
  const best = week.days.reduce((bi, v, i) => (v > week.days[bi] ? i : bi), 0);
  const giftRows = earnings.filter((e) => e.source === 'Hediye');
  const senders = new Set(giftRows.map((e) => e.fromId).filter(Boolean)).size;
  const calls = live ? (server?.calls ?? 0) : earnings.filter((e) => e.source === 'Arama').length;
  const metrics = [
    ['Aktif gün', `${activeDays} / ${week.today + 1}`],
    ['En iyi gün', week.days[best] > 0 ? `${best === week.today ? 'Bugün' : WEEK_DAYS[best]} · ${fmt(week.days[best])}` : '—'],
    ['Günlük ortalama', `${fmt(Math.round(weekTotal / (week.today + 1)))} elmas`],
    // Live: the phone's rows carry no sender or gift, so these two are the demo's only.
    ...(live ? [] : [['Hediye gönderen', fmt(senders)], ['Gelen hediye', fmt(giftRows.reduce((n, e) => n + (e.gift?.count ?? 1), 0))]]),
    ...(oneOnOneOpen() ? [['Ücretli arama', fmt(calls)]] : []),
  ];
  return (
    <Card style={{ gap: 8 }}>
      <View style={styles.titleRow}>
        <Art name="finans-yayinci-analizi" size={20} />
        <Text style={styles.cardTitle}>Yayıncı analizi (bu hafta)</Text>
      </View>
      {weekTotal === 0 && (live || earnings.length === 0) && <Text style={styles.dim}>Bu hafta henüz kazanç yok. Oda açıp hediye aldığında rakamlar burada güncellenir.</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {metrics.map(([l, v]) => (
          <View key={l} style={styles.metric}>
            <Text style={styles.dim}>{l}</Text>
            <Text style={{ color: colors.text, fontWeight: '800' }}>{v}</Text>
          </View>
        ))}
      </View>
      <Text style={[styles.cardTitle, { fontSize: 14, marginTop: 4 }]}>Kazanç dökümü</Text>
      <Line label="Brüt hediye değeri" value={`💎 ${gifts.toLocaleString('tr-TR')}`} />
      {/* Oda sahibi bonusu: none now (owners, 25 Nov 2026); an older record of one still shows. */}
      {!live && (RULES.roomOwnerBonus > 0 || ownerBonus > 0) && <Line label={`Oda sahibi bonusu (${pct(RULES.roomOwnerBonus)})`} value={`+ ${ownerBonus.toLocaleString('tr-TR')}`} />}
      {!live && <Line label="Aile bonusu" value={`+ ${familyBonus.toLocaleString('tr-TR')}`} />}
      {oneOnOneOpen() && <Line label="Arama kazancı / bonusu" value={`+ ${callBonus.toLocaleString('tr-TR')}`} />}
      <Line label="Net hak edişin" value={`💎 ${net.toLocaleString('tr-TR')} · ${usd(net)}`} bold />
      {commission && <Line label={`Ajans komisyonu (${pct(commission.rate)}, ayrıca ödenir)`} value={`${commission.amount.toLocaleString('tr-TR')} · ${usd(commission.amount)}`} dim />}
      <Text style={styles.dim}>
        {liveRules().diamondsPerUsd.toLocaleString('tr-TR')} elmas = 1 USD. Komisyon ve bonuslar senin kazancından kesilmez; iade edilen işlemler dökümden çıkarılır.
      </Text>
    </Card>
  );
}

function Line({ label, value, bold, dim }: { label: string; value: string; bold?: boolean; dim?: boolean }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.rowBetween}>
      <Text style={[styles.dim, { flex: 1, marginRight: 8 }, bold && { color: colors.text, fontWeight: '800' }]}>{label}</Text>
      <Text style={{ color: dim ? colors.textDim : bold ? colors.green : colors.text, fontWeight: bold ? '800' : '600', flexShrink: 0, textAlign: 'right' }}>{value}</Text>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Card style={{ flex: 1, gap: 4 }}>
      <Text style={styles.dim}>{label}</Text>
      <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
    </Card>
  );
}

// The hero and balance cards are colored gradients in both schemes, so the white on them stays.
const n = (x: number) => x.toLocaleString('tr-TR');
/**
 * Haftalık bonus: this week's earnings, the bonus reached and what the next tier needs. Paid every Monday 00:00 to
 * agency streamers and yönetim yayıncıları, in diamonds, with a SimilarClub Sistem notice (server/api/host-bonus.mjs).
 */
/** `unverified`: her earnings wait for the gender check (lib/earn-verify), and so does the bonus. */
function BonusCard({ b, joinDaysLeft, unverified }: { b: HostBonus; joinDaysLeft: number; unverified: boolean }) {
  const { colors, semantic, gradient } = useTheme();
  const styles = useStyles();
  // Bonus tablosu is open from the start; the arrow closes it (owners, 21 Dec 2026).
  const [open, setOpen] = useState(true);
  const usd = (d: number) => (d / b.perUsd).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
  return (
    <Card style={{ gap: 10 }}>
      <View style={styles.rowBetween}>
        <Text style={[styles.cardTitle, { flex: 1, marginRight: 8 }]}>🎁 Haftalık bonus</Text>
        {b.eligible && (
          <Text style={{ color: semantic.diamondText, fontWeight: '800', flexShrink: 0 }} numberOfLines={1}>
            {b.tier ? `💎 ${n(b.tier.bonus)}` : 'Baremin altında'}
          </Text>
        )}
      </View>
      {b.eligible ? (
        <>
          <BonusBar b={b} />
          <Text style={styles.dim}>Hafta Pazar 23:59’da kapanır; bonus Pazartesi 00:00’da elmas olarak yüklenir ve SimilarClub Sistem’den bildirilir.{b.kind === 'agency' ? ' Bonustan ajans komisyonu kesilmez.' : ''}</Text>
          {b.last && <Text style={styles.dim}>{b.last.reversed ? `Geçen haftanın bonusu (${n(b.last.bonus)} elmas) geri alındı.` : `Geçen hafta ${n(b.last.bonus)} elmas bonus aldın.`}</Text>}
        </>
      ) : (
        <Text style={styles.dim}>
          {unverified
            ? 'Haftalık bonus, cinsiyet doğrulaman tamamlanınca verilir. Doğrulanmadan yazılmayan kazancın bonusa sayılmaz.'
            : joinDaysLeft > 0
            ? `Haftalık bonus ajansa bağlı yayıncılara ve yönetim yayıncılarına verilir. Bir ajansa katıldığında ya da ${joinDaysLeft} gün sonra yönetim yayıncısı olduğunda bonus başlar; haftalık kazancına göre her Pazartesi elmas olarak hesabına yüklenir.`
            : 'Haftalık bonus ajansa bağlı yayıncılara ve yönetim yayıncılarına verilir; haftalık kazancına göre her Pazartesi elmas olarak hesabına yüklenir.'}
        </Text>
      )}
      <Text style={styles.dim}>
        Bonus alabilmek için hafta içinde (Pazartesi 00:00 – Pazar 23:59, Türkiye saati) en az {n(b.min)} elmas ({usd(b.min)}) kazanmalısın.
      </Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} hitSlop={6} style={[styles.rowBetween, { minHeight: 44 }]}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>Bonus tablosu</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textDim} />
      </Pressable>
      {open && (
        <View>
          {[{ from: 0, bonus: 0 }, ...b.tiers].map((t, i) => {
            const next = b.tiers[i];
            const mine = b.eligible && b.earned >= t.from && (!next || b.earned < next.from);
            return (
              <View key={t.from} style={{ flexDirection: 'row', gap: 8, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 10, backgroundColor: mine ? colors.cardAlt : 'transparent' }}>
                <Text style={{ flex: 1.6, color: colors.text, fontSize: 12.5, fontWeight: mine ? '800' : '500' }}>{next ? `${n(t.from)} – ${n(next.from - 1)}` : `${n(t.from)} ve üstü`}</Text>
                <Text style={{ flex: 1, color: semantic.diamondText, fontSize: 12.5, fontWeight: '700', textAlign: 'right' }}>{n(t.bonus)}</Text>
                <Text style={{ width: 62, color: colors.textDim, fontSize: 12.5, textAlign: 'right' }}>{usd(t.bonus)}</Text>
              </View>
            );
          })}
        </View>
      )}
    </Card>
  );
}

/** A tier's threshold, short enough for a segment: 10 bin, 140 bin, 1 milyon, 2,5 milyon. */
function TierLabel({ v, style }: { v: number; style: object }) {
  if (v >= 1_000_000) {
    const m = (v / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
    return <Text style={style} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{m} milyon</Text>;
  }
  const k = (v / 1_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
  return <Text style={style} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{k} bin</Text>;
}

/**
 * Haftalık bonus's filling bar (owners, 21 Dec 2026, after the agency's commission bar): the server's tiers as segments
 * that fill with this week's diamonds, the reached one lit, five around the one filling now (lib/host-bonus bonusSteps).
 */
function BonusBar({ b }: { b: HostBonus }) {
  const { colors, semantic, gradient } = useTheme();
  const styles = useStyles();
  const steps = bonusSteps(b.earned, b.tiers);
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.rowBetween}>
        <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', flex: 1, marginRight: 8 }} numberOfLines={1}>
          Bu hafta {n(b.earned)} 💎
        </Text>
        <Text style={[styles.dim, { flexShrink: 0 }]} numberOfLines={1}>
          {b.tier ? `Barem: ${n(b.tier.from)}` : ''}
        </Text>
      </View>
      <View style={styles.steps} accessibilityLabel={b.next ? `${n(b.next.from)} baremi için ${n(b.next.left)} elmas kaldı` : 'En yüksek baremdesin'}>
        {steps.map((s) => (
          <View key={s.from} style={styles.stepCell}>
            <View style={[styles.stepTrack, s.current && styles.stepOn]}>
              {s.fill > 0 && (
                <LinearGradient colors={gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.stepFill, { width: `${s.fill * 100}%`, opacity: s.current || !s.reached ? 1 : 0.6 }]} />
              )}
            </View>
            <TierLabel v={s.from} style={[styles.stepFrom, s.current && { color: colors.text, fontWeight: '800' }]} />
            <Text style={[styles.stepBonus, { color: s.reached ? semantic.diamondText : colors.textDim }, s.current && { fontWeight: '800' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              💎{n(s.bonus)}
            </Text>
          </View>
        ))}
      </View>
      <Text style={styles.dim}>
        {b.next ? `${n(b.next.from)} baremi için ${n(b.next.left)} elmas kaldı · bonus ${n(b.next.bonus)} elmas` : 'En yüksek baremdesin 🎉'}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  hero: { borderRadius: 20, padding: 24, alignItems: 'center', gap: 8 },
  heroTitle: { color: '#fff', fontSize: 22, fontWeight: '800', textAlign: 'center' },
  heroText: { color: 'rgba(255,255,255,0.9)', textAlign: 'center' },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  perkTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  dim: { color: colors.textDim, fontSize: 13 },
  balance: { borderRadius: 20, padding: 20, gap: 2 },
  balanceLabel: { color: 'rgba(255,255,255,0.85)' },
  balanceN: { color: '#fff', fontSize: 34, fontWeight: '900' },
  balanceBtn: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 999, paddingVertical: 10, paddingHorizontal: 4 },
  balanceBtnText: { color: '#fff', fontWeight: '700', flexShrink: 1 },
  balanceSplit: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  balancePart: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(4,22,29,0.22)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, maxWidth: '100%' },
  balancePartText: { color: '#fff', fontSize: 12, fontWeight: '700', flexShrink: 1 },
  boxes: { flexDirection: 'row', gap: 6, flexShrink: 0 },
  box: { width: 56, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 3, backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  boxText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.cardAlt, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 150 },
  barCol: { alignItems: 'center', gap: 4, flex: 1 },
  bar: { width: 18, borderRadius: 6, backgroundColor: colors.primary },
  barValue: { color: colors.textDim, fontSize: 10 },
  barLabel: { color: colors.textDim, fontSize: 11 },
  metric: { flexBasis: '30%', flexGrow: 1, backgroundColor: colors.cardAlt, borderRadius: 12, padding: 8, gap: 2 },
  earning: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  steps: { flexDirection: 'row', gap: 4 },
  stepCell: { flex: 1, alignItems: 'center', gap: 3, minWidth: 0 },
  stepTrack: { alignSelf: 'stretch', height: 8, borderRadius: 4, backgroundColor: colors.cardAlt, overflow: 'hidden' },
  stepOn: { height: 10, boxShadow: `0 0 8px ${colors.primary}` },
  stepFill: { height: '100%', borderRadius: 4 },
  stepFrom: { color: colors.textDim, fontSize: 11, fontWeight: '600' },
  stepBonus: { fontSize: 10.5, fontWeight: '600' },
}));
