// A person's card in a list of people (Benzerler, and who is online when Hemen Tanış found nobody): photo, name and
// level, age and match, then Selam or Sohbet, and Takip et or Ara.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { Pressable, View } from 'react-native';

import { Art } from '@/components/Art';
import { StillRow } from '@/components/fx/surface';
import { Photo } from '@/components/photo';
import { Text } from '@/components/text';
import { LevelBubble, VerifiedBadge, VipBadge } from '@/components/ui';
import type { User } from '@/data/mock';
import { REAL_PERSON } from '@/data/social-ui';
import { router } from '@/lib/router';
import { similarity } from '@/lib/similarity';
import { inTone } from '@/lib/tone';
import { fonts, makeStyles, useTheme } from '@/theme';

/** "%75 benzer": a pink ring when it's a good match (its words deep pink: pink this small is too faint), plum below half. */
function MatchChip({ score }: { score: number }) {
  const { glass } = useTheme();
  const styles = useStyles();
  const good = score >= 50;
  return (
    <View style={[styles.matchChip, { borderColor: good ? glass.pink : glass.plum }]} accessibilityLabel={`Yüzde ${score} benzer`}>
      <Text style={[styles.matchText, { color: good ? glass.deep : glass.plum }]} numberOfLines={1}>
        %{score} benzer
      </Text>
    </View>
  );
}

/** A person's card. Memoised: the list is drawn with every change of the store, a card only with its own. */
export const PersonRow = memo(function PersonRow({
  user,
  me,
  charm,
  distance,
  greeted,
  onGreet,
  isFollowing,
  onToggleFollow,
  onCall,
}: {
  user: User;
  me: User;
  charm: number;
  distance: string | null;
  greeted: boolean;
  onGreet: (user: User) => void;
  isFollowing?: boolean;
  onToggleFollow?: (id: string) => void;
  /** "Ara" in Takip et's place (Hemen Tanış's list of who is online). */
  onCall?: (user: User) => void;
}) {
  const female = user.gender === 'Kadın';
  const { colors, glass, tone } = useTheme();
  const styles = useStyles();
  const sim = similarity(me, user);
  return (
    // A pink glass card (the owner's design): photo, name and level, age and match, then Selam or Sohbet and Takip.
    // No interests here (the client: they're on the profile; the cards stay short, so more people fit on the screen).
    <StillRow>
    <Pressable style={({ pressed }) => [styles.card, pressed && { opacity: 0.92 }]} onPress={() => router.push(`/kullanici/${user.id}`)}>
      <View>
        <Photo uri={user.avatar} kind="face" style={[styles.photo, user.online && styles.photoOnline]} />
        {user.online && <View style={styles.onlineDot} />}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {user.name}
          </Text>
          {REAL_PERSON.has(user.id) ? (
            <View accessibilityLabel="Gerçek kişi, doğrulandı">
              <Ionicons name="checkmark-circle" size={16} color={colors.green} />
            </View>
          ) : (
            user.verified && <VerifiedBadge size={16} />
          )}
          {user.vip && <VipBadge />}
          {/* Beside the name (the owners, 25 Nov 2026), the same bubble as everywhere (17 Dec 2026); level 0 has nothing to show. */}
          {charm > 0 && <LevelBubble kind="charm" level={charm} />}
        </View>
        <View style={styles.chips}>
          {!!distance && (
            <View style={styles.chip}>
              <Text style={styles.chipText}>{distance}</Text>
            </View>
          )}
          {/* An age or gender the person didn't give stays out (never "0", never a guessed icon). */}
          {(!!user.gender || user.age > 0) && (
            <View style={styles.chip}>
              {!!user.gender && <Art name={female ? 'cinsiyet-kadin' : 'cinsiyet-erkek'} size={15} />}
              {user.age > 0 && <Text style={styles.chipText}>{user.age}</Text>}
            </View>
          )}
          <MatchChip score={sim.score} />
        </View>
      </View>
      <View style={styles.cardSep} />
      <View style={styles.actions}>
        <Pressable onPress={() => onGreet(user)} hitSlop={6} accessibilityRole="button" accessibilityLabel={greeted ? `${user.name} ile sohbet` : `${user.name} kişisine selam ver`}>
          {greeted ? (
            <View style={styles.chatBtn}>
              <Ionicons name="chatbubble-ellipses" size={15} color={glass.pink} />
              <Text style={styles.chatText}>Sohbet</Text>
            </View>
          ) : (
            <LinearGradient colors={[inTone(tone, '#FF4A86'), inTone(tone, '#D8175E')]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.hiBtn}>
              <Ionicons name="hand-left" size={15} color="#fff" />
              <Text style={styles.hiText}>Selam</Text>
            </LinearGradient>
          )}
        </Pressable>
        {onCall ? (
          <Pressable onPress={() => onCall(user)} hitSlop={6} style={styles.callBtn} accessibilityRole="button" accessibilityLabel={`${user.name} kişisini ara`}>
            <Ionicons name="call" size={14} color={glass.pink} />
            <Text style={styles.followText}>Ara</Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => onToggleFollow?.(user.id)} hitSlop={6} style={[styles.followBtn, isFollowing && styles.followOn]} accessibilityRole="button" accessibilityLabel={isFollowing ? `${user.name}, takiptesin. Takibi bırak` : `${user.name} kişisini takip et`}>
            <Ionicons name={isFollowing ? 'heart' : 'heart-outline'} size={15} color={isFollowing ? glass.pink : glass.ink} />
            <Text style={[styles.followText, isFollowing && { color: glass.deep }]}>{isFollowing ? 'Takipte' : 'Takip et'}</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
    </StillRow>
  );
});

const useStyles = makeStyles(({ glass }) => ({
  // A person on a pink glass card .
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 8,
    borderRadius: 20,
    backgroundColor: glass.fill,
    borderWidth: 1.5,
    borderColor: glass.rim,
    boxShadow: glass.shadow,
  },
  photo: { width: 64, height: 64, borderRadius: 16, backgroundColor: glass.well },
  photoOnline: { borderWidth: 2, borderColor: '#F25FA8' },
  onlineDot: { position: 'absolute', right: -2, bottom: -2, width: 16, height: 16, borderRadius: 8, backgroundColor: '#22C55E', borderWidth: 2.5, borderColor: glass.fill },
  // One line of fixed height (owners, 15 Dec 2026): a name in decorated letters (tall symbols, other scripts) made the
  // line taller and pushed that card's chips and photo out of line with the others. The name shrinks and ends in "…";
  // the badges beside it keep their size and never wrap below it.
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 22, overflow: 'hidden' },
  name: { color: glass.ink, fontFamily: fonts.display, fontSize: 16, lineHeight: 21, height: 21, maxWidth: 130, flexShrink: 1, includeFontPadding: false },
  chips: { flexDirection: 'row', gap: 5, alignItems: 'center', flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: glass.white, borderWidth: 1, borderColor: glass.line, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 },
  chipText: { color: glass.ink, fontSize: 12 },
  matchChip: { backgroundColor: glass.white, borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  matchText: { fontSize: 12, fontWeight: '800' },
  cardSep: { width: 1, alignSelf: 'stretch', marginVertical: 8, backgroundColor: glass.line },
  actions: { gap: 5, alignItems: 'stretch', width: 82 },
  hiBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 999, paddingVertical: 7, boxShadow: '0 3px 8px rgba(216,23,94,0.35)' },
  hiText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  chatBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 999, paddingVertical: 6, backgroundColor: glass.white, borderWidth: 1, borderColor: glass.line },
  chatText: { color: glass.ink, fontWeight: '800', fontSize: 14 },
  followBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 999, paddingVertical: 5 },
  followOn: { backgroundColor: glass.tint },
  followText: { color: glass.ink, fontSize: 13, fontWeight: '700' },
  callBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 999, paddingVertical: 5, borderWidth: 1, borderColor: glass.line, backgroundColor: glass.white },
}));
