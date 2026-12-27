// Anılarımız (spec §24; docs/ILISKI_SISTEMI_PLAN.md, Faz 4; owners' decision 10): the couple's memories, newest first.
// One partner writes a short memory with a cover; it is theirs once the other approves it (spec §17: shared text needs
// both). The server adds its own cards: the start, each Kalp Seviyesi, each anniversary, each ranking award. Either
// partner can remove one. Writing is Lv3's Anı defteri. Private to the two: with ?user= it is someone else's shared
// memories (only when both partners share them, İlişki ayarları › Ortak anıları paylaş), read only. Photos come later.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coverColors } from '@/components/relationship-covers';
import { LoadError } from '@/components/load-error';
import { Text, TextInput } from '@/components/text';
import { Header, Screen } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { message } from '@/lib/live';
import { approveMemory, deleteMemory, loadMemories, useRelationshipMe, writeMemory } from '@/lib/live/relationships';
import { COVERS, memoryTitle, type Memory } from '@/lib/relationship-view';
import { makeStyles, useTheme } from '@/theme';

const KIND_ICON: Record<Memory['kind'], keyof typeof Ionicons.glyphMap> = { text: 'chatbox-ellipses-outline', start: 'heart', level: 'heart-circle', anniversary: 'calendar', award: 'trophy', story: 'book' };
const dateTr = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

export default function Memories() {
  const styles = useStyles();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ user?: string; name?: string }>();
  const other = typeof params.user === 'string' && params.user !== 'me' ? params.user : null;
  const { data, error: meError, reload: readMe } = useRelationshipMe();
  const rel = other ? null : (data?.relationship ?? null);
  const canWrite = !!rel && rel.privileges.some((p) => p.key === 'REL_MEMORIES' && p.ready);
  // The server's length (Canlı ayarlar rel_memory_max) refuses a longer one with its own sentence.
  const max = 280;
  const [list, setList] = useState<Memory[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [draft, setDraft] = useState('');
  const [cover, setCover] = useState('gul');
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  // Read once the account is known (useRelationshipMe has the same wait).
  const ready = !!data;
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadMemories(0, other ?? undefined)
      .then((p) => alive && (setList(p.memories), setNext(p.next), setError(null)))
      .catch((e) => alive && setError(message(e)));
    return () => {
      alive = false;
    };
  }, [other, tick, ready]);

  const more = async () => {
    if (next === null) return;
    const p = await loadMemories(next, other ?? undefined).catch(() => null);
    if (!p) return;
    setList((l) => [...(l ?? []), ...p.memories.filter((m) => !(l ?? []).some((x) => x.id === m.id))]);
    setNext(p.next);
  };
  const send = async () => {
    if (!draft.trim()) return;
    setBusy(true);
    try {
      await writeMemory(draft.trim(), cover);
      setDraft('');
      showAlert('Anı yazıldı', `${rel?.partner.name ?? 'Partneriniz'} onaylayınca anılarınıza eklenir.`);
      reload();
    } catch (e) {
      showAlert('Olmadı', message(e));
    } finally {
      setBusy(false);
    }
  };
  const approve = async (m: Memory) => {
    try {
      await approveMemory(m.id);
      reload();
    } catch (e) {
      showAlert('Olmadı', message(e));
    }
  };
  const remove = (m: Memory) =>
    showAlert('Anı kaldırılsın mı?', 'İkinizin anılarından da kalkar.', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Kaldır',
        style: 'destructive',
        onPress: () =>
          void deleteMemory(m.id)
            .then(reload)
            .catch((e) => showAlert('Olmadı', message(e))),
      },
    ]);

  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header title={other ? `${params.name ?? ''} · Anılar`.replace(/^ · /, '') : 'Anılarımız'} />
        {!list ? (
          <View style={styles.empty}>{error || (!data && meError) ? <LoadError text={error ?? meError ?? ''} onRetry={() => (setError(null), data ? reload() : readMe())} /> : <ActivityIndicator color={colors.textDim} />}</View>
        ) : (
          <FlatList
            data={list}
            keyExtractor={(m) => String(m.id)}
            contentContainerStyle={styles.body}
            onEndReached={() => void more()}
            onEndReachedThreshold={0.4}
            ListHeaderComponent={
              other || !rel ? undefined : canWrite ? (
                <View style={styles.writer}>
                  <TextInput value={draft} onChangeText={setDraft} placeholder="Birlikte hatırlamak istediğiniz bir an…" placeholderTextColor={colors.textDim} multiline maxLength={max} style={styles.input} />
                  <View style={styles.covers}>
                    {COVERS.map((c) => (
                      <Pressable key={c.key} onPress={() => setCover(c.key)} accessibilityRole="button" accessibilityLabel={`Kapak: ${c.label}`} accessibilityState={{ selected: cover === c.key }}>
                        <LinearGradient colors={coverColors(c.key)} style={[styles.swatch, cover === c.key && styles.swatchOn]} />
                      </Pressable>
                    ))}
                    <View style={{ flex: 1 }} />
                    <Pressable onPress={() => void send()} disabled={busy || !draft.trim()} style={({ pressed }) => [styles.sendBtn, (pressed || busy || !draft.trim()) && { opacity: 0.6 }]} accessibilityRole="button">
                      <Text style={styles.sendText}>Ekle</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.small}>{rel.partner.name} onaylayınca anılarınıza eklenir. Fotoğraflı anılar yakında.</Text>
                </View>
              ) : (
                <View style={styles.writer}>
                  <Text style={styles.small}>Anı defteri Kalp Seviyesi 3’te açılır. O zamana kadar ilişkinizin kartları burada birikir.</Text>
                </View>
              )
            }
            ListEmptyComponent={<Text style={[styles.dim, { marginTop: 24 }]}>{other ? 'Paylaşılan anı yok.' : 'Henüz anı yok.'}</Text>}
            renderItem={({ item: m }) => (
              <LinearGradient colors={coverColors(m.cover)} start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 1 }} style={[styles.card, !m.approved && { opacity: 0.85 }]}>
                <View style={styles.cardTop}>
                  <Ionicons name={KIND_ICON[m.kind]} size={16} color="#FFD3E8" />
                  <Text style={styles.cardDate}>{dateTr(m.at)}</Text>
                  <View style={{ flex: 1 }} />
                  {!other && (
                    <Pressable onPress={() => remove(m)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Anıyı kaldır">
                      <Ionicons name="trash-outline" size={16} color="rgba(255,255,255,0.75)" />
                    </Pressable>
                  )}
                </View>
                <Text style={m.kind === 'text' ? styles.body2 : styles.cardTitle}>{memoryTitle(m)}</Text>
                {!other && m.kind === 'text' && (
                  <View style={styles.cardFoot}>
                    <Text style={styles.cardMeta}>
                      {m.by === 'me' ? 'Sen yazdın' : `${rel?.partner.name ?? 'Partnerin'} yazdı`}
                      {m.approved ? ' · ikinizin' : m.by === 'me' ? ' · onay bekliyor' : ''}
                    </Text>
                    {!m.approved && m.by === 'partner' && (
                      <Pressable onPress={() => void approve(m)} style={styles.approve} accessibilityRole="button">
                        <Text style={styles.approveText}>Onayla</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </LinearGradient>
            )}
          />
        )}
      </SafeAreaView>
    </Screen>
  );
}

// The cards are the cover's colours in both schemes, their words light.
const useStyles = makeStyles(({ colors, ink }) => ({
  body: { padding: 16, gap: 10, paddingBottom: 40 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  dim: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  small: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  writer: { backgroundColor: colors.card, borderRadius: 18, padding: 12, gap: 10, marginBottom: 6 },
  input: { minHeight: 70, color: colors.text, fontSize: 14.5, textAlignVertical: 'top', backgroundColor: ink(0.05), borderRadius: 12, padding: 10 },
  covers: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 26, height: 26, borderRadius: 13 },
  swatchOn: { borderWidth: 2.5, borderColor: '#FF5FA2' },
  sendBtn: { backgroundColor: '#FF5FA2', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  sendText: { color: '#2A0A18', fontWeight: '900', fontSize: 13.5 },
  card: { borderRadius: 18, padding: 14, gap: 8 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardDate: { color: '#FFD3E8', fontSize: 12, fontWeight: '700' },
  cardTitle: { color: '#FFFFFF', fontWeight: '900', fontSize: 17 },
  body2: { color: '#FFFFFF', fontSize: 15, lineHeight: 21 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardMeta: { flex: 1, color: '#F3C6DD', fontSize: 12 },
  approve: { backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  approveText: { color: '#5A0E33', fontWeight: '900', fontSize: 12.5 },
}));
