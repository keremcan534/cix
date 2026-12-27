// Ajans asistanı (güncelleme 4, item 17; server/api/agency-assistants.mjs, docs/AJANS_ASISTANI.md): the owner's
// "Asistanlar" tab in the agency panel (ajans/ofis) and the assistant's own card on the agency screen (the hub).
// The owner names an assistant among the agency's own people or, by their 8-digit ID, from outside the agency (owners,
// 15 Dec 2026: men can't stream but may bring streamers), sets the share (whole percent of the owner's own
// commission from the streamers the assistant brought), changes it once a calendar week (it starts next Monday
// 00:00, Türkiye) and can end it. Every number and every rule is the server's; these screens only show and send.
import { type Href } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Empty, NetState, Panel, Line, Pill, Section, ns } from '@/components/agency-net';
import { DepthCard } from '@/components/fx/surface';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { ListGroup, ListRow } from '@/components/list';
import { Text, TextInput } from '@/components/text';
import { Avatar, Button } from '@/components/ui';
import { assistantExample, idQuery, relationLabel, shareIn } from '@/lib/agency-assistant';
import { agencyNet, errorText, fmtD, fmtDate, fmtDateTime, runAction, useNet, type Assistant, type AssistantCandidate, type AssistantList, type MyAssistant } from '@/lib/agency-net';
import { showAlert } from '@/lib/alert';
import { SYSTEM_CHAT } from '@/lib/assistant-ask';
import { router } from '@/lib/router';
import { NoteSheet, removalStateText } from '@/components/assistant-removal';
import { SCRIM, colors, edge, fonts, radius, semantic, space, tonedSheet } from '@/theme';
import { agencyInviteMessage } from '@/lib/invite-view';

/** Shown without a server connection (labelled as example data; actions are disabled there). */
const demoAssistants = (): AssistantList => {
  const now = Date.now();
  const monday = new Date(now + 4 * 86400e3).toISOString();
  return {
    max: 1,
    open: 1,
    canAdd: false,
    weekStart: new Date(now - 3 * 86400e3).toISOString(),
    nextWeek: monday,
    assistants: [
      {
        id: 1,
        agency: { id: 'demo-top', name: 'Örnek Ajans' },
        user: { id: 'u-demo-1', name: 'Ela Yıldız', avatarUrl: null },
        code: 'ELA7K2PQ',
        assignedAt: new Date(now - 40 * 86400e3).toISOString(),
        endedAt: null,
        active: true,
        member: true,
        share: { pct: 50, since: new Date(now - 40 * 86400e3).toISOString() },
        upcoming: null,
        canChange: true,
        nextChangeFrom: monday,
        invited: { total: 8, now: 7 },
        week: { streamerIncome: 12400, share: 1240 },
        month: { share: 4310 },
        total: { share: 9820, wallet: 9820 },
      },
    ],
  };
};

// --- The owner's tab ------------------------------------------------------------------------------------------
export function AssistantsTab({ agencyId, rate, demo, name }: { agencyId: string; rate: number; demo: boolean; name: string }) {
  const q = useNet(name, () => agencyNet.assistants(agencyId), demoAssistants, [agencyId]);
  const [sheet, setSheet] = useState<{ kind: 'add' } | { kind: 'share'; a: Assistant } | { kind: 'rules' } | null>(null);
  const isDemo = demo || q.demo;
  // Removing takes the assistant's consent (owners, 25 Nov 2026): a request goes to them.
  const remove = (a: Assistant) =>
    a.pending
      ? runAction(isDemo, () => agencyNet.removeAssistant(agencyId, a.id), `${a.user.name} için teklif geri alındı.`, q.reload)
      : showAlert('Asistanlıktan çıkar', `${a.user.name} kişisine çıkarma isteği gider. Onaylarsa asistanlığı biter (bundan sonraki kazançlardan pay yazılmaz, getirdiği yayıncılar ajansında kalır). Reddederse sürer; o zaman yönetime itiraz edebilirsin.`, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'İstek gönder', style: 'destructive', onPress: () => void runAction(isDemo, () => agencyNet.removeAssistant(agencyId, a.id), `İstek ${a.user.name} kişisine gönderildi.`, q.reload) },
    ]);
  const [dispute, setDispute] = useState<Assistant | null>(null);
  return (
    <NetState q={q}>
      {(d) => (
        <View style={{ gap: space.xl }}>
          <Section
            title="Asistanlar"
            right={
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button title="Kurallar" variant="ghost" small icon="help-circle-outline" onPress={() => setSheet({ kind: 'rules' })} />
                {d.canAdd && <Button title="Ekle" variant="tonal" small icon="person-add-outline" onPress={() => setSheet({ kind: 'add' })} />}
              </View>
            }
          >
            <View style={st.notice}>
              <Ionicons name="notifications-outline" size={15} color={semantic.money} />
              <Text style={st.noticeText}>{d.max > 0 ? `Şu an en fazla ${d.max} asistan ekleyebilirsin.` : 'Şu an asistan eklenemiyor.'}</Text>
            </View>
            {d.assistants.length === 0 ? (
              <Panel>
                <Empty icon="people-circle-outline" text="Henüz asistanın yok. Ajansının yayıncılarından, ekibinden ya da ID ile ajans dışından birini (erkek hesaplar da olur) asistan yapabilirsin." />
                {d.canAdd && <Button title="Asistan ekle" icon="person-add-outline" onPress={() => setSheet({ kind: 'add' })} />}
              </Panel>
            ) : (
              d.assistants.map((a) => <AssistantCard key={a.id} a={a} onShare={() => setSheet({ kind: 'share', a })} onRemove={() => remove(a)} onDispute={() => setDispute(a)} />)
            )}
          </Section>
          {sheet?.kind === 'add' && <AddSheet agencyId={agencyId} rate={rate} demo={isDemo} onClose={() => setSheet(null)} onDone={q.reload} />}
          {sheet?.kind === 'share' && <ShareSheet agencyId={agencyId} rate={rate} a={sheet.a} demo={isDemo} onClose={() => setSheet(null)} onDone={q.reload} />}
          {sheet?.kind === 'rules' && <RulesSheet max={d.max} rate={rate} onClose={() => setSheet(null)} />}
          {dispute?.removal && (
            <NoteSheet
              title="Yönetime itiraz et"
              text={`${dispute.user.name} çıkarma isteğini reddetti. Neden çıkarmak istediğini kısaca yaz; yönetim iki tarafla iletişime geçip karar verir.`}
              onClose={() => setDispute(null)}
              onSend={(t) => runAction(isDemo, () => agencyNet.disputeRemoval(dispute.removal!.id, t), 'İtirazın yönetime iletildi.', () => (setDispute(null), q.reload()))}
            />
          )}
        </View>
      )}
    </NetState>
  );
}

/**
 * One assistant, compact (owners, 26 Nov 2026: three must fit without scrolling): photo, name and state on one line,
 * the details in two short lines. The share is fixed once agreed (no "Payı düzenle").
 */
function AssistantCard({ a, onShare: _onShare, onRemove, onDispute }: { a: Assistant; onShare: () => void; onRemove: () => void; onDispute: () => void }) {
  const removal = a.removal ? removalStateText(a.removal) : null;
  return (
    <Panel style={{ gap: space.sm, paddingVertical: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Avatar uri={a.user.avatarUrl ?? undefined} name={a.user.name} size={38} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={ns.title} numberOfLines={1}>
            {a.user.name}
          </Text>
          <Text style={st.foot} numberOfLines={1}>
            {a.relation ? `${relationLabel(a.relation)} · ` : ''}
            {fmtDate(a.assignedAt)} · Kod {a.code} · Pay %{a.share.pct}
          </Text>
        </View>
        <Pill text={a.pending ? 'Onay bekliyor' : a.member ? 'Asistan' : 'Ayrıldı'} tone={a.pending ? 'money' : a.member ? 'success' : 'danger'} />
      </View>
      <View style={st.facts}>
        <Fact label="Getirdiği" value={a.invited.now === a.invited.total ? `${a.invited.total}` : `${a.invited.total} (${a.invited.now})`} />
        <Fact label="Bu hafta kazanç" value={fmtD(a.week.streamerIncome)} />
        <Fact label="Bu hafta pay" value={fmtD(a.week.share)} />
        <Fact label="Toplam pay" value={fmtD(a.total.share)} />
      </View>
      {!a.member && <Text style={st.warn}>Ajanstan ayrıldığı için pay almıyor.</Text>}
      {!!removal && <Text style={st.warn}>{removal}</Text>}
      {a.pending ? (
        <Button title="Teklifi geri al" variant="ghost" small onPress={onRemove} />
      ) : a.removal?.status === 'rejected' ? (
        <Button title="Yönetime itiraz et" variant="ghost" small icon="flag-outline" onPress={onDispute} />
      ) : a.removal ? null : (
        <Button title="Asistanlıktan çıkar" variant="ghost" small onPress={onRemove} />
      )}
    </Panel>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={st.fact}>
      <Text style={st.factValue} numberOfLines={1}>
        {value}
      </Text>
      <Text style={st.factLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoid style={st.wrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Kapat" />
        {/* Above the navigation buttons; the title stays, the body scrolls when it doesn't fit. */}
        <DepthCard style={[st.sheet, { marginTop: space.md + insets.top, marginBottom: space.md + insets.bottom }]}>
          <View style={ns.rowBetween}>
            <Text style={st.title}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Kapat">
              <Ionicons name="close" size={22} color={colors.textDim} />
            </Pressable>
          </View>
          <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.lg }}>
            {children}
          </ScrollView>
        </DepthCard>
      </KeyboardAvoid>
    </Modal>
  );
}

function PctField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <View style={st.pctRow}>
      <Text style={[st.msg, { flex: 1 }]}>Getirdiği yayıncıların kazancından aldığın ajans komisyonunun yüzde kaçı asistana geçsin?</Text>
      <TextInput value={value} onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" maxLength={3} style={st.pctInput} accessibilityLabel="Yayıncı payı (yüzde)" />
      <Text style={st.pctSign}>%</Text>
    </View>
  );
}

function AddSheet({ agencyId, rate, demo, onClose, onDone }: { agencyId: string; rate: number; demo: boolean; onClose: () => void; onDone: () => void }) {
  const [term, setTerm] = useState('');
  const [found, setFound] = useState<{ q: string; users: AssistantCandidate[]; error: string | null } | null>(null);
  const [pick, setPick] = useState<AssistantCandidate | null>(null);
  const [pct, setPct] = useState('50');
  const [busy, setBusy] = useState(false);
  const q = term.trim();
  const no = idQuery(q);
  // By name: the agency's own people (its streamers and its team). By ID (digits): that one account, from outside the
  // agency too (15 Dec 2026). Searched once the typing pauses.
  useEffect(() => {
    if (demo) return;
    let alive = true;
    const t = setTimeout(() => {
      (no ? agencyNet.assistantByNo(agencyId, no) : agencyNet.assistantCandidates(agencyId, q))
        .then((users) => alive && setFound({ q, users, error: null }))
        .catch((e) => alive && setFound({ q, users: [], error: errorText(e) }));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [agencyId, q, no, demo]);
  const value = shareIn(pct);
  const save = async () => {
    if (!pick || value === null || busy) return;
    setBusy(true);
    const done = await runAction(demo, () => agencyNet.addAssistant(agencyId, pick.id, value), `Teklif ${pick.name} kişisine gönderildi. Onaylayınca asistanlık %${value} payla başlar.`, onDone);
    setBusy(false);
    if (done) onClose();
  };
  const users = found?.q === q ? found.users : [];
  return (
    <Sheet title="Asistan ekle" onClose={onClose}>
      <Text style={st.msg}>Ajansının yayıncılarından ya da ekibinden birini seç. Ajans dışından birini (erkek hesaplar da olur) 8 haneli ID’siyle bul.</Text>
      <TextInput value={term} onChangeText={(t) => (setTerm(t), setPick(null))} placeholder="Ad ya da ID" placeholderTextColor={colors.textDim} autoCapitalize="none" autoCorrect={false} maxLength={40} style={ns.input} accessibilityLabel="Ada ya da ID’ye göre ara" />
      <ScrollView style={{ maxHeight: 160 }} nestedScrollEnabled keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.xs }}>
        {demo ? (
          <Text style={st.hint}>Sunucuya bağlanılamadığı için liste gösterilemiyor.</Text>
        ) : found?.q !== q ? (
          <ActivityIndicator color={colors.textDim} style={{ paddingVertical: space.md }} />
        ) : found?.error ? (
          <Text style={[st.hint, { color: semantic.danger }]}>{found.error}</Text>
        ) : users.length === 0 ? (
          <Text style={st.hint}>{no ? 'Bu ID’de bir hesap yok.' : q ? 'Bu adla ajansında kimse yok. Ajans dışından biri için ID’sini yaz.' : 'Asistan yapılabilecek kimse yok.'}</Text>
        ) : (
          users.map((u) => {
            const on = pick?.id === u.id;
            const why = typeof u.why === 'string' && u.why ? u.why : null;
            return (
              <Pressable
                key={u.id}
                onPress={() => !why && setPick(on ? null : u)}
                disabled={!!why}
                style={[st.row, on && st.rowOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: on, disabled: !!why }}
                accessibilityLabel={u.name}
              >
                <Avatar uri={u.avatarUrl ?? undefined} name={u.name} size={36} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.name} numberOfLines={1}>
                    {u.name}
                  </Text>
                  <Text style={st.sub}>
                    {relationLabel(u.role)}
                    {u.no ? ` · ID ${u.no}` : ''}
                  </Text>
                  {!!why && <Text style={[st.sub, { color: semantic.danger }]}>{why}</Text>}
                </View>
                {on && <Ionicons name="checkmark-circle" size={22} color={semantic.actionText} />}
              </Pressable>
            );
          })
        )}
      </ScrollView>
      <PctField value={pct} onChange={setPct} />
      {value === null ? <Text style={[st.foot, { color: semantic.danger }]}>0 ile 100 arasında bir sayı yaz.</Text> : <Text style={st.foot}>{assistantExample(rate, value)}</Text>}
      <Text style={st.rule}>Payı doğru yaz: asistan kabul edince kesinleşir, sonra yalnız yönetim değiştirebilir.</Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button title="Vazgeç" variant="ghost" onPress={onClose} style={{ flex: 1 }} />
        <Button title="Asistan yap" disabled={!pick || value === null || busy} onPress={save} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

function ShareSheet({ agencyId, rate, a, demo, onClose, onDone }: { agencyId: string; rate: number; a: Assistant; demo: boolean; onClose: () => void; onDone: () => void }) {
  const [pct, setPct] = useState(String(a.upcoming?.pct ?? a.share.pct));
  const [busy, setBusy] = useState(false);
  const value = shareIn(pct);
  const save = async () => {
    if (value === null || busy) return;
    setBusy(true);
    const done = await runAction(demo, () => agencyNet.setAssistantShare(agencyId, a.id, value), `Yeni pay %${value}; ${fmtDate(a.nextChangeFrom)} pazartesi 00:00’dan geçerli.`, onDone);
    setBusy(false);
    if (done) onClose();
  };
  return (
    <Sheet title={`${a.user.name} · pay`} onClose={onClose}>
      <Text style={st.msg}>Asistanın getirdiği yayıncılar kazandıkça, onlardan aldığın ajans komisyonunun bu yüzdesi asistanın hesabına elmas olarak geçer.</Text>
      <PctField value={pct} onChange={setPct} />
      <Text style={st.rule}>* Pay her takvim haftasında bir kez değiştirilebilir ve {fmtDate(a.nextChangeFrom)} pazartesi 00:00’da (Türkiye saati) geçerli olur. Şimdiki pay o zamana kadar sürer.</Text>
      {value === null ? <Text style={[st.foot, { color: semantic.danger }]}>0 ile 100 arasında bir sayı yaz.</Text> : <Text style={st.foot}>{assistantExample(rate, value)}</Text>}
      <Button title="Kaydet" disabled={value === null || busy} onPress={save} />
    </Sheet>
  );
}

function RulesSheet({ max, rate, onClose }: { max: number; rate: number; onClose: () => void }) {
  const rules = [
    'Asistan, ajansına yeni yayıncı getirmene yardım eden kişidir. Ajansının yayıncılarından ya da ekibinden birini ya da ID’siyle ajans dışından birini (erkek hesaplar da olur) asistan yapabilirsin. Başka bir ajansın sahibi, yayıncısı ya da ekibinden biri olamaz.',
    'Ajans dışından gelen asistan ajansında yalnız asistandır: yönetim yetkisi olmaz, yalnız getirdiği yayıncılardan pay alır.',
    `Aynı anda en fazla ${max} asistanın olabilir. Bu sınırı merkez belirler; daha fazlası gerekirse merkeze başvur.`,
    'Asistanın getirdiği yayıncılar: asistanın kendi davet koduyla ajansına katılanlar ve asistanın uygulamadan gönderdiği daveti kabul edenler.',
    'Bu yayıncılar kazandıkça, onlardan aldığın ajans komisyonunun belirlediğin yüzdesi asistanın hesabına elmas olarak geçer. Yayıncının kendi kazancından bir şey kesilmez.',
    'Pay %0 ile %100 arasıdır ve asistan kabul edince kesinleşir. Sonra yalnız yönetim değiştirebilir; yeni pay sonraki pazartesi 00:00’da (Türkiye saati) başlar. Geçmiş kazançlar değişmez.',
    'Asistanı çıkarmak için ona istek gönderirsin: onaylarsa asistanlığı biter, reddederse sürer. Reddederse ya da itiraz ederse konu yönetime geçer; yönetim iki tarafla iletişime geçip karar verir.',
    'Asistanlık bittiğinde ya da asistan ajanstan ayrılırsa (ajans dışından gelen asistan başka bir ajansa yayıncı olursa) o andan sonra pay yazılmaz. Getirdiği yayıncılar ajansında kalır, komisyonun tamamı sana yazılır. Çıkan kişiyi aynı hafta yeniden ekleyemezsin.',
    'Bir hediye iade edilirse asistanın o hediyeden aldığı pay da geri alınır.',
    'Küsuratlar birikir, tam elmas olunca asistanın hesabına geçer. Bu elmaslar hediye elmasları gibi bir süre kilitli kalır.',
    'Destekçilerin jeton yüklemelerinden ajansa komisyon yazılmaz; bu yüzden asistan payı yalnız yayıncı kazancından hesaplanır.',
  ];
  return (
    <Sheet title="Asistan kuralları" onClose={onClose}>
      <ScrollView style={{ maxHeight: 440 }} nestedScrollEnabled contentContainerStyle={{ gap: space.md }}>
        {rules.map((r, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space.sm }}>
            <Text style={st.ruleNo}>{i + 1}.</Text>
            <Text style={[st.msg, { flex: 1 }]}>{r}</Text>
          </View>
        ))}
        <Text style={st.foot}>{assistantExample(rate, 80)}</Text>
      </ScrollView>
    </Sheet>
  );
}

// --- The assistant's own card (the agency screen) -------------------------------------------------------------
export function MyAssistantCard({ a }: { a: MyAssistant }) {
  const share = () => Share.share({ message: agencyInviteMessage(a.agency.name, a.code) }).catch(() => {});
  const live = a.active && a.member;
  return (
    <Section title="Ajans asistanlığım">
      {/* An offer or a removal request is answered in SimilarClub Sistem only (owners, 24 Dec 2026). */}
      {(a.pending || a.removal?.status === 'pending') && (
        <Panel>
          <Text style={st.msg}>{a.pending ? `${a.agency.name} sana asistanlık teklif etti. Cevabını SimilarClub Sistem mesajından ver.` : `${a.agency.name} seni asistanlıktan çıkarmak istiyor. Cevabını SimilarClub Sistem mesajından ver.`}</Text>
          <Button title="Mesajı aç" variant="tonal" small icon="chatbubble-ellipses-outline" onPress={() => router.push(SYSTEM_CHAT as Href)} />
        </Panel>
      )}
      {!a.pending && (
        <Panel>
          <View style={ns.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={ns.title}>{a.agency.name}</Text>
              <Text style={ns.dim}>{a.active ? `${fmtDate(a.assignedAt)} tarihinden beri asistansın` : `Asistanlığın ${fmtDate(a.endedAt)} tarihinde sona erdi`}</Text>
            </View>
            <Pill text={live ? 'Asistan' : a.active ? 'Ajanstan ayrıldın' : 'Sona erdi'} tone={live ? 'success' : 'neutral'} icon={live ? 'ribbon-outline' : undefined} />
          </View>
          <View style={{ gap: 2 }}>
            <Line label="Payın" value={`%${a.share.pct}`} strong />
            {a.upcoming && <Line label={`${fmtDate(a.upcoming.from)} itibarıyla`} value={`%${a.upcoming.pct}`} />}
            {a.active && <Line label="Davet kodun" value={a.code} strong />}
            <Line label="Getirdiğin yayıncı" value={`${a.invited.total}`} />
            <Line label="Bu hafta getirdiklerinin kazancı" value={`${fmtD(a.week.streamerIncome)} elmas`} />
            <Line label="Bu hafta payın" value={`${fmtD(a.week.share)} elmas`} />
            <Line label="Bu ay payın" value={`${fmtD(a.month.share)} elmas`} />
            <Line label="Hesabına geçen toplam" value={`${fmtD(a.total.wallet)} elmas`} strong />
          </View>
          {live && a.outside && a.relation === 'outside' && <Text style={st.foot}>Ajans dışından asistansın: ajansın yönetim yetkileri sende olmaz; payın yalnız getirdiğin yayıncılardan gelir.</Text>}
          <Text style={st.foot}>
            {live
              ? `Getirdiğin yayıncılar kazandıkça ajansın onlardan aldığı komisyonun %${a.share.pct}’i sana elmas olarak geçer. Yayıncının kendi kazancından kesilmez. Küsuratlar birikir, tam elmas olunca hesabına eklenir.`
              : 'Bundan sonraki kazançlardan pay yazılmaz; hesabına geçen elmaslar sende kalır.'}
          </Text>
          {a.active && <Button title="Davet kodunu paylaş" variant="tonal" small icon="share-outline" onPress={share} />}
        </Panel>
      )}
      {a.rows.length > 0 && (
        <ListGroup label="Son asistan payları" footer="Gelir ekranında “Ajans asistanı payı” olarak görünür.">
          {a.rows.map((r) => (
            <ListRow
              key={r.id}
              icon={r.reversal ? 'return-down-back-outline' : 'ribbon-outline'}
              tone={r.reversal ? 'danger' : 'money'}
              title={r.reversal ? 'Ajans asistanı payı geri alındı' : 'Ajans asistanı payı'}
              subtitle={`${r.streamer ? `${r.streamer} · ` : ''}%${r.pct} · ${fmtDateTime(r.at)}`}
              right={<Text style={[st.amount, r.amount < 0 && { color: semantic.danger }]}>{`${r.amount > 0 ? '+' : ''}${fmtD(r.amount)}`}</Text>}
            />
          ))}
        </ListGroup>
      )}
    </Section>
  );
}

const st = tonedSheet({
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: 'rgba(246,189,96,0.10)', borderWidth: 1, borderColor: 'rgba(246,189,96,0.28)' },
  noticeText: { color: colors.text, fontSize: 13, flex: 1 },
  foot: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  facts: { flexDirection: 'row', gap: 6 },
  fact: { flex: 1, paddingVertical: 6, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.05)', alignItems: 'center', gap: 1 },
  factValue: { color: '#fff', fontSize: 14, fontFamily: fonts.displayBold, fontVariant: ['tabular-nums'] },
  factLabel: { color: colors.textDim, fontSize: 10.5 },
  warn: { color: semantic.danger, fontSize: 12.5, lineHeight: 18 },
  rule: { color: semantic.actionText, fontSize: 12.5, lineHeight: 18 },
  ruleNo: { color: colors.textDim, fontSize: 14, lineHeight: 20, fontWeight: '700', minWidth: 18 },
  wrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: SCRIM },
  sheet: { margin: space.md, padding: space.xl, gap: space.lg, borderRadius: radius.xl, flexShrink: 1, maxHeight: '88%', ...edge.card },
  title: { color: '#fff', fontSize: 19, fontFamily: fonts.display, flex: 1 },
  msg: { color: colors.textDim, fontSize: 14, lineHeight: 20 },
  hint: { color: colors.textDim, fontSize: 13, lineHeight: 19, paddingVertical: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: 'transparent' },
  rowOn: { borderColor: semantic.actionText, backgroundColor: 'rgba(255,255,255,0.05)' },
  name: { color: '#fff', fontSize: 15, fontWeight: '700' },
  sub: { color: colors.textDim, fontSize: 12 },
  pctRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pctInput: { width: 76, textAlign: 'center', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', borderRadius: radius.md, paddingVertical: 10, color: '#fff', fontSize: 24, fontFamily: fonts.displayBold },
  pctSign: { color: '#fff', fontSize: 22, fontFamily: fonts.displayBold },
  amount: { color: '#fff', fontSize: 15, fontFamily: fonts.displayBold, fontVariant: ['tabular-nums'] },
});
