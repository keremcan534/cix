// İlişki (docs/ILISKI_SISTEMI_PLAN.md, Faz 1): the relationship card on a profile (two photos, the heart between
// them, the days), the proposal sheet (a proposal gift or İlk Bağ for free, a note, the conditions and the cost) and
// the end sheet (what ending ends and what stays, spec §26). Live mode only: the server decides everything
// (lib/live/relationships, lib/live/bonds). The heart here is the relationship's own pink heart; Faz 2 gives it its
// Kalp Seviyesi looks. The chat's turquoise Sohbet Kalbi (components/heart-level) is another thing.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Animated, Image, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KalpHeart } from '@/components/kalp-heart';
import { PROFILE_GRADIENT } from '@/components/profile-design';
import { coverColors } from '@/components/relationship-covers';
import { LoadError } from '@/components/load-error';
import { Text, TextInput } from '@/components/text';
import { Avatar } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { ApiError, rawMessage } from '@/lib/api';
import { useCycle } from '@/lib/beat';
import { message } from '@/lib/live';
import { liveEndBond, liveRequestBond } from '@/lib/live/bonds';
import { loadEndPreview, useRelationshipMe } from '@/lib/live/relationships';
import { END_TEXTS, KEEP_TEXTS, heartProgressText, proposalConditions, type EndPreview, type RelAward, type RelPerson, type SeenRelationship } from '@/lib/relationship-view';
import { useSheetMax } from '@/lib/sheet-space';
import { useSettings } from '@/store';
import { SCRIM, makeStyles, useTheme } from '@/theme';
import { KeyboardAvoid } from '@/components/keyboard-avoid';

const fmt = (n: number) => n.toLocaleString('tr-TR');

/** The relationship's heart: a glossy pink heart in a soft glow (Faz 2 draws each Kalp Seviyesi's own). */
export function RelHeart({ size = 56 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', width: size * 0.92, height: size * 0.92, borderRadius: size, backgroundColor: 'rgba(255,95,162,0.28)', boxShadow: `0 0 ${Math.round(size / 3)}px rgba(255,95,162,0.65)` }} />
      <Ionicons name="heart" size={size * 0.78} color="#FF4F8B" />
      <Ionicons name="heart" size={size * 0.34} color="rgba(255,255,255,0.55)" style={{ position: 'absolute', top: size * 0.2, left: size * 0.22, transform: [{ rotate: '-20deg' }] }} />
    </View>
  );
}

/**
 * Someone's relationship on their profile (spec §11): the profile's owner on the left, the partner on the right, the
 * Kalp Seviyesi's heart between, its level and title and the way to the next one (when both show the level), the days
 * (when both show them). One of the two opens İlişki Merkezi from it.
 */
export function RelationshipCard({ rel, ownerId, compact }: { rel: SeenRelationship; ownerId: string; compact?: boolean }) {
  const styles = useStyles();
  const [left, right] = rel.b.id === ownerId ? [rel.b, rel.a] : [rel.a, rel.b];
  const open = (p: RelPerson) => router.push(`/kullanici/${p.id}`);
  const label = `İlişki: ${left.name} ve ${right.name}${rel.days ? `, ${rel.days} gündür birlikte` : ''}`;
  const avatar = compact ? 44 : 48;
  // Lv3 rights (Özel ilişki kartı, Animasyonlu profil bağlantısı): a deeper card with a lit rim, a light running along
  // the link between the photos.
  const special = rel.perks.includes('REL_CARD');
  // A ranking award on show (Faz 3): the week's first has a golden heart, the second and third a silver or bronze frame.
  // The level's own frame (Faz 5): Lv6 kristal, Lv8 elmas, Lv10 efsanevi; an award's frame comes first while it is on.
  const levelFrame = rel.perks.includes('REL_LEGEND_PROFILE') ? LEVEL_FRAME.legend : rel.perks.includes('REL_DIAMOND_PROFILE') ? LEVEL_FRAME.diamond : rel.perks.includes('REL_CRYSTAL_FRAME') ? LEVEL_FRAME.crystal : null;
  const frame = rel.award && (rel.award.kind === 'silver' || rel.award.kind === 'bronze' || rel.award.kind === 'gold') ? { color: AWARD_LOOK[rel.award.kind].frame, width: 2.5 } : levelFrame;
  return (
    <LinearGradient
      colors={rel.cover ? coverColors(rel.cover) : special ? SPECIAL_CARD : PROFILE_GRADIENT.relation}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.card, special && styles.cardSpecial, frame && { borderWidth: frame.width, borderColor: frame.color }]}
    >
      <View style={styles.cardTop} accessible accessibilityLabel={label}>
        <Ionicons name="heart" size={16} color="#FF8CC6" />
        <Text style={styles.cardTitle}>İlişki</Text>
        {/* The award sits beside the title: no line of its own. */}
        <View style={styles.cardAward}>{rel.award && <AwardChip award={rel.award} />}</View>
        {rel.days ? <Text style={styles.cardDays}>{fmt(rel.days)} gün</Text> : null}
      </View>
      <View style={styles.couple}>
        <Pressable style={styles.person} onPress={() => open(left)} accessibilityRole="button" accessibilityLabel={`${left.name} profili`}>
          <Avatar uri={left.avatarUrl ?? undefined} size={avatar} name={left.name} />
          <Text style={styles.personName} numberOfLines={1}>
            {left.name}
          </Text>
        </Pressable>
        <View style={styles.middle}>
          <View style={[styles.tie, { top: avatar / 2 - 1.5 }]}>
            <LinearGradient colors={['#FF8FC0', '#FF4F8B', '#93D8FF']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
            {rel.perks.includes('REL_LINK_MOTION') && <LinkLight endless={rel.perks.includes('REL_INFINITY_LINK')} />}
          </View>
          {rel.award?.kind === 'gold' && <View style={[styles.goldGlow, { width: 64, height: 64, borderRadius: 32 }]} />}
          {rel.heart ? <KalpHeart level={rel.heart.level} size={64} /> : <RelHeart size={46} />}
          {rel.heart && (
            <View style={styles.lvPill}>
              <Text style={styles.lvPillText}>Lv.{rel.heart.level}</Text>
            </View>
          )}
        </View>
        <Pressable style={styles.person} onPress={() => open(right)} accessibilityRole="button" accessibilityLabel={`${right.name} profili`}>
          <Avatar uri={right.avatarUrl ?? undefined} size={avatar} name={right.name} />
          <Text style={styles.personName} numberOfLines={1}>
            {right.name}
          </Text>
        </Pressable>
      </View>
      {rel.motto ? <Text style={styles.motto}>“{rel.motto}”</Text> : null}
      {rel.heart && (
        <View style={{ gap: 4 }}>
          {compact && <Text style={styles.heartTitle}>{rel.heart.title}</Text>}
          {!compact && (
            <>
              <View style={styles.track}>
                <LinearGradient colors={['#FF8FC0', '#FFD3E8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${rel.heart.progress}%` }]} />
              </View>
              <Text style={styles.cardDays} numberOfLines={2}>
                <Text style={styles.heartTitle}>{rel.heart.title} · </Text>
                {heartProgressText(rel.heart)}
                {rel.heart.next ? ` · Sonraki: Lv.${rel.heart.next.level} ${rel.heart.next.title}` : ''}
              </Text>
            </>
          )}
        </View>
      )}
      {!rel.mine && rel.memories && (
        <Pressable onPress={() => router.push(`/iliski/anilar?user=${encodeURIComponent(ownerId)}&name=${encodeURIComponent(`${left.name} & ${right.name}`)}`)} hitSlop={8} style={styles.memLink} accessibilityRole="button">
          <Ionicons name="images-outline" size={15} color="#FFD3E8" />
          <Text style={styles.memLinkText}>Anılarını gör</Text>
        </Pressable>
      )}
      {rel.mine && (
        <Pressable onPress={() => router.push('/iliski')} hitSlop={8} style={({ pressed }) => [styles.cardBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button">
          <Text style={styles.cardBtnText}>İlişki Merkezi</Text>
          <Ionicons name="chevron-forward" size={14} color="#5A0E33" />
        </Pressable>
      )}
    </LinearGradient>
  );
}

const SPECIAL_CARD = ['#B0106E', '#7A0F57', '#3E0B33'] as const;
/** The card's frame by the level's rights: Lv6 crystal blue, Lv8 diamond white, Lv10 legendary gold. */
const LEVEL_FRAME = {
  crystal: { color: '#BDE8FF', width: 2 },
  diamond: { color: '#F2FAFF', width: 2.5 },
  legend: { color: '#FFD36B', width: 3 },
};

const AWARD_LOOK: Record<RelAward['kind'], { frame: string; bg: string; ink: string; icon: keyof typeof Ionicons.glyphMap }> = {
  gold: { frame: '#FFD36B', bg: '#FFE08A', ink: '#4A2C00', icon: 'trophy' },
  silver: { frame: '#D8DEE6', bg: '#EEF1F5', ink: '#26303C', icon: 'medal' },
  bronze: { frame: '#D8925F', bg: '#F6C8A0', ink: '#3D1E08', icon: 'medal' },
  tag: { frame: '#FFC4E1', bg: '#FFD3E8', ink: '#5A0E33', icon: 'ribbon' },
};
/** A Çift Sıralaması award on show: "🏆 Haftanın Zirve Çifti" in its medal's colours. */
export function AwardChip({ award }: { award: RelAward }) {
  const styles = useStyles();
  const l = AWARD_LOOK[award.kind];
  return (
    <View style={[styles.award, { backgroundColor: l.bg }]} accessible accessibilityLabel={`Ödül: ${award.title}`}>
      <Ionicons name={l.icon} size={13} color={l.ink} />
      <Text style={[styles.awardText, { color: l.ink }]} numberOfLines={1}>
        {award.title}
      </Text>
    </View>
  );
}

/** Animasyonlu profil bağlantısı: a light running along the link, again and again; still with reduced motion or effects off. */
function LinkLight({ endless = false }: { endless?: boolean }) {
  const settings = useSettings();
  const calm = settings.reduceMotion || settings.effectsOff;
  // Lv9 Sonsuzluk bağlantısı: the light never rests (no pause between runs, a little faster).
  const t = useCycle(endless ? 1100 : 2500, !calm);
  const run = useMemo(() => t.interpolate(endless ? { inputRange: [0, 1], outputRange: [-36, 160] } : { inputRange: [0, 0.08, 0.16, 0.32, 0.48, 0.56, 0.64, 1], outputRange: [-36, -24, 13, 62, 111, 148, 160, 160] }), [t, endless]);
  if (calm) return null;
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -2, bottom: -2, width: 36, transform: [{ translateX: run }] }}>
      <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.95)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1, borderRadius: 3 }} />
    </Animated.View>
  );
}

/** A bottom sheet in the app's colours (the profile's sheets are dark in both schemes' cards). */
export function Sheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  const styles = useStyles();
  const { bottom } = useSafeAreaInsets();
  const maxHeight = useSheetMax(0.92);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* iPhone: a modal isn't resized for the keyboard, so the note and the send step went under it. */}
      <KeyboardAvoid style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: SCRIM }} onPress={onClose} accessibilityLabel="Kapat" />
        <View style={[styles.sheet, { maxHeight, paddingBottom: Math.max(24, bottom + 10) }]}>
          <View style={styles.grab} />
          {children}
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

type Pick = { gift: string; name: string; price: number; icon: string | null; emoji: string | null; free: boolean };

/**
 * İlişki teklifi to `to`: İlk Bağ (free, when Canlı ayarlar allow it) or one of the panel's proposal gifts, an
 * optional note, the conditions and the cost. The server checks everything again (age, accounts, one relationship…)
 * and its sentence is shown as it is.
 */
/** `closes`: the two have family bonds now (Kardeş, Kanka…), which accepting ends (owners' decision 9): said before it goes. */
export function ProposalSheet({ visible, to, me, closes, onClose, onSent }: { visible: boolean; to: RelPerson; me: RelPerson; closes?: boolean; onClose: () => void; onSent: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { data, rules, reload } = useRelationshipMe();
  const [pick, setPick] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) reload();
  }, [visible, reload]);
  const picks: Pick[] = [
    ...(rules.free ? [{ gift: 'free', name: rules.freeName, price: 0, icon: null, emoji: null, free: true }] : []),
    ...rules.proposalGifts.map((g) => ({ gift: g.id, name: g.name, price: g.price, icon: g.icon, emoji: g.emoji, free: false })),
  ];
  const chosen = picks.find((p) => p.gift === pick) ?? picks[0] ?? null;
  const send = async () => {
    if (!chosen || busy) return;
    setBusy(true);
    try {
      await liveRequestBond(to.id, 'cift', undefined, chosen.price, { gift: chosen.gift, note: note.trim() || undefined, name: chosen.name });
      onSent();
      showAlert('Teklifin gitti 💗', `${to.name} ${rules.answerHours} saat içinde kabul eder ya da reddeder.${chosen.free ? '' : ' Reddederse ya da süresi dolarsa jetonun geri gelir.'}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && (e.data?.code === 'insufficient' || /Bakiye/.test(rawMessage(e)))) {
        showAlert('Yetersiz jeton', `${chosen.name} ${fmt(chosen.price)} jeton. Jeton yükleyebilir ya da ücretsiz teklif seçebilirsin.`, [
          { text: 'Vazgeç', style: 'cancel' },
          // The sheet closes first: the wallet opened under it.
          { text: 'Jeton yükle', onPress: () => (onClose(), router.push('/cuzdan')) },
        ]);
      } else if (e instanceof ApiError && e.data?.code === 'age_needed') {
        showAlert('Doğum tarihin gerekli', message(e), [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Profili düzenle', onPress: () => (onClose(), router.push('/kullanici/me')) },
        ]);
      } else showAlert('Teklif gitmedi', message(e));
    } finally {
      setBusy(false);
    }
  };
  const taken = !!data?.relationship;
  return (
    <Sheet visible={visible} onClose={onClose}>
      <ScrollView contentContainerStyle={{ paddingBottom: 6 }} keyboardShouldPersistTaps="handled">
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle}>İlişki Teklifi</Text>
          <View style={styles.chip}>
            <Text style={styles.chipText}>{rules.answerHours} saat geçerli</Text>
          </View>
        </View>
        <View style={[styles.couple, { marginTop: 10 }]}>
          <View style={styles.person}>
            <Avatar uri={me.avatarUrl ?? undefined} size={54} name={me.name} />
          </View>
          <View style={styles.middle}>
            <LinearGradient colors={['#FFD1DC', '#FF9DB8', '#93D8FF']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[styles.tie, { top: 25.5 }]} />
            <RelHeart size={50} />
          </View>
          <View style={styles.person}>
            <Avatar uri={to.avatarUrl ?? undefined} size={54} name={to.name} />
          </View>
        </View>
        <Text style={styles.dim}>{taken ? 'Zaten bir ilişkin var: yeni teklif için önce onu bitirmelisin.' : `${to.name} kabul ederse ilişkiniz hemen başlar.`}</Text>
        {closes && !taken && <Text style={styles.dim}>Kabul edilince aranızdaki aile ve dost bağları kapanır; seviyeleri geri gelmez.</Text>}

        <Text style={styles.step}>1 · Teklif hediyeni seç</Text>
        {picks.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 2 }}>
            {picks.map((p) => {
              const on = p.gift === chosen?.gift;
              return (
                <Pressable key={p.gift} onPress={() => setPick(p.gift)} style={[styles.pick, on && styles.pickOn]} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${p.name}, ${p.free ? 'ücretsiz' : `${fmt(p.price)} jeton`}`}>
                  {on && (
                    <View style={styles.pickCheck}>
                      <Ionicons name="checkmark" size={12} color="#fff" />
                    </View>
                  )}
                  {p.free ? <RelHeart size={56} /> : p.icon ? <Image source={{ uri: p.icon }} style={{ width: 58, height: 58 }} resizeMode="contain" /> : <Text style={{ fontSize: 40 }}>{p.emoji ?? '💍'}</Text>}
                  <Text style={styles.pickName} numberOfLines={2}>
                    {p.name}
                  </Text>
                  <Text style={[styles.pickPrice, p.free && { color: colors.green }]}>{p.free ? 'Ücretsiz' : `${fmt(p.price)} jeton`}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <Text style={styles.dim}>Şu an teklif hediyesi yok.</Text>
        )}

        {rules.noteMax > 0 && (
          <>
            <Text style={styles.step}>
              2 · Mesajın <Text style={styles.dim}>(isteğe bağlı)</Text>
            </Text>
            <View style={styles.input}>
              <TextInput
                value={note}
                onChangeText={(t) => setNote(t.slice(0, rules.noteMax))}
                placeholder="Ona bir şey söylemek ister misin?"
                placeholderTextColor={colors.textDim}
                style={styles.inputText}
                multiline
                maxLength={rules.noteMax}
                accessibilityLabel="Teklif mesajı"
              />
              <Text style={styles.counter}>
                {note.length}/{rules.noteMax}
              </Text>
            </View>
          </>
        )}

        <View style={styles.conds}>
          {proposalConditions(rules, to.name, !!chosen && !chosen.free).map((c) => (
            <View key={c} style={styles.cond}>
              <Ionicons name="checkmark-circle" size={16} color={colors.green} />
              <Text style={[styles.dim, { flex: 1, textAlign: 'left' }]}>{c}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
      <Pressable onPress={send} disabled={!chosen || busy || taken} style={({ pressed }) => [{ opacity: pressed || busy || taken || !chosen ? 0.7 : 1 }]} accessibilityRole="button">
        <LinearGradient colors={['#FF5FA2', '#F0468E']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.send}>
          {busy ? <ActivityIndicator color="#2A0A18" /> : <Text style={styles.sendText}>{chosen ? `Teklifi gönder · ${chosen.free ? 'Ücretsiz' : `${fmt(chosen.price)} jeton`}` : 'Teklif gönderilemiyor'}</Text>}
        </LinearGradient>
      </Pressable>
    </Sheet>
  );
}

/** "İlişkiyi bitir": what it ends and what stays (the server's end preview), then the end itself. */
export function EndSheet({ id, visible, onClose, onEnded }: { id: number; visible: boolean; onClose: () => void; onEnded: () => void }) {
  const styles = useStyles();
  const { colors, semantic } = useTheme();
  const [preview, setPreview] = useState<EndPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    loadEndPreview(id)
      .then((p) => alive && (setPreview(p), setFailed(false)))
      .catch(() => alive && (setPreview(null), setFailed(true)));
    return () => {
      alive = false;
    };
  }, [visible, id, tries]);
  const end = async () => {
    setBusy(true);
    try {
      await liveEndBond(String(id));
      onEnded();
    } catch (e) {
      showAlert('Olmadı', message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose}>
      <ScrollView contentContainerStyle={{ paddingBottom: 6 }}>
        <View style={{ alignItems: 'center', opacity: 0.8 }}>
          <RelHeart size={54} />
        </View>
        <Text style={[styles.sheetTitle, { textAlign: 'center', marginTop: 6 }]}>İlişkiyi bitirmek istiyor musun?</Text>
        <Text style={styles.dim}>{preview ? `Ücretsiz. ${preview.partner.name} kişisinin onayı gerekmez; ona yalnız "ilişki bitti" yazar.` : 'Ücretsiz; karşı tarafın onayı gerekmez.'}</Text>
        {preview ? (
          <View style={{ marginTop: 10 }}>
            {preview.ends
              .filter((k) => END_TEXTS[k])
              .map((k) => (
                <View key={k} style={styles.row}>
                  <View style={[styles.rowIcon, { backgroundColor: 'rgba(255,122,130,0.13)' }]}>
                    <Ionicons name="close" size={15} color={semantic.danger} />
                  </View>
                  <Text style={styles.rowText}>{k === 'days' ? `Gün sayacı ${fmt(preview.days)}. günde durur` : END_TEXTS[k]}</Text>
                </View>
              ))}
            <View style={styles.row}>
              <View style={[styles.rowIcon, { backgroundColor: 'rgba(34,197,94,0.13)' }]}>
                <Ionicons name="lock-closed" size={14} color={colors.green} />
              </View>
              <Text style={styles.rowText}>Kalanlar: {preview.keeps.map((k) => KEEP_TEXTS[k]).filter(Boolean).join(', ')}</Text>
            </View>
            <Text style={[styles.dim, { marginTop: 8 }]}>Aynı kişiyle {preview.cooldownDays} gün yeniden ilişki kurulamaz. Yeniden kurarsanız yeni bir dönem başlar.</Text>
          </View>
        ) : failed ? (
          <LoadError text="Nelerin biteceği okunamadı" onRetry={() => (setFailed(false), setTries((n) => n + 1))} style={{ marginVertical: 16 }} />
        ) : (
          <ActivityIndicator color={colors.textDim} style={{ marginVertical: 24 }} />
        )}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        <Pressable onPress={end} disabled={busy || !preview} style={({ pressed }) => [styles.ghostBtn, (pressed || busy || !preview) && { opacity: 0.7 }]} accessibilityRole="button">
          <Text style={[styles.ghostText, { color: semantic.danger }]}>İlişkiyi bitir</Text>
        </Pressable>
        <Pressable onPress={onClose} style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.85 }]} accessibilityRole="button">
          <LinearGradient colors={['#FF5FA2', '#F0468E']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.send}>
            <Text style={styles.sendText}>Vazgeç</Text>
          </LinearGradient>
        </Pressable>
      </View>
    </Sheet>
  );
}

// Fills and edges from the scheme's ink (white on the dark scheme, plum on the light one), so both read.
const useStyles = makeStyles(({ colors, edge, ink }) => ({
  card: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, gap: 6, overflow: 'hidden' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { color: '#fff', fontWeight: '800', fontSize: 14 },
  cardAward: { flex: 1, minWidth: 0, alignItems: 'center' },
  cardDays: { color: '#FFD3E8', fontSize: 12, fontWeight: '700' },
  couple: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  person: { alignItems: 'center', gap: 2, flex: 1 },
  personName: { color: '#fff', fontWeight: '700', fontSize: 12, maxWidth: 110 },
  middle: { width: 96, alignItems: 'center', justifyContent: 'center' },
  tie: { position: 'absolute', left: -28, right: -28, height: 3, borderRadius: 2, overflow: 'hidden' },
  cardSpecial: { borderWidth: 2, borderColor: '#FFC4E1' },
  motto: { color: '#FFE3F0', fontSize: 13.5, fontStyle: 'italic', textAlign: 'center' },
  memLink: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', paddingVertical: 0 },
  memLinkText: { color: '#FFD3E8', fontWeight: '800', fontSize: 13 },
  award: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'center', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, maxWidth: '100%' },
  awardText: { fontWeight: '800', fontSize: 11, flexShrink: 1 },
  goldGlow: { position: 'absolute', backgroundColor: 'rgba(255,211,107,0.35)', boxShadow: '0 0 22px rgba(255,200,80,0.9)' },
  cardBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, alignSelf: 'center', backgroundColor: '#FFC2DC', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  cardBtnText: { color: '#5A0E33', fontWeight: '800', fontSize: 12 },
  lvPill: { position: 'absolute', bottom: -4, alignSelf: 'center', backgroundColor: '#5A0E33', borderRadius: 9, paddingHorizontal: 8, paddingVertical: 1, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
  lvPillText: { color: '#fff', fontWeight: '800', fontSize: 11 },
  heartTitle: { color: '#fff', fontWeight: '800', fontSize: 13, textAlign: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 10, ...edge.sheet },
  grab: { width: 40, height: 5, borderRadius: 3, backgroundColor: ink(0.25), alignSelf: 'center', marginBottom: 10 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  chip: { backgroundColor: ink(0.08), borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18, textAlign: 'center', marginTop: 6 },
  step: { color: colors.text, fontWeight: '800', fontSize: 14, marginTop: 14, marginBottom: 8 },
  pick: { width: 100, alignItems: 'center', gap: 3, paddingTop: 10, paddingBottom: 9, paddingHorizontal: 6, borderRadius: 16, backgroundColor: ink(0.05), borderWidth: 1.5, borderColor: ink(0.12) },
  pickOn: { borderColor: '#FF5FA2', backgroundColor: 'rgba(255,95,162,0.12)' },
  pickCheck: { position: 'absolute', top: 6, right: 6, width: 18, height: 18, borderRadius: 9, backgroundColor: '#FF5FA2', alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  pickName: { color: colors.text, fontWeight: '800', fontSize: 12, textAlign: 'center' },
  pickPrice: { color: colors.gold, fontWeight: '800', fontSize: 11.5 },
  input: { backgroundColor: ink(0.06), borderWidth: 1, borderColor: ink(0.12), borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  inputText: { color: colors.text, fontSize: 15, minHeight: 40, maxHeight: 96 },
  counter: { color: colors.textDim, fontSize: 11, textAlign: 'right' },
  conds: { marginTop: 12, gap: 6, backgroundColor: ink(0.05), borderRadius: 14, padding: 12 },
  cond: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  send: { height: 50, borderRadius: 999, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  sendText: { color: '#2A0A18', fontWeight: '800', fontSize: 15.5 },
  ghostBtn: { flex: 1, height: 50, borderRadius: 999, alignItems: 'center', justifyContent: 'center', marginTop: 12, backgroundColor: ink(0.08), borderWidth: 1, borderColor: ink(0.12) },
  ghostText: { fontWeight: '800', fontSize: 15.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
  rowIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  rowText: { color: colors.text, fontSize: 13.5, fontWeight: '600', flex: 1 },
}));
