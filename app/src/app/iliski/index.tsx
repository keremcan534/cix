// İlişkimiz (docs/ILISKI_SISTEMI_PLAN.md, Faz 1): my relationship (the two of us, the heart, since when, the proposal
// it began with and its note), the proposals waiting for me and the one I sent, İlişki ayarları and ending it. Faz 2
// turns it into İlişki Merkezi (Kalp Seviyesi, İlişki Deneyimi, tasks). A relationship notice and its push open here.
// Live mode only: the demo has no relationships (a demo build shows Bağlar's sample bonds instead).
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EndSheet, RelHeart } from '@/components/relationship';
import { Text } from '@/components/text';
import { Avatar, Header, Screen } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { message } from '@/lib/live';
import { liveRespondBond, liveWithdrawBond } from '@/lib/live/bonds';
import { useRelationshipMe } from '@/lib/live/relationships';
import { timeLeft, type Proposal } from '@/lib/relationship-view';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
const dateTr = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

export default function RelationshipScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { me } = useApp();
  const { data, error, reload, on } = useRelationshipMe();
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const rel = data?.relationship ?? null;

  const act = async (id: number, run: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try {
      await run();
      showAlert(done);
    } catch (e) {
      showAlert('Olmadı', message(e));
    } finally {
      setBusy(null);
      reload();
    }
  };

  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header
          title="İlişkimiz"
          right={
            rel ? (
              <Pressable onPress={() => router.push('/iliski/ayarlar')} hitSlop={10} accessibilityRole="button" accessibilityLabel="İlişki ayarları">
                <Ionicons name="settings-outline" size={22} color={colors.text} />
              </Pressable>
            ) : undefined
          }
        />
        {!on ? (
          <View style={styles.empty}>
            <Text style={styles.dim}>İlişki için hesabınla giriş yapmalısın.</Text>
          </View>
        ) : !data ? (
          <View style={styles.empty}>{error ? <Text style={styles.dim}>{error}</Text> : <ActivityIndicator color={colors.textDim} />}</View>
        ) : (
          <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.textDim} />}>
            {rel ? (
              <LinearGradient colors={['#9E0A62', '#5E1146', '#3A0F2C']} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={styles.hero}>
                <View style={styles.couple}>
                  <View style={styles.person}>
                    <Avatar uri={me.avatar ?? undefined} size={84} name={me.name} />
                    <Text style={styles.name} numberOfLines={1}>
                      {me.name}
                    </Text>
                  </View>
                  <View style={styles.middle}>
                    <LinearGradient colors={['#FF8FC0', '#FF4F8B', '#93D8FF']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.tie} />
                    <RelHeart size={86} />
                  </View>
                  <Pressable style={styles.person} onPress={() => router.push(`/kullanici/${rel.partner.id}`)} accessibilityRole="button" accessibilityLabel={`${rel.partner.name} profili`}>
                    <Avatar uri={rel.partner.avatarUrl ?? undefined} size={84} name={rel.partner.name} />
                    <Text style={styles.name} numberOfLines={1}>
                      {rel.partner.name}
                    </Text>
                  </Pressable>
                </View>
                <Text style={styles.days}>{fmt(rel.days)}. gün</Text>
                {rel.since && <Text style={styles.heroDim}>{dateTr(rel.since)} tarihinden beri birlikte</Text>}
                <View style={styles.facts}>
                  <Text style={styles.fact}>
                    {rel.proposedByMe ? 'Teklifi sen gönderdin' : `Teklifi ${rel.partner.name} gönderdi`} · {rel.proposalGift.name}
                  </Text>
                  {rel.note && <Text style={[styles.fact, { fontStyle: 'italic' }]}>“{rel.note}”</Text>}
                </View>
                <Text style={[styles.heroDim, { marginTop: 4 }]}>İlişkinizde puan düşmez; ilişki kendiliğinden bitmez. Kalp Seviyesi ve İlişki Merkezi sonraki güncellemeyle gelir.</Text>
              </LinearGradient>
            ) : (
              <View style={styles.card}>
                <RelHeart size={64} />
                <Text style={styles.title}>Henüz bir ilişkin yok</Text>
                <Text style={styles.dim}>Birinin profilinde Bağlar › Bağ kur › Çift ile ilişki teklifi gönderebilirsin. Teklif ücretsiz de olabilir.</Text>
              </View>
            )}

            {data.incoming.length > 0 && <Text style={styles.section}>Sana gelen teklifler</Text>}
            {data.incoming.map((p) => (
              <ProposalRow key={p.id} p={p} incoming busy={busy === p.id} onAnswer={(yes) => void act(p.id, () => liveRespondBond(String(p.id), yes), yes ? 'İlişkiniz başladı 💗' : 'Teklif reddedildi.')} />
            ))}
            {data.outgoing.length > 0 && <Text style={styles.section}>Gönderdiğin teklif</Text>}
            {data.outgoing.map((p) => (
              <ProposalRow key={p.id} p={p} busy={busy === p.id} onWithdraw={() => void act(p.id, () => liveWithdrawBond(String(p.id)), p.price > 0 ? 'Teklif geri çekildi, jetonun iade edildi.' : 'Teklif geri çekildi.')} />
            ))}

            {rel && (
              <View style={{ gap: 10, marginTop: 8 }}>
                <Pressable onPress={() => router.push('/iliski/ayarlar')} style={({ pressed }) => [styles.rowBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button">
                  <Ionicons name="shield-checkmark-outline" size={20} color={colors.text} />
                  <Text style={styles.rowBtnText}>İlişki ayarları</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
                </Pressable>
                <Pressable onPress={() => setEnding(true)} style={({ pressed }) => [styles.rowBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button">
                  <Ionicons name="heart-dislike-outline" size={20} color="#FF7A82" />
                  <Text style={[styles.rowBtnText, { color: '#FF7A82' }]}>İlişkiyi bitir</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
                </Pressable>
              </View>
            )}
          </ScrollView>
        )}
        {rel && (
          <EndSheet
            id={rel.id}
            visible={ending}
            onClose={() => setEnding(false)}
            onEnded={() => {
              setEnding(false);
              reload();
              showAlert('İlişki bitti', `${rel.partner.name} ile ilişkiniz bitti.`);
            }}
          />
        )}
      </SafeAreaView>
    </Screen>
  );
}

function ProposalRow({ p, incoming, busy, onAnswer, onWithdraw }: { p: Proposal; incoming?: boolean; busy: boolean; onAnswer?: (yes: boolean) => void; onWithdraw?: () => void }) {
  const styles = useStyles();
  const other = incoming ? p.from : p.to;
  const left = timeLeft(p.expiresAt);
  return (
    <View style={styles.proposal}>
      <Pressable onPress={() => router.push(`/kullanici/${other.id}`)} accessibilityRole="button" accessibilityLabel={`${other.name} profili`}>
        <Avatar uri={other.avatarUrl ?? undefined} size={46} name={other.name} />
      </Pressable>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.proposalTitle} numberOfLines={2}>
          {incoming ? `${other.name} sana ilişki teklif etti` : `${other.name} kişisine teklifin`}
        </Text>
        <Text style={styles.small} numberOfLines={2}>
          {p.gift.name}
          {p.price > 0 ? ` · ${fmt(p.price)} jeton` : ' · ücretsiz'}
          {left ? ` · ${left} kaldı` : ''}
        </Text>
        {p.note && (
          <Text style={[styles.small, { fontStyle: 'italic' }]} numberOfLines={3}>
            “{p.note}”
          </Text>
        )}
        <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 6 }}>
          {incoming ? (
            <>
              <SmallBtn title="Reddet" onPress={() => onAnswer?.(false)} disabled={busy} />
              <SmallBtn title="Kabul et" primary onPress={() => onAnswer?.(true)} disabled={busy} />
            </>
          ) : (
            <SmallBtn title="Geri çek" onPress={() => onWithdraw?.()} disabled={busy} />
          )}
        </View>
      </View>
    </View>
  );
}

function SmallBtn({ title, onPress, primary, disabled }: { title: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.smallBtn, primary && styles.smallBtnOn, (pressed || disabled) && { opacity: 0.7 }]} accessibilityRole="button">
      <Text style={[styles.smallBtnText, primary && { color: '#2A0A18' }]}>{title}</Text>
    </Pressable>
  );
}

// The hero is the relationship's deep pink in both schemes, its words light on it.
const useStyles = makeStyles(({ colors, ink }) => ({
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  hero: { borderRadius: 24, padding: 16, alignItems: 'center', gap: 4, borderWidth: 1, borderColor: 'rgba(255,143,192,0.25)' },
  couple: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  person: { flex: 1, alignItems: 'center', gap: 6 },
  middle: { width: 104, alignItems: 'center', justifyContent: 'center' },
  tie: { position: 'absolute', left: -30, right: -30, top: 40, height: 4, borderRadius: 2 },
  name: { color: '#FFFFFF', fontWeight: '800', fontSize: 14, maxWidth: 120 },
  days: { color: '#FFFFFF', fontSize: 24, fontWeight: '800', marginTop: 8 },
  heroDim: { color: '#F3C6DD', fontSize: 13, lineHeight: 18, textAlign: 'center' },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  facts: { marginTop: 10, gap: 4, alignItems: 'center' },
  fact: { color: '#FFD3E8', fontSize: 13, fontWeight: '600', textAlign: 'center' },
  card: { backgroundColor: colors.card, borderRadius: 22, padding: 20, alignItems: 'center', gap: 8 },
  title: { color: colors.text, fontWeight: '800', fontSize: 17 },
  section: { color: colors.text, fontWeight: '800', fontSize: 15, marginTop: 6 },
  proposal: { flexDirection: 'row', gap: 12, backgroundColor: colors.card, borderRadius: 18, padding: 12 },
  proposalTitle: { color: colors.text, fontWeight: '700', fontSize: 14 },
  small: { color: colors.textDim, fontSize: 12.5 },
  smallBtn: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: ink(0.08) },
  smallBtnOn: { backgroundColor: '#FF5FA2' },
  smallBtnText: { color: colors.text, fontWeight: '800', fontSize: 13 },
  rowBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 14 },
  rowBtnText: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 15 },
}));
