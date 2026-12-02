// What the three game tables draw alike: the felt in its gold frame, a person's place with the turn's clock round their
// face, gold buttons, pieces flying in, the sparks of a win. Decoration and timing only.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { EdgeLight, Gloss, PressableScale } from '@/components/fx/surface';
import { Photo } from '@/components/photo';
import { ART, GOLD, RIM, TONE, WOOD } from '@/components/tables/art';
import { Text } from '@/components/text';
import type { GameId, GameTable, Place } from '@/lib/tables/view';
import { signed } from '@/lib/tables/view';
import { useSettings } from '@/store';
import { colors, fonts } from '@/theme';

/** `still` ("Animasyonları azalt"): pieces change place at once. `fx` off too with "Tüm efektleri kapat": no sparks or breathing. */
export function useTableFx() {
  const { reduceMotion, effectsOff } = useSettings();
  return { still: reduceMotion, fx: !reduceMotion && !effectsOff };
}

/** True for `ms` after `key` changes (never for the one it starts with): a moment the table shows and then puts away. */
export function useMoment(key: string | null, ms: number) {
  const [gone, setGone] = useState(key);
  useEffect(() => {
    if (key === null || key === gone) return;
    const t = setTimeout(() => setGone(key), ms);
    return () => clearTimeout(t);
  }, [key, gone, ms]);
  return key !== null && key !== gone;
}

/** Seconds left until `endsAt` (this phone's clock); null with no clock. */
export function useSecondsLeft(endsAt: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt === null) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 500);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [endsAt]);
  return endsAt === null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000));
}

/** A value breathing between `low` and 1 while `on`. */
export function useBreath(on: boolean, animate: boolean, ms = 750, low = 0.35) {
  const [v] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => {
    if (!on || !animate) return void v.setValue(on ? 1 : 0);
    const go = (toValue: number) => Animated.timing(v, { toValue, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([go(1), go(low)]));
    loop.start();
    return () => loop.stop();
  }, [on, animate, ms, low, v]);
  return v;
}

/** How far a piece comes from, for the seat it comes from. */
export const FROM: Record<Place, { x: number; y: number }> = { bottom: { x: 0, y: 170 }, right: { x: 150, y: 0 }, top: { x: 0, y: -150 }, left: { x: -150, y: 0 } };

/** A piece that flies to its place when it appears. `key` it by the piece, so a new one flies and an old one stays. */
export function Fly({ from, children, style, ms = 300, delay = 0, turn = 14 }: { from: { x: number; y: number } | null; children: ReactNode; style?: StyleProp<ViewStyle>; ms?: number; delay?: number; turn?: number }) {
  const { still } = useTableFx();
  const move = !!from && !still;
  const [v] = useState(() => new Animated.Value(move ? 0 : 1));
  useEffect(() => {
    if (!move) return void v.setValue(1);
    Animated.timing(v, { toValue: 1, duration: ms, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    // Once, when it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View
      style={[
        style,
        from && {
          opacity: v.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 1] }),
          transform: [
            { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [from.x, 0] }) },
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [from.y, 0] }) },
            { rotate: v.interpolate({ inputRange: [0, 1], outputRange: [`${turn}deg`, '0deg'] }) },
            { scale: v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.8, 1.08, 1] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

// --- The table --------------------------------------------------------------------------------------------------------
const R = 52;
/** The felt in its gold and walnut frame, filling what it is given. Children lie on it. */
export const Felt = memo(function Felt({ game, children, lit }: { game: GameId; children?: ReactNode; lit?: boolean }) {
  const tone = TONE[game];
  return (
    <View style={[k.table, lit && { boxShadow: `0 18px 40px rgba(0,0,0,0.6), 0 0 34px ${tone.light}66` }]}>
      <LinearGradient colors={RIM} locations={[0, 0.3, 0.75, 1]} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: R }]} />
      <LinearGradient colors={WOOD} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={[k.ring, { margin: 2.5, borderRadius: R - 3 }]} />
      <LinearGradient pointerEvents="none" colors={['rgba(255,220,180,0.35)', 'rgba(255,220,180,0)']} style={k.woodLight} />
      <LinearGradient colors={[GOLD.mid, GOLD.light, GOLD.deep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[k.ring, { margin: 13, borderRadius: R - 12 }]} />
      <View style={k.face}>
        <LinearGradient colors={tone.felt} locations={[0, 0.5, 1]} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
        <Image source={ART.felt} resizeMode="repeat" style={[StyleSheet.absoluteFill, { width: '100%', height: '100%', opacity: 0.55 }]} />
        <View style={k.emblemBox} pointerEvents="none">
          <Image source={ART.suits[tone.emblem]} style={k.emblem} />
        </View>
        <View pointerEvents="none" style={k.hair} />
        <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.14)', 'rgba(255,255,255,0)']} style={k.feltLight} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, k.sunk]} />
      </View>
      {children}
    </View>
  );
});

// --- A place at the table -----------------------------------------------------------------------------------------------
function HalfRing({ size, width, color, side, turn }: { size: number; width: number; color: string; side: 'left' | 'right'; turn: Animated.AnimatedInterpolation<string> }) {
  return (
    <View style={{ position: 'absolute', top: 0, left: side === 'right' ? size / 2 : 0, width: size / 2, height: size, overflow: 'hidden' }}>
      <Animated.View style={{ position: 'absolute', top: 0, left: side === 'right' ? -size / 2 : 0, width: size, height: size, transform: [{ rotate: turn }] }}>
        <View style={{ width: size / 2, height: size, overflow: 'hidden' }}>
          <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: width, borderColor: color }} />
        </View>
      </Animated.View>
    </View>
  );
}
/** The turn's clock: a ring that empties clockwise. With no clock (a bot thinking) it stands full. It is information, so it runs always. */
function TurnRing({ size, color, endsAt, total }: { size: number; color: string; endsAt: number | null; total: number }) {
  const [gone] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (endsAt === null) return void gone.setValue(0);
    const left = Math.max(0, endsAt - Date.now());
    gone.setValue(1 - Math.min(1, left / total));
    const a = Animated.timing(gone, { toValue: 1, duration: left, easing: Easing.linear, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [endsAt, total, gone]);
  return (
    <View style={{ position: 'absolute', left: 0, top: 0, width: size, height: size }} pointerEvents="none">
      <HalfRing size={size} width={3.5} color={color} side="right" turn={gone.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['180deg', '360deg', '360deg'] })} />
      <HalfRing size={size} width={3.5} color={color} side="left" turn={gone.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '0deg', '180deg'] })} />
    </View>
  );
}

const FACE = 48;
/** Seat `seat` of the table: the face with the turn's ring, the name, the points, and what the game adds (`note`). */
export function Seat({ t, seat, note, badge, onSit, size = FACE }: { t: GameTable; seat: number; note?: string | null; badge?: ReactNode; onSit?: ((seat: number) => void) | null; size?: number }) {
  const { fx } = useTableFx();
  const who = t.seats[seat];
  const mine = seat === t.mySeat;
  const active = t.status === 'playing' && t.turn === seat;
  const won = t.status === 'over' && t.winners.includes(seat);
  const endsAt = active ? t.endsAt : null;
  const left = useSecondsLeft(endsAt);
  const breath = useBreath(active || won, fx);
  const light = TONE[t.game].light;
  const ring = left !== null && left <= 5 ? '#FF5A5F' : won ? GOLD.base : light;
  if (!who) {
    return (
      <PressableScale style={k.seat} disabled={!onSit} onPress={() => onSit?.(seat)} accessibilityRole="button" accessibilityLabel={onSit ? `${seat + 1}. koltuğa otur` : `${seat + 1}. koltuk boş`}>
        <View style={[k.empty, { width: size, height: size, borderRadius: size / 2 }]}>
          <Ionicons name={onSit ? 'add' : 'person-outline'} size={size * 0.46} color={GOLD.base} />
        </View>
        <View style={k.plate}>
          <Text style={k.name}>{onSit ? 'Otur' : 'Boş'}</Text>
        </View>
      </PressableScale>
    );
  }
  const takeBot = who.bot && !!onSit;
  return (
    <Pressable style={k.seat} disabled={!takeBot} onPress={() => onSit?.(seat)} accessibilityLabel={`${mine ? 'Sen' : who.name}${active ? ', sıra onda' : ''}, ${t.scores[seat]} puan${takeBot ? ', yerine otur' : ''}`}>
      <View style={{ width: size, height: size }}>
        {(active || won) && <Animated.View pointerEvents="none" style={[k.halo, { borderRadius: size, boxShadow: `0 0 18px 3px ${ring}`, opacity: breath }]} />}
        <LinearGradient colors={RIM} locations={[0, 0.3, 0.75, 1]} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ width: size, height: size, borderRadius: size / 2, padding: 3 }}>
          {who.bot ? (
            <LinearGradient colors={['#5B4A66', '#2A2033']} style={[k.bot, { borderRadius: size / 2 }]}>
              <Ionicons name="hardware-chip" size={size * 0.42} color={GOLD.light} />
            </LinearGradient>
          ) : (
            <Photo uri={who.avatarUrl ?? undefined} kind="face" style={{ flex: 1, borderRadius: size / 2, backgroundColor: colors.cardAlt }} />
          )}
        </LinearGradient>
        {active && <TurnRing size={size} color={ring} endsAt={endsAt} total={t.turnMs} />}
        {active && left !== null && left <= 10 && (
          <View style={[k.secs, { backgroundColor: ring }]}>
            <Text style={k.secsText}>{left}</Text>
          </View>
        )}
        {won && (
          <View style={k.cup}>
            <Ionicons name="trophy" size={12} color={GOLD.ink} />
          </View>
        )}
        {badge ? <View style={k.badge}>{badge}</View> : null}
      </View>
      <View style={[k.plate, active && { borderColor: ring }]}>
        <Text style={k.name} numberOfLines={1}>
          {mine ? 'Sen' : who.name}
        </Text>
        <Text style={k.score}>{signed(t.scores[seat])}</Text>
      </View>
      {takeBot ? <Text style={[k.note, { color: GOLD.light }]}>Yerine otur</Text> : note ? <Text style={k.note}>{note}</Text> : null}
    </Pressable>
  );
}

// --- Buttons ------------------------------------------------------------------------------------------------------------
export function GoldButton({ label, icon, onPress, disabled, style, small }: { label: string; icon?: keyof typeof Ionicons.glyphMap; onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>; small?: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} style={[k.gold, small && k.goldSmall, disabled && { opacity: 0.45 }, style]}>
      <LinearGradient colors={[GOLD.light, GOLD.base, GOLD.mid]} style={[StyleSheet.absoluteFill, { borderRadius: 999 }]} />
      <Gloss radius={999} strength={0.45} />
      {icon && <Ionicons name={icon} size={small ? 15 : 18} color={GOLD.ink} />}
      <Text style={[k.goldText, small && { fontSize: 13, lineHeight: 17 }]}>{label}</Text>
    </PressableScale>
  );
}
export function GlassButton({ label, icon, onPress, disabled, active }: { label: string; icon?: keyof typeof Ionicons.glyphMap; onPress: () => void; disabled?: boolean; active?: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} style={[k.glass, active && k.glassOn, disabled && { opacity: 0.4 }]}>
      <EdgeLight inset={12} strength={0.35} />
      {icon && <Ionicons name={icon} size={15} color={active ? GOLD.light : '#FFFFFF'} />}
      <Text style={[k.glassText, active && { color: GOLD.light }]}>{label}</Text>
    </PressableScale>
  );
}

// --- A win ---------------------------------------------------------------------------------------------------------------
const SPARKS = Array.from({ length: 34 }, (_, i) => ({
  x: (i * 61) % 100,
  size: 5 + ((i * 7) % 6),
  ms: 1700 + ((i * 173) % 1300),
  delay: (i * 97) % 700,
  sway: ((i % 2 ? 1 : -1) * (14 + ((i * 13) % 30))) as number,
  color: ['#FFE9B0', '#F2C76E', '#FF6FA8', '#FFFFFF'][i % 4],
}));
function Spark({ s, h }: { s: (typeof SPARKS)[number]; h: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.timing(v, { toValue: 1, duration: s.ms, delay: s.delay, easing: Easing.in(Easing.quad), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, s]);
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: `${s.x}%`,
        top: -16,
        width: s.size,
        height: s.size * 1.6,
        borderRadius: 2,
        backgroundColor: s.color,
        opacity: v.interpolate({ inputRange: [0, 0.05, 0.85, 1], outputRange: [0, 1, 1, 0] }),
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, h + 40] }) },
          { translateX: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, s.sway, -s.sway] }) },
          { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${s.sway * 22}deg`] }) },
        ],
      }}
    />
  );
}
/** Gold and pink flecks falling once over the screen. */
export function GoldRain({ height }: { height: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {SPARKS.map((s, i) => (
        <Spark key={i} s={s} h={height} />
      ))}
    </View>
  );
}

const RAYS = Array.from({ length: 18 }, (_, i) => ({ turn: (i * 360) / 18 + ((i * 7) % 9), far: 120 + ((i * 37) % 70), size: i % 3 ? 5 : 9, color: ['#FFE9B0', '#FFFFFF', '#FF6FA8'][i % 3] }));
/** Sparks thrown out from the word as it lands. */
function Rays() {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.timing(v, { toValue: 1, duration: 950, delay: 120, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <>
      <Animated.View style={[k.shock, { opacity: v.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.9, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.3, 2.6] }) }] }]} />
      {RAYS.map((r, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            width: r.size * 3,
            height: r.size,
            borderRadius: r.size,
            backgroundColor: r.color,
            boxShadow: `0 0 10px 2px ${r.color}`,
            opacity: v.interpolate({ inputRange: [0, 0.08, 0.7, 1], outputRange: [0, 1, 0.9, 0] }),
            transform: [{ rotate: `${r.turn}deg` }, { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [20, r.far] }) }, { scaleX: v.interpolate({ inputRange: [0, 1], outputRange: [1.6, 0.4] }) }],
          }}
        />
      ))}
    </>
  );
}

/** A big gold word over the table ("PİŞTİ!"): it bursts in, stands and goes. */
export function Burst({ text, sub }: { text: string; sub?: string }) {
  const { still, fx } = useTableFx();
  const [v] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (still) return;
    Animated.spring(v, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }).start();
  }, [v, still]);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, k.burstBox]}>
      {fx && <Rays />}
      <Animated.View style={{ alignItems: 'center', opacity: v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] }) }, { rotate: '-6deg' }] }}>
        <View style={k.burstGlow} />
        <Text style={k.burst}>{text}</Text>
        {sub && <Text style={k.burstSub}>{sub}</Text>}
      </Animated.View>
    </View>
  );
}

const k = StyleSheet.create({
  table: { flex: 1, borderRadius: R, boxShadow: '0 18px 40px rgba(0,0,0,0.6)' },
  ring: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  woodLight: { position: 'absolute', left: R, right: R, top: 3, height: 10 },
  face: { position: 'absolute', left: 15, right: 15, top: 15, bottom: 15, borderRadius: R - 14, overflow: 'hidden' },
  emblemBox: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  emblem: { width: 190, height: 190, tintColor: '#FFE9B0', opacity: 0.06 },
  hair: { position: 'absolute', left: 9, right: 9, top: 9, bottom: 9, borderRadius: R - 22, borderWidth: 1, borderColor: 'rgba(255,226,160,0.28)' },
  feltLight: { position: 'absolute', left: 0, right: 0, top: 0, height: '46%' },
  sunk: { borderRadius: R - 14, boxShadow: 'inset 0 6px 22px rgba(0,0,0,0.75), inset 0 -3px 14px rgba(0,0,0,0.5)' },
  seat: { alignItems: 'center', width: 92 },
  halo: { position: 'absolute', left: -1, right: -1, top: -1, bottom: -1 },
  bot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: GOLD.base, backgroundColor: 'rgba(0,0,0,0.35)' },
  plate: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: -5, maxWidth: 92, paddingLeft: 8, paddingRight: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: 'rgba(12,4,8,0.86)', borderWidth: 1, borderColor: 'rgba(242,199,110,0.5)' },
  name: { color: '#FFFFFF', fontSize: 11, lineHeight: 15, fontWeight: '700', flexShrink: 1 },
  score: { color: GOLD.base, fontSize: 12, lineHeight: 15, fontFamily: fonts.display },
  note: { color: 'rgba(255,255,255,0.86)', fontSize: 11, lineHeight: 15, fontWeight: '700', marginTop: 1, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3 },
  secs: { position: 'absolute', top: -5, right: -7, minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  secsText: { color: '#17050C', fontSize: 11, lineHeight: 14, fontFamily: fonts.display },
  cup: { position: 'absolute', top: -7, left: -7, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: GOLD.base, borderWidth: 1, borderColor: GOLD.light },
  badge: { position: 'absolute', right: -8, bottom: 6 },
  gold: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 48, paddingHorizontal: 24, borderRadius: 999, overflow: 'hidden', boxShadow: '0 6px 18px rgba(242,199,110,0.35)' },
  goldSmall: { height: 38, paddingHorizontal: 16 },
  goldText: { color: GOLD.ink, fontSize: 16, lineHeight: 20, fontFamily: fonts.display },
  glass: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  glassOn: { borderColor: GOLD.base, backgroundColor: 'rgba(242,199,110,0.16)' },
  glassText: { color: '#FFFFFF', fontSize: 13, lineHeight: 17, fontWeight: '700' },
  burstBox: { alignItems: 'center', justifyContent: 'center', zIndex: 20 },
  shock: { position: 'absolute', width: 130, height: 130, borderRadius: 65, borderWidth: 4, borderColor: '#FFE9B0', boxShadow: '0 0 30px 6px rgba(255,190,90,0.7)' },
  burstGlow: { position: 'absolute', width: 200, height: 90, borderRadius: 60, top: -8, backgroundColor: 'rgba(255,190,90,0.28)', boxShadow: '0 0 60px 30px rgba(255,190,90,0.35)' },
  burst: { color: GOLD.light, fontSize: 48, lineHeight: 58, fontFamily: fonts.display, letterSpacing: 2, textShadowColor: '#7A3B00', textShadowRadius: 8, textShadowOffset: { width: 0, height: 3 } },
  burstSub: { color: '#FFFFFF', fontSize: 18, lineHeight: 24, fontFamily: fonts.display, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 6 },
});
