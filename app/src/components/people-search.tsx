// Mesajlar's people search (owners, 10 Dec 2026), in the search that opens at the top (components/top-search). By name
// or @username among the people this phone already knows (my chats, friends, follows and calls; everyone in the demo),
// and by someone's 12-digit ID: a number nobody here has is asked of the server (GET /api/lookup, server/api/public-no.mjs),
// which finds anyone. The server has no search by name for everyone, so a stranger is found by their ID.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Text } from '@/components/text';
import { TopSearch } from '@/components/top-search';
import { Avatar, VerifiedBadge, VipBadge } from '@/components/ui';
import { Photo } from '@/components/photo';
import type { User } from '@/data/mock';
import { displayId, publicIdOf } from '@/data/profile';
import { lookup } from '@/lib/api';
import { liveMode, rememberUser, toLocal, toServer } from '@/lib/live';
import type { Lookup } from '@/lib/public-no';
import { makeStyles, useTheme } from '@/theme';

/** The ID a person's profile shows (live: their own 12-digit number), never their server id. */
const idOf = (u: User) => (liveMode() ? publicIdOf(u, toServer(u.id)) : displayId(u.id));

export function PeopleSearch({ visible, people, onClose }: { visible: boolean; people: readonly User[]; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [q, setQ] = useState('');
  const close = () => {
    setQ('');
    onClose();
  };
  const needle = q.trim().toLocaleLowerCase('tr-TR').replace(/^@/, '');
  const digits = needle.replace(/[\s-]/g, '');
  const byDigits = /^\d+$/.test(digits);
  const results = needle
    ? people.filter(
        (u) =>
          u.name.toLocaleLowerCase('tr-TR').includes(needle) ||
          (!!u.username && u.username.toLocaleLowerCase('tr-TR').includes(needle)) ||
          (byDigits && (idOf(u) ?? '').includes(digits)),
      )
    : [];

  // A number nobody here has: the server knows everyone's.
  const askServer = liveMode() && /^\d{3,12}$/.test(digits) && results.length === 0;
  const [found, setFound] = useState<{ no: string; hit: Lookup | null } | null>(null);
  useEffect(() => {
    if (!askServer) return;
    let alive = true;
    const t = setTimeout(() => {
      lookup(digits).then(
        (hit) => alive && setFound({ no: digits, hit }),
        () => alive && setFound({ no: digits, hit: null }),
      );
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [askServer, digits]);
  const hit = askServer && found?.no === digits ? found.hit : undefined;

  const open = (path: string) => {
    close();
    router.push(path);
  };
  const openHit = (h: Lookup) => {
    rememberUser(h.user);
    open(`/kullanici/${toLocal(h.user.id)}`);
  };

  const hint = !needle ? 'Ad, kullanıcı adı ya da 12 haneli ID yaz' : `${results.length + (hit ? 1 : 0)} sonuç`;
  return (
    <TopSearch visible={visible} value={q} onChangeText={setQ} onClose={close} placeholder="Ad, kullanıcı adı veya ID" hint={hint}>
      {results.map((u) => {
        const id = idOf(u);
        return (
          <Pressable key={u.id} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.cardAlt }]} onPress={() => open(`/kullanici/${u.id}`)} accessibilityLabel={`${u.name} profilini aç`}>
            <Avatar uri={u.avatar} size={44} online={u.online} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>
                  {u.name}
                </Text>
                {u.verified && <VerifiedBadge />}
                {u.vip && <VipBadge />}
              </View>
              <Text style={styles.sub} numberOfLines={1}>
                {[u.username ? `@${u.username}` : null, id ? `ID: ${id}` : null].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Pressable style={styles.chatBtn} onPress={() => open(`/sohbet/${u.id}`)} hitSlop={6} accessibilityLabel={`${u.name} ile mesajlaş`}>
              <Ionicons name="chatbubble-ellipses" size={16} color="#fff" />
            </Pressable>
          </Pressable>
        );
      })}
      {hit && (
        <Pressable style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.cardAlt }]} onPress={() => openHit(hit)} accessibilityLabel={`${hit.user.name} profilini aç`}>
          <Photo uri={hit.user.avatarUrl ?? undefined} kind="face" seed={hit.user.id} style={styles.face} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.name} numberOfLines={1}>
              {hit.user.name}
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              ID: {hit.user.publicNo ?? digits} · profiline git
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textDim} />
        </Pressable>
      )}
      {needle !== '' && results.length === 0 && !hit && (
        <Text style={styles.empty}>
          {askServer && hit === undefined ? 'ID aranıyor…' : askServer ? 'Bu ID ile kimse bulunamadı.' : byDigits ? 'Eşleşen kimse yok. Tam 12 haneli ID ile dene.' : 'Eşleşen kimse yok. Tanımadığın biri için 12 haneli ID’sini yaz.'}
        </Text>
      )}
    </TopSearch>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { color: colors.text, fontWeight: '800', fontSize: 15, flexShrink: 1 },
  sub: { color: colors.textDim, fontSize: 12 },
  face: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.cardAlt },
  chatBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  empty: { color: colors.textDim, textAlign: 'center', paddingVertical: 20, paddingHorizontal: 8 },
}));
