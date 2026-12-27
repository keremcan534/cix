// Mesajlar › SimilarClub Sistem (Similar Ekibi in older apps): everything the management sends (events, updates,
// rewards, rules, announcements, and notices for me alone) and my account's own notices (earnings, rewards, warnings:
// server/api/system-notices.mjs), newest first, 30 a page (server/api/team.mjs). Opening it marks what it shows as seen.
// Nobody can write here: it has no composer, only the server's notices.
// The demo shows a few sample notices.
import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { Button, Header, VerifiedBadge } from '@/components/ui';
import { AssistantAskActions } from '@/components/assistant-removal';
import { ago } from '@/lib/admin-format';
import { askOf, systemLink, type AskState } from '@/lib/assistant-ask';
import { liveMode } from '@/lib/live';
import { refreshMeStats } from '@/lib/live/me-stats';
import { TEAM_KIND_LABEL, markTeamSeen, teamPage, type TeamKind, type TeamNotice } from '@/lib/live/team';
import { noticeHref } from '@/lib/notice-links';
import { makeStyles, radius, space, useTheme } from '@/theme';
import { BrandLoader } from '@/components/fx/brand-loader';
import { ModalSafeArea } from '@/components/modal-safe-area';

const PAGE = 30;
const KIND_ICON: Record<TeamKind, keyof typeof Ionicons.glyphMap> = {
  event: 'calendar',
  update: 'sparkles',
  reward: 'gift',
  rule: 'shield-checkmark',
  notice: 'megaphone',
};

/** SimilarClub Sistem's categories (server/api/auto-chat-rules.mjs NOTICE_CATEGORIES): their symbol and colour. */
const CATEGORY: Record<string, { icon: keyof typeof Ionicons.glyphMap; color: string; label: string }> = {
  voice_call: { icon: 'call', color: '#0EA5E9', label: 'Sesli arama' },
  video_call: { icon: 'videocam', color: '#7C3AED', label: 'Görüntülü arama' },
  call_paid: { icon: 'receipt', color: '#475569', label: 'Görüşme' },
  message_summary: { icon: 'diamond', color: '#0891B2', label: 'Mesaj kazancı' },
  message_reward: { icon: 'diamond', color: '#0891B2', label: 'Mesaj kazancı' },
  pk: { icon: 'trophy', color: '#D97706', label: 'PK' },
  rocket: { icon: 'rocket', color: '#DB2777', label: 'Roket' },
  event_reward: { icon: 'trophy', color: '#4F46E5', label: 'Etkinlik' },
  bag_gift: { icon: 'gift', color: '#D97706', label: 'Dijital hediye' },
  bonus: { icon: 'gift', color: '#16A34A', label: 'Bonus' },
  performance: { icon: 'warning', color: '#EA580C', label: 'Uyarı' },
  quota: { icon: 'notifications', color: '#64748B', label: 'Bilgi' },
  bond: { icon: 'link', color: '#DB2777', label: 'Bağlar' },
  // VIP aylık değerlendirme (server/api/vip-month.mjs).
  vip: { icon: 'diamond', color: '#B45309', label: 'VIP' },
  // Rütbe süresi: bitişe 7 gün, 3 gün, 24 saat kala, bitince, yenilenince, yükseltilince (server/api/rank-lifecycle.mjs).
  rank: { icon: 'ribbon', color: '#7C2D12', label: 'Rütbe' },
  // Aile liderliğinin yayıncılık hakkı (server/api/family-streamer.mjs).
  streamer_rights: { icon: 'shield-checkmark', color: '#0F766E', label: 'Yayıncılık hakkı' },
  // Every new withdrawal request, to its owner (server/api/withdraw.mjs): a security notice.
  withdrawal: { icon: 'cash', color: '#15803D', label: 'Para çekme' },
  // A password sign-in from a new phone, a new or changed password (server/api/auth.mjs, docs/SIFRE.md).
  security: { icon: 'lock-closed', color: '#1D4ED8', label: 'Hesap güvenliği' },
  // Ajans asistanlığı: the offer, its answer, the share, the removal's steps (server/api/agency-assistants.mjs).
  agency_assistant: { icon: 'business', color: '#7C3AED', label: 'Ajans asistanlığı' },
  coins_bank: { icon: 'wallet', color: '#B45309', label: 'Coins Bank jeton yüklemesi' },
  // Every coin top-up: a purchase on Google Play, the App Store or the web store, a load by the team (server/api/topup-notice.mjs).
  topup: { icon: 'wallet', color: '#B45309', label: 'Jeton yükleme' },
  // Doğum günü (server/api/birthday.mjs): the celebration, drawn on its card (BIRTHDAY_CARD).
  birthday: { icon: 'gift', color: '#DB2777', label: 'Doğum günü' },
  // Coins a store refund took back (server/api/refund-notice.mjs).
  refund: { icon: 'return-down-back', color: '#B91C1C', label: 'İade' },
};
/** The birthday celebration's picture: the women's design or the men's (the notice's data.design). */
const BIRTHDAY_CARD = { kadin: require('../../assets/dogum/kart-kadin.webp'), erkek: require('../../assets/dogum/kart-erkek.webp') };
export const birthdayCardOf = (n: Pick<TeamNotice, 'category' | 'data'>) =>
  n.category === 'birthday' ? BIRTHDAY_CARD[n.data?.design === 'kadin' ? 'kadin' : 'erkek'] : null;

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
/** The demo's Similar Ekibi. */
export const DEMO_TEAM: TeamNotice[] = [
  { id: '5', kind: 'notice', title: 'Asistanlık teklifi', body: 'Yıldız Ajans seni asistan yapmak istiyor: getirdiğin yayıncıların kazancından ajans komisyonunun %40’ı. Onayla ya da reddet.', imageUrl: null, link: null, personal: true, createdAt: hoursAgo(1), category: 'agency_assistant', data: { ask: 'offer', id: 1, agency: 'Yıldız Ajans', state: 'pending' } },
  { id: '4', kind: 'reward', title: 'Hoş geldin hediyen hazır', body: '200 jeton cüzdanına eklendi. Keyifli sohbetler!', imageUrl: null, link: '/cuzdan', personal: true, createdAt: hoursAgo(2) },
  { id: '3', kind: 'event', title: 'Hafta sonu PK turnuvası', body: 'Cumartesi 21:00’de Odalar’da. Haftanın ilk üç odası ödül kazanır.', imageUrl: null, link: '/siralama', personal: false, createdAt: hoursAgo(20) },
  { id: '2', kind: 'rule', title: 'Oda kuralları güncellendi', body: 'Hakaret, reklam ve kişisel bilgi paylaşımı yasaktır. Şikâyetler 24 saat içinde incelenir.', imageUrl: null, link: null, personal: false, createdAt: hoursAgo(50) },
  { id: '1', kind: 'update', title: 'Yeni: Anlar’da yorum beğenme', body: 'Artık yorumları beğenebilir, kendi yorumunu silebilirsin.', imageUrl: null, link: null, personal: false, createdAt: hoursAgo(120) },
];

/** Full screen over Mesajlar; `onUnread` gets what is still new once the shown notices are marked seen. */
export function TeamInbox({ visible, onClose, onUnread }: { visible: boolean; onClose: () => void; onUnread: (n: number) => void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      {visible && <InboxBody onClose={onClose} onUnread={onUnread} />}
    </Modal>
  );
}

function InboxBody({ onClose, onUnread }: { onClose: () => void; onUnread: (n: number) => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const live = liveMode();
  const [items, setItems] = useState<TeamNotice[] | null>(live ? null : DEMO_TEAM);
  const [failed, setFailed] = useState(false);
  const [end, setEnd] = useState(!live);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0);
  // The parent's setter, read when an answer comes back (a new one doesn't reload the list).
  const told = useRef(onUnread);
  useEffect(() => {
    told.current = onUnread;
  });

  useEffect(() => {
    if (!live) {
      told.current(0);
      return;
    }
    let alive = true;
    teamPage()
      .then((r) => {
        if (!alive) return;
        setItems(r.notices);
        setEnd(r.notices.length < PAGE);
        setFailed(false);
        if (r.notices.length) markTeamSeen(r.notices[0].id).then((n) => told.current(n), () => {});
        else told.current(r.unread);
      })
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setRefreshing(false));
    return () => {
      alive = false;
    };
  }, [live, tick]);

  const more = () => {
    if (!live || end || busy || !items?.length) return;
    setBusy(true);
    teamPage(items[items.length - 1].id)
      .then((r) => {
        setItems((xs) => [...(xs ?? []), ...r.notices.filter((n) => !xs?.some((x) => x.id === n.id))]);
        setEnd(r.notices.length < PAGE);
      })
      .catch(() => {})
      .finally(() => setBusy(false));
  };

  /** A question answered here: its message says so at once, and Ben and the agency screens learn of it; null: read again. */
  const answered = (id: string, state: AskState | null) => {
    if (!state) return setTick((t) => t + 1);
    setItems((xs) => xs?.map((n) => (n.id === id ? { ...n, data: { ...n.data, state } } : n)) ?? xs);
    void refreshMeStats().catch(() => {});
  };

  const open = (href: string) => {
    onClose();
    router.push(href as Href);
  };

  return (
    <ModalSafeArea style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header
        title="SimilarClub Sistem"
        onBack={onClose}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel="Resmî SimilarClub hesabı">
            <VerifiedBadge />
          </View>
        }
      />
      {items === null ? (
        failed ? (
          <View style={s.center}>
            <Text style={s.emptyTitle}>Duyurular yüklenemedi</Text>
            <Text style={s.emptyText}>İnternetini kontrol edip tekrar dene.</Text>
            <Button title="Tekrar dene" icon="refresh" small variant="tonal" onPress={() => setTick((t) => t + 1)} />
          </View>
        ) : (
          <View style={s.center}>
            <BrandLoader size={26} />
          </View>
        )
      ) : (
        <FlatList
          data={items}
          keyExtractor={(n) => n.id}
          contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 40 }}
          onEndReached={more}
          onEndReachedThreshold={0.4}
          refreshControl={
            live ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  setTick((t) => t + 1);
                }}
                tintColor={colors.textDim}
              />
            ) : undefined
          }
          ListEmptyComponent={
            <View style={s.center}>
              <Ionicons name="megaphone-outline" size={36} color={colors.textDim} />
              <Text style={s.emptyTitle}>Henüz duyuru yok</Text>
            </View>
          }
          ListFooterComponent={busy && items.length ? <ActivityIndicator color={colors.textDim} style={{ marginTop: space.md }} /> : undefined}
          renderItem={({ item }) => <NoticeCard n={item} href={noticeHref(systemLink(item), live)} onOpen={open} onAnswered={answered} />}
        />
      )}
      {/* One-way: only the server writes here. */}
      <View style={s.closed}>
        <Ionicons name="lock-closed-outline" size={14} color={colors.textDim} />
        <Text style={s.closedText}>Bu resmî bildirim sohbetine mesaj gönderilemez.</Text>
      </View>
    </ModalSafeArea>
  );
}

/** Each kind's colour (the Odalar banner's, components/room-banners): its symbol sits on it. */
const KIND_COLOR: Record<TeamKind, string> = { event: '#4F46E5', update: '#0891B2', notice: '#DB2777', reward: '#D97706', rule: '#0F766E' };

/** One notice: the kind's symbol, the title and the time on one line, the words, its picture; a tap opens its link. */
function NoticeCard({ n, href, onOpen, onAnswered }: { n: TeamNotice; href: string | undefined; onOpen: (href: string) => void; onAnswered: (id: string, state: AskState | null) => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const cat = n.category ? CATEGORY[n.category] : undefined;
  const color = cat?.color ?? KIND_COLOR[n.kind] ?? KIND_COLOR.notice;
  const card = birthdayCardOf(n);
  const ask = askOf(n);
  return (
    <Pressable
      style={({ pressed }) => [s.card, pressed && href ? { opacity: 0.85 } : null]}
      disabled={!href}
      onPress={href ? () => onOpen(href) : undefined}
      accessibilityRole={href ? 'button' : undefined}
      accessibilityLabel={`${cat?.label ?? TEAM_KIND_LABEL[n.kind] ?? 'Duyuru'}${n.personal ? ', sana özel' : ''}: ${n.title}`}
    >
      <View style={s.head}>
        <View style={[s.badge, { backgroundColor: color }]}>
          <Ionicons name={cat?.icon ?? KIND_ICON[n.kind] ?? 'megaphone'} size={18} color="#fff" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={2}>
            {n.title}
          </Text>
          <Text style={s.meta}>
            {cat ? `${cat.label} · ` : n.personal ? 'Sana özel · ' : `${TEAM_KIND_LABEL[n.kind] ?? 'Duyuru'} · `}
            {ago(n.createdAt)}
          </Text>
        </View>
        {href && <Ionicons name="chevron-forward" size={18} color={colors.textDim} />}
      </View>
      {!!card && (
        <View style={s.cardArt}>
          <Image source={card} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
          <Text style={s.cardTitle} numberOfLines={2}>
            {n.title}
          </Text>
        </View>
      )}
      {!!n.body && <Text style={s.body}>{n.body}</Text>}
      {ask && <AssistantAskActions a={ask} onDone={(state) => onAnswered(n.id, state)} />}
      {!!n.imageUrl && <Image source={{ uri: n.imageUrl }} style={s.image} resizeMode="cover" accessibilityIgnoresInvertColors />}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, lift }) => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.xxl, minHeight: 280 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.textDim, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.md, gap: space.sm, ...lift },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  meta: { color: colors.textDim, fontSize: 12, marginTop: 1 },
  image: { width: '100%', aspectRatio: 2, borderRadius: radius.md, backgroundColor: colors.cardAlt },
  cardArt: { width: '100%', aspectRatio: 1.5, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#1A1033', alignItems: 'center', paddingTop: '9%', paddingHorizontal: space.lg },
  cardTitle: { color: '#FFFFFF', fontSize: 22, lineHeight: 28, fontWeight: '900', textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.55)', textShadowRadius: 8, textShadowOffset: { width: 0, height: 2 } },
  title: { color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '800' },
  body: { color: colors.textDim, fontSize: 14, lineHeight: 20 },
  closed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  closedText: { color: colors.textDim, fontSize: 12 },
}));
