// A theme as it looks in a room, before it is picked (the application form, the guide's Temalar): a small room drawn with
// the very frames, waves, bubbles and background the real room uses while the event runs (data/event-dress), so what is
// shown is what comes. The people are examples. `on` false: the room as it is before and after the event.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { eventTypeArt, themeRoomArt } from '@/components/events/event-art';
import { SAMPLE_FACES, eventBubbleOf, eventFrameOf } from '@/components/events/event-dress-art';
import { ArtFrame } from '@/components/fx/frame-art';
import { ShopBubble } from '@/components/fx/shop-bubble';
import { VoiceWave, useTalkLevel } from '@/components/room/voice-wave';
import { Text } from '@/components/text';
import { Button } from '@/components/ui';
import { eventDressId } from '@/data/event-dress';
import type { EventTheme } from '@/lib/api';
import { lookOf } from '@/lib/events';
import { MotionCover } from '@/lib/motion-scope';
import { seatRoom } from '@/lib/seat-cell';
import { useSettings } from '@/store';
import { makeStyles, useTheme } from '@/theme';

const NAMES = ['Defne', 'Zeynep', 'Mert', 'Melis', 'Selin', 'Can', 'Ayşe', 'İrem', 'Burak'];
/** The small room's own size; it is drawn at this size and scaled to the width asked for. */
const W = 360;
const H = 620;
const SLOT = 68;
const FACE = 50;

/** The theme's background with its frame in the middle: the form's cards and the guide's list. */
export function ThemeThumb({ theme, height, width }: { theme: string; height: number; width?: number }) {
  const art = themeRoomArt(theme);
  const frame = eventFrameOf(eventDressId(theme));
  const look = lookOf(theme);
  const side = height * 0.94;
  return (
    <View style={[{ height, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, width ? { width, borderRadius: 10 } : null]}>
      <LinearGradient colors={look.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {art && <Image source={art} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} resizeMode="cover" resizeMethod="resize" accessibilityIgnoresInvertColors />}
      {frame ? <Image source={frame.src} style={{ width: side, height: side }} resizeMode="contain" accessibilityIgnoresInvertColors /> : <Ionicons name={look.icon} size={height * 0.34} color="#fff" />}
    </View>
  );
}

/** The small room `width` px wide. `name`: the event's name on its strip. */
export function RoomSample({ theme, name, width, on = true, still }: { theme: string; name: string; width: number; on?: boolean; still?: boolean }) {
  const styles = useStyles();
  const { reduceMotion } = useSettings();
  const calm = !!still || reduceMotion;
  const level = useTalkLevel(calm);
  const look = lookOf(theme);
  const k = width / W;
  const id = on ? eventDressId(theme) : undefined;
  const frame = eventFrameOf(id);
  const bubble = eventBubbleOf(id);
  const art = on ? themeRoomArt(theme) : null;
  const room = seatRoom(FACE, SLOT);
  const line = (i: number, words: string) => (
    <View style={styles.line}>
      <Image source={SAMPLE_FACES[i]} style={styles.lineFace} />
      <View style={{ gap: 3, alignItems: 'flex-start' }}>
        <Text style={styles.lineName}>{NAMES[i]}</Text>
        {bubble ? (
          <ShopBubble look={bubble} style={styles.bubble}>
            <Text style={styles.words}>{words}</Text>
          </ShopBubble>
        ) : (
          <View style={[styles.bubble, styles.glass]}>
            <Text style={styles.words}>{words}</Text>
          </View>
        )}
      </View>
    </View>
  );
  return (
    <View style={{ width, height: H * k, borderRadius: 22 * Math.min(1, k + 0.2), overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: 'top left', transform: [{ scale: k }] }}>
        <LinearGradient colors={['#4A2A55', '#1B1426', '#14101C']} style={StyleSheet.absoluteFill} />
        {art && <Image source={art} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} resizeMode="cover" resizeMethod="resize" accessibilityIgnoresInvertColors />}
        {art && <LinearGradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0.5)']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} />}
        <View style={styles.head}>
          <Image source={SAMPLE_FACES[0]} style={{ width: 32, height: 32, borderRadius: 16 }} />
          <Text style={styles.room}>Gece Muhabbeti</Text>
          <Ionicons name="close" size={20} color="#fff" />
        </View>
        {on ? (
          <LinearGradient colors={[`${look.colors[0]}E6`, `${look.colors[1]}E6`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.strip}>
            {theme === 'pk' ? <Image source={eventTypeArt('pk')!} style={styles.crest} resizeMode="contain" /> : <Ionicons name={look.icon} size={18} color="#fff" />}
            <View style={{ flex: 1 }}>
              <Text style={styles.kicker}>CANLI ETKİNLİK · 12:34</Text>
              <Text style={styles.title} numberOfLines={1}>
                {name}
              </Text>
            </View>
            <Ionicons name="people" size={13} color="#fff" />
            <Text style={styles.kicker}>48</Text>
          </LinearGradient>
        ) : (
          <View style={{ height: 14 }} />
        )}
        <View style={styles.seats}>
          {[...NAMES, ''].map((n, i) => {
            const talks = i === 1 || i === 5;
            const face = <Image source={SAMPLE_FACES[i]} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />;
            return (
              <View key={i} style={styles.seat}>
                {!n ? (
                  <View style={styles.empty}>
                    <Ionicons name="add" size={18} color="rgba(255,255,255,0.7)" />
                  </View>
                ) : frame ? (
                  <ArtFrame art={frame} size={FACE} still={calm} room={room} rim={talks ? (disc) => <VoiceWave wave={id} size={disc} color="#FFFFFF" level={level} still={calm} inside /> : undefined}>
                    {face}
                  </ArtFrame>
                ) : (
                  <View style={{ width: FACE, height: FACE, borderRadius: FACE / 2, overflow: 'hidden' }}>{face}</View>
                )}
                <Text style={[styles.name, frame && n ? styles.capsule : null]} numberOfLines={1} maxFontSizeMultiplier={1}>
                  {n || '10'}
                </Text>
              </View>
            );
          })}
        </View>
        <View style={{ gap: 6, paddingHorizontal: 12, marginTop: 10 }}>
          {line(1, 'Herkese iyi akşamlar!')}
          {line(6, 'Oda çok güzel olmuş')}
          {line(7, 'Hoş geldiniz, buyurun mikrofona')}
        </View>
      </View>
    </View>
  );
}

/** One theme full screen: its name, what it is for, the room with it. `onPick`: the form's "Bu temayı seç". */
export function ThemePreview({ theme, level = Infinity, onClose, onPick }: { theme: EventTheme; level?: number; onClose: () => void; onPick?: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const locked = theme.minLevel > level;
  // The room as large as the screen leaves it, the words and the button kept in sight.
  const width = Math.min(win.width - 48, ((win.height - insets.top - insets.bottom - 210) * W) / H, 420);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <MotionCover>
        <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.top}>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Geri" style={styles.icon}>
              <Ionicons name="chevron-back" size={24} color={colors.text} />
            </Pressable>
            <Text style={styles.heading}>{theme.name}</Text>
            <View style={styles.icon} />
          </View>
          <ScrollView contentContainerStyle={{ alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingBottom: 12 }}>
            <Text style={styles.lead}>{lookOf(theme.id).blurb}</Text>
            <Text style={styles.sub}>{eventDressId(theme.id) ? 'Arka plan, çerçeveler, balonlar ve ses dalgası etkinlik boyunca böyle görünür.' : 'Arka plan, çerçeveler ve balonlar değişmez.'}</Text>
            <RoomSample theme={theme.id} name={theme.name} width={Math.max(200, width)} />
          </ScrollView>
          {onPick && (
            <View style={{ paddingHorizontal: 20, gap: 8 }}>
              {locked && <Text style={styles.sub}>{`Bu tema Oda Lv.${theme.minLevel} ve üstünde açılır. Odan şu an Lv.${level}.`}</Text>}
              <Button title={locked ? `Oda Lv.${theme.minLevel} ile açılır` : 'Bu temayı seç'} icon={locked ? 'lock-closed' : 'checkmark'} onPress={onPick} disabled={locked} />
            </View>
          )}
        </View>
      </MotionCover>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, textAlign: 'center', color: colors.text, fontSize: 18, fontWeight: '800' },
  lead: { color: colors.text, fontSize: 15.5, fontWeight: '800', textAlign: 'center' },
  sub: { color: colors.textDim, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 14, paddingTop: 16 },
  room: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 10, marginTop: 10, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14 },
  crest: { width: 50, height: 50, marginVertical: -12, marginLeft: -4 },
  kicker: { color: 'rgba(255,255,255,0.88)', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  title: { color: '#fff', fontSize: 14, fontWeight: '800' },
  seats: { flexDirection: 'row', flexWrap: 'wrap', width: SLOT * 5, alignSelf: 'center', marginTop: 24, rowGap: 24 },
  seat: { width: SLOT, alignItems: 'center', gap: 3 },
  empty: { width: FACE, height: FACE, borderRadius: FACE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  name: { color: '#fff', fontSize: 11.5, lineHeight: 16, fontWeight: '700', maxWidth: SLOT - 6 },
  capsule: { backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8, paddingHorizontal: 6, overflow: 'hidden' },
  line: { flexDirection: 'row', gap: 8 },
  lineFace: { width: 24, height: 24, borderRadius: 12 },
  lineName: { color: '#FFC2DC', fontSize: 11, fontWeight: '800' },
  bubble: { alignSelf: 'flex-start', borderRadius: 14, borderTopLeftRadius: 4, paddingHorizontal: 11, paddingVertical: 7 },
  glass: { backgroundColor: 'rgba(0,0,0,0.5)' },
  words: { color: '#fff', fontSize: 13, lineHeight: 18 },
}));
