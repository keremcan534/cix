// Aile odaları in Aile Merkezi (lib/live/family → server/api/family-rooms.mjs, Aile Faz 2): the rooms members linked
// to the family (general, members-only, event) and the leader's open room, with who is in each; "Odamı bağla" for a
// member whose rank may (Aile yetkileri: rooms) and who has an open room of their own; taking a room off for the one who
// linked it, its owner or a rank above. Everything shown is the server's answer.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';

import { ActionSheet } from '@/components/ActionSheet';
import { ROWS_SWIPE, SwipeRow, swipeActions, type SwipeButton } from '@/components/swipe-row';
import { Text } from '@/components/text';
import { Card } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { message, myServerId } from '@/lib/live';
import * as fam from '@/lib/live/family';
import { makeStyles, useTheme, inMyTone } from '@/theme';

const KIND_HELP: Record<fam.FamilyRoomKind, string> = {
  genel: 'Herkes girebilir; odalar listesinde ailenin adıyla görünür.',
  uyeler: 'Yalnız aile üyeleri ve odanın kendi yöneticileri girer.',
  etkinlik: 'Aile etkinlikleri için; herkes girebilir.',
};
const KIND_ICON: Record<fam.FamilyRoomKind, 'people' | 'lock-closed' | 'calendar'> = { genel: 'people', uyeler: 'lock-closed', etkinlik: 'calendar' };

/** The family's rooms card. `may.rooms`: my rank may link a room. */
export function FamilyRoomsCard({ may }: { may: fam.FamilyMay }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const me = myServerId();
  const [rooms, setRooms] = useState<fam.FamilyRoom[] | null>(null);
  const [mine, setMine] = useState<fam.MyRoom | null>(null);
  const [choosing, setChoosing] = useState(false);
  const load = useCallback(
    () =>
      fam.rooms().then(
        (r) => (setRooms(r.rooms), setMine(r.mine)),
        () => setRooms((cur) => cur ?? []),
      ),
    [],
  );
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const link = (kind: fam.FamilyRoomKind) => {
    setChoosing(false);
    if (!mine) return;
    fam.linkRoom(mine.id, kind).then(
      () => void load(),
      (e) => showAlert('Bağlanamadı', message(e)),
    );
  };
  const unlink = (r: fam.FamilyRoom) =>
    showAlert('Oda aileden çıkarılsın mı?', `${r.title || 'Bu oda'} artık ailenin odası olarak görünmez; oda kapanmaz.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Çıkar',
        style: 'destructive',
        onPress: () =>
          void fam.unlinkRoom(r.id).then(
            () => void load(),
            (e) => showAlert('Çıkarılamadı', message(e)),
          ),
      },
    ]);
  const mayUnlink = (r: fam.FamilyRoom) => r.linked && (r.owner.id === me || may.rooms);
  const canLink = may.rooms && mine?.linked === 'none';
  if (rooms === null) return null;
  return (
    <Card style={{ gap: 10 }}>
      <View style={styles.head}>
        <Text style={styles.title}>Aile odaları</Text>
        {canLink && (
          <Pressable onPress={() => setChoosing(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Odamı aileye bağla">
            <Text style={styles.action}>+ Odamı bağla</Text>
          </Pressable>
        )}
      </View>
      {rooms.length === 0 ? (
        <Text style={styles.dim}>
          {may.rooms ? (mine ? 'Henüz aile odası yok. Odanı bağla; üyeler buradan girsin.' : 'Henüz aile odası yok. Bir oda açınca buradan aileye bağlayabilirsin.') : 'Henüz aile odası yok. Reis odasını açınca burada görünür.'}
        </Text>
      ) : (
        rooms.map((r) => {
          const swipes: SwipeButton[] = mayUnlink(r) ? [{ label: 'Aileden çıkar', tone: 'red', onPress: () => unlink(r) }] : [];
          return (
          <SwipeRow key={r.id} trailing={swipes}>
          <Pressable {...swipeActions(swipes)} onPress={() => router.push(`/oda/${r.id}`)} onLongPress={mayUnlink(r) && !ROWS_SWIPE ? () => unlink(r) : undefined} style={styles.row} accessibilityRole="button" accessibilityLabel={`${r.title || 'Oda'}, ${r.kindName}, ${r.listeners} kişi. Gir`}>
            <LinearGradient colors={r.kind === 'uyeler' ? ['#F6BD60', '#E07A1F'] : r.kind === 'etkinlik' ? ['#3DD6C6', '#2A7FFF'] : ['#7C5CFF', inMyTone('#FF5FA2')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.icon}>
              <Ionicons name={KIND_ICON[r.kind]} size={18} color="#fff" />
            </LinearGradient>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.name} numberOfLines={1}>
                {r.title || 'Bir oda'}
              </Text>
              <Text style={styles.dim} numberOfLines={1}>
                {r.kindName} · {r.owner.name}
              </Text>
            </View>
            <View style={styles.live}>
              <View style={[styles.dot, { backgroundColor: r.listeners ? colors.green : colors.textDim }]} />
              <Text style={styles.dim}>{r.listeners}</Text>
            </View>
            <View style={[styles.go, { backgroundColor: colors.primary }]}>
              <Text style={styles.goText}>Gir</Text>
            </View>
          </Pressable>
          </SwipeRow>
          );
        })
      )}
      {rooms.some(mayUnlink) && <Text style={[styles.dim, { fontSize: 11.5 }]}>{ROWS_SWIPE ? 'Bir odayı aileden çıkarmak için sola kaydır.' : 'Bir odayı aileden çıkarmak için üzerine basılı tut.'}</Text>}
      <ActionSheet
        visible={choosing}
        title={`${mine?.title || 'Odan'} nasıl bağlansın?`}
        options={(['genel', 'uyeler', 'etkinlik'] as const).map((k) => ({ label: `${fam.ROOM_KIND_NAME[k]} — ${KIND_HELP[k]}`, icon: k === 'uyeler' ? ('lock-closed-outline' as const) : k === 'etkinlik' ? ('calendar-outline' as const) : ('people-outline' as const), onPress: () => link(k) }))}
        onClose={() => setChoosing(false)}
      />
    </Card>
  );
}

const useStyles = makeStyles(({ colors, semantic }) => ({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: colors.text, fontWeight: '800', fontSize: 15 },
  action: { color: semantic.actionText, fontWeight: '800', fontSize: 13 },
  name: { color: colors.text, fontWeight: '700', fontSize: 14 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  go: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  goText: { color: '#fff', fontWeight: '800', fontSize: 12.5 },
}));
