import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/text';
import { Button, Card, GradientButton, Header, StateIcon, TextLink } from '@/components/ui';
import { AGENCIES, AGENCY_EVENTS, ROLE_LABEL, agencyByCode } from '@/data/agency';
import { agenciesOwnedBy, myApplications, useAgencyApps } from '@/lib/agency-apps';
import { showAlert } from '@/lib/alert';
import { CONTACT_TITLE, contactRefusal } from '@/lib/contact-filter';
import { RULES, pct, usd } from '@/data/rules';
import { NetworkHub } from '@/components/agency-net-hub';
import { apiEnabled } from '@/lib/api';
import { raw, shown } from '@/lib/i18n';
import { useMyServerAgency } from '@/lib/live/me-stats';
import { agencyScreensHidden } from '@/lib/me-view';
import { useApp } from '@/store';
import { colors, tonedSheet } from '@/theme';
import { BrandLoader } from '@/components/fx/brand-loader';

export default function AgencyHub() {
  // The Ajans Başvurusu banner opens /ajans?basvuru=1: only the application. An older app ignores the parameter.
  const apply = useLocalSearchParams<{ basvuru?: string }>().basvuru === '1';
  // With our server the agency network is the server's (hierarchy, commission, approvals); the local prototype
  // below stays for builds without a server address.
  return apiEnabled() ? <LiveAgencyHub apply={apply} /> : <LocalAgencyHub apply={apply} />;
}

/** A woman who streams for an agency sees none of its screens (owners, 25 Nov 2026): a link here takes her home. */
function LiveAgencyHub({ apply }: { apply: boolean }) {
  const { me } = useApp();
  const mine = useMyServerAgency(true);
  if (agencyScreensHidden(me.gender, mine?.role)) return <Redirect href="/" />;
  return <NetworkHub apply={apply} />;
}

function LocalAgencyHub({ apply }: { apply: boolean }) {
  const { agencyId, agencyRole, ownedAgency, pendingAgency, me } = useApp();
  if (agencyRole === 'owner' || agencyRole === 'assistant') return <OwnerEntry />;
  if (agencyId && agencyScreensHidden(me.gender, 'member')) return <Redirect href="/" />;
  // An agency id the app doesn't know (an old save) shows the join screen instead of an empty member view.
  if (agencyId && AGENCIES.some((x) => x.id === agencyId)) return <MemberView />;
  if (pendingAgency || ownedAgency?.status === 'İnceleniyor') return <Pending />;
  return <JoinOrCreate apply={apply} />;
}

function Pending() {
  const { pendingAgency, ownedAgency } = useApp();
  const a = AGENCIES.find((x) => x.id === pendingAgency);
  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Ajans" />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
        <BrandLoader size={36} />
        <Text style={styles.title}>{a ? `${a.name} başvurunu inceliyor` : `${ownedAgency?.name} ajans başvurun inceleniyor`}</Text>
        <Text style={[styles.dim, { textAlign: 'center' }]}>Sonuç bildirim olarak gelecek. Ret durumunda gerekçe gösterilir ve itiraz edebilirsin. (Demo: birkaç saniye)</Text>
      </View>
    </SafeAreaView>
  );
}

/** Joining, or (from the banner) only the agency application: never both on one screen (owners, 29 Nov 2026). */
function JoinOrCreate({ apply }: { apply: boolean }) {
  const { joinAgency, isHost } = useApp();
  const mode = apply ? 'create' : 'join';
  const [code, setCode] = useState('');
  const [accepted, setAccepted] = useState(false);
  const preview = agencyByCode(code);

  const join = () => {
    if (!isHost) return showAlert('Önce yayıncı ol', 'Ajansa katılmak için yayıncı başvurusu yapmalısın.', [{ text: 'Tamam' }, { text: 'Yayıncı Merkezi', onPress: () => router.push('/yayinci') }]);
    if (!preview) return showAlert('Geçersiz kod', 'Bu koda ait bir ajans bulunamadı.');
    if (!accepted) return showAlert('Şartları onayla', 'Katılmadan önce üyelik şartlarını okuyup onaylaman gerekiyor.');
    const err = joinAgency(code);
    if (err) showAlert('Katılım başarısız', err);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <Header title={apply ? 'Ajans başvurusu' : 'Ajans'} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        {mode === 'join' ? (
          <>
            <Card style={{ gap: 10 }}>
              <Text style={styles.title}>Davet koduyla katıl</Text>
              <TextInput value={code} onChangeText={(t) => setCode(t.toUpperCase())} placeholder="Örn. STAR01" placeholderTextColor={colors.textDim} autoCapitalize="characters" style={styles.input} />
              {code.length >= 4 && !preview && <Text style={{ color: colors.red }}>Bu koda ait ajans yok.</Text>}
              {preview && (
                <View style={styles.preview}>
                  <Text style={{ fontSize: 30 }}>{preview.logo}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title}>{preview.name}</Text>
                    <Text style={styles.dim}>
                      Sahibi {preview.owner} · {preview.hosts} yayıncı · Kuruluş {preview.founded}
                    </Text>
                    <Text style={[styles.dim, preview.status !== 'active' && { color: colors.red }]}>{preview.status === 'active' ? `Ajans komisyonu ${pct(RULES.agencyCommission)} · yayıncı kazancından kesilmez` : 'Bu ajans kapalı — yeni üye kabul etmiyor'}</Text>
                  </View>
                </View>
              )}
              {preview && (
                <View style={{ gap: 6 }}>
                  <Text style={styles.label}>Üyelik şartları</Text>
                  {preview.terms.map((t) => (
                    <Text key={t} style={styles.dim}>
                      • {t}
                    </Text>
                  ))}
                  <Pressable style={styles.check} onPress={() => setAccepted((v) => !v)}>
                    <Ionicons name={accepted ? 'checkbox' : 'square-outline'} size={22} color={accepted ? colors.primaryText : colors.textDim} />
                    <Text style={{ color: '#fff', flex: 1 }}>Şartları okudum ve kabul ediyorum</Text>
                  </Pressable>
                </View>
              )}
              <GradientButton title="Başvur" onPress={join} />
            </Card>
            <Text style={styles.section}>Ajanslar</Text>
            {AGENCIES.map((a) => (
              <Pressable key={a.id} onPress={() => setCode(a.code)}>
                <Card style={styles.row}>
                  <Text style={{ fontSize: 30 }}>{a.logo}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title}>{a.name}</Text>
                    <Text style={styles.dim}>
                      {a.status === 'active' ? `${a.hosts} yayıncı · ${a.code}` : 'Kapalı'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
                </Card>
              </Pressable>
            ))}
          </>
        ) : (
          <ApplyCard />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Entry to the agency application flow (form, then status tracking). */
function ApplyCard() {
  useAgencyApps();
  const mine = myApplications('me').find((a) => a.status !== 'Taslak') ?? myApplications('me')[0];
  return (
    <Card style={{ gap: 10 }}>
      <Text style={styles.title}>Ajans kur</Text>
      <Text style={styles.dim}>Başvurun Similar Club ekibi tarafından değerlendirilir. Onaylanınca ajans kimliğin oluşur; sözleşme, komisyon ve Coins Bank adımlarından sonra ödeme yetkin açılır. Vergi numarası gerekmez.</Text>
      {mine && (
        <View style={styles.preview}>
          <Ionicons name="document-text" size={26} color={colors.primaryText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{mine.form.agencyName || 'Taslak başvuru'}</Text>
            <Text style={styles.dim}>
              {mine.number !== '—' ? `${mine.number} · ` : ''}
              {shown(mine.status)}
            </Text>
          </View>
        </View>
      )}
      <Button title={mine ? (mine.status === 'Taslak' ? 'Taslağa devam et' : 'Başvurumu takip et') : 'Ajans başvurusu yap'} icon={mine ? 'eye' : 'create'} onPress={() => router.push('/ajans/basvuru')} />
    </Card>
  );
}

function OwnerEntry() {
  const { ownedAgency, agencyRole } = useApp();
  useAgencyApps();
  const account = agenciesOwnedBy('me')[0];
  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Ajans" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Card style={{ alignItems: 'center', gap: 6 }}>
          <StateIcon name="business-outline" />
          <Text style={[styles.title, { fontSize: 20 }]}>{ownedAgency?.name}</Text>
          <Text style={styles.dim}>
            {ROLE_LABEL[agencyRole!]} · Davet kodu: {ownedAgency?.code}
          </Text>
        </Card>
        {account && <GradientButton title="Ajans hesabı ve Coins Bank" icon="wallet" onPress={() => router.push(`/ajans/hesap/${account.id}`)} />}
        <Button title="Ajans sahibi paneli" icon="speedometer" variant="tonal" onPress={() => router.push('/ajans/panel')} />
        <Button title="Ajans sohbet grubu" icon="chatbubbles" variant="tonal" onPress={() => router.push('/ajans/sohbet')} />
        <Button title="Üye ağım ve komisyonlar" icon="git-network" variant="tonal" onPress={() => router.push('/ajans/ag')} />
      </ScrollView>
    </SafeAreaView>
  );
}

function MemberView() {
  const { agencyId, weekly, earnings, transfer, requestTransfer, createTicket } = useApp();
  const a = AGENCIES.find((x) => x.id === agencyId)!;
  const [showTransfer, setShowTransfer] = useState(false);
  const [toCode, setToCode] = useState('');
  const [reason, setReason] = useState('');
  const week = weekly.reduce((x, y) => x + y, 0);
  const statuses = [
    { label: 'Bekleyen', value: Math.round(week * 0.3), color: colors.gold },
    { label: 'Onaylanan', value: Math.round(week * 0.5), color: '#7DD3FC' },
    { label: 'Ödenen', value: Math.round(week * 0.2), color: colors.green },
    { label: 'İtirazda', value: 0, color: colors.red },
  ];

  const submitTransfer = (leave: boolean) => {
    // The agencies read the reason: contact details are refused and it stays in the input.
    const refusal = contactRefusal(reason.trim(), 'agency.transfer');
    if (refusal) return showAlert(CONTACT_TITLE, refusal);
    const err = requestTransfer(leave ? null : toCode, reason);
    if (err) return showAlert('Talep oluşturulamadı', err);
    setShowTransfer(false);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Ajansım" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
        <Card style={styles.row}>
          <Text style={{ fontSize: 40 }}>{a.logo}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { fontSize: 18 }]}>{a.name}</Text>
            <Text style={styles.dim}>
              Sahibi {a.owner} · ID {a.code} · Üye: Ajans yayıncısı
            </Text>
          </View>
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={styles.title}>Performansım</Text>
          <View style={{ flexDirection: 'row' }}>
            <Stat label="Bugün" value="2 sa" />
            <Stat label="Bu hafta" value="14 sa" />
            <Stat label="Bu ay" value="52 sa" />
            <Stat label="Aktif gün" value="18" />
          </View>
          <Text style={styles.dim}>Haftalık elmas: 💎 {week.toLocaleString('tr-TR')} · Hedef: 40.000 💎 · Hesaplama: her gün 04:00</Text>
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={styles.title}>Hak edişlerim</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {statuses.map((s) => (
              <View key={s.label} style={styles.statusBox}>
                <Text style={[styles.dim, { color: s.color }]}>{s.label}</Text>
                <Text style={{ color: '#fff', fontWeight: '800' }}>💎 {s.value.toLocaleString('tr-TR')}</Text>
                <Text style={styles.dim}>{usd(s.value)}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.dim}>Kazancının tamamı senin. Ajansın {pct(RULES.agencyCommission)} komisyonu platform tarafından ayrıca ödenir, senden kesilmez. Son hareket: {earnings[0] ? `${shown(earnings[0].source)} +${earnings[0].amount}` : '—'}</Text>
          <Pressable
            onPress={() => {
              const no = createTicket('İtiraz', `Hak ediş itirazı · ${a.name}`);
              showAlert('İtiraz oluşturuldu', `Talep #${no}`);
            }}
          >
            <Text style={{ color: colors.primaryText, fontWeight: '700' }}>Hak edişe itiraz et</Text>
          </Pressable>
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={styles.title}>Ajans etkinlikleri ve görevler</Text>
          {AGENCY_EVENTS.map((e) => (
            <View key={e.id} style={{ gap: 2 }}>
              <Text style={{ color: '#fff', fontWeight: '600' }}>📅 {e.title}</Text>
              <Text style={styles.dim}>
                {e.when} · {e.reward} · {e.joined} katılımcı
              </Text>
            </View>
          ))}
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={styles.title}>Ajans değişikliği / ayrılma</Text>
          {transfer ? (
            <>
              <Text style={{ color: colors.gold, fontWeight: '700' }}>Talep: {transfer.toCode ? `${transfer.toCode} ajansına geçiş` : 'Ajanstan ayrılma'} · {shown(transfer.status)}</Text>
              <Text style={styles.dim}>
                Oluşturma {transfer.created} · Karar en geç {transfer.decisionIn} içinde · Gerekçe: {transfer.reason}
              </Text>
              {transfer.steps.map((st, i) => (
                <View key={i} style={styles.step}>
                  <Ionicons
                    name={st.status === 'Bekliyor' ? 'hourglass-outline' : st.status === 'Reddedildi' ? 'close-circle' : 'checkmark-circle'}
                    size={18}
                    color={st.status === 'Bekliyor' ? colors.gold : st.status === 'Reddedildi' ? colors.textDim : colors.green}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#fff', fontWeight: '600' }}>{st.label}</Text>
                    <Text style={styles.dim}>
                      {shown(st.status)}
                      {st.time ? ` · ${st.time}` : ''}
                      {st.note ? ` · ${st.note}` : ''}
                    </Text>
                  </View>
                </View>
              ))}
              {transfer.mode && (
                <Text style={styles.dim}>
                  Transfer türü: {shown(transfer.mode)}
                  {transfer.fee ? ` · Ücret ${transfer.fee.toLocaleString('tr-TR')} 💎 (${usd(transfer.fee)}), hedef ajans öder` : ''} · Kural: {transfer.feeRule}
                </Text>
              )}
              <Text style={styles.dim}>Geçmiş kazançların, eski ve yeni ajansın komisyon dönemleri ayrı korunur. Reddedilirse gerekçe gösterilir; itiraz edebilirsin.</Text>
              <TextLink title="Transfer kararına itiraz et" onPress={() => router.push({ pathname: '/destek', params: { kategori: raw('İtiraz') } })} />
            </>
          ) : showTransfer ? (
            <>
              <Text style={styles.dim}>
                Süreç: mevcut ajans sahibi onaylar (ücretli/ücretsiz) → hedef ajans kabul eder → bağlantı tek işlemde güncellenir. En geç 7 gün. Tahmini transfer ücreti:{' '}
                {Math.round(weekly.reduce((x, y) => x + y, 0) * 4 * 0.1).toLocaleString('tr-TR')} 💎 (son 30 gün × %10, hedef ajans öder; senden kesilmez).
              </Text>
              <TextInput value={toCode} onChangeText={(t) => setToCode(t.toUpperCase())} placeholder="Yeni ajans kodu (ayrılmak için boş bırak)" placeholderTextColor={colors.textDim} style={styles.input} autoCapitalize="characters" />
              <TextInput value={reason} onChangeText={setReason} placeholder="Gerekçe" placeholderTextColor={colors.textDim} style={[styles.input, { minHeight: 60 }]} multiline />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <GradientButton small title="Geçiş talebi" onPress={() => submitTransfer(false)} />
                <Pressable style={styles.secondary} onPress={() => submitTransfer(true)}>
                  <Text style={{ color: colors.red, fontWeight: '700' }}>Ayrılma talebi</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <TextLink title="Talep oluştur" onPress={() => setShowTransfer(true)} />
          )}
        </Card>

        <Button title="Ajans sohbet grubu" icon="chatbubbles" variant="tonal" onPress={() => router.push('/ajans/sohbet')} />
        <Button title="Üye ağım ve komisyonlar" icon="git-network" variant="tonal" onPress={() => router.push('/ajans/ag')} />
        <Pressable style={{ alignItems: 'center', padding: 6 }} onPress={() => router.push({ pathname: '/destek', params: { kategori: raw('Ajans') } })}>
          <Text style={{ color: colors.textDim }}>🛟 Platform desteğine doğrudan yaz (ajansı aşarak)</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{value}</Text>
      <Text style={styles.dim}>{label}</Text>
    </View>
  );
}

const styles = tonedSheet({
  safe: { flex: 1, backgroundColor: colors.bg },
  title: { color: '#fff', fontWeight: '700', fontSize: 16 },
  section: { color: '#fff', fontWeight: '700', fontSize: 16, marginTop: 6 },
  dim: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  label: { color: colors.textDim, fontWeight: '700', fontSize: 13 },
  input: { backgroundColor: colors.cardAlt, borderRadius: 14, color: '#fff', fontSize: 15, paddingHorizontal: 14, paddingVertical: 11 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  preview: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: colors.cardAlt, borderRadius: 14, padding: 10 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  segment: { flexDirection: 'row', alignSelf: 'center', backgroundColor: colors.card, borderRadius: 999, padding: 4 },
  segBtn: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 999 },
  segActive: { backgroundColor: colors.primary },
  segText: { color: '#fff', fontWeight: '700' },
  statusBox: { flexBasis: '47%', flexGrow: 1, backgroundColor: colors.cardAlt, borderRadius: 12, padding: 10, gap: 2 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.cardAlt, borderRadius: 10, padding: 8 },
  secondary: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.cardAlt, justifyContent: 'center' },
});
