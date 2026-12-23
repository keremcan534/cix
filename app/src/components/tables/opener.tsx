// No table yet: the room's staff pick the game and its length here; everyone else reads that there is none. The rules
// of the games, shown from the table's menu too.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';

import { EdgeLight, PressableScale } from '@/components/fx/surface';
import { COVER, GOLD, RIM, TONE } from '@/components/tables/art';
import { FiskeRules } from '@/components/tables/fiske-rules';
import { GoldButton } from '@/components/tables/kit';
import { Text } from '@/components/text';
import { tapHaptic } from '@/lib/haptics';
import { GAME_IDS, GAME_NAME, type GameId } from '@/lib/tables/view';
import { fonts } from '@/theme';

const ABOUT: Record<GameId, string> = {
  okey: '4 kişi, seri ve çift',
  pisti: '2 kişi ya da 2’ye 2',
  batak: '4 kişi, koz ve söz',
  ludo: 'Zar, pul ve roketli tuzaklar',
  fiske: 'Diski çek, pulları köşelere sok',
};
type Opt = { key: string; label: string; values: { v: number; text: string }[] };
const OPTIONS: Record<GameId, Opt[]> = {
  okey: [{ key: 'hands', label: 'Kaç el', values: [3, 5, 10].map((v) => ({ v, text: `${v} el` })) }],
  batak: [{ key: 'hands', label: 'Kaç el', values: [3, 5, 11].map((v) => ({ v, text: `${v} el` })) }],
  pisti: [
    { key: 'seats', label: 'Kişi', values: [{ v: 2, text: '2 kişi' }, { v: 4, text: '4 kişi, eşli' }] },
    { key: 'to', label: 'Bitiş', values: [{ v: 0, text: 'Tek el' }, { v: 51, text: '51 puan' }, { v: 101, text: '101 puan' }] },
  ],
  ludo: [
    { key: 'pieces', label: 'Oyun', values: [{ v: 4, text: 'Klasik, 4 pul' }, { v: 2, text: 'Hızlı, 2 pul' }] },
    { key: 'seats', label: 'Kişi', values: [{ v: 2, text: '2 kişi' }, { v: 4, text: '4 kişi' }] },
  ],
  fiske: [{ key: 'seats', label: 'Kişi', values: [{ v: 2, text: '2 kişi' }, { v: 4, text: '4 kişi, eşli' }] }],
};
const DEFAULTS: Record<GameId, Record<string, number>> = { okey: { hands: 5 }, batak: { hands: 5 }, pisti: { seats: 2, to: 51 }, ludo: { seats: 4, pieces: 4, rockets: 4 }, fiske: { seats: 2 } };

/** Fiske's are drawn (fiske-rules.tsx). */
export const RULES: Record<Exclude<GameId, 'fiske'>, string[]> = {
  okey: [
    'Herkeste 14 taş vardır, başlayan 15 taş alır ve ilk taşı atar.',
    'Sıran gelince ortadan ya da solundaki oyuncunun attığı taşı alırsın, sonra bir taş atarsın.',
    'Seri: aynı renkten art arda en az 3 sayı. 12-13-1 olur, 13-1-2 olmaz. Grup: aynı sayının 3 ya da 4 farklı rengi.',
    'Göstergenin bir üstü okeydir, her taşın yerine geçer. Yıldızlı sahte okey, okeyin kendi sayısıdır.',
    'Elin seri ve gruplara ya da 7 çifte tamamlanınca kalan taşı atıp bitersin: 2 puan. Çiftle ya da okey atarak: 4 puan. İkisi birden de 4 puandır.',
    'Biten taşı uygulama gösterir: “Eli bitir” düğmesi çıkar.',
  ],
  pisti: [
    'Ortaya 4 kart, herkese 4 kart dağıtılır; eller bitince yeniden dağıtılır.',
    'Üstteki kartın aynısını ya da Vale atan ortayı toplar.',
    'Yerde tek kart varken aynısını atmak piştidir: 10 puan. Vale ile Vale: 20 puan.',
    'As ve Vale 1, sinek 2’lisi 2, karo 10’lusu 3, en çok kart 3 puandır.',
    'Son toplayan, yerde kalanı da alır.',
  ],
  batak: [
    'Herkese 13 kart dağıtılır. Sırayla kaç el alacağını söylersin: 5–13 ya da pas.',
    'En yüksek söyleyen kozu seçer ve başlar. Kimse söylemezse dağıtan 5 ile oynar.',
    'Yerdeki renge uymak ve elinde varsa daha büyüğünü atmak zorunludur. Renk yoksa koz atarsın.',
    'Koz çıkmadan kozla başlanmaz.',
    'Söz veren sözünü tutarsa aldığı el kadar puan alır, tutamazsa sözü kadar kaybeder. Öbürleri aldıkları eli yazar; hiç el alamayan da söz kadar kaybeder.',
  ],
  ludo: [
    'Sıran gelince zarı atarsın. 6 atan bir pulunu yola çıkarır. Üst üste iki kez oynayamazsan üçüncü zarın mutlaka oynanır.',
    '6 atınca, rakibin pulunu kırınca ya da pulunu eve sokunca bir daha atarsın. Üst üste üçüncü 6’da sıra geçer.',
    'Roketli kareler sürprizdir: pulun rokete dönüşür. Çoğu zaman 1 ile 6 kare ileri uçar, bazen tuzak çıkar ve 1 ile 3 kare geri gider.',
    'Rakibin tek duran puluna gelirsen onu yuvasına yollarsın. Yıldızda, başlangıç karesinde ve yan yana iki pulda kırılmaz.',
    'Eve girmek için tam sayıyı atman gerekir. Bütün pullarını eve ilk sokan kazanır.',
  ],
};

export function Rules({ game }: { game: GameId }) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={p.h}>{GAME_NAME[game]} nasıl oynanır?</Text>
      {game === 'fiske' ? <FiskeRules /> : RULES[game].map((x, i) => (
        <View key={i} style={p.rule}>
          <View style={p.dot}>
            <Text style={p.dotText}>{i + 1}</Text>
          </View>
          <Text style={p.ruleText}>{x}</Text>
        </View>
      ))}
      <Text style={p.free}>Oyunlar ücretsizdir: jeton, elmas ya da ödül yoktur. Puanlar yalnızca masada kalır.</Text>
    </View>
  );
}

/** Picks a game and opens the table. */
export function Opener({ busy, onOpen }: { busy: boolean; onOpen: (game: GameId, options: Record<string, number>) => void }) {
  const [game, setGame] = useState<GameId>('okey');
  const [opts, setOpts] = useState(DEFAULTS);
  return (
    // As wide as the screen: the page centres its children, which would leave it as wide as its longest line.
    <View style={p.scroll}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={p.body}>
      <Text style={p.title}>Bir masa kur</Text>
      <Text style={p.lead}>Odadakiler oturur, boş koltuklara bot geçer. Sohbet ve sesler sürer.</Text>
      {GAME_IDS.map((g) => {
        const on = g === game;
        return (
          <PressableScale key={g} onPress={() => (tapHaptic(), setGame(g))} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${GAME_NAME[g]}, ${ABOUT[g]}`}>
            {/* The glow is on a plain box: on a gradient Android drew it with square corners. */}
            <View style={[p.rimGlow, on && { boxShadow: `0 8px 26px ${TONE[g].light}55` }]}>
              <LinearGradient colors={on ? RIM : ['rgba(255,255,255,0.16)', 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0.12)']} style={p.rim}>
                <View style={[p.game, { backgroundColor: TONE[g].felt[2] }]}>
                  <View style={p.cover}>
                    <Image source={COVER[g]} resizeMode="cover" resizeMethod="resize" fadeDuration={0} style={{ width: '100%', height: '100%' }} />
                    <LinearGradient colors={[TONE[g].felt[2], `${TONE[g].felt[2]}00`]} locations={[0, 0.45]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
                  </View>
                  <EdgeLight strength={0.4} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={p.gameName}>{GAME_NAME[g]}</Text>
                      {on && (
                        <View style={p.check}>
                          <Ionicons name="checkmark" size={14} color={GOLD.ink} />
                        </View>
                      )}
                    </View>
                    <Text style={p.gameAbout}>{ABOUT[g]}</Text>
                  </View>
                </View>
              </LinearGradient>
            </View>
          </PressableScale>
        );
      })}
    </ScrollView>
    {/* Always in sight: with five games the list is longer than a short phone. */}
    <View style={p.dock}>
      {OPTIONS[game].map((o) => (
        <View key={o.key} style={p.optRow}>
          <Text style={p.optLabel}>{o.label}</Text>
          <View style={p.opts}>
            {o.values.map(({ v, text }) => {
              const on = opts[game][o.key] === v;
              return (
                <View key={v} style={{ flex: 1 }}>
                  <PressableScale onPress={() => (tapHaptic(), setOpts((x) => ({ ...x, [game]: { ...x[game], [o.key]: v } })))} accessibilityRole="radio" accessibilityState={{ checked: on }} style={[p.opt, on && p.optOn]}>
                    <Text style={[p.optText, on && { color: GOLD.ink }]}>{text}</Text>
                  </PressableScale>
                </View>
              );
            })}
          </View>
        </View>
      ))}
      <GoldButton icon="add-circle" label="Masayı aç" disabled={busy} onPress={() => onOpen(game, opts[game])} style={{ marginTop: 2 }} />
      <Text style={p.free}>Ücretsiz: jeton, elmas ya da ödül yok.</Text>
    </View>
    </View>
  );
}

const p = StyleSheet.create({
  scroll: { flex: 1, alignSelf: 'stretch' },
  body: { padding: 16, gap: 12, width: '100%', maxWidth: 520, alignSelf: 'center' },
  title: { color: GOLD.light, fontSize: 24, lineHeight: 30, fontFamily: fonts.display },
  lead: { color: 'rgba(255,255,255,0.78)', fontSize: 14, lineHeight: 20, marginTop: -8 },
  rimGlow: { borderRadius: 22 },
  rim: { borderRadius: 22, padding: 1.5, overflow: 'hidden' },
  game: { borderRadius: 20.5, overflow: 'hidden', minHeight: 92, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 12 },
  cover: { position: 'absolute', left: '34%', right: 0, top: 0, bottom: 0 },
  gameName: { color: '#FFFFFF', fontSize: 25, lineHeight: 32, fontFamily: fonts.display, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 },
  gameAbout: { maxWidth: '50%', color: 'rgba(255,255,255,0.9)', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  check: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: GOLD.base },
  dock: { gap: 10, paddingHorizontal: 16, paddingTop: 12, width: '100%', maxWidth: 520, alignSelf: 'center', borderTopWidth: 1, borderColor: 'rgba(242,199,110,0.22)' },
  optRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  optLabel: { width: 46, color: 'rgba(255,255,255,0.8)', fontSize: 13, lineHeight: 18, fontWeight: '700' },
  opts: { flex: 1, flexDirection: 'row', gap: 8 },
  opt: { height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  optOn: { backgroundColor: GOLD.base, borderColor: GOLD.light },
  optText: { color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '800' },
  free: { textAlign: 'center', color: 'rgba(255,255,255,0.6)', fontSize: 12, lineHeight: 17 },
  h: { color: GOLD.light, fontSize: 19, lineHeight: 25, fontFamily: fonts.display },
  rule: { flexDirection: 'row', gap: 10 },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(242,199,110,0.2)' },
  dotText: { color: GOLD.light, fontSize: 12, lineHeight: 16, fontWeight: '800' },
  ruleText: { flex: 1, color: 'rgba(255,255,255,0.9)', fontSize: 14, lineHeight: 20 },
});
