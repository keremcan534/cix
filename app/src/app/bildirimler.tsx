import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Header, StateIcon } from '@/components/ui';
import { liveMode } from '@/lib/live';
import { markNoticesRead, noticePage, useNoticeState } from '@/lib/live/notices';
import { noticeHref } from '@/lib/notice-links';
import { appendPage, markRead, mergeNotices, takeFirstPage, type NoticeRow, type ServerNotice } from '@/lib/notices-core';
import { useApp, type Notice } from '@/store';
import { makeStyles, useTheme } from '@/theme';

// Security/finance notices are kept apart from social ones (spec §10.3).
const TABS: { key: 'all' | 'social' | 'important'; label: string }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'social', label: 'Sosyal' },
  { key: 'important', label: 'Finans & Güvenlik' },
];

const KIND: Record<Notice['kind'], { icon: keyof typeof Ionicons.glyphMap; tone: 'action' | 'money' | 'social' }> = {
  social: { icon: 'chatbubble', tone: 'social' },
  finance: { icon: 'wallet', tone: 'money' },
  security: { icon: 'shield-checkmark', tone: 'action' },
  system: { icon: 'notifications', tone: 'action' },
};
/** Notices saved before icons were glyph names hold an emoji; those show their kind's icon. */
const iconOf = (n: NoticeRow) => (n.icon in Ionicons.glyphMap ? (n.icon as keyof typeof Ionicons.glyphMap) : KIND[n.kind].icon);
/** Where a row opens: a server notice where its push would (lib/push-target); this phone's own as it was saved, but a
 *  live build doesn't follow a link to a demo-only part or a sample person or room (lib/notice-links). */
const hrefOf = (n: NoticeRow) => (n.serverId === null ? noticeHref(n.href ?? undefined, liveMode()) : (n.href ?? undefined));
/** A notice that leads nowhere can't be read anywhere else, so it shows whole; one with a link stays short. */
const linesOf = (n: NoticeRow) => (hrefOf(n) ? 2 : undefined);

/** The demo's list: this phone's notices as they are, in their order. */
const localRows = (list: Notice[]): NoticeRow[] =>
  list.map((n) => ({ key: n.id, serverId: null, localId: n.id, kind: n.kind, icon: n.icon, title: n.title, body: n.body, time: n.time, read: n.read, href: n.href ?? null, at: n.at ?? 0 }));

/**
 * A live build's notices kept on the server (lib/live/notices): the first page on opening and whenever the server
 * has news for me, older pages as the list is scrolled to its end, pulled to read again.
 */
function useServerNotices(enabled: boolean) {
  const [list, setList] = useState<ServerNotice[]>([]);
  const [more, setMore] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // The rows' times ("14:05", "Dün") are written against the time of the last read.
  const [now, setNow] = useState(() => Date.now());
  const { news } = useNoticeState();
  // Read by the async reads, which outlive a render; a newer first-page read wins over one still on its way.
  const state = useRef({ list, more, gen: 0, paging: false });
  useEffect(() => {
    state.current.list = list;
    state.current.more = more;
  }, [list, more]);

  const reload = useCallback(
    async (pulled = false) => {
      if (!enabled) return;
      const gen = ++state.current.gen;
      if (pulled) setRefreshing(true);
      try {
        const page = await noticePage();
        if (gen !== state.current.gen) return;
        const next = takeFirstPage(state.current.list, state.current.more, page);
        setList(next.list);
        setMore(next.more);
        setStatus('ready');
        setNow(Date.now());
      } catch {
        if (gen === state.current.gen) setStatus((s) => (s === 'ready' ? s : 'error'));
      } finally {
        if (pulled) setRefreshing(false);
      }
    },
    [enabled],
  );

  const loadMore = useCallback(async () => {
    const s = state.current;
    if (!enabled || !s.more || s.paging || !s.list.length) return;
    s.paging = true;
    setLoadingMore(true);
    const gen = s.gen;
    try {
      const page = await noticePage(s.list[s.list.length - 1].id);
      // A first page read meanwhile decided the list again: this page may no longer follow it.
      if (gen !== state.current.gen) return;
      setList((l) => appendPage(l, page.notices));
      setMore(page.more);
    } catch {
      // The next scroll to the end tries again.
    } finally {
      s.paging = false;
      setLoadingMore(false);
    }
  }, [enabled]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  // The live line said a notice was kept for me (lib/live/notices noticeHeard).
  const seenNews = useRef(news);
  useEffect(() => {
    if (news === seenNews.current) return;
    seenNews.current = news;
    void reload();
  }, [news, reload]);

  const read = (ids: number[] | null) => {
    if (!enabled) return;
    setList((l) => markRead(l, ids));
    // Shown read at once; if the server didn't take it, the list and the count are read again.
    markNoticesRead(ids ?? 'all').catch(() => void reload());
  };
  return { list, more, status, refreshing, loadingMore, now, reload, loadMore, read };
}

export default function NotificationsScreen() {
  const { notifications, markNotificationsRead, markNoticeRead } = useApp();
  const { colors } = useTheme();
  const styles = useStyles();
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('all');
  const live = liveMode();
  const server = useServerNotices(live);
  // A live build: the server's notices with the ones this phone made itself (a level reached, a room gift's diamonds…),
  // by time. The demo: this phone's list as it always was.
  const rows = live ? mergeNotices(server.list, notifications, server.more, server.now) : localRows(notifications);
  const list = rows.filter((n) => tab === 'all' || (tab === 'social' ? n.kind === 'social' : n.kind !== 'social'));

  // Opening a notice reads it, even one without a link.
  const open = (n: NoticeRow) => {
    if (n.serverId !== null) {
      if (!n.read) server.read([n.serverId]);
    } else if (n.localId) markNoticeRead(n.localId);
    const href = hrefOf(n);
    if (href) router.push(href as Href);
  };
  const readAll = () => {
    markNotificationsRead();
    server.read(null);
  };

  const empty =
    live && server.status === 'loading' ? (
      <View style={styles.empty}>
        <ActivityIndicator color={colors.primary} />
      </View>
    ) : live && server.status === 'error' && !rows.length ? (
      <View style={styles.empty}>
        <StateIcon name="cloud-offline-outline" />
        <Text style={styles.emptyTitle}>Bildirimler yüklenemedi</Text>
        <Text style={styles.dim}>İnternet bağlantını kontrol edip aşağı çekerek yeniden dene.</Text>
      </View>
    ) : (
      <View style={styles.empty}>
        <StateIcon name="notifications-outline" />
        <Text style={styles.emptyTitle}>Henüz bildirim yok</Text>
        <Text style={styles.dim}>Selamlar, davetler ve ödemeler burada görünür.</Text>
      </View>
    );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header
        title="Bildirimler"
        right={
          <Pressable onPress={readAll} hitSlop={8}>
            <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 12 }}>Tümünü okundu say</Text>
          </Pressable>
        }
      />
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
        {TABS.map((t) => (
          <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, tab === t.key && styles.tabActive]}>
            <Text style={[styles.tabText, tab === t.key && { color: '#fff' }]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      <FlatList
        data={list}
        keyExtractor={(n) => n.key}
        contentContainerStyle={{ paddingBottom: 12 }}
        refreshControl={live ? <RefreshControl refreshing={server.refreshing} onRefresh={() => void server.reload(true)} tintColor={colors.primary} colors={[colors.primary]} /> : undefined}
        onEndReached={live ? () => void server.loadMore() : undefined}
        onEndReachedThreshold={0.5}
        ListFooterComponent={live && server.loadingMore ? <ActivityIndicator color={colors.primary} style={{ padding: 16 }} /> : undefined}
        ListEmptyComponent={empty}
        renderItem={({ item }) => (
          <Pressable style={({ pressed }) => [styles.row, !item.read && styles.unread, pressed && styles.pressed]} onPress={() => open(item)}>
            <StateIcon name={iconOf(item)} size={42} tone={KIND[item.kind].tone} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.title, item.read && { fontWeight: '600' }]} numberOfLines={linesOf(item)}>
                {item.title}
              </Text>
              <Text style={styles.body} numberOfLines={linesOf(item)}>
                {item.body}
              </Text>
            </View>
            <View style={styles.meta}>
              <Text style={styles.time}>{item.time}</Text>
              {!item.read && <View style={styles.dot} accessibilityLabel="Okunmadı" />}
            </View>
          </Pressable>
        )}
      />
      <Pressable onPress={() => router.push('/ayarlar')} style={styles.prefs} accessibilityRole="button">
        <Ionicons name="options-outline" size={16} color={colors.textDim} />
        <Text style={styles.prefsText}>Bildirim tercihleri</Text>
        <Ionicons name="chevron-forward" size={14} color={colors.textDim} />
      </Pressable>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, semantic, lift, ink, dark }) => ({
  tab: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.card, ...lift },
  tabActive: { backgroundColor: colors.primary },
  tabText: { color: colors.textDim, fontWeight: '700', fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 16 },
  unread: { backgroundColor: dark ? 'rgba(255,95,162,0.07)' : 'rgba(208,46,120,0.06)' },
  pressed: { backgroundColor: ink(0.05) },
  title: { color: colors.text, fontSize: 15, fontWeight: '700' },
  body: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  meta: { alignItems: 'flex-end', gap: 8, alignSelf: 'flex-start', paddingTop: 2 },
  time: { color: colors.textDim, fontSize: 12, fontVariant: ['tabular-nums'] },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: semantic.action },
  dim: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  empty: { alignItems: 'center', gap: 10, marginTop: 80, paddingHorizontal: 32 },
  emptyTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
  prefs: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 14 },
  prefsText: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
}));
