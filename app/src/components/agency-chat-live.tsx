// Ajans sohbet grubu in live mode (lib/live/agency-chat): the agency's own chat, read again every few seconds
// while open, and its members with who is online, in which room and when they were last seen. Only the agency's
// streamers, its owner and its staff get in (the server decides); everyone else sees the closed note.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { FlatList, Pressable, ScrollView, View, type ListRenderItem } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmojiText } from '@/components/ReactionArt';
import { RoomShareChip } from '@/components/room-share-chip';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { Text, TextInput } from '@/components/text';
import { MentionPicks } from '@/components/mention-picks';
import { Avatar, GradientButton, Header, StateIcon } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { message, myServerId, rememberUser } from '@/lib/live';
import { followRoute } from '@/data/presence';
import { tapHaptic } from '@/lib/haptics';
import * as ac from '@/lib/live/agency-chat';
import { onLine } from '@/lib/live/live-line';
import { useMyServerAgency } from '@/lib/live/me-stats';
import { everyWhileActive } from '@/lib/live/while-active';
import { agencyScreensHidden } from '@/lib/me-view';
import { goBack } from '@/lib/nav';
import { markAgencyChatOpen } from '@/lib/open-chat';
import { insertMention, mentionedIds, mentionQuery } from '@/lib/room-mention';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

const CHAT_MS = 4000;
const MEMBERS_MS = 20_000;

const openProfile = (id: string) => (id === myServerId() ? router.push('/(tabs)/profil') : router.push(`/kullanici/${id}`));

export function LiveAgencyChat() {
  const styles = useStyles();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const [groups, setGroups] = useState<ac.AgencyGroup[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string | undefined>(typeof params.id === 'string' ? params.id : undefined);
  const [tab, setTab] = useState<'chat' | 'members'>('chat');
  const [msgs, setMsgs] = useState<ac.AgencyChatMessage[] | null>(null);
  const [members, setMembers] = useState<ac.AgencyChatMember[] | null>(null);
  const [closed, setClosed] = useState(false);
  const [draft, setDraft] = useState('');
  // People picked from the @ list or by a long press on their photo; those whose name is still in the line are told.
  const [named, setNamed] = useState<{ id: string; name: string }[]>([]);
  const [sending, setSending] = useState(false);
  const [tries, setTries] = useState(0);
  const list = useRef<FlatList<ac.AgencyChatMessage>>(null);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const last = useRef<string | undefined>(undefined);
  const atEnd = useRef(true);
  const me = myServerId();
  // A woman streaming for an agency comes from Ben's box and never sees the agency's page (lib/me-view).
  const { me: my } = useApp();
  const noAgencyPage = agencyScreensHidden(my.gender, useMyServerAgency(true)?.role);

  useEffect(() => {
    let on = true;
    ac.groups().then(
      (g) => on && (setGroups(g), setFailed(false)),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, [tries]);

  const group = groups?.find((g) => g.id === picked) ?? groups?.[0] ?? null;
  const gid = group?.id;

  // Another group: its own lines and people, from the start.
  const [shownGid, setShownGid] = useState(gid);
  if (shownGid !== gid) {
    setShownGid(gid);
    setMsgs(null);
    setMembers(null);
    setNamed([]);
    setClosed(false);
  }

  // Only while this chat is in front: under a profile or a room opened from it, it asked every 4 s for nobody and held
  // back the notification of a line that names me. Coming back reads on from the last line at once.
  const readFor = useRef<string | undefined>(undefined);
  useFocusEffect(useCallback(() => {
    if (!gid) return;
    let on = true;
    if (readFor.current !== gid) last.current = undefined;
    readFor.current = gid;
    const pull = () =>
      ac.chat(gid, last.current).then(
        (m) => {
          if (!on) return;
          // The newest line read, never my own send: lines others wrote just before it have lower ids and come next.
          if (m.length) last.current = m[m.length - 1].id;
          setMsgs((cur) => ac.mergeMessages(cur ?? [], m));
        },
        // Out of the agency while the chat was open.
        (e) => on && e?.status === 403 && setClosed(true),
      );
    void pull();
    // Not while the app is in the background with a room open (its timers go on there); once on the way back.
    const stop = everyWhileActive(() => void pull(), CHAT_MS);
    // A line that names me is read at once; its notification stays silent while this chat is on screen.
    const off = onLine((e) => e.type === 'agency_chat' && e.agency === gid && void pull());
    const left = markAgencyChatOpen(gid);
    return () => {
      on = false;
      stop();
      off();
      left();
    };
  }, [gid]));

  // Who is here: read on opening (the header's count) and kept fresh while the list is on screen.
  useFocusEffect(useCallback(() => {
    if (!gid) return;
    let on = true;
    const pull = () =>
      ac.members(gid).then(
        (m) => on && setMembers(m),
        () => undefined,
      );
    void pull();
    const stop = tab === 'members' ? everyWhileActive(() => void pull(), MEMBERS_MS) : null;
    return () => {
      on = false;
      stop?.();
    };
  }, [gid, tab]));

  const sorted = useMemo(() => (members ? [...members].sort(ac.byPresence) : []), [members]);
  const onlineCount = sorted.filter((m) => m.online === true || m.room).length;
  // Stable, so a keystroke or a read that brought nothing redraws no row (the rows are memo).
  const renderMember = useCallback<ListRenderItem<ac.AgencyChatMember>>(({ item }) => <MemberRow m={item} me={me} />, [me]);
  const names = useMemo(() => (members ?? []).map((m) => m.name), [members]);
  const myName = members?.find((m) => m.id === me)?.name;
  const others = useMemo(() => (members ?? []).filter((m) => m.id !== me), [members, me]);
  const name = (p: { id: string; name: string }) => {
    setDraft((d) => insertMention(d, p.name));
    setNamed((xs) => [...xs, { id: p.id, name: p.name }]);
  };
  // The members didn't come on opening (a weak network): an "@" asks for them again.
  const asking = mentionQuery(draft) !== null;
  useEffect(() => {
    if (!asking || members || !gid) return;
    let on = true;
    ac.members(gid).then(
      (m) => on && setMembers(m),
      () => undefined,
    );
    return () => {
      on = false;
    };
  }, [asking, members, gid]);
  // A long press on someone's photo writes "@Name " into the line, as in the family chat (owners, 27 Dec 2026).
  const callOut = (p: { id: string; name: string }) => {
    if (group?.passive) return;
    if (members && !members.some((m) => m.id === p.id)) return showAlert(p.name, 'Artık ajansta değil; ondan bahsedemezsin.');
    tapHaptic();
    name(p);
    field.current?.focus();
  };
  const callOutRef = useRef(callOut);
  useEffect(() => {
    callOutRef.current = callOut;
  });
  const onName = useCallback((p: { id: string; name: string }) => callOutRef.current(p), []);
  const renderMessage = useCallback<ListRenderItem<ac.AgencyChatMessage>>(
    ({ item }) => <MessageRow m={item} mine={item.author.id === me} forMe={!!me && item.author.id !== me && !!item.mentions?.includes(me)} names={names} myName={myName} onName={onName} />,
    [me, names, myName, onName],
  );

  const send = async () => {
    const t = draft.trim();
    if (!t || sending || !gid) return;
    setSending(true);
    try {
      const m = await ac.say(gid, t, mentionedIds(t, named, others));
      atEnd.current = true;
      setDraft((d) => (d.trim() === t ? '' : d));
      setNamed([]);
      setMsgs((cur) => ac.mergeMessages(cur ?? [], [m]));
    } catch (e) {
      showAlert('Gönderilemedi', message(e));
      // Its agency may have just been closed: the groups say so.
      setTries((n) => n + 1);
    } finally {
      setSending(false);
    }
  };

  const note = (icon: 'lock-closed' | 'cloud-offline', text: string, button: string, onPress: () => void) => (
    <View style={styles.note}>
      <StateIcon name={icon} />
      <Text style={styles.noteText}>{text}</Text>
      <GradientButton title={button} onPress={onPress} style={{ alignSelf: 'stretch' }} />
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Header title={group ? `${group.name} · Grup` : 'Ajans sohbet grubu'} />
      {failed && !groups ? (
        note('cloud-offline', 'Ajans grubu şu an açılamadı. Bağlantını kontrol edip yeniden dene.', 'Yeniden dene', () => setTries((n) => n + 1))
      ) : !groups ? (
        <Text style={[styles.dim, styles.center]}>Yükleniyor…</Text>
      ) : !group || closed ? (
        note(
          'lock-closed',
          'Ajans grubuna yalnızca ajansın yayıncıları, sahibi ve yetkilileri girebilir.',
          noAgencyPage ? 'Geri dön' : 'Ajans sayfasına git',
          noAgencyPage ? () => goBack() : () => router.replace('/ajans'),
        )
      ) : (
        <>
          {groups.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.groups}>
              {groups.map((g) => (
                <Pressable key={g.id} onPress={() => setPicked(g.id)} style={[styles.groupChip, g.id === group.id && { backgroundColor: colors.primary }]} accessibilityRole="tab" aria-selected={g.id === group.id}>
                  <Text style={[styles.name, g.id === group.id && { color: '#fff' }]} numberOfLines={1}>
                    {g.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {!group.passive && (
            <View style={styles.tabs}>
              {(
                [
                  ['chat', 'Sohbet'],
                  ['members', members ? `Üyeler · ${members.length}` : 'Üyeler'],
                ] as const
              ).map(([k, label]) => (
                <Pressable key={k} onPress={() => setTab(k)} style={[styles.tab, tab === k && { backgroundColor: colors.primary }]} accessibilityRole="tab" aria-selected={tab === k}>
                  <Text style={[styles.tabText, tab === k && { color: '#fff' }]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {tab === 'members' && !group.passive ? (
            <FlatList
              data={sorted}
              keyExtractor={(m) => m.id}
              contentContainerStyle={{ padding: 12, gap: 8, paddingBottom: 32 }}
              ListHeaderComponent={
                members ? (
                  <Text style={[styles.dim, { marginBottom: 4 }]}>
                    {onlineCount} kişi çevrim içi · {members.length} üye
                  </Text>
                ) : undefined
              }
              ListEmptyComponent={<Text style={[styles.dim, styles.center]}>{members ? 'Bu grupta henüz kimse yok.' : 'Yükleniyor…'}</Text>}
              renderItem={renderMember}
            />
          ) : (
            <KeyboardAvoid style={{ flex: 1 }}>
              <FlatList
                ref={list}
                data={msgs ?? []}
                keyExtractor={(m) => m.id}
                contentContainerStyle={{ padding: 12, gap: 8, flexGrow: 1 }}
                // Follows new lines only while I am at the end: someone reading older ones isn't pulled down.
                onContentSizeChange={() => atEnd.current && list.current?.scrollToEnd({ animated: false })}
                scrollEventThrottle={100}
                onScroll={({ nativeEvent: { contentOffset, layoutMeasurement, contentSize } }) => {
                  atEnd.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 80;
                }}
                ListEmptyComponent={<Text style={[styles.dim, styles.center]}>{!msgs ? 'Yükleniyor…' : group.passive ? 'Bu sohbette mesaj yok.' : 'Henüz mesaj yok. İlk merhabayı sen yaz.'}</Text>}
                renderItem={renderMessage}
              />
              {group.passive ? (
                <View style={styles.composer}>
                  <Text style={[styles.dim, { flex: 1, textAlign: 'center' }]}>Ajans kapandı. Bu sohbet pasif; yalnızca okunur.</Text>
                </View>
              ) : (
                <View>
                <MentionPicks draft={draft} people={others} badge={(p) => (p.role === 'streamer' ? null : <Text style={styles.role}>{ac.ROLE_LABEL[p.role]}</Text>)} onPick={name} />
                <View style={styles.composer}>
                  <TextInput ref={field} value={draft} onChangeText={setDraft} placeholder="Ajansına yaz" placeholderTextColor={colors.textDim} style={[styles.input, { flex: 1 }]} maxLength={500} onSubmitEditing={send} returnKeyType="send" />
                  <Pressable onPress={send} disabled={sending} style={[styles.send, { backgroundColor: draft.trim() ? colors.primary : colors.cardAlt }]} accessibilityLabel="Gönder">
                    <Ionicons name="send" size={18} color="#fff" />
                  </Pressable>
                </View>
                </View>
              )}
            </KeyboardAvoid>
          )}
        </>
      )}
    </SafeAreaView>
  );
}

/** One member: the row opens the profile and "Git" the room, two buttons side by side, never one inside the other. */
const MemberRow = memo(function MemberRow({ m, me }: { m: ac.AgencyChatMember; me: string | null }) {
  const styles = useStyles();
  const { colors, semantic } = useTheme();
  const on = m.online === true || !!m.room;
  return (
    <View style={styles.member}>
      <Pressable style={styles.memberMain} onPress={() => openProfile(m.id)} accessibilityRole="button" accessibilityLabel={`${m.name}, ${ac.ROLE_LABEL[m.role]}, ${ac.memberStatus(m)}`}>
        <Avatar uri={m.avatarUrl ?? undefined} name={m.name} size={44} online={on} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, { flexShrink: 1 }]} numberOfLines={1}>
              {m.name}
              {m.id === me ? ' (sen)' : ''}
            </Text>
            {m.role !== 'streamer' && <Text style={styles.role}>{ac.ROLE_LABEL[m.role]}</Text>}
          </View>
          <Text style={[styles.dim, on && { color: semantic.success }]} numberOfLines={1}>
            {ac.memberStatus(m)}
          </Text>
        </View>
      </Pressable>
      {m.room && m.id !== me && (
        <Pressable style={[styles.pill, { backgroundColor: colors.primary }]} onPress={() => (rememberUser({ id: m.id, name: m.name, avatarUrl: m.avatarUrl }), router.push(followRoute(m.room!.id, m.id)))} accessibilityRole="button" accessibilityLabel={`${m.name} odasına git`}>
          <Text style={styles.pillText}>Git</Text>
        </Pressable>
      )}
    </View>
  );
});

/** One chat line. Memo: a line already shown keeps its object (mergeMessages), so it is drawn once. */
type MessageRowProps = {
  m: ac.AgencyChatMessage;
  mine: boolean;
  /** It names me (@): marked in gold. */
  forMe: boolean;
  names: string[];
  myName?: string;
  /** A long press on the writer's photo: "@Name " into my line. */
  onName: (p: { id: string; name: string }) => void;
};
const MessageRow = memo(function MessageRow({ m, mine, forMe, names, myName, onName }: MessageRowProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[styles.msgRow, mine && { flexDirection: 'row-reverse' }]}>
      {!mine && (
        <Pressable onPress={() => openProfile(m.author.id)} onLongPress={() => onName(m.author)} delayLongPress={300} accessibilityLabel={`${m.author.name} profili`} accessibilityHint="Basılı tutunca adı mesajına yazılır">
          <Avatar uri={m.author.avatarUrl ?? undefined} name={m.author.name} size={32} />
        </Pressable>
      )}
      <View style={[styles.bubble, { backgroundColor: mine ? colors.primary : colors.card }, forMe && styles.bubbleForMe]}>
        {!mine && <Text style={styles.author}>{m.author.name}</Text>}
        <EmojiText text={m.text} style={[styles.msgText, mine && { color: '#fff' }]} mentions={names} me={myName} />
        <RoomShareChip text={m.text} mine={mine} />
      </View>
    </View>
  );
});

const useStyles = makeStyles(({ colors }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  name: { color: colors.text, fontWeight: '600', fontSize: 14 },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  center: { textAlign: 'center', marginTop: 24 },
  note: { padding: 24, alignItems: 'center', gap: 12 },
  noteText: { color: colors.text, fontWeight: '700', textAlign: 'center', lineHeight: 20 },
  groups: { gap: 8, paddingHorizontal: 12, paddingTop: 4 },
  groupChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.card, maxWidth: 220 },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999, backgroundColor: colors.card },
  tabText: { color: colors.text, fontWeight: '700', fontSize: 14 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 16, padding: 10 },
  memberMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  role: { color: colors.gold, fontSize: 11, fontWeight: '800', backgroundColor: 'rgba(246,189,96,0.18)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  pill: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  pillText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  bubble: { maxWidth: '78%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleForMe: { borderWidth: 1.5, borderColor: colors.gold },
  author: { color: colors.textDim, fontSize: 11, fontWeight: '700', marginBottom: 2 },
  msgText: { color: colors.text, fontSize: 15, lineHeight: 20 },
  input: { backgroundColor: colors.cardAlt, borderRadius: 14, color: colors.text, fontSize: 16, paddingHorizontal: 16, paddingVertical: 12 },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: colors.border },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
}));
