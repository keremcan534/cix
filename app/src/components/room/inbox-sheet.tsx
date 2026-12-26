// Messages inside the room: the conversation list and a reply thread in a sheet, so a user can answer
// a DM without leaving the room (the room keeps playing behind it). Same rules as the Mesajlar tab:
// blocked people are hidden and every reply goes through ChatThread. A gift's animation in a chat here plays over the
// whole Modal (components/fx/gift-stage), not inside the sheet, which would cut the video.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from '@/lib/router';
import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { ChatThread } from '@/components/chat-thread';
import { useGiftStage } from '@/components/fx/gift-stage';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { messagePreview } from '@/components/ReactionArt';
import { Avatar, VerifiedBadge } from '@/components/ui';
import { messageTime } from '@/data/messages-ui';
import { userById } from '@/data/mock';
import { CallButtons } from '@/components/one-on-one-bar';
import { sheetClosed } from '@/lib/closed-sheet';
import { useKeyboardOpen } from '@/lib/keyboard-open';
import { callsAvailable, liveCalls, loadProfile } from '@/lib/live';
import { isLiveUser } from '@/lib/live/messages';
import { usePresenceVersion } from '@/lib/presence';
import { inboxHeight } from '@/lib/room-split';
import { useApp } from '@/store';
import { SCRIM, colors, semantic, tonedSheet } from '@/theme';

/** Unread DMs from people I have not blocked: the badge on the room's messages button. */
export function useInboxUnread() {
  const { conversations, blocked } = useApp();
  return conversations.reduce((n, c) => (blocked.has(c.userId) ? n : n + c.unread), 0);
}

/** `onPerson`: the room's person card for someone (the chat header's photo and name open it, as the room's rows do). */
export function InboxSheet({ visible, onClose, onPerson }: { visible: boolean; onClose: () => void; onPerson?: (id: string) => void }) {
  const { conversations, blocked } = useApp();
  const [openId, setOpenId] = useState<string | null>(null);
  const stage = useGiftStage();
  const convs = conversations.filter((c) => !blocked.has(c.userId));
  // Who is online (the dots, the header) as the server said it on the last sync (lib/presence).
  const presence = usePresenceVersion();
  const close = () => {
    setOpenId(null);
    onClose();
  };
  const user = openId ? userById(openId) : null;
  const { top, bottom } = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  // One height in every room, for the list and a chat alike (lib/room-split inboxHeight): not tied to the Balkon line
  // as the room's other sheets are, so with many mics it covers the lower ones while it is open.
  const height = inboxHeight(useWindowDimensions().height);
  // Clear of the navigation bar. A chat's reply box stands over it; the list runs under it and only its end keeps clear,
  // so no empty band is left below the rows.
  const foot = Math.max(12, bottom + 4);
  // A real person's chat header shows the loaded profile (name, photo, city), drawn again once it arrives.
  const [, setLoaded] = useState(0);
  useEffect(() => {
    if (!openId || !isLiveUser(openId)) return;
    let alive = true;
    loadProfile(openId)
      .then(() => alive && setLoaded((n) => n + 1))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [openId]);

  if (sheetClosed(visible)) return null;
  // The whole sheet rises with the keyboard (the clear area above gives way first), so the reply box and the
  // newest messages stay in view; it stops below the status bar.
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => (openId ? setOpenId(null) : close())}>
      <KeyboardAvoid style={[s.root, { paddingTop: top + 8 }]}>
        <Pressable style={s.backdrop} onPress={close} accessibilityLabel="Kapat" />
        <View style={[s.sheet, { height, paddingBottom: !user ? 0 : keyboardOpen ? 12 : foot }]}>
          <View style={s.handle} />
          {user ? (
            <ChatThread
              key={user.id}
              user={user}
              compact
              // In the room only the newest 5 show; the rest open the whole chat.
              last={5}
              onMore={() => {
                close();
                router.push({ pathname: '/sohbet/[id]', params: { id: user.id } });
              }}
              avoidKeyboard={false}
              stage={stage}
              header={(typing, pair) => (
                <View style={s.head}>
                  <Pressable onPress={() => setOpenId(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Mesajlara dön">
                    <Ionicons name="chevron-back" size={24} color="#fff" />
                  </Pressable>
                  {/* Photo and name open the person's card over the room (closing this sheet), as in the room's rows. */}
                  <Pressable
                    style={s.who}
                    hitSlop={{ top: 6, bottom: 4 }}
                    onPress={() => {
                      const id = user.id;
                      close();
                      if (onPerson) onPerson(id);
                      else router.push({ pathname: '/kullanici/[id]', params: { id } });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${user.name} profilini aç`}
                  >
                    <Avatar uri={user.avatar} size={34} online={user.online} />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Text style={[s.name, { flexShrink: 1 }]} numberOfLines={1}>
                          {user.name}
                        </Text>
                        {user.verified && <VerifiedBadge />}
                      </View>
                      <Text style={s.dim}>{typing ? 'yazıyor...' : user.online ? 'Çevrimiçi' : user.city}</Text>
                    </View>
                  </Pressable>
                  {/* Call shortcuts, by the close button: the same calls as the chat screen's. */}
                  {!callsAvailable() ? (
                    liveCalls() && pair && !blocked.has(user.id) && <CallButtons userId={user.id} pair={pair} />
                  ) : (
                    <>
                      <Pressable onPress={() => (close(), router.push({ pathname: '/arama/[id]', params: { id: user.id, mode: 'sesli' } }))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Sesli ara">
                        <Ionicons name="call-outline" size={22} color="#fff" />
                      </Pressable>
                      <Pressable onPress={() => (close(), router.push({ pathname: '/arama/[id]', params: { id: user.id, mode: 'goruntulu' } }))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Görüntülü ara">
                        <Ionicons name="videocam-outline" size={24} color="#fff" />
                      </Pressable>
                    </>
                  )}
                  <Pressable onPress={close} hitSlop={10} style={{ marginLeft: 4 }} accessibilityLabel="Kapat">
                    <Ionicons name="close" size={24} color={colors.textDim} />
                  </Pressable>
                </View>
              )}
            />
          ) : (
            <>
              <View style={s.head}>
                <Text style={[s.name, { flex: 1, fontSize: 16 }]}>Mesajlar</Text>
                <Pressable
                  onPress={() => {
                    close();
                    router.push('/mesajlar');
                  }}
                  hitSlop={{ top: 13, bottom: 13, left: 12, right: 6 }}
                  accessibilityLabel="Tüm mesajlar"
                >
                  <Text style={s.link}>Tümü</Text>
                </Pressable>
                <Pressable onPress={close} hitSlop={10} accessibilityLabel="Kapat">
                  <Ionicons name="close" size={24} color={colors.textDim} />
                </Pressable>
              </View>
              <FlatList
                data={convs}
                extraData={presence}
                keyExtractor={(c) => c.id}
                contentContainerStyle={{ paddingTop: 4, paddingBottom: foot }}
                ListEmptyComponent={<Text style={[s.dim, { textAlign: 'center', paddingTop: 40 }]}>Henüz mesajın yok.</Text>}
                renderItem={({ item }) => {
                  const u = userById(item.userId);
                  const last = item.messages[item.messages.length - 1];
                  return (
                    <Pressable style={({ pressed }) => [s.row, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]} onPress={() => setOpenId(u.id)} accessibilityLabel={`${u.name} ile sohbet`}>
                      <View>
                        <Avatar uri={u.avatar} size={40} online={u.online} />
                        {item.unread > 0 && (
                          <View style={s.badge}>
                            <Text style={s.badgeText}>{item.unread > 99 ? '99+' : item.unread}</Text>
                          </View>
                        )}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={[s.name, { flex: 1 }]} numberOfLines={1}>
                            {u.name}
                          </Text>
                          {last && <Text style={s.time}>{messageTime(last)}</Text>}
                        </View>
                        <Text style={[s.dim, item.unread > 0 && { color: '#fff' }]} numberOfLines={1}>
                          {last ? `${last.fromMe ? 'Sen: ' : ''}${messagePreview(last.text)}` : 'Sohbete başla'}
                        </Text>
                      </View>
                    </Pressable>
                  );
                }}
              />
            </>
          )}
        </View>
      </KeyboardAvoid>
      {stage.node}
    </Modal>
  );
}

const s = tonedSheet({
  root: { flex: 1, backgroundColor: SCRIM },
  backdrop: { flex: 1 },
  // Its height from lib/room-split inboxHeight; it gives way (flexShrink) only to the keyboard.
  sheet: {
    flexShrink: 1,
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 6,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    boxShadow: '0 -10px 30px rgba(0,0,0,0.45)',
    overflow: 'hidden',
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.border },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { color: '#fff', fontWeight: '700', fontSize: 15 },
  dim: { color: colors.textDim, fontSize: 12 },
  link: { color: semantic.action, fontWeight: '700', fontSize: 14, marginRight: 6 },
  time: { color: colors.textDim, fontSize: 11 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 6 },
  badge: { position: 'absolute', top: -2, right: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: semantic.social, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.card },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
});
