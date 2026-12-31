import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useState, type ReactNode } from 'react';
import { Image, PixelRatio, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { LuxeFace, luxeMinWidth, type LuxeFaceName } from '@/components/luxe-face';
import { Text } from '@/components/text';
import { cosmeticById } from '@/data/catalog';
import { vipIconFor, vipTier } from '@/data/economy';
import { charmTier } from '@/data/charm';
import { wealthTier, type LevelTier } from '@/data/wealth';
import { tierFor, tiersOf, vipLevelCount } from '@/lib/levels-live-core';
import { SubBadge } from '@/components/vip/sub-badge';
import { useLevels } from '@/lib/live/levels-live';
import { AnimatedFrame, FRAME_LOOKS, type FrameFx } from '@/components/fx/frames';
import { goBack } from '@/lib/nav';
import { levelHref, type LevelKind } from '@/lib/level-link';
import { type Href } from 'expo-router';
import { router } from '@/lib/router';
import { pressHaptic, tapHaptic } from '@/lib/haptics';
import { ArtFrame, frameArtOf } from '@/components/fx/frame-art';
import { artOverhang, type SeatRoom } from '@/lib/seat-cell';
import { smallPhoto } from '@/lib/small-photo';
import { useSettings } from '@/store';
import { fonts, inMyTone, makeStyles, useTheme } from '@/theme';
import { Icon3D } from '@/components/Icon3D';
import { Art } from '@/components/Art';
import { FadeImage, NoFace, useImageRetry } from '@/components/photo';
import { RollingNumber } from '@/components/fx/rolling-number';
import { MarkLayer } from '@/components/profile-mark';
import { MovingImage } from '@/components/moving-image';
import { VIP_LEVEL_ART } from '@/components/vip/level-art';
import { WealthPlate, WealthStone, hasStone } from '@/components/wealth-art';
import { LevelMark } from '@/components/level-marks';
import { LEVEL_ART_TOP, levelArtFor } from '@/lib/vip-screen';

/** Drawn again only when its own values change: a list, a room or a sheet holds dozens of them. */
// `name` is kept for callers but no longer drawn: a person without a photo looks the same everywhere (NoFace), not an
// initial on some screens and a glyph on others (owners, 15 Dec 2026).
export const Avatar = memo(function Avatar({ uri, size = 44, online, ring }: { uri?: string; size?: number; online?: boolean; ring?: boolean; name?: string }) {
  const { colors, semantic, gradient } = useTheme();
  // A photo that can't be loaded counts as none (no blank disc) while it waits to be tried again (components/photo
  // useImageRetry), and for good after the last try; a new address starts over.
  const img = useImageRetry(uri);
  // No photo (sample people carry none): the one placeholder of the app (components/photo NoFace).
  const face = (style: object) =>
    uri && img.show ? (
      <FadeImage key={img.key} source={{ uri: smallPhoto(uri, size, PixelRatio.get()) }} style={style} onError={img.onError} />
    ) : (
      <NoFace size={ring ? size - 8 : size} style={style} />
    );
  return (
    <View style={{ width: size, height: size }}>
      {ring ? (
        <LinearGradient colors={gradient} style={{ width: size, height: size, borderRadius: size / 2, padding: 2 }}>
          {face({ flex: 1, borderRadius: size / 2, borderWidth: 2, borderColor: colors.bg })}
        </LinearGradient>
      ) : (
        face({ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.cardAlt })
      )}
      {online && (
        <View
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: size * 0.28,
            height: size * 0.28,
            borderRadius: size,
            backgroundColor: semantic.success,
            borderWidth: 2,
            borderColor: colors.bg,
          }}
        />
      )}
    </View>
  );
});

/** Icon for empty, locked and permission states: a line icon in a soft tinted disc, never a big emoji. */
export function StateIcon({ name, size = 64, tone = 'action' }: { name: keyof typeof Ionicons.glyphMap; size?: number; tone?: 'action' | 'money' | 'social' }) {
  const { semantic } = useTheme();
  // The disc is tinted with the fill color; the glyph uses the text color so it reads on light screens too.
  const c = tone === 'money' ? semantic.money : tone === 'social' ? semantic.social : semantic.action;
  const ink = tone === 'money' ? semantic.moneyText : tone === 'social' ? semantic.socialText : semantic.actionText;
  return (
    <View
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: `${c}1A`, borderWidth: 1, borderColor: `${c}4D` }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Ionicons name={name} size={Math.round(size * 0.44)} color={ink} />
    </View>
  );
}

export function VerifiedBadge({ size = 14 }: { size?: number }) {
  return <Ionicons name="checkmark-circle" size={size} color="#38BDF8" />;
}

export function VipBadge() {
  const { semantic } = useTheme();
  const styles = useStyles();
  return (
    <LinearGradient colors={semantic.status} style={styles.vip}>
      <Text style={[styles.vipText, { color: semantic.statusInk }]}>VIP</Text>
    </LinearGradient>
  );
}

export type ButtonVariant = 'hero' | 'money' | 'tonal' | 'ghost' | 'danger';

const BUTTON_HEIGHT = 44;
const BUTTON_SMALL = 31;

/**
 * One button, five jobs, each on its gold-rimmed face (components/luxe-face). `ghost` is words alone, and a button
 * that can't be pressed wears the pale face.
 */
export function Button({
  title,
  onPress,
  icon,
  style,
  small,
  variant = 'hero',
  disabled,
  accessibilityLabel,
}: {
  title: string;
  onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  variant?: ButtonVariant;
  disabled?: boolean;
  /** Said instead of the title, for a short title ("Git") that needs its subject. */
  accessibilityLabel?: string;
}) {
  const { colors, semantic, dark } = useTheme();
  const styles = useStyles();
  const raised = variant === 'hero' || variant === 'money';
  const face: LuxeFaceName | null = variant === 'ghost' ? null : disabled ? 'off' : variant === 'money' ? 'money' : variant === 'danger' ? 'coral' : variant === 'tonal' ? (dark ? 'plum' : 'glass') : 'hero';
  const down: LuxeFaceName | undefined = face === 'hero' ? 'heroDown' : face === 'money' ? 'moneyDown' : undefined;
  const faceHeight = small ? BUTTON_SMALL : BUTTON_HEIGHT;
  // Each ink is the one that reads on its face.
  const fg = face === 'off' ? inMyTone('#6B4C5A') : variant === 'money' ? semantic.moneyInk : variant === 'tonal' ? semantic.tonalText : variant === 'ghost' ? colors.primaryText : variant === 'danger' ? semantic.actionInk : '#fff';
  return (
    <Pressable
      onPress={
        onPress &&
        (() => {
          if (raised) pressHaptic();
          else tapHaptic();
          onPress();
        })
      }
      disabled={disabled}
      // Up and down only: a small button is wide enough, and its neighbour in a row may be close (approve, reject).
      hitSlop={small ? { top: 5, bottom: 5 } : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.btnBox, { opacity: disabled && !face ? 0.5 : 1 }, pressed && { transform: [{ scale: 0.97 }] }, style]}
    >
      {({ pressed }) => (
        <>
          {/* On the pressable itself, so beside a taller neighbour in a row (a label on two lines) it fills the row's
              height too, while the words stay centred on it. */}
          {face && <LuxeFace name={face} h={faceHeight} down={down} pressed={pressed} />}
          <View style={[styles.btn, small && styles.btnSmall, !!face && { minWidth: luxeMinWidth(faceHeight) }]}>
            {icon && <Ionicons name={icon} size={small ? 15 : 19} color={fg} />}
            <Text style={[styles.btnText, small && { fontSize: 13 }, { color: fg }]}>{title}</Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

/** The screen's primary action. Kept for existing call sites; same as `<Button variant="hero" />`. */
export function GradientButton(props: { title: string; onPress?: () => void; icon?: keyof typeof Ionicons.glyphMap; style?: StyleProp<ViewStyle>; small?: boolean; accessibilityLabel?: string }) {
  return <Button {...props} variant="hero" />;
}

export function Screen({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return <View style={{ flex: 1, backgroundColor: colors.bg }}>{children}</View>;
}

export function CoinPill({ coins, onPress }: { coins: number; onPress?: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} hitSlop={onPress ? 8 : undefined} style={styles.coin}>
      <Icon3D name="coin" size={18} />
      <RollingNumber value={coins} style={styles.coinText} />
      {onPress && <Ionicons name="add-circle" size={16} color={colors.gold} />}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  vip: { borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  vipText: { color: '#3B2300', fontSize: 11, fontWeight: '800' },
  // Never `flexGrow` on the inner row: React Native lays out with Yoga's legacy stretch (errata StretchFlexBasis), which
  // hands a growing child the whole height still free on the screen, so in a centred column (an empty state) the button
  // became a tall pill (owners, 16 Dec 2026). The web's flexbox doesn't, so only phones showed it.
  btnBox: { justifyContent: 'center' },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: BUTTON_HEIGHT,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  btnSmall: { minHeight: BUTTON_SMALL, paddingVertical: 5, paddingHorizontal: 14 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15, letterSpacing: 0.1, flexShrink: 1, textAlign: 'center' },
  coin: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(251,191,36,0.15)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  coinText: { color: colors.gold, fontWeight: '700' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, minHeight: 52 },
  wealthBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 20, paddingLeft: 2, paddingRight: 8, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  wealthDot: { width: 15, height: 15, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.85)', alignItems: 'center', justifyContent: 'center' },
  // No font padding (Android): it sat the level low in the round chip, beside the centred dot.
  wealthNum: { fontSize: 12, fontWeight: '900', fontVariant: ['tabular-nums'], includeFontPadding: false, textAlignVertical: 'center' },
  levelChip: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  levelChipText: { fontSize: 12, fontWeight: '800' },
  textLink: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  textLinkCenter: { alignSelf: 'center' },
  headerTitle: { color: colors.text, fontSize: 18, fontFamily: fonts.displayBold, letterSpacing: -0.2, flexShrink: 1, maxWidth: '60%', textAlign: 'center', marginHorizontal: 6 },
  headerRight: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  headerSide: { flex: 1, flexBasis: 0, minWidth: 40, flexDirection: 'row', alignItems: 'center' },
  headerBack: { width: 40, height: 40, justifyContent: 'center' },
}));

/** Secondary action inside a card: colored text with a chevron instead of a typed arrow. */
export function TextLink({ title, onPress, color: own, center }: {
  title: string; onPress: () => void; color?: string;
  /** In a centred column or row; otherwise the link keeps to the start edge, as inside a card. */
  center?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const color = own ?? colors.primaryText;
  return (
    <Pressable onPress={onPress} hitSlop={{ top: 13, bottom: 13, left: 6, right: 6 }} accessibilityRole="link" style={[styles.textLink, center && styles.textLinkCenter]}>
      <Text style={{ color, fontWeight: '700' }}>{title}</Text>
      <Ionicons name="chevron-forward" size={14} color={color} />
    </Pressable>
  );
}

export function Header({ title, right, onBack }: { title: string; right?: ReactNode; onBack?: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  // The right side is at least as wide as what sits on it (a coin pill, a text action); the left only keeps the back
  // button. The title stays on the screen's centre line while there is room and moves left, whole, when the right is wide.
  const [rightW, setRightW] = useState(0);
  const side = rightW > 40 ? { minWidth: rightW } : null;
  return (
    <View style={styles.header}>
      <View style={styles.headerSide}>
        <Pressable onPress={() => (onBack ? onBack() : goBack())} hitSlop={8} style={styles.headerBack} accessibilityRole="button" accessibilityLabel="Geri">
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </Pressable>
      </View>
      <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} accessibilityRole="header">
        {title}
      </Text>
      <View style={[styles.headerSide, { justifyContent: 'flex-end' }, side]}>
        {right != null && (
          <View style={styles.headerRight} onLayout={(e) => setRightW(Math.ceil(e.nativeEvent.layout.width))}>
            {right}
          </View>
        )}
      </View>
    </View>
  );
}

/** The photo, or the person glyph Avatar shows when there is none (new users have no photo yet). */
function FaceImage({ uri, size, style, moving }: { uri?: string; size: number; style: object; moving?: string | null }) {
  // A photo that can't be loaded counts as none while it waits to be tried again, as in Avatar.
  const img = useImageRetry(uri);
  // Hareketli profil fotoğrafı (Rütbe): the moving one the server says shows now, drawn where the photo is.
  if (moving) return <MovingImage source={{ uri: moving }} style={style} resizeMode="cover" accessibilityIgnoresInvertColors />;
  if (uri && img.show) return <FadeImage key={img.key} source={{ uri: smallPhoto(uri, size, PixelRatio.get()) }} style={style} onError={img.onError} />;
  return <NoFace size={size} style={style} />;
}

/**
 * How far FramedAvatar's frame reaches past the face's box (px above and below) off a seat, with `artScale` as given
 * to it: a picture frame's crown or hanging ornament, the "crown" look's floating crown (components/fx/frames: up to
 * 0.3 of the face above it, 0.05 more while it bobs). A gradient ring and its VIP badge stay within the box. A medal
 * or a crown laid on the face goes outside this, so it never covers the frame's ornament.
 */
export function framedOverhang(frameId: string | undefined, size: number, artScale = 1.8): { above: number; below: number } {
  const art = frameArtOf(frameId);
  if (art) return artOverhang(art, size, artScale);
  if (cosmeticById(frameId)?.fx === 'crown') return { above: Math.ceil(size * 0.35), below: 0 };
  return { above: 0, below: 0 };
}

/** Avatar with the nobility (VIP) frame color, if any. */
// Memoized: props are plain values and settings come from their own context, so rows re-render only when they change.
export const FramedAvatar = memo(FramedAvatarBase);
// `room`: a room seat's cell around the avatar (lib/seat-cell): the frame keeps inside it, off the name and the next seats.
// `markUid`: whose Profil izleri to draw on the photo (components/profile-mark), under the frame's ring.
// `rim`: a picture frame's speaking wave, inside its hole over the photo's rim (components/fx/frame-art ArtFrame).
// `moving`: their animated photo (Rütbe; GET /api/looks avatarAnimUrl), drawn in the photo's place unless motion is reduced.
/**
 * Whether a person's VIP icon and ring are drawn (Ayarlar › VIP ayrıcalıklarım; server privacy.mjs ON_PERKS): from
 * their look (`vipIcon` / `vipFrame` false only when turned off) or my own settings. Spread into FramedAvatar.
 */
export const vipShown = (x: { vipIcon?: boolean; vipFrame?: boolean } | null | undefined) => ({ noVipIcon: x?.vipIcon === false, noVipFrame: x?.vipFrame === false });

function FramedAvatarBase({ uri, size = 44, vipLevel = 0, frameId, online, artScale, room, markUid, rim, noVipIcon, noVipFrame, moving: movingUri }: { uri: string; size?: number; vipLevel?: number; frameId?: string; online?: boolean; /** How far illustrated frames may spread (see ArtFrame). */ artScale?: number; room?: SeatRoom; markUid?: string; rim?: (disc: number) => ReactNode; /** Their VIP icon / ring turned off (vipShown). */ noVipIcon?: boolean; noVipFrame?: boolean; moving?: string | null }) {
  const settings = useSettings();
  const moving = settings.reduceMotion ? null : movingUri;
  const { colors } = useTheme();
  const tier = vipTier(vipLevel);
  // VIP ikonu (a VIP right): the level's icon, only for the VIP levels there are; the icon and the ring each as they chose.
  const vipLevels = vipLevelCount(useLevels());
  const icon = noVipIcon ? null : vipIconFor(vipLevel, vipLevels);
  const ring = noVipFrame ? null : tier;
  const frame = cosmeticById(frameId);
  const art = frameArtOf(frameId);
  const mark = markUid ? <MarkLayer uid={markUid} size={size} /> : null;
  if (art) {
    return (
      <ArtFrame art={art} size={size} still={settings.reduceMotion} maxScale={artScale} room={room} rim={rim}>
        <FaceImage uri={uri} size={size} style={{ width: '100%', height: '100%' }} moving={moving} />
        {mark}
      </ArtFrame>
    );
  }
  if (frame?.fx && frame.fx in FRAME_LOOKS) {
    return (
      <View style={{ width: size, height: size }}>
        <AnimatedFrame fx={frame.fx as FrameFx} size={size} still={settings.reduceMotion} headroom={room?.top}>
          <FaceImage uri={uri} size={size} style={{ width: '100%', height: '100%' }} moving={moving} />
          {mark}
        </AnimatedFrame>
        {icon && <Art name={icon} size={size * 0.38} style={{ position: 'absolute', top: -size * 0.14, right: -size * 0.07 }} />}
      </View>
    );
  }
  // A purchased frame overrides the VIP frame color; the VIP badge emoji stays.
  const frameColors = frame?.color ?? ring?.color;
  if (!frameColors && moving)
    return (
      <View style={{ width: size, height: size }}>
        <FaceImage uri={uri} size={size} style={{ width: size, height: size, borderRadius: size / 2 }} moving={moving} />
        {mark}
        {icon && <Art name={icon} size={size * 0.38} style={{ position: 'absolute', top: -size * 0.14, right: -size * 0.07 }} />}
      </View>
    );
  if (!frameColors)
    return mark || icon ? (
      <View style={{ width: size, height: size }}>
        <Avatar uri={uri} size={size} online={online} />
        {mark}
        {icon && <Art name={icon} size={size * 0.38} style={{ position: 'absolute', top: -size * 0.14, right: -size * 0.07 }} />}
      </View>
    ) : (
      <Avatar uri={uri} size={size} online={online} />
    );
  return (
    <View style={{ width: size, height: size }}>
      <LinearGradient colors={frameColors} style={{ width: size, height: size, borderRadius: size / 2, padding: 3 }}>
        <FaceImage uri={uri} size={size} style={{ flex: 1, borderRadius: size / 2, borderWidth: 2, borderColor: colors.bg }} moving={moving} />
        {mark && <View style={{ position: 'absolute', left: 5, top: 5, right: 5, bottom: 5 }}>{mark}</View>}
      </LinearGradient>
      {icon ? (
        <Art name={icon} size={size * 0.38} style={{ position: 'absolute', top: -size * 0.14, right: -size * 0.07 }} />
      ) : (
        frame && <Text style={{ position: 'absolute', top: -size * 0.12, right: -size * 0.05, fontSize: size * 0.3 }}>{frame.emoji}</Text>
      )}
    </View>
  );
}

/** A level chip's size: 'sm' in lists and chats, 'md' under the Profil tab's big name, 'lg' on its own. */
/** xs: a list card's row beside the name (the owners, 25 Nov 2026: small, not over the design). */
export type ChipSize = 'xs' | 'sm' | 'md' | 'lg';
/** Per size: the chip's height and side padding, the picture's dot and the number's size. */
const CHIP: Record<ChipSize, { height: number; left: number; right: number; dot: number; glyph: number; text: number }> = {
  xs: { height: 15, left: 2, right: 6, dot: 11, glyph: 8, text: 10 },
  sm: { height: 20, left: 2, right: 8, dot: 15, glyph: 10, text: 12 },
  md: { height: 25, left: 2, right: 9, dot: 19, glyph: 12, text: 14 },
  lg: { height: 30, left: 4, right: 12, dot: 22, glyph: 13, text: 15 },
};

/** Cömertlik Seviyesi badge: the level group's colors and symbol plus the level number (groups as Seviye ve VIP ayarları name them). */
export function WealthBadge({ level, size = 'sm' }: { level: number; size?: ChipSize }) {
  const levels = useLevels();
  return <TierBadge kind="wealth" tier={levels?.wealth ? tierFor(tiersOf(levels, 'wealth'), level) : wealthTier(level)} level={level} size={size} label={`Cömertlik seviyesi ${level}`} />;
}
/**
 * A Cömertlik or Yankı level as a small bubble: the one badge for both levels on the person card, the profile, Ben, the
 * lists and the room-open notice (owners, 17 Dec 2026: one rule for both, Cömertlik first). The same 20 tall as the
 * gender chip (owners, 3 Dec 2026: the jeweled plate was too big there; the level screen still shows the plates). Only
 * the mark (💎 / Yankı's sound wave, components/level-marks) and the colours differ: the level's group (Kuvars, Opal…
 * / Kıvılcım, Işıltı…), its range and name as the panel's Seviye ayarları set them (useLevels), its colours the app's
 * for the group in that place (data/wealth WEALTH_TIERS, data/charm CHARM_TIERS: outline, fill).
 */
export function LevelBubble({ kind, level }: { kind: LevelKind; level: number }) {
  const t = tierFor(tiersOf(useLevels(), kind), level);
  // Its group's stone, Cömertlik and Yankı (components/wealth-art WealthStone, owners 21 Dec 2026); the pill otherwise.
  if (hasStone(t.look)) return <WealthStone kind={kind} look={t.look} level={level} height={20} label={`${kind === 'charm' ? 'Yankı' : 'Cömertlik'} seviyesi ${level}, ${t.name}`} />;
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', height: 20, gap: 3, paddingHorizontal: 8, borderRadius: 10, borderWidth: 1, borderColor: t.colors[0], backgroundColor: t.colors[1] }}
      accessibilityLabel={`${kind === 'charm' ? 'Yankı' : 'Cömertlik'} seviyesi ${level}, ${t.name}`}
    >
      <LevelMark kind={kind} size={11} />
      <Text style={{ color: '#fff', fontSize: 12, lineHeight: 16, fontWeight: '800', includeFontPadding: false, textAlignVertical: 'center' }}>{level}</Text>
    </View>
  );
}
/** Yankı Seviyesi badge (same shape, its own colors and symbols). */
export function CharmBadge({ level, size = 'sm' }: { level: number; size?: ChipSize }) {
  const levels = useLevels();
  return <TierBadge kind="charm" tier={levels?.charm ? tierFor(tiersOf(levels, 'charm'), level) : charmTier(level)} level={level} size={size} label={`Yankı seviyesi ${level}`} />;
}
function TierBadge({ kind, tier: t, level, size, label }: { kind: LevelKind; tier: LevelTier; level: number; size: ChipSize; label: string }) {
  const styles = useStyles();
  const c = CHIP[size];
  // The group's designed plate with the level, after its mark (💎 / Yankı's sound wave), in it (components/wealth-art).
  if (t.look) return <WealthPlate look={t.look} level={level} kind={kind} height={c.height} label={`${label}, ${t.name}`} />;
  return (
    <LinearGradient
      colors={t.colors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.wealthBadge, { height: c.height, paddingLeft: c.left, paddingRight: c.right, borderRadius: c.height / 2 }]}
      accessibilityLabel={`${label}, ${t.name}`}
    >
      <View style={[styles.wealthDot, { width: c.dot, height: c.dot, borderRadius: c.dot / 2 }]}>
        {/* The group's picture fills the dot (the art keeps its own margin); the Ionicons glyph is the fallback. */}
        {t.art ? <Art name={t.art} size={c.dot} /> : <Ionicons name={t.icon} size={c.glyph} color={t.colors[1]} />}
      </View>
      <LevelMark kind={kind} size={c.glyph} color={t.ink} />
      <Text style={[styles.wealthNum, { color: t.ink, fontSize: c.text }]}>{level}</Text>
    </LinearGradient>
  );
}

/**
 * A level badge that opens the level screen on its tab (lib/level-link): `mine` on my progress, else on the shown
 * level. Dims a little while pressed, as the app's other tappable pills do.
 */
export function LevelLink({ kind, level, mine, onOpen, children }: { kind: LevelKind; level: number; mine: boolean; onOpen?: () => void; children: ReactNode }) {
  const name = kind === 'charm' ? 'Yankı' : 'Cömertlik';
  return (
    <Pressable
      onPress={() => {
        onOpen?.();
        router.push(levelHref(kind, level, mine) as Href);
      }}
      hitSlop={6}
      style={({ pressed }) => pressed && { opacity: 0.7 }}
      accessibilityRole="button"
      accessibilityLabel={`${name} seviyesi ${level}`}
      accessibilityHint={`${name} seviyesi ekranını açar`}
    >
      {children}
    </Pressable>
  );
}

/**
 * Cömertlik then Yankı level bubbles (LevelBubble; separate from VIP). `link`: each opens its level screen, on my
 * progress ('mine') or on this person's level ('theirs'). `sub`: an Abonelik runs, its badge ends the row.
 */
export function LevelChips({ wealth, charm, hideWealth, hideCharm, link, sub }: { wealth: number; charm: number; hideWealth?: boolean; hideCharm?: boolean; link?: 'mine' | 'theirs'; sub?: boolean }) {
  const w = !hideWealth && <LevelBubble kind="wealth" level={wealth} />;
  const c = !hideCharm && <LevelBubble kind="charm" level={charm} />;
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {w && link ? (
        <LevelLink kind="wealth" level={wealth} mine={link === 'mine'}>
          {w}
        </LevelLink>
      ) : (
        w
      )}
      {c && link ? (
        <LevelLink kind="charm" level={charm} mine={link === 'mine'}>
          {c}
        </LevelLink>
      ) : (
        c
      )}
      {sub && <SubBadge />}
    </View>
  );
}

/** The level badge's size in the name rows (profile, person card): the shield's "VIP n" still reads. */
const VIP_BADGE_SIZE = 30;

export function VipTitle({ level, size = VIP_BADGE_SIZE }: { level: number; size?: number }) {
  const styles = useStyles();
  const tier = vipTier(level);
  const icon = vipIconFor(level, vipLevelCount(useLevels()));
  // VIP seti: the level's own badge (components/vip/level-art), its "VIP n" drawn in it; the chip for any other level.
  const set = level <= LEVEL_ART_TOP ? levelArtFor(level) : null;
  if (set) return <Image source={VIP_LEVEL_ART[set].badge.source} style={{ width: size, height: size }} resizeMode="contain" accessibilityLabel={`VIP ${set}`} />;
  if (!tier) return null;
  return (
    <LinearGradient colors={tier.color} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.vip, { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 2 }]}>
      {icon && <Art name={icon} size={15} />}
      <Text style={[styles.vipText, { color: '#fff' }]}>VIP {tier.level}</Text>
    </LinearGradient>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, lift } = useTheme();
  return <View style={[{ backgroundColor: colors.card, borderRadius: 18, padding: 16 }, lift, style]}>{children}</View>;
}

export function DiamondPill({ diamonds }: { diamonds: number }) {
  const { semantic } = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.coin, { backgroundColor: 'rgba(56,189,248,0.15)' }]}>
      <Icon3D name="diamond" size={17} />
      <RollingNumber value={diamonds} style={[styles.coinText, { color: semantic.diamondText }]} />
    </View>
  );
}
