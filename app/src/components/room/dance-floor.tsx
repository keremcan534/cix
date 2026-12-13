// Dans Pisti in a server room (docs/DANS_PISTI.md): while a ready-made song plays, the level's dancers stand in a band
// between the mics and the chat (the chat gives it what it can spare), with lights on the song's beat and the level's
// scenery over the whole room. The server says the level, the clip and the scenery (lib/live/room-bus `dance`); this
// only shows them. One clip holds all of a level's dancers, so a phone plays one video; it waits off the stage while a
// gift's or an entry's video has the screen. Each person can shrink the floor on their own phone (lib/dance-pref).
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Reanimated, { useAnimatedStyle, useFrameCallback, useSharedValue } from 'react-native-reanimated';

import { DanceLights } from '@/components/room/dance-lights';
import { danceLook } from '@/components/room/dance-look';
import { heardAt } from '@/components/room/room-music';
import { Text } from '@/components/text';
import { FLOOR_BAR, beatAt, danceGoal, danceProgress, dropSoon, floorHeight, loopPos, loopSpeed, riseToShow, type Dance } from '@/lib/dance-core';
import { setDanceSmall, useDanceSmall } from '@/lib/dance-pref';
import { fxMedia, useFxState, type FxMedia } from '@/lib/fx-videos';
import { refreshLiveCatalog } from '@/lib/live/catalog-live';
import { playingNow, type QueueTrack, type RoomMusic } from '@/lib/live/music';
import { serverNow } from '@/lib/sanction-time';

import { AlphaVideoView, alphaVideoAvailable } from '../../../modules/similar-alpha-video';
import { tonedSheet } from '@/theme';

const BASE = process.env.EXPO_PUBLIC_API_URL ?? '';
/** How often the dancers and the lights are put back on the song (ms), and the first looks after a change. */
const RESYNC_MS = 4000;
const FIRST_LOOKS = [700, 1800];

/** The room's floor as it is shown: the song it dances to, on the room's music. */
export type FloorNow = { dance: Dance; track: QueueTrack; music: RoomMusic; paused: boolean };

/** Where the song is on this phone: what is heard here, else the room's clock (a muted phone). Seconds. */
const songAt = (f: FloorNow) => heardAt(f.track.key) ?? playingNow(f.music)?.position ?? 0;

/** Called now, soon and every few seconds while the floor plays: the moment to put something back on the song. */
function useSongTicks(f: FloorNow, on: boolean, fn: () => void) {
  const cb = useRef(fn);
  useEffect(() => {
    cb.current = fn;
  });
  const { key } = f.track;
  const { startedAt, pausedAt } = f.music;
  useEffect(() => {
    if (!on) return;
    const go = () => cb.current();
    const first = [0, ...FIRST_LOOKS].map((ms) => setTimeout(go, ms));
    const t = setInterval(go, RESYNC_MS);
    return () => {
      first.forEach(clearTimeout);
      clearInterval(t);
    };
  }, [on, key, startedAt, pausedAt]);
}

/** The song's beat, moving on the UI thread (0 at its first beat). */
function useBeat(f: FloorNow, on: boolean) {
  const beat = useSharedValue(0);
  const anchor = useSharedValue({ beat: 0, at: 0, rate: 0 });
  const bpm = f.track.bpm ?? 0;
  useSongTicks(f, on, () => anchor.set({ beat: beatAt(songAt(f), bpm, f.track.beatMs ?? 0), at: Date.now(), rate: f.paused ? 0 : bpm / 60_000 }));
  useFrameCallback(() => {
    'worklet';
    const a = anchor.value;
    if (a.at > 0) beat.value = a.beat + (Date.now() - a.at) * a.rate;
  }, on);
  return beat;
}

// A clip the metadata names and this phone's list doesn't (a newer one, or the floor was switched on since): the
// catalog is read again for it once.
const asked = new Set<string>();

/** The level's dancers when they are on this phone (an older build, the web and a clip still on its way: null). */
function useDancers(clip: string | null): FxMedia | null {
  const { list } = useFxState();
  const v = clip && alphaVideoAvailable ? list.find((x) => x.kind === 'dance' && x.url === clip) : undefined;
  const known = !!v;
  useEffect(() => {
    if (!clip || known || !alphaVideoAvailable || asked.has(clip)) return;
    asked.add(clip);
    void refreshLiveCatalog();
  }, [clip, known]);
  const media = v ? fxMedia('dance', v.id) : null;
  // The level before's dancers stay until the new ones have come down.
  const [last, setLast] = useState<FxMedia | null>(media);
  if (media && media.uri !== last?.uri) setLast(media);
  return media ?? last;
}

/** The loop itself, kept on the song. */
function Dancers({ floor, media, still }: { floor: FloorNow; media: FxMedia; still: boolean }) {
  const bpm = floor.track.bpm ?? 120;
  const beatMs = floor.track.beatMs ?? 0;
  const [sync, setSync] = useState({ pos: 0, at: 0 });
  const [failed, setFailed] = useState<string | null>(null);
  const put = () => setSync({ pos: loopPos(songAt(floor), bpm, beatMs), at: Date.now() });
  const stopped = still || floor.paused;
  useSongTicks(floor, !stopped, put);
  if (failed === media.uri) return null;
  return (
    <AlphaVideoView
      source={media.uri}
      loop
      muted
      paused={stopped}
      speed={loopSpeed(bpm)}
      syncPos={sync.pos}
      syncAt={sync.at}
      onReady={put}
      onError={() => setFailed(media.uri)}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    />
  );
}

/** "3. SEVİYE!" over the floor for a moment when its level rises (the floor's rise `n`; `onEnd(n)` once it has played). */
function LevelUp({ n, level, color, onEnd }: { n: number; level: number; color: string; onEnd: (n: number) => void }) {
  const [a] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.sequence([
      Animated.spring(a, { toValue: 1, useNativeDriver: true, friction: 5, tension: 90 }),
      Animated.delay(1300),
      Animated.timing(a, { toValue: 2, duration: 420, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    run.start(({ finished }) => {
      if (finished) onEnd(n);
    });
    return () => run.stop();
  }, [a, n, onEnd]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        s.up,
        {
          opacity: a.interpolate({ inputRange: [0, 0.4, 1, 2], outputRange: [0, 1, 1, 0] }),
          transform: [{ scale: a.interpolate({ inputRange: [0, 1, 2], outputRange: [0.4, 1, 1.25] }) }],
        },
      ]}
    >
      <Text style={[s.upText, { textShadowColor: color }]}>{level}. SEVİYE!</Text>
    </Animated.View>
  );
}

/** The level's line: which floor and level, how far to the next, and the buttons. */
function LevelBar({ dance, small, bar, onSongs, onGift }: { dance: Dance; small: boolean; bar: boolean; onSongs?: () => void; onGift?: () => void }) {
  const look = danceLook(dance.level);
  // Counts down only in the last two minutes before the level falls.
  const [, tick] = useState(0);
  const left = dance.dropsAt === null || dance.level < 2 ? null : dance.dropsAt - serverNow();
  useEffect(() => {
    if (left === null || left <= 0) return;
    const t = setTimeout(() => tick((n) => n + 1), left > 120_000 ? left - 119_500 : 1000);
    return () => clearTimeout(t);
  });
  const soon = dropSoon(dance, serverNow());
  const name = `Dans Pisti, ${dance.level}. seviye, ${look.name}`;
  return (
    <View style={bar ? s.barAlone : s.bar}>
      <View style={s.line}>
        <Pressable style={s.chip} onPress={onSongs} disabled={!onSongs} hitSlop={6} accessibilityRole={onSongs ? 'button' : 'text'} accessibilityLabel={name} accessibilityHint={onSongs ? 'Müzik seçimini açar' : undefined}>
          <Text style={s.chipText} numberOfLines={1}>
            🕺 {dance.level}. seviye · {look.name}
          </Text>
        </Pressable>
        <Text style={[s.goal, !!soon && s.soon]} numberOfLines={1} accessibilityLabel={soon ? `${soon} içinde hediye gelmezse pist bir seviye iner` : danceGoal(dance)}>
          {soon ? `⏳ ${soon}` : danceGoal(dance)}
        </Text>
        {onGift && (
          <Pressable style={s.btn} onPress={onGift} hitSlop={8} accessibilityRole="button" accessibilityLabel="Hediye at, pistin seviyesini yükselt">
            <Ionicons name="gift" size={15} color="#FFD36B" />
          </Pressable>
        )}
        <Pressable style={s.btn} onPress={() => setDanceSmall(!small)} hitSlop={8} accessibilityRole="button" accessibilityLabel={small ? 'Dans Pistini büyüt' : 'Dans Pistini küçült'}>
          <Ionicons name={small ? 'chevron-down' : 'chevron-up'} size={16} color="#fff" />
        </Pressable>
      </View>
      <View style={s.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(danceProgress(dance) * 100) }}>
        <LinearGradient colors={[look.lights[0], look.lights[1]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 4, width: `${danceProgress(dance) * 100}%`, borderRadius: 2 }} />
      </View>
    </View>
  );
}

function Floor({ floor, h, small, still, hold, onSongs, onGift }: { floor: FloorNow; h: number; small: boolean; still: boolean; hold: boolean; onSongs?: () => void; onGift?: () => void }) {
  const { width } = useWindowDimensions();
  const { dance } = floor;
  const bar = h <= FLOOR_BAR;
  const look = danceLook(dance.level);
  const media = useDancers(bar ? null : dance.clip);
  const lively = !bar && !still && !hold;
  const beat = useBeat(floor, lively);
  const [slow, setSlow] = useState(false);
  const onSlow = useCallback(() => setSlow(true), []);
  // The level rising while this floor is in sight (not the level it was opened at); a gift's video is let end first.
  const [up, setUp] = useState({ level: dance.level, n: 0 });
  if (!hold && up.level !== dance.level) setUp({ level: dance.level, n: dance.level > up.level ? up.n + 1 : up.n });
  // The last rise the lights burst for and the last one the words were said for (lib/dance-core riseToShow): the lights
  // come up again after every gift's or entry's video and the floor grown back, and played the old rise again each time.
  const [burst, setBurst] = useState(0);
  const [said, setSaid] = useState(0);
  return (
    <View style={{ height: h }}>
      {!bar && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <LinearGradient colors={['transparent', `${look.lights[0]}33`, `${look.lights[1]}40`, 'transparent']} locations={[0, 0.55, 0.85, 1]} style={StyleSheet.absoluteFill} />
          {lively && !slow && <DanceLights w={Math.round(width)} h={h} level={dance.level} beat={beat} burst={riseToShow(up.n, burst)} onBurst={setBurst} onSlow={onSlow} />}
          {media && !hold && <Dancers key={media.uri} floor={floor} media={media} still={still} />}
          {riseToShow(up.n, said) > 0 && !still && <LevelUp key={up.n} n={up.n} level={dance.level} color={look.lights[0]} onEnd={setSaid} />}
        </View>
      )}
      <LevelBar dance={dance} small={small} bar={bar} onSongs={onSongs} onGift={onGift} />
    </View>
  );
}

/**
 * The chat's place with the floor above the chat (`children`). Always the same wrapper, so the chat keeps its lists and
 * reading position when a floor opens or closes. `hold`: something else has the screen (a gift's or an entry's video,
 * the emoji panel), so the dancers and the lights wait.
 */
export function DanceStage({ floor, still, hold, onSongs, onGift, children }: { floor: FloorNow | null; still: boolean; hold: boolean; onSongs?: () => void; onGift?: () => void; children: ReactNode }) {
  const small = useDanceSmall();
  const [area, setArea] = useState(0);
  const h = floor ? floorHeight(area, small) : 0;
  return (
    <View style={s.stage} onLayout={(e) => setArea(Math.round(e.nativeEvent.layout.height))}>
      {floor && h > 0 ? <Floor floor={floor} h={h} small={small || h <= FLOOR_BAR} still={still} hold={hold} onSongs={onSongs} onGift={onGift} /> : null}
      {children}
    </View>
  );
}

/** The level's scenery over the room's own backdrop, darker toward the chat; from level 3 it glows with the beat. */
export function DanceBackdrop({ floor, still, hold, plain }: { floor: FloorNow; still: boolean; hold: boolean; plain: boolean }) {
  const { level, scene } = floor.dance;
  const look = danceLook(level);
  const uri = !plain && BASE && scene ? `${BASE}${scene}` : null;
  const [failed, setFailed] = useState<string | null>(null);
  const glow = level >= 3 && !still && !hold;
  const beat = useBeat(floor, glow);
  const pulse = useAnimatedStyle(() => ({ opacity: 0.05 + 0.2 * Math.exp(-(beat.value - Math.floor(beat.value)) * 3.2) }));
  return (
    <View style={[StyleSheet.absoluteFill, s.backdrop]}>
      <LinearGradient colors={look.ground} style={StyleSheet.absoluteFill} />
      {uri && uri !== failed && <Image key={uri} source={{ uri }} resizeMode="cover" fadeDuration={500} onError={() => setFailed(uri)} style={[StyleSheet.absoluteFill, s.cover]} />}
      {/* Light where the mics are (names stay readable), dark where the chat is. */}
      <LinearGradient colors={['rgba(16,9,20,0.30)', 'rgba(16,9,20,0.26)', 'rgba(16,9,20,0.58)', 'rgba(16,9,20,0.86)']} locations={[0, 0.38, 0.66, 0.92]} style={StyleSheet.absoluteFill} />
      {glow && (
        <Reanimated.View style={[s.glow, pulse]}>
          <LinearGradient colors={[look.lights[0], look.lights[1], 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={StyleSheet.absoluteFill} />
        </Reanimated.View>
      )}
    </View>
  );
}

const s = tonedSheet({
  stage: { flex: 1, minHeight: 0 },
  backdrop: { pointerEvents: 'none', overflow: 'hidden' },
  cover: { width: '100%', height: '100%' },
  glow: { position: 'absolute', left: 0, right: 0, top: 0, height: '62%' },
  bar: { marginHorizontal: 12, marginTop: 2 },
  barAlone: { marginHorizontal: 12, height: FLOOR_BAR, justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chip: { flexShrink: 1, backgroundColor: 'rgba(16,9,20,0.6)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  goal: { flex: 1, textAlign: 'right', color: '#fff', fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 4 },
  soon: { color: '#FFD36B' },
  btn: { width: 26, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(16,9,20,0.6)' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 4, overflow: 'hidden' },
  up: { position: 'absolute', left: 0, right: 0, top: '30%', alignItems: 'center' },
  upText: { color: '#fff', fontSize: 30, fontWeight: '900', letterSpacing: 1, textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 } },
});
