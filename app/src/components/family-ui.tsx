// Aile's shared pieces (docs/aile-tasarim): the family's emblem on its gold-rimmed shield, a family's card in the
// lists, a rank's badge and the small bits the Aile screens repeat. Pure drawing: the data comes from lib/live/family.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image, Pressable, View } from 'react-native';

import { Text } from '@/components/text';
import { colorOf, emblemOf } from '@/data/family-look';
import { shown } from '@/lib/i18n';
import { languageName } from '@/lib/profile-more';
import * as fam from '@/lib/live/family';
import { makeStyles, useTheme, inMyTone } from '@/theme';

/** The family's emblem: its picture on a shield of its color, a gold rim round it. */
export function FamilyEmblem({ emblem, color, size = 56 }: { emblem?: string; color?: string; size?: number }) {
  const rim = Math.max(2, Math.round(size * 0.055));
  const outer = {
    width: size,
    height: size * 1.12,
    borderTopLeftRadius: size * 0.18,
    borderTopRightRadius: size * 0.18,
    borderBottomLeftRadius: size * 0.5,
    borderBottomRightRadius: size * 0.5,
  };
  const inner = {
    flex: 1,
    margin: rim,
    borderTopLeftRadius: size * 0.15,
    borderTopRightRadius: size * 0.15,
    borderBottomLeftRadius: size * 0.46,
    borderBottomRightRadius: size * 0.46,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  return (
    <LinearGradient colors={['#FFE2A6', '#C98A1E']} style={[outer, { boxShadow: '0 4px 10px rgba(0,0,0,0.45)' }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <LinearGradient colors={colorOf(color).colors} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={inner}>
        <Image
          source={emblemOf(emblem).image}
          style={{
            width: size * 0.62,
            height: size * 0.62,
            marginTop: -size * 0.06,
          }}
          resizeMode="contain"
        />
      </LinearGradient>
    </LinearGradient>
  );
}

/** A level chip (Lv.3). */
export function LevelChip({ level }: { level: number }) {
  const styles = useStyles();
  return (
    <LinearGradient colors={[inMyTone('#FF8FC0'), inMyTone('#F0468E')]} style={styles.lvl}>
      <Text style={styles.lvlText}>Lv.{level}</Text>
    </LinearGradient>
  );
}

/** The family's short tag, gold. */
export function FamilyTag({ tag, small }: { tag: string; small?: boolean }) {
  const styles = useStyles();
  if (!tag) return null;
  return (
    <LinearGradient colors={['#F6BD60', '#E89B2C']} style={[styles.tag, small && { paddingHorizontal: 4, borderRadius: 5 }]}>
      <Text style={[styles.tagText, small && { fontSize: 9 }]}>{tag}</Text>
    </LinearGradient>
  );
}

/** A rank's badge beside a name (Aile Reisi gold, Reis Yardımcısı pink, the rest quieter). */
export function RankBadge({ rank, name }: { rank: fam.FamilyRank; name?: string }) {
  const styles = useStyles();
  const { colors, semantic } = useTheme();
  const tone = rank === 'reis' ? colors.gold : rank === 'yardimci' ? semantic.actionText : rank === 'yonetici' ? semantic.diamondText : colors.textDim;
  return (
    <Text style={[styles.rank, { color: tone, borderColor: tone }]} numberOfLines={1}>
      {name ?? fam.RANK_NAME[rank]}
    </Text>
  );
}

/** What joining a family takes, in plain words. */
export function accessLine(f: fam.LiveFamily) {
  const c = f.conditions;
  const parts = [fam.ACCESS_NAME[f.access]];
  if (c.minLevel) parts.push(`seviye ${c.minLevel}+`);
  if (c.minDays) parts.push(`hesap ${c.minDays} gün+`);
  if (c.language) parts.push(languageName(c.language));
  return parts.join(' · ');
}

/** The button a family's card shows by its way in. */
export const joinLabel = (f: fam.LiveFamily, requested = false) =>
  requested ? 'Başvuruyu geri al' : f.access === 'open' ? 'Katıl' : f.access === 'approve' ? 'Başvur' : f.access === 'invite' ? 'Davetle' : 'Kapalı';

/** A family in Keşfet's lists: emblem, name, tag, level, category, who is active, room, and the way in. */
export function FamilyCard({ f, onPress, onJoin, mine, rank }: { f: fam.LiveFamily; onPress: () => void; onJoin?: () => void; mine?: boolean; rank?: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const label = joinLabel(f);
  const canJoin = !!onJoin && !mine && (f.access === 'open' || f.access === 'approve');
  return (
    // The card and its join button sit side by side (a button inside a button is not allowed on the web).
    <View style={[styles.card, mine && { borderColor: colors.primary, borderWidth: 1.5 }]}>
      <Pressable
        onPress={onPress}
        style={styles.cardMain}
        accessibilityRole="button"
        accessibilityLabel={`${f.name} ailesi, Lv.${f.level}, ${f.members}/${f.capacity} üye${mine ? ', senin ailen' : ''}`}
      >
        {rank !== undefined && <Text style={styles.pos}>{rank}</Text>}
        <FamilyEmblem emblem={f.emblem} color={f.color} size={52} />
        <View style={{ flex: 1, gap: 4 }}>
          <View style={styles.line}>
            <Text style={styles.name} numberOfLines={1}>
              {f.name}
            </Text>
            <FamilyTag tag={f.tag} />
          </View>
          <View style={styles.line}>
            <LevelChip level={f.level} />
            <Text style={[styles.dim, { flexShrink: 1 }]} numberOfLines={1}>
              {shown(f.category) || f.slogan || fam.ACCESS_NAME[f.access]}
            </Text>
          </View>
          <View style={styles.line}>
            {f.active > 0 && (
              <>
                <View style={styles.dot} />
                <Text style={styles.dim}>{f.active} aktif</Text>
              </>
            )}
            <Text style={styles.dim}>
              {f.active > 0 ? '· ' : ''}
              {f.members}/{f.capacity} üye
            </Text>
          </View>
        </View>
      </Pressable>
      {canJoin ? (
        <Pressable
          onPress={onJoin}
          hitSlop={8}
          style={[styles.join, f.access === 'approve' && { backgroundColor: colors.cardAlt }]}
          accessibilityRole="button"
          accessibilityLabel={`${f.name}: ${label}`}
        >
          <Text style={[styles.joinText, f.access === 'approve' && { color: colors.text }]}>{label}</Text>
        </Pressable>
      ) : mine ? (
        <Text style={[styles.dim, { color: colors.primaryText, fontWeight: '700' }]}>Ailen</Text>
      ) : (
        <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
      )}
    </View>
  );
}

/** A small card of a number and its label (the Merkez's stats row). */
export function MiniStat({ value, label, tone }: { value: string; label: string; tone?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.mini}>
      <Text style={[styles.miniValue, tone ? { color: tone } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {value}
      </Text>
      <Text style={styles.dim} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors, semantic, surface }) => ({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 18,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: surface.rim,
  },
  cardMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pos: {
    color: colors.textDim,
    fontWeight: '800',
    width: 18,
    textAlign: 'center',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: {
    color: colors.text,
    fontWeight: '800',
    fontSize: 15.5,
    flexShrink: 1,
  },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: semantic.success,
  },
  join: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: semantic.action,
  },
  joinText: { color: semantic.actionInk, fontWeight: '800', fontSize: 13 },
  lvl: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  lvlText: { color: '#2A0A18', fontWeight: '800', fontSize: 11 },
  tag: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  tagText: {
    color: '#3B2300',
    fontWeight: '800',
    fontSize: 10,
    letterSpacing: 0.6,
  },
  rank: {
    fontSize: 10.5,
    fontWeight: '800',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  mini: { flex: 1, alignItems: 'center', gap: 2 },
  miniValue: { color: colors.text, fontWeight: '800', fontSize: 17 },
}));
