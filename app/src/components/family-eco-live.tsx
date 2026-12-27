// Aile Hazinesi, the collection and Birlik Anıtı in a live build with the ecosystem on (lib/live/family →
// server/api/family-eco.mjs, Aile Faz 5). Hazine: the family's union points and four chests, each opening the next piece
// of its list (no chance; the leader and deputies open them). Koleksiyon: the family's pieces (badge, frame, chat
// theme, medal) and mine (title, medal), owned or how to get them, worn with a tap. Birlik Anıtı: the month's five
// stages built from what members do together (never coins), with a celebration played once per stage. A piece's art is
// one of the app's 3D icons or an emoji on its two colours until the owners' own art comes.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Image, Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SCENES } from '@/components/fx/scenes';
import { Backdrop } from '@/components/fx/surface';
import { icon3dSource, type Icon3DName } from '@/components/Icon3D';
import { Text } from '@/components/text';
import { Card, Header } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { message } from '@/lib/live';
import * as fam from '@/lib/live/family';
import { makeStyles, useTheme, inMyTone } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
const SOURCE_TEXT: Record<string, (p: fam.Piece) => string> = {
  level: (p) => `Aile Lv.${p.requirement}`,
  member_level: (p) => `Kişisel Lv.${p.requirement}`,
  week: (p) => `Haftayı ilk ${p.requirement}’te bitir`,
  challenge: () => 'Aile Mücadelesi kazan',
  monument: (p) => `Birlik Anıtı ${p.requirement}. aşama`,
  chest: (p) => ['', 'Bronz', 'Gümüş', 'Altın', 'Elmas'][p.requirement] + ' sandık',
  staff: () => 'Kampanya',
};
const CHEST_TINT: [string, string][] = [
  ['#D08A4E', '#8B5A2B'],
  ['#C0C7D2', '#64748B'],
  ['#F6BD60', '#E07A1F'],
  ['#3DD6C6', '#7C5CFF'],
];

/** A piece's picture: its 3D icon (or emoji) on its two colours. */
export function PieceArt({ art, colors, size = 52, dim = false }: { art: string; colors: [string, string]; size?: number; dim?: boolean }) {
  const src = icon3dSource(art as Icon3DName);
  return (
    <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: size * 0.32, alignItems: 'center', justifyContent: 'center', opacity: dim ? 0.35 : 1 }}>
      {src ? <Image source={src} style={{ width: size * 0.62, height: size * 0.62 }} resizeMode="contain" /> : <Text style={{ fontSize: size * 0.5 }}>{art}</Text>}
    </LinearGradient>
  );
}

/** Aile Hazinesi and Koleksiyon, as two tabs. */
export function LiveFamilyTreasury() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [tab, setTab] = useState<'hazine' | 'koleksiyon'>('hazine');
  const [t, setT] = useState<fam.Treasury | null>(null);
  const [c, setC] = useState<fam.Collection | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    fam.treasury().then(setT, (e) => showAlert('Yüklenemedi', message(e)));
    fam.collection().then(setC, () => undefined);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  const open = (ch: fam.Chest) => {
    if (!t?.may) return showAlert(ch.name, 'Hazineden sandığı Aile Reisi ya da Reis Yardımcısı açar.');
    if (!ch.next) return showAlert(ch.name, 'Bu sandıkta açılacak yeni parça kalmadı.');
    if (t.abp < ch.abp) return showAlert(ch.name, `${fmt(ch.abp)} birlik puanı gerekir; hazinede ${fmt(t.abp)} var. Birlik puanı ortak aile görevlerinden ve Birlik Anıtı'ndan gelir.`);
    showAlert(ch.name, `${fmt(ch.abp)} birlik puanı harcanır ve “${ch.next.name}” ailenin koleksiyonuna eklenir.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Aç',
        onPress: () => {
          setBusy(`c${ch.tier}`);
          fam.openTreasuryChest(ch.tier).then(
            (r) => (showAlert('Sandık açıldı', `“${r.item?.name ?? 'Yeni parça'}” ailenin koleksiyonunda. Koleksiyon’dan takabilirsin.`), load()),
            (e) => showAlert('Açılamadı', message(e)),
          ).finally(() => setBusy(null));
        },
      },
    ]);
  };
  const wear = (p: fam.Piece) => {
    setBusy(p.id);
    fam.equip(p.id, !p.equipped).then(setC, (e) => showAlert('Olmadı', message(e))).finally(() => setBusy(null));
  };
  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header title={tab === 'hazine' ? 'Aile Hazinesi' : 'Koleksiyon'} />
      <View style={styles.tabs}>
        {(['hazine', 'koleksiyon'] as const).map((x) => (
          <Pressable key={x} onPress={() => setTab(x)} style={[styles.seg, tab === x && styles.segOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === x }}>
            <Text style={[styles.segText, tab === x && styles.segTextOn]}>{x === 'hazine' ? 'Hazine' : 'Koleksiyon'}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {tab === 'hazine' ? (
          !t ? (
            <ActivityIndicator color={colors.textDim} />
          ) : (
            <>
              <LinearGradient colors={[inMyTone('#3B0D3A'), '#1F0A2A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
                <Ionicons name="diamond" size={28} color="#F6BD60" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroDim}>Hazinedeki birlik puanı</Text>
                  <Text style={styles.heroBig}>{fmt(t.abp)}</Text>
                </View>
              </LinearGradient>
              <Text style={[styles.dim, { textAlign: 'center' }]}>Birlik puanı ortak görevlerden ve Birlik Anıtı’ndan gelir. Hazine para değildir: kimseye aktarılmaz, jetona ya da elmasa dönmez.</Text>
              <View style={styles.grid}>
                {t.chests.map((ch, i) => (
                  <Pressable key={ch.tier} onPress={() => open(ch)} style={styles.chest} accessibilityRole="button" accessibilityLabel={`${ch.name}, ${ch.abp} birlik puanı`}>
                    <LinearGradient colors={CHEST_TINT[i] ?? CHEST_TINT[0]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.chestArt}>
                      {busy === `c${ch.tier}` ? <ActivityIndicator color="#fff" /> : <Ionicons name={ch.next ? 'cube' : 'cube-outline'} size={34} color="#fff" />}
                    </LinearGradient>
                    <Text style={styles.name}>{ch.name}</Text>
                    <Text style={styles.dim}>{fmt(ch.abp)} birlik</Text>
                    <Text style={[styles.dim, { textAlign: 'center' }]} numberOfLines={2}>
                      {ch.next ? `İçinde: ${ch.next.name}` : 'Hepsi açıldı'}
                    </Text>
                    <View style={[styles.pill, { backgroundColor: ch.canOpen && t.may ? colors.gold : colors.cardAlt }]}>
                      <Text style={[styles.pillText, !(ch.canOpen && t.may) && { color: colors.textDim }]}>{ch.canOpen ? (t.may ? 'Aç' : 'Yetkililer açar') : ch.next ? 'Yetersiz' : 'Bitti'}</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
              {t.opened.length > 0 && (
                <Card style={{ gap: 8 }}>
                  <Text style={styles.title}>Son açılanlar</Text>
                  {t.opened.map((o, i) => (
                    <View key={i} style={styles.row}>
                      {o.item && <PieceArt art={o.item.art} colors={o.item.colors} size={34} />}
                      <Text style={[styles.dim, { flex: 1 }]}>
                        {o.by}, {o.item?.name ?? 'bir parça'}
                      </Text>
                    </View>
                  ))}
                </Card>
              )}
            </>
          )
        ) : !c ? (
          <ActivityIndicator color={colors.textDim} />
        ) : (
          <>
            {(
              [
                ['Ailenin koleksiyonu', c.family.items, 'Reis ve yardımcılar takar; herkes görür.'],
                ['Benim koleksiyonum', c.me.items, 'Kendin takarsın. “Kalıcı” parçalar aileden ayrılınca da seninle kalır.'],
              ] as const
            ).map(([title, list, hint]) => (
              <Card key={title} style={{ gap: 10 }}>
                <Text style={styles.title}>{title}</Text>
                <Text style={styles.dim}>{hint}</Text>
                <View style={styles.grid}>
                  {list.map((p) => (
                    <Pressable key={p.id} onPress={() => (p.owned ? wear(p) : showAlert(p.name, `${p.description || p.kindName}. Nasıl alınır: ${SOURCE_TEXT[p.source]?.(p) ?? '—'}.`))} style={[styles.piece, p.equipped && styles.pieceOn]} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.owned ? (p.equipped ? 'takılı' : 'tak') : 'kilitli'}`}>
                      {busy === p.id ? <ActivityIndicator color={colors.textDim} /> : <PieceArt art={p.art} colors={p.colors} dim={!p.owned} />}
                      <Text style={styles.pieceName} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={styles.pieceKind}>{p.owned ? (p.equipped ? 'Takılı' : p.kindName) : SOURCE_TEXT[p.source]?.(p)}</Text>
                      {!p.owned && <Ionicons name="lock-closed" size={12} color={colors.textDim} style={styles.lock} />}
                      {p.owned && p.until && <Text style={styles.until}>{new Date(p.until).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} tarihine kadar</Text>}
                    </Pressable>
                  ))}
                </View>
              </Card>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** The five stages as a tower: the base widest, the reached ones lit. */
function Tower({ stages, stage }: { stages: fam.MonumentStage[]; stage: number }) {
  const styles = useStyles();
  return (
    <View style={styles.tower}>
      {[...stages].reverse().map((s) => {
        const lit = stage >= s.n;
        const w = 120 + (5 - s.n) * 36;
        return (
          <View key={s.n} style={{ alignItems: 'center' }}>
            {lit ? (
              <LinearGradient colors={s.n === 5 ? ['#F6BD60', '#3DD6C6'] : ['#7C5CFF', inMyTone('#FF5FA2')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.block, { width: w }]}>
                <Text style={styles.blockText}>{s.name}</Text>
              </LinearGradient>
            ) : (
              <View style={[styles.block, styles.blockOff, { width: w }]}>
                <Text style={styles.blockTextOff}>{s.name}</Text>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

/** The celebration of a stage reached, once per person (the server remembers it was seen). */
function Celebration({ stage, name, onDone }: { stage: number; name: string; onDone: () => void }) {
  const styles = useStyles();
  const [scale] = useState(() => new Animated.Value(0.4));
  const [fade] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.parallel([Animated.spring(scale, { toValue: 1, friction: 5, useNativeDriver: true }), Animated.timing(fade, { toValue: 1, duration: 300, useNativeDriver: true })]).start();
  }, [scale, fade]);
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onDone}>
      <Pressable style={styles.celebrate} onPress={onDone} accessibilityRole="button" accessibilityLabel="Kapat">
        <Animated.View style={[styles.celebrateCard, { opacity: fade, transform: [{ scale }] }]}>
          <Text style={{ fontSize: 64 }}>{stage === 5 ? '🏛️' : '🎉'}</Text>
          <Text style={styles.celebrateTitle}>{stage === 5 ? 'Birlik Anıtı tamamlandı!' : `“${name}” tamamlandı!`}</Text>
          <Text style={styles.celebrateText}>Hep birlikte başardınız. Ödüller ailenin deneyimine ve hazinesine yazıldı.</Text>
          <Text style={styles.celebrateHint}>Kapatmak için dokun</Text>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

/** Birlik Anıtı: this month's stages, the points, what each gives, the celebration. */
export function LiveFamilyMonument() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [m, setM] = useState<fam.Monument | null>(null);
  const [show, setShow] = useState<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      fam.monument().then(
        (x) => (setM(x), setShow(x.celebrate)),
        (e) => showAlert('Yüklenemedi', message(e)),
      );
    }, []),
  );
  const done = () => {
    if (show) void fam.monumentSeen(show).catch(() => undefined);
    setShow(null);
  };
  const next = m?.stages.find((s) => !s.reached) ?? null;
  const from = m ? (m.stages.find((s) => s.n === m.stage)?.goal ?? 0) : 0;
  const month = m?.season ? new Date(`${m.season}T12:00:00`).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' }) : '';
  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header title="Birlik Anıtı" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {!m ? (
          <ActivityIndicator color={colors.textDim} />
        ) : (
          <>
            <LinearGradient colors={['#1F0A2A', '#0E2A3B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, { flexDirection: 'column', alignItems: 'stretch', gap: 12 }]}>
              <View style={styles.rowBetween}>
                <Text style={styles.heroDim}>{month}</Text>
                <Text style={styles.heroStrong}>{m.stage}/5 aşama</Text>
              </View>
              <Tower stages={m.stages} stage={m.stage} />
              <View style={styles.bar}>
                <LinearGradient colors={['#3DD6C6', '#F6BD60']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.barFill, { width: `${Math.round(next ? Math.min(1, Math.max(0, (m.points - from) / Math.max(1, next.goal - from))) * 100 : 100)}%` }]} />
              </View>
              <Text style={styles.heroDim}>
                <Text style={styles.heroStrong}>{fmt(m.points)}</Text>
                {next ? ` / ${fmt(next.goal)} puan · sıradaki: ${next.name}` : ' puan · bu ayın anıtı tamam'}
              </Text>
            </LinearGradient>
            <Card style={{ gap: 8 }}>
              <Text style={styles.title}>Anıt nasıl yükselir</Text>
              {[
                ['mic-outline', 'Aile odasında birlikte geçen her dakika'],
                ['chatbubbles-outline', 'Aile sohbetinde geçerli mesajlar'],
                ['hand-left-outline', 'Farklı üyelerle konuşmak'],
                ['checkbox-outline', 'Görev tamamlamak'],
                ['people-outline', 'Her gün gelen her üye'],
              ].map(([icon, text]) => (
                <View key={text} style={styles.row}>
                  <Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={18} color={colors.primary} />
                  <Text style={[styles.dim, { flex: 1 }]}>{text}</Text>
                </View>
              ))}
              <Text style={styles.dim}>Hediye ve jeton anıtı yükseltmez. Anıt her ay baştan kurulur; kazanılan ödüller kalır.</Text>
            </Card>
            <Card style={{ gap: 8 }}>
              <Text style={styles.title}>Aşamalar ve ödülleri</Text>
              {m.stages.map((s) => (
                <View key={s.n} style={styles.rowBetween}>
                  <View style={styles.row}>
                    <Ionicons name={s.reached ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={s.reached ? colors.green : colors.textDim} />
                    <Text style={styles.name}>{s.name}</Text>
                  </View>
                  <Text style={styles.dim}>
                    {fmt(s.goal)} puan · +{fmt(s.axp)} deneyim · +{fmt(s.abp)} birlik
                  </Text>
                </View>
              ))}
            </Card>
          </>
        )}
      </ScrollView>
      {show !== null && m && <Celebration stage={show} name={m.stages.find((s) => s.n === show)?.name ?? ''} onDone={done} />}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, semantic, surface }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontWeight: '800', fontSize: 15 },
  name: { color: colors.text, fontWeight: '700', fontSize: 13.5 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 4 },
  seg: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.cardAlt },
  segOn: { backgroundColor: semantic.action },
  segText: { color: colors.textDim, fontWeight: '700', fontSize: 13 },
  segTextOn: { color: semantic.actionInk },
  hero: { borderRadius: 22, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroDim: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5 },
  heroBig: { color: '#fff', fontWeight: '900', fontSize: 30 },
  heroStrong: { color: '#F6BD60', fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chest: { width: '47%', flexGrow: 1, alignItems: 'center', gap: 4, padding: 12, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: surface.rim },
  chestArt: { width: 64, height: 64, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pill: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 5, marginTop: 4 },
  pillText: { color: '#3B0D3A', fontWeight: '800', fontSize: 12.5 },
  piece: { width: '30%', flexGrow: 1, alignItems: 'center', gap: 4, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 16, backgroundColor: colors.cardAlt },
  pieceOn: { borderWidth: 2, borderColor: colors.gold },
  pieceName: { color: colors.text, fontWeight: '700', fontSize: 12 },
  pieceKind: { color: colors.textDim, fontSize: 10.5, textAlign: 'center' },
  lock: { position: 'absolute', top: 6, right: 8 },
  until: { color: colors.gold, fontSize: 10, fontWeight: '700' },
  tower: { alignItems: 'center', gap: 5, paddingVertical: 6 },
  block: { height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  blockOff: { borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.3)' },
  blockText: { color: '#fff', fontWeight: '800', fontSize: 12.5 },
  blockTextOff: { color: 'rgba(255,255,255,0.45)', fontWeight: '700', fontSize: 12.5 },
  bar: { width: '100%', height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  celebrate: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  celebrateCard: { backgroundColor: colors.card, borderRadius: 26, padding: 24, alignItems: 'center', gap: 10, maxWidth: 360 },
  celebrateTitle: { color: colors.text, fontWeight: '900', fontSize: 20, textAlign: 'center' },
  celebrateText: { color: colors.textDim, fontSize: 14, textAlign: 'center' },
  celebrateHint: { color: colors.textDim, fontSize: 12, marginTop: 6 },
}));
