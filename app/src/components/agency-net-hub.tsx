// The agency entry when the app talks to our server (ajans/index.tsx shows it when apiEnabled()): the agencies I
// run or work for, the centre's entry for platform staff, my membership as a streamer (move with a reason; leave
// only where the centre allows it), invites and my join requests, joining by code (at once), and applying to found
// an agency. The streamer rules (server agency-ops.mjs): only women's accounts stream; after the first days a
// streamer with no agency stays with the centre and joins only by a transfer the centre approves. Every decision
// is the server's (server/api/agency.mjs); without a server connection the labelled example data is shown.
// An agency owner lands on their own agency's panel (ajans/ofis); everything else here is its "Diğer" tab.
import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MyAssistantCard } from '@/components/agency-assistants';
import { NetState, Panel, Pill, Section, ns, statusTone, useAsk } from '@/components/agency-net';
import { SCENES } from '@/components/fx/scenes';
import { Backdrop, DepthCard } from '@/components/fx/surface';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { ListGroup, ListRow } from '@/components/list';
import { Text, TextInput } from '@/components/text';
import { Button, Header } from '@/components/ui';
import { demoMe } from '@/data/agency-net-demo';
import { LEVEL_TEXT, PARTY_TEXT, STATUS_TEXT, TRANSFER_STATUS, TRANSFER_TEXT, VIEWER_TEXT, agencyNet, errorText, fmtDate, fmtDateTime, runAction, unavailable, useNet, type Leave, type LeaveState, type Me, type Transfer } from '@/lib/agency-net';
import * as agencyChat from '@/lib/live/agency-chat';
import { checkNote, feeText, leaveStep, shortBy } from '@/lib/agency-leave-view';
import { joinedNote, parseEarnVerify } from '@/lib/earn-verify';
import { showAlert } from '@/lib/alert';
import { updateProfile } from '@/lib/api';
import { CONTACT_TITLE, contactRefusal } from '@/lib/contact-filter';
import { initialOf } from '@/lib/emoji-text';
import { raw, shown } from '@/lib/i18n';
import { useApp } from '@/store';
import { colors, fonts, semantic, space, tonedSheet } from '@/theme';

const METHOD_TEXT: Record<string, string> = { code: 'Davet kodu', link: 'Davet bağlantısı', invite: 'Davet', application: 'Başvuru', admin: 'Merkez ataması' };
/** The agency's group chat (app/ajans/sohbet): its streamers, its owner and its staff. */
export const openChat = (id: string) => router.push({ pathname: '/ajans/sohbet', params: { id } } as unknown as Href);
export const openOffice = (id: string) => router.push({ pathname: '/ajans/ofis', params: { id } } as unknown as Href);

/**
 * `apply`: opened from the Ajans Başvurusu banner (/ajans?basvuru=1): only the agency application, nothing else
 * (owners, 29 Nov 2026: "ajansa katıl ve kur aynı ekranda olmasın"). Otherwise the agency screen, whose joining part
 * is only how to join (Ben › Yayıncı ol).
 */
export function NetworkHub({ apply = false }: { apply?: boolean }) {
  const { me } = useApp();
  const q = useNet<Me>(me.name, agencyNet.me, demoMe);
  const ask = useAsk();
  // The agency I own opens first: its panel, with this screen's other sections as a tab there.
  const ownId = apply ? undefined : q.data?.agencies.find((a) => a.viewer === 'owner')?.id;
  useEffect(() => {
    if (ownId) router.replace({ pathname: '/ajans/ofis', params: { id: ownId, hub: '1' } } as unknown as Href);
  }, [ownId]);
  if (ownId) return <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} />;
  if (apply)
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <Backdrop scene={SCENES.family} />
        <KeyboardAvoid style={{ flex: 1 }}>
          <Header title="Ajans başvurusu" />
          <ScrollView contentContainerStyle={st.body} keyboardShouldPersistTaps="handled">
            <NetState q={q}>
              {(d) => {
                // One already sent says where it stands: the empty form again looked as if it had never gone.
                const sent = d.agencies.find((a) => a.viewer === 'owner' && a.status === 'pending');
                return sent ? <Sent name={sent.name} /> : <Apply demo={q.demo} reload={q.reload} />;
              }}
            </NetState>
          </ScrollView>
        </KeyboardAvoid>
      </SafeAreaView>
    );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop scene={SCENES.family} />
      <Header title="Ajans" right={<Pressable onPress={q.reload} hitSlop={10} accessibilityLabel="Yenile"><Ionicons name="refresh" size={22} color="#fff" /></Pressable>} />
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={st.body} keyboardShouldPersistTaps="handled">
          <NetState q={q}>{(d) => <HubBody d={d} demo={q.demo} reload={q.reload} askFor={ask[1]} />}</NetState>
        </ScrollView>
      </KeyboardAvoid>
      {ask[0]}
    </SafeAreaView>
  );
}

/** This screen's sections (Ajans Merkezi, my agencies, membership, invites, joining) as the owner's "Diğer" tab. */
export function HubSections() {
  const { me } = useApp();
  const q = useNet<Me>(me.name, agencyNet.me, demoMe);
  const ask = useAsk();
  return (
    <>
      <NetState q={q}>{(d) => <HubBody d={d} demo={q.demo} reload={q.reload} askFor={ask[1]} />}</NetState>
      {ask[0]}
    </>
  );
}

function HubBody({ d, demo, reload, askFor }: { d: Me; demo: boolean; reload: () => void; askFor: ReturnType<typeof useAsk>[1] }) {
  const invites = d.requests.filter((r) => r.kind === 'invite');
  const mine = d.requests.filter((r) => r.kind === 'join');
  return (
    <View style={{ gap: space.xl }}>
      {d.platform.length > 0 && (
        <Pressable onPress={() => router.push('/ajans/merkez' as Href)} accessibilityRole="button">
          <DepthCard style={st.center} tint={['#123B4A', '#0E2236']}>
            <View style={st.centerIcon}>
              <Ionicons name="git-network-outline" size={22} color={semantic.action} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={ns.title}>Ajans Merkezi</Text>
              <Text style={ns.dim}>Organizasyon ağacı, onaylar, performans, kurallar ve denetim</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textDim} />
          </DepthCard>
        </Pressable>
      )}

      {d.agencies.length > 0 && (
        <Section title="Ajanslarım">
          {d.agencies.map((a) => (
            <Pressable key={a.id} onPress={() => openOffice(a.id)} accessibilityRole="button" accessibilityLabel={`${a.name} panelini aç`}>
              <DepthCard style={st.agency}>
                <View style={st.monogram}>
                  <Text style={st.monoText}>{initialOf(a.name)}</Text>
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={ns.title} numberOfLines={1}>
                    {a.name}
                  </Text>
                  <View style={st.pills}>
                    <Pill text={STATUS_TEXT[a.status]} tone={statusTone(a.status)} />
                  </View>
                  <Text style={ns.dim}>
                    Kod {a.code}
                    {a.viewer ? ` · ${VIEWER_TEXT[a.viewer]}` : ''}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.textDim} />
              </DepthCard>
            </Pressable>
          ))}
          {/* The agency's own group chat (server/api/agency-chat.mjs): its owner and staff are in it, with its streamers. */}
          {d.agencies
            .filter((a) => a.status === 'approved' && (a.viewer === 'owner' || a.viewer === 'staff'))
            .map((a) => (
              <Button key={`chat-${a.id}`} title={d.agencies.length > 1 ? `${a.name} · Sohbet grubu` : 'Ajans sohbet grubu'} icon="chatbubbles" variant="tonal" onPress={() => openChat(a.id)} />
            ))}
        </Section>
      )}

      {/* Ajans asistanı: my share, my invite code and what I earned (server/api/agency-assistants.mjs). */}
      {d.assistant ? <MyAssistantCard a={d.assistant} /> : null}

      {d.membership ? <Membership d={d} demo={demo} reload={reload} askFor={askFor} /> : null}

      {invites.length > 0 && (
        <ListGroup label="Davetler">
          {invites.map((r) => (
            // One keyed view: the group draws one separator, and the buttons leave the whole row to the text.
            <View key={r.id}>
              <ListRow icon="mail-unread-outline" tone="social" title={`${r.agency.name} seni davet ediyor`} subtitle={[r.note, `Kod ${r.agency.code} · ${fmtDate(r.createdAt)}`].filter(Boolean).join('\n')} />
              <View style={st.rowActions}>
                <Button title="Reddet" variant="ghost" small onPress={() => runAction(demo, () => agencyNet.respond(r.id, false), 'Davet reddedildi.', reload)} />
                <Button title="Kabul" variant="tonal" small onPress={() => runAction(demo, () => agencyNet.respond(r.id, true), `${r.agency.name} ajansına katıldın.`, reload)} />
              </View>
            </View>
          ))}
        </ListGroup>
      )}

      {mine.length > 0 && (
        <ListGroup label="Katılma isteklerim" footer="Ajans onaylayınca bildirim gelir. Bir yayıncı aynı anda tek ajansa bağlı olabilir.">
          {mine.map((r) => (
            <ListRow
              key={r.id}
              icon="hourglass-outline"
              tone="money"
              title={r.agency.name}
              subtitle={`${METHOD_TEXT[r.method] ?? r.method} · ${fmtDate(r.createdAt)} · Onay bekliyor`}
              right={<Button title="Geri çek" variant="ghost" small onPress={() => runAction(demo, () => agencyNet.cancelRequest(r.id), 'İstek geri çekildi.', reload)} />}
            />
          ))}
        </ListGroup>
      )}

      {!demo && <PassiveChats />}

      {/* Joining only (the agency application is the banner's own screen); not for agency staff and owners. */}
      {!d.membership && !d.agencies.length && <StreamerJoin d={d} demo={demo} reload={reload} askFor={askFor} />}
    </View>
  );
}

/** The chats of agencies that were closed while I was in them (owners, 20 Dec 2026): still read, no longer written in. */
function PassiveChats() {
  const [list, setList] = useState<agencyChat.AgencyGroup[]>([]);
  useEffect(() => {
    let on = true;
    agencyChat.groups().then(
      (g) => on && setList(g.filter((x) => x.passive)),
      () => undefined,
    );
    return () => {
      on = false;
    };
  }, []);
  if (!list.length) return null;
  return (
    <Section title="Kapanan ajansım">
      {list.map((g) => (
        <Button key={g.id} title={`${g.name} · Sohbet (pasif)`} icon="chatbubbles" variant="tonal" onPress={() => openChat(g.id)} />
      ))}
    </Section>
  );
}

function Membership({ d, demo, reload, askFor }: { d: Me; demo: boolean; reload: () => void; askFor: ReturnType<typeof useAsk>[1] }) {
  const m = d.membership!;
  // Transfer is closed for now (owners, 10 Dec 2026); an older server sends no flag and still has it open.
  const transferOn = d.streamer?.transferEnabled !== false;
  const leaveOn = d.streamer?.leaveEnabled === true;
  const move = async () => {
    const r = await askFor({ title: 'Başka ajansa geç', message: 'Yeni ajansın kodunu yaz. Mevcut ajansın, yeni ajans ve gerekirse merkez onaylar; ücret kuralı sunucuda belirlenir. Geçmiş kazançların değişmez.', field: { label: 'Yeni ajans kodu', placeholder: 'Örn. MVD4K2' }, confirm: 'Talep gönder', place: 'agency.transfer' });
    if (r) await runAction(demo, () => agencyNet.transfer(r.field.toUpperCase(), r.reason), 'Transfer talebin gönderildi.', reload);
  };
  return (
    <Section title="Üyeliğim">
      <Panel>
        <View style={ns.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={ns.title}>{m.agency.name}</Text>
            {/* A referral agency shows as an agency of its own: no "referans ajans", no parent (owners, 25 Nov 2026). */}
            <Text style={ns.dim}>Ajans · kod {m.agency.code}</Text>
          </View>
          <Pill text="Üye" tone="success" icon="checkmark-circle" />
        </View>
        <Text style={ns.dim}>
          {fmtDate(m.joinedAt)} tarihinden beri · {METHOD_TEXT[m.method] ?? m.method}
        </Text>
        <Text style={st.note}>Ajans komisyonu senin elmasından kesilmez; platform tarafından ayrıca ödenir.</Text>
        <Button title="Ajans sohbet grubu" icon="chatbubbles" variant="tonal" onPress={() => openChat(m.agency.id)} />
        {d.transfer ? <TransferCard t={d.transfer} /> : transferOn ? <Button title="Ajans değiştir" variant="tonal" small icon="swap-horizontal" onPress={move} /> : null}
        {leaveOn && <LeaveFlow demo={demo} reload={reload} askFor={askFor} decisionDays={d.streamer?.leaveDecisionDays ?? 7} pickDays={d.streamer?.pickDays ?? 3} />}
        {!transferOn && leaveOn && <Text style={st.note}>Bir ajansa geçmek için önce ajanstan ayrılırsın, ardından {d.streamer?.pickDays ?? 3} gün içinde bir ajansa katılırsın.</Text>}
      </Panel>
    </Section>
  );
}

type LeaveProps = { demo: boolean; reload: () => void; askFor: ReturnType<typeof useAsk>[1]; decisionDays: number; pickDays: number };
/**
 * Ajanstan ayrıl (owners, 10 Dec 2026): ask → the agency lets me go free or names a fee → I pay it or withdraw.
 * My request and its steps, for this screen (LeaveFlow) and Yayıncı Merkezi's last line (components/leave-foot).
 */
export function useLeave({ demo, reload, askFor, decisionDays, pickDays }: LeaveProps) {
  const { me } = useApp();
  const q = useNet<LeaveState>(me.name, agencyNet.leaveState, () => ({ leave: null, withdrawable: 0, nextAt: null }), ['leave']);
  const done = () => (q.reload(), reload());
  const ask = async () => {
    const r = await askFor({ title: 'Ajanstan ayrıl', message: `Talebin ajans sahibine gider. Ücretsiz bırakabilir ya da bir ayrılma ücreti yazabilir; cevap vermezse ${decisionDays} gün sonra ücretsiz ayrılırsın. İstersen kısa bir not yaz.`, reasonLabel: 'Not (isteğe bağlı)', min: 0, confirm: 'Talep gönder', danger: true, place: 'agency.leave', check: (t) => { const c = checkNote(t); return 'error' in c ? c.error : null; } });
    if (!r) return;
    const c = checkNote(r.reason);
    if ('error' in c) return showAlert('Not', c.error);
    await runAction(demo, () => agencyNet.leave(c.note), 'Ayrılma talebin ajansa iletildi.', done);
  };
  const withdraw = (l: Leave) =>
    showAlert('Talebi geri çek', 'Ayrılma talebin kapanır ve ajansta kalırsın. Yeni talep için bekleme süresi geçerli olur.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Geri çek', style: 'destructive', onPress: () => void runAction(demo, () => agencyNet.withdrawLeave(l.id), 'Talebin geri çekildi.', done) },
    ]);
  const pay = (l: Leave) =>
    showAlert('Öde ve ayrıl', `${feeText(l.fee ?? 0)} kullanılabilir elmasından düşülür ve ${l.agency.name} ajansından ayrılırsın. Bu işlem geri alınmaz.`, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: `${feeText(l.fee ?? 0)} öde`, onPress: () => void runAction(demo, () => agencyNet.payLeave(l.id), `Ayrıldın. ${pickNote(pickDays)}`, done) },
    ]);
  return { state: q.data, error: q.error, ask, withdraw, pay };
}

function LeaveFlow(p: LeaveProps) {
  const { state, error, ask, withdraw, pay } = useLeave(p);
  const { decisionDays } = p;
  if (!state) return error ? <Text style={st.note}>{error}</Text> : null;
  const { leave, withdrawable, nextAt } = state;
  const open = leaveStep(leave) === 'ask' ? null : leave;
  if (!open) {
    // The server sends nextAt only while the wait lasts.
    const waitUntil = nextAt;
    return (
      <View style={{ gap: space.sm }}>
        <Button title="Ajanstan ayrıl" variant="danger" small icon="exit-outline" onPress={ask} disabled={!!waitUntil} />
        {waitUntil ? <Text style={st.note}>Yeni bir ayrılma talebini {fmtDateTime(waitUntil)} tarihinden sonra açabilirsin.</Text> : null}
        {leave?.status === 'cancelled' && <Text style={st.note}>Son talebin yönetim tarafından kapatıldı.</Text>}
      </View>
    );
  }
  if (open.status === 'pending')
    return (
      <View style={st.transfer}>
        <View style={ns.rowBetween}>
          <Text style={[ns.title, { fontSize: 15, flex: 1 }]}>Ayrılma talebin</Text>
          <Pill text="Ajans cevabı bekleniyor" tone="money" icon="time-outline" />
        </View>
        <Text style={ns.dim}>{fmtDate(open.createdAt)} tarihinde gönderdin. Ajans cevap vermezse {decisionDays} gün sonra ücretsiz ayrılırsın.</Text>
        <Button title="Talebi geri çek" variant="ghost" small onPress={() => withdraw(open)} />
      </View>
    );
  const fee = open.fee ?? 0;
  const lack = shortBy(fee, withdrawable);
  return (
    <View style={st.transfer}>
      <View style={ns.rowBetween}>
        <Text style={[ns.title, { fontSize: 15, flex: 1 }]}>Ayrılma ücreti {feeText(fee)}</Text>
        <Pill text="Ödeme bekleniyor" tone="money" icon="diamond-outline" />
      </View>
      <Text style={ns.dim}>Kullanılabilir {withdrawable.toLocaleString('tr-TR')} elmas. Ödeyene kadar ajansındasın.</Text>
      {lack > 0 && <Text style={st.note}>Bakiye yetersiz: {lack.toLocaleString('tr-TR')} elmas daha gerekli.</Text>}
      <Button title="Öde ve ayrıl" onPress={() => pay(open)} disabled={lack > 0} />
      <Button title="Talebi geri çek" variant="ghost" small onPress={() => withdraw(open)} />
    </View>
  );
}

const pickNote = (days: number) => `${days} gün içinde bir ajansa katıl; katılmazsan yönetim yayıncısı olursun.`;

export function TransferCard({ t }: { t: Transfer }) {
  return (
    <View style={st.transfer}>
      <View style={ns.rowBetween}>
        <Text style={[ns.title, { fontSize: 15, flex: 1 }]}>{TRANSFER_TEXT[t.kind]}</Text>
        <Pill text={TRANSFER_STATUS[t.status]} tone={statusTone(t.status)} />
      </View>
      {!!(t.streamer?.name ?? t.agency?.name) && <Text style={[ns.title, { fontSize: 14 }]}>{t.streamer?.name ?? t.agency?.name}</Text>}
      <Text style={ns.dim}>
        {t.from?.name ?? (t.kind === 'streamer_move' ? 'Merkez hesabı' : '—')}
        {t.to ? ` → ${t.to.name ?? '—'}` : t.kind === 'streamer_leave' ? ' → ajanssız' : ''}
      </Text>
      <View style={st.pills}>
        {t.needs.map((p) => (
          <Pill key={p} text={`${PARTY_TEXT[p] ?? p}${t.approvals[p] ? ' onayladı' : ' bekleniyor'}`} tone={t.approvals[p] ? 'success' : 'money'} icon={t.approvals[p] ? 'checkmark' : 'time-outline'} />
        ))}
      </View>
      {t.fee > 0 && <Text style={ns.dim}>Transfer ücreti: {t.fee.toLocaleString('tr-TR')} elmas</Text>}
      {!!t.feeRule && <Text style={st.note}>{t.feeRule.rule}</Text>}
      {!!t.reason && <Text style={ns.dim}>Gerekçe: {t.reason}</Text>}
    </View>
  );
}

/** What the join tab offers by the streamer rules: pick a gender, the women-only note, a transfer from the centre, or the code. */
function StreamerJoin({ d, demo, reload, askFor }: { d: Me; demo: boolean; reload: () => void; askFor: ReturnType<typeof useAsk>[1] }) {
  const s = d.streamer;
  // One streamer per phone (owners, 26 Nov 2026): this phone's streamer is another account; nothing to join here.
  if (s?.deviceTaken)
    return (
      <Panel>
        <Text style={ns.title}>Bu telefonda yayıncı hesabı var</Text>
        <Text style={ns.dim}>Bir telefonda yalnız bir hesap yayıncı olabilir. Bu hesapla uygulamayı normal kullanıcı olarak kullanabilirsin.</Text>
      </Panel>
    );
  if (s && !s.eligible && !s.gender) return <PickGender demo={demo} reload={reload} />;
  if (s && !s.eligible)
    return (
      <Panel>
        <Text style={ns.title}>Ajanslar kadın yayıncılar için</Text>
        <Text style={ns.dim}>Ajanslarda yalnız kadın hesaplar yayıncı olabilir. Erkek hesaplar katkısını Aile üyesi olarak verir.</Text>
        <Text style={ns.dim}>Ajans asistanı olabilirsin: ajansa yayıncı getirir, onların kazancından ajans komisyonunun payını elmas olarak alırsın ve çekebilirsin. Ajans sahibine 8 haneli ID’ni ver; sana asistanlık teklifi gönderir.</Text>
        <Button title="Aileye git" variant="tonal" icon="people-outline" onPress={() => router.push('/aile' as Href)} />
      </Panel>
    );
  if (s?.held) {
    if (d.transfer) return <TransferCard t={d.transfer} />;
    // Transfer is closed for now (owners, 10 Dec 2026): the centre moves her.
    if (s.transferEnabled === false)
      return (
        <Panel>
          <View style={ns.rowBetween}>
            <Text style={[ns.title, { flex: 1 }]}>Yönetim yayıncısısın</Text>
            <Pill text="Yönetim taşır" tone="money" icon="swap-horizontal" />
          </View>
          <Text style={ns.dim}>Kazancın ve para çekme hakkın sürer. Bir ajansa geçmek için Destek’e yaz; yönetim seni taşır.</Text>
        </Panel>
      );
    const request = async () => {
      const r = await askFor({
        title: 'Ajansa geçiş talebi',
        message: 'Geçmek istediğin ajansın kodunu yaz. Önce ajans, sonra merkez onaylar; onaylanınca üyeliğin başlar.',
        field: { label: 'Ajans kodu', placeholder: 'Örn. MVD4K2' },
        confirm: 'Talep gönder',
        place: 'agency.transfer',
      });
      if (r) await runAction(demo, () => agencyNet.transfer(r.field.toUpperCase(), r.reason), 'Transfer talebin gönderildi.', reload);
    };
    return (
      <Panel>
        <View style={ns.rowBetween}>
          <Text style={[ns.title, { flex: 1 }]}>Yönetim yayıncısısın</Text>
          <Pill text="Transferle geçiş" tone="money" icon="swap-horizontal" />
        </View>
        <Text style={ns.dim}>
          Kayıttan sonraki {s.pickDays} gün içinde bir ajansa katılmadığın (ya da ajanstan ayrıldığın) için yönetime bağlı yayıncısın; kazancın ve para çekme hakkın sürer. Bir ajansa kodla katılamazsın, ancak transfer talebiyle geçebilirsin; talebi ajans ve merkez onaylar.
        </Text>
        <Button title="Transfer talebi oluştur" icon="swap-horizontal" onPress={request} />
      </Panel>
    );
  }
  return <Join demo={demo} reload={reload} pickUntil={s?.pickUntil ?? null} />;
}

/** The gender is chosen once (the server refuses a change); only women's accounts can join an agency. */
function PickGender({ demo, reload }: { demo: boolean; reload: () => void }) {
  const pick = (g: 'Kadın' | 'Erkek') =>
    showAlert(`Cinsiyetin: ${shown(g)}`, 'Cinsiyet bir kez seçilir ve sonradan değiştirilemez. Emin misin?', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Onayla', onPress: () => void runAction(demo, () => updateProfile({ gender: g }), undefined, reload) },
    ]);
  return (
    <Panel>
      <Text style={ns.title}>Önce cinsiyetini seç</Text>
      <Text style={ns.dim}>Ajanslarda yalnız kadın hesaplar yayıncı olabilir. Cinsiyet bir kez seçilir.</Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button title="Kadın" variant="tonal" onPress={() => pick('Kadın')} style={{ flex: 1 }} />
        <Button title="Erkek" variant="tonal" onPress={() => pick('Erkek')} style={{ flex: 1 }} />
      </View>
    </Panel>
  );
}

function Join({ demo, reload, pickUntil }: { demo: boolean; reload: () => void; pickUntil: string | null }) {
  const [code, setCode] = useState('');
  const [found, setFound] = useState<{ id: string; name: string; code: string; level: number; parentName: string | null; via: string | null; joinCode: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const look = async () => {
    if (demo) return showAlert('Örnek veri', 'Sunucuya bağlanılamadığı için ajans aranamıyor.');
    setBusy(true);
    try {
      setFound(await agencyNet.lookup(code.trim().toUpperCase()));
    } catch (e) {
      setFound(null);
      showAlert(unavailable(e) ? 'Sunucuya ulaşılamadı' : 'Bulunamadı', unavailable(e) ? 'Bağlantını kontrol edip tekrar dene.' : errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel>
      <Text style={ns.title}>Davet koduyla katıl</Text>
      <Text style={ns.dim}>Ajansının ya da ajans asistanının verdiği kodu yaz; onaylayınca hemen ajansa katılırsın. Aynı anda tek ajansa bağlı olabilirsin; ayrılmak için ajansından ayrılma talebi açarsın.</Text>
      {!!pickUntil && <Text style={st.note}>Bir ajansa katıl: {fmtDate(pickUntil)} tarihine kadar kodla doğrudan katılabilirsin; katılmazsan yönetim yayıncısı olursun ve yönetim seni taşır.</Text>}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <TextInput
          value={code}
          onChangeText={(t) => {
            setCode(t.toUpperCase());
            setFound(null);
          }}
          placeholder="Ajans kodu"
          placeholderTextColor={colors.textDim}
          autoCapitalize="characters"
          maxLength={12}
          style={[ns.input, { flex: 1 }]}
        />
        <Button title={busy ? 'Aranıyor' : 'Ara'} variant="tonal" onPress={look} disabled={busy || code.trim().length < 4} />
      </View>
      {found && (
        <View style={st.found}>
          <Ionicons name="business-outline" size={20} color={semantic.action} />
          <View style={{ flex: 1 }}>
            <Text style={[ns.title, { fontSize: 15 }]}>{found.name}</Text>
            <Text style={ns.dim}>Ajans · kod {found.code}</Text>
            {!!found.via && <Text style={ns.dim}>Davet eden: {found.via} (ajans asistanı)</Text>}
          </View>
        </View>
      )}
      <Button
        title="Ajansa katıl"
        disabled={!found}
        onPress={() => {
          if (!found) return;
          showAlert('Ajansa katıl', `${found.name} ajansına katılacaksın. Sonradan ayrılmak için ayrılma talebi açman gerekir.`, [
            { text: 'Vazgeç', style: 'cancel' },
            {
              text: 'Katıl',
              onPress: () => {
                let done = `${found.name} ajansına katıldın.`;
                void runAction(
                  demo,
                  async () => {
                    // The code that was looked up: an agency assistant's own code records who brought me.
                    const r = await agencyNet.join(found.joinCode, 'code');
                    // A second account on the same phone goes to the first account's agency (server rule).
                    if (r.sameDevice && r.membership) done = `Bu telefondaki ilk hesabın ${r.membership.agency.name} ajansında; bu hesap da oraya bağlandı.`;
                    else if (r.request) done = 'İsteğin ajansa iletildi.';
                    // The gender check may be done while the agency decides.
                    const note = joinedNote(parseEarnVerify(r.verify));
                    if (note) done = `${done}\n\n${note}`;
                  },
                  undefined,
                  () => {
                    showAlert('Tamam', done);
                    reload();
                  },
                );
              },
            },
          ]);
        }}
      />
    </Panel>
  );
}

function Sent({ name }: { name: string }) {
  return (
    <Panel>
      <Text style={ns.title}>Başvurun inceleniyor</Text>
      <Text style={ns.dim}>{name} için başvurun merkezde. Sonuç bildirim olarak gelecek.</Text>
    </Panel>
  );
}

function Apply({ demo, reload }: { demo: boolean; reload: () => void }) {
  const [f, setF] = useState({ name: '', parentCode: '', region: '', contactName: '', contactPhone: '', expected: '', description: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const send = () => {
    // The name and region are shown to others; the contact fields and the description go to reviewers only.
    const refusal = contactRefusal(f.name.trim(), 'agency.name') ?? contactRefusal(f.region.trim(), 'agency.region');
    if (refusal) return showAlert(CONTACT_TITLE, refusal);
    void runAction(
      demo,
      () =>
        agencyNet.apply({
          name: f.name.trim(),
          parentCode: f.parentCode.trim().toUpperCase() || undefined,
          country: raw('Türkiye'),
          region: f.region.trim() || undefined,
          contactName: f.contactName.trim() || undefined,
          contactPhone: f.contactPhone.trim() || undefined,
          expectedStreamers: Number.parseInt(f.expected, 10) || undefined,
          description: f.description.trim() || undefined,
        }),
      'Başvurun merkeze iletildi. Sonuç bildirim olarak gelecek.',
      reload,
    );
  };
  return (
    <Panel>
      <Text style={ns.title}>Ajans başvurusu</Text>
      <Text style={ns.dim}>Seni bir ajans getirdiyse kodunu yaz; o ajans yalnız adını görür, sana karışamaz. Yoksa boş bırak.</Text>
      <Field label="Ajans adı" value={f.name} onChange={set('name')} placeholder="En az 2 karakter" />
      <Field label="Referans ajans kodu (isteğe bağlı)" value={f.parentCode} onChange={(v) => set('parentCode')(v.toUpperCase())} placeholder="Örn. MVD4K2" />
      <Field label="Bölge" value={f.region} onChange={set('region')} placeholder="Şehir" />
      <Field label="Yetkili" value={f.contactName} onChange={set('contactName')} placeholder="Ad soyad" />
      <Field label="Telefon" value={f.contactPhone} onChange={set('contactPhone')} placeholder="+90" keyboard="phone-pad" />
      <Field label="Beklenen yayıncı sayısı" value={f.expected} onChange={set('expected')} placeholder="0" keyboard="number-pad" />
      <Field label="Açıklama" value={f.description} onChange={set('description')} placeholder="Ajansını kısaca anlat" multiline />
      <Button title="Başvuruyu gönder" disabled={f.name.trim().length < 2} onPress={send} />
    </Panel>
  );
}

export function Field({ label, value, onChange, placeholder, keyboard, multiline }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; keyboard?: 'default' | 'number-pad' | 'phone-pad' | 'decimal-pad'; multiline?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={st.label}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.textDim} keyboardType={keyboard ?? 'default'} multiline={multiline} style={[ns.input, multiline && { minHeight: 80, textAlignVertical: 'top' }]} />
    </View>
  );
}

const st = tonedSheet({
  body: { padding: space.lg, paddingBottom: 48 },
  center: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  centerIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,95,162,0.14)' },
  agency: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  monogram: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,95,162,0.14)', borderWidth: 1, borderColor: 'rgba(255,95,162,0.3)' },
  monoText: { color: semantic.action, fontSize: 20, fontFamily: fonts.display },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  rowActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, paddingHorizontal: 14, paddingBottom: 10 },
  note: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  transfer: { gap: 8, padding: space.md, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.04)' },
  found: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: 14, backgroundColor: 'rgba(255,95,162,0.08)', borderWidth: 1, borderColor: 'rgba(255,95,162,0.25)' },
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
});
