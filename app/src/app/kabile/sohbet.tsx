import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { ActionSheet } from '@/components/ActionSheet';
import { LiveFamilyChat } from '@/components/family-live';
import { GroupChat, type QuickAction } from '@/components/GroupChat';
import { GradientButton, Header, StateIcon } from '@/components/ui';
import { CHAT_GIFT_IDS, KABILE_ROUTES, findKabile, kabile, kabileMemberIds, kabileMeta, payKabileGift } from '@/data/kabile';
import { GIFTS, userById, type Gift } from '@/data/mock';
import { presenceOf } from '@/data/presence';
import { goBack } from '@/lib/nav';
import { showAlert } from '@/lib/alert';
import { useLiveCatalog, visibleGifts } from '@/lib/live/catalog-live';
import { liveMode } from '@/lib/live';
import { useApp, type GroupMsg } from '@/store';
import { makeStyles, useTheme } from '@/theme';

const LAST_ACTIVE = ['5 dk önce', '40 dk önce', 'Dün 21:15', '2 gün önce', '6 gün önce'];
const CHAT_GIFTS = CHAT_GIFT_IDS.map((id) => GIFTS.find((g) => g.id === id)).filter((g): g is Gift => !!g);

const QUICK: QuickAction[] = [
  { key: 'iliski', label: 'Uyum Köşesi', emoji: '💞', art: 'iliski-cift-cp-en-tatli-cift', onPress: () => router.push(KABILE_ROUTES.iliski) },
  { key: 'merkez', label: 'Görevler', emoji: '🎯', art: 'ana-gorevler', tag: 'ücretsiz', onPress: () => router.push(KABILE_ROUTES.merkez) },
  { key: 'kasa', label: 'Aile Kasası', emoji: '💰', onPress: () => router.push(KABILE_ROUTES.kasa) },
];

// A live build uses the server's family chat (components/family-live); the demo keeps the sample chat below.
export default function KabileChat() {
  return liveMode() ? <LiveFamilyChat /> : <DemoKabileChat />;
}

function DemoKabileChat() {
  const { familyId, me, familyChat, sendFamilyMessage, familyMuted, setFamilyMuted, spendCoins } = useApp();
  // Only the chat gifts the server still offers (Canlı ayarlar can hide a gift); all of them if it hid every one,
  // so the sheet never opens empty (these sends are local, the server never refuses them).
  const chatGifts = visibleGifts(CHAT_GIFTS, useLiveCatalog());
  const { colors } = useTheme();
  const styles = useStyles();
  const [menu, setMenu] = useState(false);
  const [gifts, setGifts] = useState(false);
  const family = findKabile(familyId);

  if (!family)
    return (
      <SafeAreaView style={styles.safe}>
        {/* The same header as the other locked family screens, so there is always a way back. */}
        <Header title="Aile Sohbeti" />
        <View style={styles.locked}>
          <StateIcon name="lock-closed" />
          <Text style={styles.title}>Aile sohbetine yalnızca aile üyeleri girebilir</Text>
          <GradientButton title="Aile bul" onPress={() => router.replace(KABILE_ROUTES.profile)} />
        </View>
      </SafeAreaView>
    );

  const meta = kabileMeta(family.id);
  const members = kabileMemberIds(family).map((id) => (id === 'me' ? me : userById(id)));
  const onlineShown = members.filter((u) => u.online || presenceOf(u.id)).length;
  const online = Math.max(meta.online, onlineShown);
  // Local system message shown on top of the stored chat (the store is not modified).
  const welcome: GroupMsg = {
    id: 'kabile-welcome',
    userId: 'system',
    text: `Hoş geldin @${me.name}! Ailede bugün kimler var, bir selam ver. Günlük görevler Görevler sekmesinde.`,
    time: '',
    system: true,
    actionLabel: 'Tamamlamaya git',
    actionHref: '/kabile/merkez',
  };

  const send = (text: string) => {
    sendFamilyMessage(text);
    kabile.trackChatMessage();
  };

  const sendGift = (g: Gift) => {
    const paid = payKabileGift(g.price, `Aile sohbeti hediyesi: ${g.name}`, spendCoins);
    if (paid === 'off') return;
    if (paid === 'coins') {
      showAlert('Yetersiz jeton', 'Hediye göndermek için jeton yükle.', [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
      ]);
      return;
    }
    kabile.trackChatGift(g.price);
    sendFamilyMessage(`🎁 Aileye ${g.emoji} ${g.name} gönderdi (${g.price} 🪙)`);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={10} accessibilityLabel="Geri">
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </Pressable>
        <Pressable style={{ flex: 1 }} onPress={() => router.push(KABILE_ROUTES.profile)} accessibilityLabel="Aile profili">
          <Text style={styles.headerTitle} numberOfLines={1}>
            {family.emoji} {family.name}({family.members})
          </Text>
          <Text style={styles.headerSub}>
            📶 {online} kişi çevrimiçi{familyMuted ? ' · 🔕' : ''}
          </Text>
        </Pressable>
        <Pressable onPress={() => router.push(KABILE_ROUTES.kasa)} style={styles.iconBtn} accessibilityLabel="Aile Kasası">
          <Text style={{ fontSize: 20 }}>💰</Text>
        </Pressable>
        <Pressable onPress={() => setMenu(true)} style={styles.iconBtn} accessibilityLabel="Menü">
          <Ionicons name="ellipsis-vertical" size={18} color={colors.text} />
        </Pressable>
      </View>
      <GroupChat
        members={members}
        messages={[welcome, ...familyChat]}
        onSend={send}
        place="tayfa.chat"
        pinned={`Aile duyurusu: ${meta.announcement}`}
        roomId={meta.roomId}
        lastActive={(u) => LAST_ACTIVE[Number(u.id.slice(1)) % LAST_ACTIVE.length] ?? LAST_ACTIVE[0]}
        quickActions={QUICK}
        onGift={() => setGifts(true)}
      />
      <ActionSheet
        visible={menu}
        title={family.name}
        onClose={() => setMenu(false)}
        options={[
          { label: familyMuted ? 'Bildirimleri aç' : 'Sohbeti sessize al', icon: familyMuted ? 'notifications-outline' : 'notifications-off-outline', onPress: () => setFamilyMuted(!familyMuted) },
          { label: 'Aile profili', icon: 'shield-outline', onPress: () => router.push(KABILE_ROUTES.profile) },
          { label: 'Görevler', icon: 'checkbox-outline', onPress: () => router.push(KABILE_ROUTES.merkez) },
          { label: 'Aile Kasası', icon: 'wallet-outline', onPress: () => router.push(KABILE_ROUTES.kasa) },
          { label: 'Uyum Köşesi', icon: 'heart-outline', onPress: () => router.push(KABILE_ROUTES.iliski) },
        ]}
      />
      <ActionSheet
        visible={gifts}
        title="Aile sohbetine hediye · her 400 🪙 için +2 katkı puanı"
        onClose={() => setGifts(false)}
        options={chatGifts.map((g) => ({ label: `${g.emoji} ${g.name} · ${g.price} 🪙`, onPress: () => sendGift(g) }))}
      />
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, semantic, lift }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  headerTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  headerSub: { color: semantic.tonalText, fontSize: 12, fontWeight: '600', marginTop: 1 },
  iconBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', ...lift },
  locked: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 12 },
  title: { color: colors.text, fontWeight: '700', fontSize: 16, textAlign: 'center' },
}));
