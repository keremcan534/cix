// Gender chip and agency / Aile pills shared by the Profil tab and the user profile screen.
import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href } from 'expo-router';
import { shown } from '@/lib/i18n';
import { router } from '@/lib/router';
import { Pressable, View } from 'react-native';

import { Text } from '@/components/text';
import { AGENCIES, ROLE_LABEL, agencyOf, type AgencyRole } from '@/data/agency';
import { findKabile, KABILE_ROUTES } from '@/data/kabile';
import type { User } from '@/data/mock';
import { familyOf } from '@/data/profile';
import { shownStaffBadge } from '@/data/rbac';
import { liveMode, toServer } from '@/lib/live';
import { useStaffRole } from '@/lib/live/admin';
import { RANKS, RANK_NAME, ROLE_NAME, type FamilyRank } from '@/lib/live/family';
import { useMyServerAgency } from '@/lib/live/me-stats';
import { useTies } from '@/lib/live/profile';
import { AGENCY_ROLE_TEXT, agencyScreensHidden, theirAgencyRole } from '@/lib/me-view';
import { useApp } from '@/store';
import { makeStyles, themes, useTheme } from '@/theme';

// Gender fills carry white text and are the same in both schemes.
export const FEMALE_FILL = themes.dark.semantic.socialFill;
export const MALE_FILL = '#0369A1';

/**
 * Profile spec §2-A: a hidden gender shows only the age to others; the owner still sees it, marked as hidden.
 * The gender is the symbol on its colour (female red, male blue), never the word. An age of 0 is an age nobody
 * entered yet (a new live account): it is left out, not shown as "0". `size` 'md' sits beside the 'md' level chips
 * under the Profil tab's big name (components/ui LevelChips), at their height.
 */
export function GenderChip({ user, owner, size = 'sm' }: { user: User; owner?: boolean; size?: 'sm' | 'md' }) {
  const styles = useStyles();
  const hidden = user.showGender === false;
  const age = user.age > 0 ? user.age : null;
  const md = size === 'md';
  const icon = md ? 13 : 12;
  if (!user.gender || (hidden && !owner)) {
    if (age === null) return null;
    return (
      <View style={[styles.chip, styles.ageChip, md && styles.chipMd]} accessibilityLabel={`${age} yaş`}>
        <Text style={[styles.chipText, styles.ageChipText, md && styles.chipTextMd]}>{age}</Text>
      </View>
    );
  }
  const female = user.gender === 'Kadın';
  return (
    <View
      style={[styles.chip, { backgroundColor: female ? FEMALE_FILL : MALE_FILL }, hidden && styles.hiddenChip, md && styles.chipMd]}
      accessibilityLabel={`${shown(user.gender)}${age === null ? '' : `, ${age} yaş`}${hidden ? ', gizli: yalnızca sen görüyorsun' : ''}`}
    >
      <Ionicons name={female ? 'female' : 'male'} size={icon} color="#fff" />
      {age !== null && <Text style={[styles.chipText, md && styles.chipTextMd]}>{age}</Text>}
      {hidden && <Ionicons name="eye-off" size={icon} color="#fff" />}
    </View>
  );
}

/** tag and level: a live family's (Aile Faz 2), drawn on its pill. */
/** A family's short tag: at most 8 letters (server families.mjs, Kur and Ayarlar forms). */
export const FAMILY_TAG_MAX = 8;

export type Affiliation = { emoji?: string; name: string; sub: string; href?: Href; tag?: string; level?: number };

/**
 * The agency and kabile a user belongs to. Mine come from the store; others' from their public profile.
 * href is set only when the page it opens shows that same agency / kabile (or lets me join it).
 *
 * Live mode: my agency is the server's (lib/live/me-stats, the answer /ajans shows), someone else's agency and
 * anyone's Aile the server's answer for their profile (lib/live/profile useTies); `known` false until they are in.
 */
export function useAffiliations(user: User): { agency: Affiliation | null; kabile: Affiliation | null; known: boolean } {
  const { agencyId, agencyRole, ownedAgency, familyId, me } = useApp();
  const isMe = user.id === 'me';
  const live = liveMode();
  const server = useMyServerAgency(isMe && live);
  const ties = useTies(live ? toServer(user.id) : null);
  const mineTies = useTies(live && !isMe ? toServer('me') : null);

  if (live) {
    const a = ties?.agency;
    const agency: Affiliation | null = isMe
      ? server
        ? { emoji: '🏢', name: server.name, sub: AGENCY_ROLE_TEXT[server.role], ...(!agencyScreensHidden(me.gender, server.role) && { href: '/ajans' as const }) }
        : null
      : a
        ? { emoji: '🏢', name: a.name, sub: theirAgencyRole(a.role) }
        : null;
    const f = ties?.family;
    // /aile shows my own family; someone else's opens as a preview there (with join), unless it is mine too.
    const rank = typeof f?.rank === 'string' && (RANKS as string[]).includes(f.rank) ? (f.rank as FamilyRank) : null;
    const level = typeof f?.level === 'number' && Number.isSafeInteger(f.level) && f.level > 0 ? f.level : undefined;
    const tag = typeof f?.tag === 'string' && f.tag ? f.tag.slice(0, FAMILY_TAG_MAX) : undefined;
    const kabile: Affiliation | null = f
      ? { name: f.name, sub: [rank ? RANK_NAME[rank] : ROLE_NAME[f.role], level && `Lv.${level}`].filter(Boolean).join(' · '), tag, level, href: isMe || mineTies?.family?.id === f.id ? '/aile' : `/aile?id=${f.id}` }
      : null;
    return { agency, kabile, known: (isMe ? server !== undefined : true) && ties !== undefined };
  }

  let agency: Affiliation | null = null;
  if (isMe) {
    if (agencyId === 'own' && ownedAgency) agency = { emoji: '🏢', name: ownedAgency.name, sub: ROLE_LABEL.owner, href: '/ajans' };
    else {
      const a = AGENCIES.find((x) => x.id === agencyId);
      if (a) agency = { emoji: a.logo, name: a.name, sub: ROLE_LABEL[agencyRole ?? 'member'], ...(!agencyScreensHidden(me.gender, agencyRole === 'assistant' ? 'staff' : (agencyRole ?? 'member')) && { href: '/ajans' as const }) };
    }
  } else {
    const m = agencyOf(user.id);
    if (m) agency = { emoji: m.agency.logo, name: m.agency.name, sub: publicRole(m.role), href: m.agency.id === agencyId ? '/ajans' : undefined };
  }

  const mine = findKabile(familyId);
  const k = isMe ? mine : familyOf(user.id);
  const kabile: Affiliation | null = k && {
    emoji: k.emoji,
    name: k.name,
    ...('level' in k && typeof k.level === 'number' && { level: k.level }),
    sub: [
      'level' in k ? `Lv.${k.level}` : null,
      `${k.members} üye`,
      !isMe && k.leaderId === user.id ? 'Lider' : null,
    ]
      .filter(Boolean)
      .join(' · '),
    // /aile shows my own kabile, or the kabile list when I have none.
    href: isMe || !mine || mine.id === k.id ? KABILE_ROUTES.profile : undefined,
  };
  return { agency, kabile, known: true };
}

/**
 * The staff badge on a profile: in live mode from server roles (mine from my account, someone else's from their
 * profile, `theirRole`); in the demo the local roles.
 */
export function useStaffBadge(userId: string, theirRole?: 'admin' | 'moderator' | null) {
  const { rbac } = useApp();
  const role = useStaffRole();
  return shownStaffBadge(rbac, userId, liveMode(), role, theirRole);
}

// Assistants are an internal agency role; publicly they are hosts like everyone else.
const publicRole = (r: AgencyRole) => (r === 'owner' ? ROLE_LABEL.owner : ROLE_LABEL.member);

/**
 * Compact pills under the name: the agency and the Aile. Empty affiliations are hidden for others; the owner gets a
 * soft "join" prompt, unless `hideEmpty` (the profile screen's header, where an empty pill would only take room).
 * The Aile shows its short tag, its name and its level; tapping it opens the family (/aile), the agency its page
 * when it is mine (someone else's agency has no page: information only).
 */
/** `glassy`: light glass pills (the profile header of the client's design), the same in either scheme. */
export function AffiliationPills({ user, glassy, hideEmpty, center }: { user: User; glassy?: boolean; hideEmpty?: boolean; center?: boolean }) {
  const styles = useStyles();
  const { agency, kabile, known } = useAffiliations(user);
  const isMe = user.id === 'me';
  const joinPrompt = isMe && known && !hideEmpty;
  if (!agency && !kabile && !joinPrompt) return null;
  return (
    <View style={[styles.pills, center && styles.pillsCenter]}>
      {agency ? (
        <Pill icon="business" label={agency.name} emoji={agency.emoji} a11y={`Ajans: ${agency.name}, ${agency.sub}`} href={agency.href} glassy={glassy} />
      ) : null
      /* No "Ajans yok · Katıl" (owners, 29 Nov 2026): joining an agency is only Ben › Yayıncı ol, for women. */}
      {kabile ? (
        <Pill icon="people" label={kabile.name} emoji={kabile.tag ? undefined : kabile.emoji} tag={kabile.tag} level={kabile.level} a11y={`Aile: ${kabile.name}, ${kabile.sub}`} href={kabile.href} glassy={glassy} />
      ) : (
        joinPrompt && <Pill icon="people" label="Aile yok · Katıl" empty a11y="Aile: yok. Bir aileye katıl" href={KABILE_ROUTES.profile} glassy={glassy} />
      )}
    </View>
  );
}

function Pill({ icon, emoji, label, a11y, href, empty, glassy, tag, level }: { icon: keyof typeof Ionicons.glyphMap; emoji?: string; label: string; a11y: string; href?: Href; empty?: boolean; glassy?: boolean; tag?: string; level?: number }) {
  const { glass } = useTheme();
  const { colors: themed } = useTheme();
  const styles = useStyles();
  // On glass: deep ink on the light pill, whatever the scheme.
  const colors = glassy ? { primaryText: glass.deep, textDim: glass.plum } : themed;
  return (
    <Pressable
      style={[styles.pill, glassy && styles.glassPill, empty && (glassy ? styles.glassEmpty : styles.emptyPill)]}
      onPress={href ? () => router.push(href) : undefined}
      disabled={!href}
      hitSlop={4}
      accessibilityRole={href ? 'button' : undefined}
      accessibilityLabel={a11y}
    >
      <Ionicons name={icon} size={12} color={empty ? colors.textDim : colors.primaryText} />
      {emoji && <Text style={{ fontSize: 12 }}>{emoji}</Text>}
      {tag && <Text style={styles.tag}>{tag}</Text>}
      <Text style={[styles.pillText, glassy && { color: glass.ink }, empty && { color: colors.textDim, fontWeight: '600' }]} numberOfLines={1}>
        {label}
      </Text>
      {!!level && <Text style={styles.level}>Lv.{level}</Text>}
      {href && !empty && <Ionicons name="chevron-forward" size={12} color={colors.textDim} />}
    </Pressable>
  );
}

const useStyles = makeStyles(({ glass, colors }) => ({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  // The 'md' level chips' height (components/ui CHIP md: 25 px, round ends).
  chipMd: { height: 25, borderRadius: 13, paddingHorizontal: 9, paddingVertical: 0 },
  hiddenChip: { opacity: 0.6 },
  ageChip: { backgroundColor: colors.cardAlt },
  // Android puts the font's extra top space over the letters (includeFontPadding), which sat the age low in the short
  // chip beside its symbol; without it the number is centred as on the web.
  chipText: { color: '#fff', fontSize: 12, fontWeight: '800', includeFontPadding: false, textAlignVertical: 'center' },
  chipTextMd: { fontSize: 14 },
  ageChipText: { color: colors.text },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pillsCenter: { justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%', backgroundColor: colors.cardAlt, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  emptyPill: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
  glassPill: { backgroundColor: glass.fill, borderWidth: 1, borderColor: glass.rim, paddingHorizontal: 11, paddingVertical: 5 },
  // Empty on glass keeps its light fill (plum on the dark page would be too faint), with a dashed edge.
  glassEmpty: { borderStyle: 'dashed', borderColor: glass.line },
  pillText: { color: colors.text, fontSize: 12, fontWeight: '700', flexShrink: 1 },
  tag: { color: '#fff', backgroundColor: glass.solid, fontSize: 9.5, fontWeight: '800', borderRadius: 5, paddingHorizontal: 4, overflow: 'hidden' },
  level: { color: colors.gold, fontSize: 11, fontWeight: '800' },
}));
