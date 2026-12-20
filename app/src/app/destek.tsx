import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Image, Pressable, ScrollView, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/text';
import { Art } from '@/components/Art';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { Button, Card, GradientButton, Header } from '@/components/ui';
import { FAQ, TICKET_CATEGORIES, type TicketCategory } from '@/data/catalog';
import { showAlert } from '@/lib/alert';
import { ApiError } from '@/lib/api';
import { shown } from '@/lib/i18n';
import { liveMode, message, myServerId } from '@/lib/live';
import { type PickedImage } from '@/lib/live/profile';
import { answerTicket, closeMyTicket, giveToStaff, refreshTickets, sendTicket, useLiveTickets } from '@/lib/live/support';
import { openSupportMail } from '@/lib/open-mail';
import { SUPPORT_ACTIONS, supportActionHref } from '@/lib/support-actions';
import { SUPPORT_EMAIL, supportRequestMail } from '@/lib/support-mail';
import { TICKET_MAX_PHOTOS, aiNote, ticketProblem, ticketSummary, type TicketReply, type TicketView } from '@/lib/support-tickets';
import { useApp, type Ticket } from '@/store';
import { makeStyles, useTheme, type Theme } from '@/theme';
import { inTone } from '@/lib/tone';

const statusColor = ({ colors, semantic }: Theme, status: Ticket['status']): string =>
  ({ Açık: colors.gold, Yanıtlandı: semantic.diamondText, Çözüldü: colors.green, 'Yeniden açıldı': colors.primaryText })[status];

// Quick-help chips → the matching ticket category.
const TOPICS: { label: string; category: TicketCategory }[] = [
  { label: 'Hesap ve yetkiler', category: 'Hesap kısıtlaması' },
  { label: 'Elmas ve jeton', category: 'Kazanç' },
  { label: 'İhlal Raporu', category: 'Şikâyet' },
  { label: 'Yükleme', category: 'Ödeme' },
  { label: 'Olağanüstü', category: 'Güvenlik' },
  { label: 'Doğrulama', category: 'Üyelik' },
  { label: 'Diğer', category: 'Teknik' },
];
const FAQ_PREVIEW = 3;

type View_ = 'home' | 'faq' | 'new' | 'list';

export default function SupportScreen() {
  // tab=talepler: Taleplerim (a staff reply's notice links here).
  const { kategori, tab: tabParam } = useLocalSearchParams<{ kategori?: string; tab?: string }>();
  const { tickets: demoTickets, createTicket } = useApp();
  const { colors, gradientDeep, tone } = useTheme();
  const styles = useStyles();
  const initial = TICKET_CATEGORIES.includes(kategori as TicketCategory) ? (kategori as TicketCategory) : 'Teknik';
  const [tab, setTab] = useState<View_>(kategori ? 'new' : tabParam === 'talepler' ? 'list' : 'home');
  const [category, setCategory] = useState<TicketCategory>(initial);
  const [feedback, setFeedback] = useState(false);
  const [text, setText] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  // Live mode: tickets, their threads and evidence photos are on the server (lib/live/support, server/api/support.mjs);
  // staff answer from Yönetim › Destek. The demo keeps its prototype tickets with a sample answer.
  const live = liveMode();
  const server = useLiveTickets();
  const tickets: CardTicket[] = live ? (server.tickets ?? []) : demoTickets;
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [sending, setSending] = useState(false);
  // Yapay zekâ (server/api/support-ai.mjs): what the form says, and the person's "only staff".
  const [staffOnly, setStaffOnly] = useState(false);
  const note = live ? aiNote(server.ai, category, feedback, photos.length) : null;

  const openNew = (c: TicketCategory, isFeedback = false) => {
    setCategory(c);
    setFeedback(isFeedback);
    setTab('new');
  };

  const email = () => openSupportMail(supportRequestMail(feedback ? 'Geri bildirim' : category, live ? myServerId() : null, feedback));

  const submit = async () => {
    if (!live) {
      if (text.trim().length < 10) return showAlert('Lütfen sorunu biraz daha detaylı anlat (en az 10 karakter)');
      const no = createTicket(category, (feedback ? '[Geri bildirim] ' : '') + text.trim());
      setText('');
      setFeedback(false);
      setTab('list');
      return showAlert('Talep oluşturuldu', `Talep numaran #${no}. Yanıtlar ve durum değişiklikleri burada görünür.`);
    }
    const problem = ticketProblem(text, photos.length);
    if (problem) return showAlert(problem);
    setSending(true);
    try {
      const t = await sendTicket({ category, text: text.trim(), feedback, photos, ai: note !== null && !staffOnly });
      setText('');
      setFeedback(false);
      setPhotos([]);
      setTab('list');
      showAlert('Talep oluşturuldu', `Talep numaran #${t.number}. Yanıt geldiğinde Similar Ekibi’nde ve bildirimle haber veririz; yanıtlar burada görünür.`);
    } catch (e) {
      // A server without tickets yet: the request can still go as an e-mail.
      if (e instanceof ApiError && e.status === 404) showAlert('Talep gönderilemedi', 'Destek talebi şu an açılamıyor. E-postayla yazabilirsin.', [{ text: 'Vazgeç', style: 'cancel' }, { text: 'E-posta yaz', onPress: email }]);
      else showAlert('Talep gönderilemedi', message(e));
    } finally {
      setSending(false);
    }
  };

  const addEvidence = async () => {
    if (!live) return showAlert('Kanıt ekleme', 'Ekran görüntüsü ekleme gerçek sürümde dosya seçiciyle yapılır (demo).');
    if (photos.length >= TICKET_MAX_PHOTOS) return showAlert('Kanıt ekleme', `En fazla ${TICKET_MAX_PHOTOS} fotoğraf eklenebilir.`);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setPhotos((p) => [...p, { uri: a.uri, mimeType: a.mimeType, width: a.width, height: a.height }].slice(0, TICKET_MAX_PHOTOS));
  };

  const faqItem = (f: (typeof FAQ)[number], i: number, last: boolean) => (
    <Pressable key={f.q} onPress={() => setOpenFaq(openFaq === i ? null : i)} style={[styles.faqRow, !last && styles.divider]}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={styles.faqQ}>{f.q}</Text>
        <Ionicons name={openFaq === i ? 'chevron-up' : 'chevron-forward'} size={18} color={colors.textDim} />
      </View>
      {openFaq === i && <Text style={styles.dim}>{f.a}</Text>}
    </Pressable>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoid style={{ flex: 1 }}>
        <Header title={tab === 'home' ? '' : 'Müşteri hizmetleri'} />
        {tab !== 'home' && (
          <View style={styles.segment}>
            <Pressable onPress={() => setTab('home')} style={styles.segBtn} accessibilityLabel="Müşteri hizmetleri ana sayfa">
              <Ionicons name="home" size={15} color={colors.text} />
            </Pressable>
            {(
              [
                ['faq', 'SSS'],
                ['new', feedback ? 'Geri bildirim' : 'Yeni talep'],
                ['list', `Taleplerim (${tickets.length})`],
              ] as const
            ).map(([k, l]) => (
              <Pressable key={k} onPress={() => setTab(k)} style={[styles.segBtn, { flexShrink: 1 }, tab === k && styles.segActive]}>
                <Text style={[styles.segText, tab === k && styles.segTextOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {l}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {tab === 'home' && (
            <>
              <View style={styles.hero}>
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={styles.heroTitle}>Müşteri hizmetleri</Text>
                  <Text style={styles.heroSub}>Merhaba, size nasıl yardımcı olabilirim?</Text>
                </View>
                <LinearGradient colors={gradientDeep} style={styles.bot}>
                  <Art name="maskot-destek-botu" size={38} />
                </LinearGradient>
              </View>

              <View style={styles.topics}>
                {TOPICS.map((t) => (
                  <Pressable key={t.label} onPress={() => openNew(t.category)} style={({ pressed }) => [styles.topic, pressed && { backgroundColor: colors.cardAlt }]}>
                    <Text style={styles.topicText}>{t.label}</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.textDim} />
                  </Pressable>
                ))}
              </View>

              <Card style={{ paddingVertical: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 }}>
                  <Ionicons name="help-circle" size={18} color={colors.primaryText} />
                  <Text style={styles.cardTitle}>SSS</Text>
                  <View style={{ flex: 1 }} />
                  {FAQ.length > FAQ_PREVIEW && (
                    <Pressable onPress={() => setTab('faq')} hitSlop={8}>
                      <Text style={[styles.dim, { color: colors.primaryText, fontWeight: '700' }]}>Tümü</Text>
                    </Pressable>
                  )}
                </View>
                {FAQ.slice(0, FAQ_PREVIEW).map((f, i, arr) => faqItem(f, i, i === arr.length - 1))}
              </Card>

              {/* The same place Mesajlar › Çevrim içi hizmet opens: a ticket the support team answers here. */}
              <ServiceRow icon="headset" tint={[inTone(tone, '#FF5FA2'), inTone(tone, '#D02E78')]} title="Çevrimiçi müşteri hizmetleri" sub="Manuel servis süresi 9:00 - 19:00" onPress={() => openNew(category)} />
              <ServiceRow icon="create" tint={['#3B82F6', '#C2306E']} title="Geri bildirim" onPress={() => openNew('Teknik', true)} />
              <ServiceRow icon="chatbubbles" tint={['#38BDF8', '#3B82F6']} title="Sorun Takibi" sub={ticketSummary(tickets)} onPress={() => setTab('list')} />
              <ServiceRow icon="mail" tint={['#5B7BA6', '#34507A']} title="Resmi e-posta" sub={SUPPORT_EMAIL} onPress={() => openSupportMail({ subject: 'Similar Club destek' })} />
            </>
          )}

          {tab === 'faq' && <Card style={{ paddingVertical: 4 }}>{FAQ.map((f, i, arr) => faqItem(f, i, i === arr.length - 1))}</Card>}

          {tab === 'new' && (
            <Card style={{ gap: 10 }}>
              {feedback && <Text style={styles.dim}>Uygulamayı geliştirmemize yardım et: öneri, hata veya beğenmediğin bir şeyi yaz.</Text>}
              <Text style={styles.label}>Kategori</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {TICKET_CATEGORIES.map((c) => (
                  <Pressable key={c} onPress={() => setCategory(c)} style={[styles.chip, category === c && { borderColor: colors.primaryText }]}>
                    <Text style={styles.chipText}>{shown(c)}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.label}>Açıklama</Text>
              <TextInput
                value={text}
                onChangeText={setText}
                multiline
                maxLength={live ? 2000 : undefined}
                placeholder={feedback ? 'Önerini veya geri bildirimini yaz…' : 'Ne oldu? Tarih, kullanıcı ID veya işlem numarası eklersen daha hızlı çözeriz.'}
                placeholderTextColor={colors.textDim}
                style={[styles.input, { minHeight: 110 }]}
              />
              {photos.length > 0 && (
                <View style={styles.photos}>
                  {photos.map((p, i) => (
                    <View key={p.uri}>
                      <Image source={{ uri: p.uri }} style={styles.photo} accessibilityLabel={`Kanıt ${i + 1}`} />
                      <Pressable onPress={() => setPhotos((xs) => xs.filter((x) => x.uri !== p.uri))} hitSlop={8} style={styles.photoRemove} accessibilityLabel={`Kanıt ${i + 1} kaldır`}>
                        <Ionicons name="close" size={14} color="#fff" />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
              <Pressable onPress={() => void addEvidence()} style={styles.attach} accessibilityRole="button">
                <Ionicons name="attach" size={18} color={colors.textDim} />
                <Text style={styles.dim}>{live ? `Kanıt ekle (ekran görüntüsü · ${photos.length}/${TICKET_MAX_PHOTOS})` : 'Kanıt ekle (ekran görüntüsü)'}</Text>
              </Pressable>
              {note && (
                <View style={styles.aiBox}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Ionicons name="sparkles" size={16} color={colors.primaryText} />
                    <Text style={[styles.dim, { flex: 1 }]}>{note}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={[styles.chipText, { flex: 1 }]}>Yalnız yetkili yanıtlasın</Text>
                    <Switch value={staffOnly} onValueChange={setStaffOnly} accessibilityLabel="Yalnız yetkili yanıtlasın" />
                  </View>
                </View>
              )}
              {live ? <Button title={sending ? 'Gönderiliyor…' : 'Gönder'} icon="send" disabled={sending} onPress={() => void submit()} /> : <GradientButton title="Gönder" icon="send" onPress={() => void submit()} />}
              <Text style={[styles.dim, { textAlign: 'center' }]}>Canlı destek 9:00 - 19:00 arasında yanıt verir; diğer saatlerde talebin sıraya alınır.</Text>
            </Card>
          )}

          {tab === 'list' &&
            (live && server.tickets === null ? (
              server.failed ? (
                <View style={{ alignItems: 'center', gap: 10, marginTop: 30 }}>
                  <Text style={styles.dim}>Talepler yüklenemedi. İnternetini kontrol edip tekrar dene.</Text>
                  <Button title="Tekrar dene" icon="refresh" small variant="tonal" onPress={() => void refreshTickets()} />
                </View>
              ) : (
                <Text style={[styles.dim, { textAlign: 'center', marginTop: 30 }]}>Talepler yükleniyor…</Text>
              )
            ) : tickets.length === 0 ? (
              <Text style={[styles.dim, { textAlign: 'center', marginTop: 30 }]}>Henüz talebin yok.</Text>
            ) : (
              tickets.map((t) => <TicketCard key={t.id} t={t} live={live} />)
            ))}
        </ScrollView>
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

function ServiceRow({ icon, tint, title, sub, onPress }: { icon: keyof typeof Ionicons.glyphMap; tint: readonly [string, string]; title: string; sub?: string; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}>
      <Card style={styles.service}>
        <LinearGradient colors={tint} style={styles.serviceIcon}>
          <Ionicons name={icon} size={24} color="#fff" />
        </LinearGradient>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.serviceTitle}>{title}</Text>
          {sub && <Text style={styles.dim}>{sub}</Text>}
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
      </Card>
    </Pressable>
  );
}

type CardTicket = Omit<Ticket, 'replies'> & { replies: TicketReply[] } & Partial<Pick<TicketView, 'photos' | 'toStaff' | 'waitsStaff'>>;

/** One ticket and its thread. Live mode: a reply and the close go to the server (lib/live/support). */
function TicketCard({ t, live }: { t: CardTicket; live: boolean }) {
  const { replyTicket, setTicketStatus } = useApp();
  const theme = useTheme();
  const { colors, dark } = theme;
  const styles = useStyles();
  const [reply, setReply] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = (job: () => Promise<void>, failed: string) => {
    setBusy(true);
    job()
      .catch((e: unknown) => showAlert(failed, message(e)))
      .finally(() => setBusy(false));
  };
  const send = () => {
    const text = reply.trim();
    if (!text) return;
    if (!live) {
      replyTicket(t.id, text);
      return setReply('');
    }
    run(async () => {
      await answerTicket(t.id, text);
      setReply('');
    }, 'Mesaj gönderilemedi');
  };
  const close = () => (live ? run(() => closeMyTicket(t.id), 'Talep kapatılamadı') : setTicketStatus(t.id, 'Çözüldü'));
  return (
    <Card style={{ gap: 8 }}>
      <Pressable onPress={() => setOpen((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>
            #{t.number} · {shown(t.category)}
          </Text>
          <Text style={styles.dim} numberOfLines={open ? undefined : 1}>
            {t.text}
          </Text>
        </View>
        <Text style={{ color: statusColor(theme, t.status), fontWeight: '800', fontSize: 12 }}>{shown(t.status)}</Text>
      </Pressable>
      {open && (
        <>
          {!!t.photos?.length && (
            <View style={styles.photos}>
              {t.photos.map((uri, i) => (
                <Image key={uri} source={{ uri }} style={styles.photo} accessibilityLabel={`Kanıt ${i + 1}`} />
              ))}
            </View>
          )}
          {t.replies.map((r, i) => (
            <View key={i} style={[styles.reply, r.from === 'me' && { alignSelf: 'flex-end', backgroundColor: colors.primary }]}>
              {r.ai && (
                <View style={styles.aiBadge}>
                  <Ionicons name="sparkles" size={11} color={colors.primaryText} />
                  <Text style={{ color: colors.primaryText, fontSize: 11, fontWeight: '800' }}>Yapay zekâ yanıtı · hata olabilir</Text>
                </View>
              )}
              <Text style={{ color: r.from === 'me' ? '#fff' : colors.text, fontSize: 13 }}>{r.text}</Text>
              {/* The answer's button (lib/support-actions): one of the app's own screens, never a link. */}
              {r.action && r.from === 'support' && (
                <Pressable style={styles.action} onPress={() => router.push(supportActionHref(r.action!))} accessibilityRole="button">
                  <Text style={styles.actionText}>{SUPPORT_ACTIONS[r.action].label}</Text>
                  <Ionicons name="chevron-forward" size={14} color="#fff" />
                </Pressable>
              )}
              <Text style={[styles.dim, { fontSize: 11 }, r.from === 'me' && !dark && { color: 'rgba(255,255,255,0.8)' }]}>
                {r.ai ? 'Yapay zekâ' : r.from === 'support' ? 'Destek' : 'Sen'} · {r.time}
              </Text>
            </View>
          ))}
          {live && t.toStaff && (
            <Pressable style={[styles.secondary, { alignSelf: 'flex-start' }, busy && { opacity: 0.5 }]} disabled={busy} onPress={() => run(() => giveToStaff(t.id), 'Yetkiliye aktarılamadı')} accessibilityRole="button">
              <Text style={{ color: colors.primaryText, fontWeight: '700' }}>Yetkiliye aktar</Text>
            </Pressable>
          )}
          {live && t.waitsStaff && <Text style={styles.dim}>Bu talebi destek ekibimiz yanıtlayacak. Yanıt gelince haber veririz.</Text>}
          <TextInput value={reply} onChangeText={setReply} maxLength={live ? 2000 : undefined} placeholder="Ek bilgi yaz / itiraz et" placeholderTextColor={colors.textDim} style={styles.input} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {live ? <Button small title={busy ? 'Gönderiliyor…' : 'Gönder'} disabled={busy} onPress={send} /> : <GradientButton small title="Gönder" onPress={send} />}
            {t.status !== 'Çözüldü' && (
              <Pressable style={[styles.secondary, busy && { opacity: 0.5 }]} disabled={busy} onPress={close}>
                <Text style={{ color: colors.green, fontWeight: '700' }}>Çözüldü olarak kapat</Text>
              </Pressable>
            )}
          </View>
        </>
      )}
    </Card>
  );
}

const useStyles = makeStyles(({ colors, lift }) => ({
  // maxWidth, not a margin: a content-sized row only shrinks its tabs when it has a limit of its own (Yoga).
  segment: { flexDirection: 'row', alignSelf: 'center', maxWidth: '95%', backgroundColor: colors.card, borderRadius: 999, padding: 4, ...lift },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  heroTitle: { color: colors.text, fontSize: 28, fontWeight: '900' },
  heroSub: { color: colors.textDim, fontSize: 16 },
  bot: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginVertical: 6 },
  topic: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.card, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 11, ...lift },
  topicText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  cardTitle: { color: colors.text, fontWeight: '800', fontSize: 17 },
  faqRow: { paddingVertical: 10, gap: 6 },
  faqQ: { color: colors.text, fontSize: 15, flex: 1 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  service: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  serviceIcon: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  serviceTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  segBtn: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 999 },
  segActive: { backgroundColor: colors.primary },
  segText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  segTextOn: { color: '#fff' },
  dim: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  label: { color: colors.textDim, fontWeight: '700', fontSize: 13 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.cardAlt, borderWidth: 1.5, borderColor: 'transparent' },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 12 },
  input: { backgroundColor: colors.cardAlt, borderRadius: 14, color: colors.text, fontSize: 15, paddingHorizontal: 14, paddingVertical: 11, textAlignVertical: 'top' },
  attach: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 13 },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photo: { width: 72, height: 72, borderRadius: 10, backgroundColor: colors.cardAlt },
  photoRemove: { position: 'absolute', top: 4, right: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  reply: { backgroundColor: colors.cardAlt, borderRadius: 12, padding: 10, maxWidth: '90%', gap: 2 },
  aiBox: { gap: 8, backgroundColor: colors.cardAlt, borderRadius: 14, padding: 12 },
  aiBadge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  action: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, marginVertical: 6, backgroundColor: colors.primary, borderRadius: 999, paddingLeft: 14, paddingRight: 10, paddingVertical: 8 },
  actionText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  secondary: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.cardAlt, justifyContent: 'center' },
}));
