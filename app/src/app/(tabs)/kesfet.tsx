import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { FlatList, Image, Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Art } from '@/components/Art';
import { countryArt } from '@/data/rooms-ui';
import { SCENES } from '@/components/fx/scenes';
import { Backdrop, StillRow } from '@/components/fx/surface';
import { Button, LevelBubble, StateIcon, VerifiedBadge, VipBadge } from '@/components/ui';
import { roomById, USERS, userById, type User } from '@/data/mock';
import { COUNTRIES, DISCOVER_PROMO, DISCOVER_SHORTCUTS, REAL_PERSON, countryOf, preciseKm } from '@/data/social-ui';
import { charmRankBoost } from '@/data/charm';
import { wealthCharmOf } from '@/data/profile';
import { useGreet } from '@/components/use-greet';
import { useApp } from '@/store';
import { fonts, makeStyles, SCRIM, useTheme } from '@/theme';
import { inTone } from '@/lib/tone';
import { firstName, greetingFor } from '@/lib/greeting';
import { RowSkeleton, Skeletons } from '@/components/fx/skeleton';
import { EmojiIcon, Icon3D } from '@/components/Icon3D';
import { similarity } from '@/lib/similarity';
import { Photo } from '@/components/photo';
import { liveMode, oneOnOneOpen, reloadDiscoverPeople, useDiscoverPeople, useDiscoverState } from '@/lib/live';
import { boosts, levelsOf } from '@/lib/live/levels';
import { cityDistanceText, distanceOf } from '@/lib/live/distances';
import type { DiscoverList } from '@/lib/api';
import { MessagePrefsButton } from '@/components/message-prefs';
import { LANG, shown } from '@/lib/i18n';


const TABS = ['Ana Sayfa', 'Yakındakiler', 'Öne çıkanlar', 'Çevrim içi', 'Yeni kullanıcılar'] as const;
type Tab = (typeof TABS)[number];
/** The server list each tab reads in a live build (Yakındakiler and Çevrim içi narrow Ana Sayfa's). */
const LIST_OF: Record<Tab, DiscoverList> = { 'Ana Sayfa': 'home', Yakındakiler: 'home', 'Çevrim içi': 'home', 'Öne çıkanlar': 'featured', 'Yeni kullanıcılar': 'new' };
type Filters = { country: string };
type Row = { kind: 'user'; user: User } | { kind: 'promo' };

const DEFAULT_FILTERS: Filters = { country: 'ALL' };
const isDefault = (f: Filters) => f.country === 'ALL';
/** Men see women and women see men; anyone, while either of the two hasn't given a gender. */
const matches = (me: User, u: User) => !me.gender || !u.gender || me.gender !== u.gender;
/** Someone's Yankı level: the server's in a live build (lib/live/levels; 0 until sent or when hidden), the demo's offline.
 *  0 when they turned "Ana Sayfa'da öne çıkma" off (the server marks their card). */
const charmOf = (u: User) => (liveMode() ? (boosts(u.id) ? (levelsOf(u.id)?.charm ?? 0) : 0) : wealthCharmOf(u.id).charm);
const byOnlineThenCharm = (a: User, b: User) => Number(b.online) - Number(a.online) || charmRankBoost(charmOf(b)) - charmRankBoost(charmOf(a));

export default function DiscoverScreen() {
  const { glass } = useTheme();
  const [tab, setTab] = useState<Tab>('Ana Sayfa');
  // The tab strip scrolls: a picked tab slides fully into view instead of staying cut under the trophy.
  const tabStrip = useRef<ComponentRef<typeof ScrollView>>(null);
  const tabAt = useRef(new Map<Tab, { x: number; w: number }>());
  const [stripW, setStripW] = useState(0);
  // More lists past the strip's right edge (Çevrim içi, Yeni kullanıcılar): a soft fade there says it scrolls.
  const [stripX, setStripX] = useState(0);
  const [stripContentW, setStripContentW] = useState(0);
  const moreRight = stripContentW - (stripX + stripW) > 4;
  const pickTab = (t: Tab) => {
    setTab(t);
    const at = tabAt.current.get(t);
    if (at && stripW) tabStrip.current?.scrollTo({ x: Math.max(0, at.x + at.w / 2 - stripW / 2), animated: true });
  };
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const { hasGreeted, greet } = useGreet();
  const { blocked, settings, setSetting, following, toggleFollow, me } = useApp();
  // The cards' buttons keep one identity (the cards are memoised) and always run what the store has now.
  const acts = useRef({ greet, toggleFollow });
  useEffect(() => {
    acts.current = { greet, toggleFollow };
  });
  const onGreet = useCallback((u: User) => acts.current.greet(u), []);
  const onToggleFollow = useCallback((id: string) => acts.current.toggleFollow(id), []);
  // The hour when the screen opened: the greeting doesn't change under the reader's eyes.
  const [hour] = useState(() => new Date().getHours());
  // A live build lists real people from the server (no sample profiles; distances by city: lib/live/distances).
  const live = liveMode();
  const list = LIST_OF[tab];
  const serverPeople = useDiscoverPeople(list);
  const peopleState = useDiscoverState(list);
  const pool = live ? (serverPeople ?? []) : USERS;
  const { colors, dark, tone } = useTheme();
  const styles = useStyles();
  // Nearby discovery only with the user's opt-in; blocked users never show up (spec §8.3, PRIV-01).
  const needsOptIn = tab === 'Yakındakiler' && !settings.cityDiscovery;
  const showDistance = tab === 'Yakındakiler' || settings.cityDiscovery;

  const base = pool.filter((u) => !blocked.has(u.id) && matches(me, u) && (filters.country === 'ALL' || countryOf(u) === filters.country));
  // The server orders its lists (new accounts, who 1v1 lifts); the demo orders its sample people the same way here.
  const users =
    tab === 'Yakındakiler'
      ? live
        ? // My city: the same text, or what the server reads as one city ('İzmit' and 'Kocaeli', lib/live/distances).
          base.filter((u) => !!me.city && (!!distanceOf(u.id)?.sameCity || u.city.toLocaleLowerCase('tr-TR') === me.city.toLocaleLowerCase('tr-TR')))
        : base.filter((u) => u.distanceKm < 20).sort((a, b) => a.distanceKm - b.distanceKm)
      : tab === 'Çevrim içi'
        ? base.filter((u) => u.online)
        : tab === 'Yeni kullanıcılar'
          ? live
            ? base
            : [...base].sort((a, b) => (b.joinedAt ?? '').localeCompare(a.joinedAt ?? ''))
          : tab === 'Öne çıkanlar'
            ? live
              ? base
              : // A woman sees the men who spend most, a man the women who earn most (Yankı stands in for 1v1 here).
                [...base].sort((a, b) => (me.gender === 'Kadın' ? wealthCharmOf(b.id).wealth - wealthCharmOf(a.id).wealth : wealthCharmOf(b.id).charm - wealthCharmOf(a.id).charm))
            : // Online first, then Yankı level: charm is what lifts a profile in discovery (live: the server's levels;
              // equal ones keep the server's most-recently-active order).
              [...base].sort(byOnlineThenCharm);

  const rows: Row[] = needsOptIn ? [] : users.map((user) => ({ kind: 'user', user }));
  if (rows.length > 0 && !live) rows.splice(Math.min(DISCOVER_PROMO.afterIndex, rows.length), 0, { kind: 'promo' });

  const country = COUNTRIES.find((c) => c.code === filters.country) ?? COUNTRIES[0];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <Backdrop scene={SCENES.discover} />
      <FlatList
        data={rows}
        windowSize={7}
        keyExtractor={(r) => (r.kind === 'promo' ? 'promo' : r.user.id)}
        contentContainerStyle={{ paddingBottom: 16 }}
        ListHeaderComponent={
          <View>
            {/* A word for the person, by the time of day ("İyi günler, Ayşe"), on a pink glass bar with a waving hand (the
                owners' design, 25 Nov 2026): a pale pill with a white rim, a light sweep on its right and a soft pink
                shadow under it; the hand in its own pink circle, the name in deep plum, two glossy hearts. */}
            <LinearGradient colors={(dark ? ['#3B1F2E', '#321A27', '#2A1520'] : ['#FDF1F6', '#FBE4EE', '#F7D3E3']).map((c) => inTone(tone, c)) as [string, string, string]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.greetBar}>
              <View style={styles.greetSweep} pointerEvents="none" />
              <View style={styles.greetHand}>
                <EmojiIcon emoji="👋" size={22} />
              </View>
              <Text style={styles.greet} accessibilityRole="header" numberOfLines={1}>
                {greetingFor(hour)}
                {firstName(me.name) ? `, ${firstName(me.name)}` : ''}
              </Text>
              <View style={styles.greetHearts} pointerEvents="none">
                <Icon3D name="heart" size={24} style={styles.greetHeartBig} />
                <Icon3D name="heart" size={15} style={styles.greetHeartSmall} />
              </View>
            </LinearGradient>
            {/* Four glossy tiles in one row: Hemen Tanış, Canlı Odalar, Aile, Jeton Kazan. */}
            <View style={styles.tiles}>
              {DISCOVER_SHORTCUTS.filter((s) => s.id !== 'call' || oneOnOneOpen()).map((s, _i, all) => (
                <QuickTile key={s.id} id={s.id} title={s.title} subtitle={s.id === 'call' ? s.subtitle : undefined} emoji={s.emoji} colors={s.colors} count={all.length} onPress={() => router.push(s.href)} />
              ))}
            </View>

            {/* The lists on a pink glass bar: the chosen one on its own pill, then Sıralama and the country. */}
            <View style={styles.tabsBar}>
              <View style={{ flex: 1 }}>
                <ScrollView
                  ref={tabStrip}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ flex: 1 }}
                  contentContainerStyle={styles.tabs}
                  onLayout={(e) => setStripW(e.nativeEvent.layout.width)}
                  onContentSizeChange={(w) => setStripContentW(w)}
                  onScroll={(e) => setStripX(e.nativeEvent.contentOffset.x)}
                  scrollEventThrottle={32}
                >
                  {TABS.map((t) => (
                    <Pressable
                      key={t}
                      onPress={() => pickTab(t)}
                      onLayout={(e) => tabAt.current.set(t, { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width })}
                      style={[styles.tabItem, t === tab && styles.tabItemOn]}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: t === tab }}
                    >
                      <Text style={[styles.tab, t === tab && styles.tabActive]}>{shown(t)}</Text>
                      {t === tab && <View style={styles.underline} />}
                    </Pressable>
                  ))}
                </ScrollView>
                {moreRight && <LinearGradient colors={[`${glass.fill}00`, glass.fill]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.tabFade} pointerEvents="none" />}
              </View>
              <View style={styles.tabSep} />
              {/* Arama tercihleri (moved from Mesajlar, owners 26 Nov 2026), drawn as the bar's own line icon. Sıralama has
                  its own ways in on Ana Sayfa. */}
              <MessagePrefsButton icon={<View style={styles.iconBtn}><Ionicons name="happy-outline" size={21} color={glass.plum} /></View>} />
              <View style={styles.tabSep} />
              <Pressable style={styles.iconBtn} onPress={() => setFilterOpen(true)} hitSlop={6} accessibilityLabel="Ülke seç">
                <Ionicons name="globe-outline" size={20} color={glass.plum} />
                {!isDefault(filters) && <View style={styles.filterDot} />}
              </Pressable>
            </View>

            {!isDefault(filters) && (
              <View style={styles.activeFilters}>
                <Art name={countryArt(country.code)} size={18} />
                <Text style={styles.activeText} numberOfLines={1}>
                  {country.name}
                </Text>
                <Pressable onPress={() => setFilters(DEFAULT_FILTERS)} hitSlop={8}>
                  <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 12 }}>Temizle</Text>
                </Pressable>
              </View>
            )}

            {tab === 'Yakındakiler' && settings.cityDiscovery && (
              <View style={styles.cityRow}>
                <Ionicons name="location" size={13} color={colors.green} />
                <Text style={styles.cityText}>Şehir bazlı keşif açık · kesin konumun paylaşılmaz</Text>
                <Pressable onPress={() => setSetting('cityDiscovery', false)} hitSlop={8}>
                  <Text style={{ color: colors.textDim, fontWeight: '700', fontSize: 12 }}>Kapat</Text>
                </Pressable>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          needsOptIn ? (
            <View style={styles.optIn}>
              <StateIcon name="location-outline" tone="social" />
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16, textAlign: 'center' }}>Yakındakileri görmek için şehir bazlı keşfi aç</Text>
              <Text style={{ color: colors.textDim, textAlign: 'center', fontSize: 13 }}>
                Yalnız şehrin kullanılır; kesin konumun paylaşılmaz.
              </Text>
              <Button title="Şehir bazlı keşfi aç" onPress={() => setSetting('cityDiscovery', true)} />
              <Pressable onPress={() => setTab('Ana Sayfa')}>
                <Text style={{ color: colors.textDim }}>Şimdilik herkesi göster</Text>
              </Pressable>
            </View>
          ) : live && serverPeople === null && peopleState !== 'failed' ? (
            <Skeletons count={6} gap={6} style={{ paddingHorizontal: 16, paddingTop: 8 }}>
              <RowSkeleton face={52} />
            </Skeletons>
          ) : live && serverPeople === null && peopleState === 'failed' ? (
            <View style={styles.optIn}>
              <StateIcon name="cloud-offline-outline" size={56} />
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16, textAlign: 'center' }}>Bağlantı kurulamadı</Text>
              <Text style={{ color: colors.textDim, textAlign: 'center', fontSize: 13 }}>Kişiler şu an yüklenemedi. İnternetini kontrol edip tekrar dene.</Text>
              <Button title="Tekrar dene" icon="refresh" small variant="tonal" onPress={() => void reloadDiscoverPeople(list)} />
            </View>
          ) : (
            <View style={styles.optIn}>
              <StateIcon name="search-outline" size={56} />
              <Text style={{ color: colors.textDim, textAlign: 'center' }}>
                {live && serverPeople === null
                  ? 'Kişiler yükleniyor…'
                  : live && tab === 'Yakındakiler' && !me.city
                    ? 'Yakındakileri görmek için profiline şehrini ekle.'
                    : tab === 'Çevrim içi'
                      ? 'Şu an çevrim içi kimse yok. Biraz sonra tekrar bak.'
                      : tab === 'Öne çıkanlar'
                        ? 'Şu an öne çıkan kimse yok. Birebir sohbetler arttıkça burası dolacak.'
                        : isDefault(filters)
                          ? 'Şu an burada kimse yok. Biraz sonra tekrar bak.'
                          : 'Bu ülkede şu an kimse yok. Başka bir ülke seçmeyi dene.'}
              </Text>
            </View>
          )
        }
        renderItem={({ item }) =>
          item.kind === 'promo' ? (
            <PromoCard />
          ) : (
            <UserRow
              user={item.user}
              me={me}
              charm={charmOf(item.user)}
              // Live: the server's distance between our two cities ("Aynı şehir", "350 km"; none when a city is unknown or
              // the profile is private); the demo's sample one.
              distance={!showDistance ? null : live ? cityDistanceText(distanceOf(item.user.id)) : preciseKm(item.user)}
              greeted={hasGreeted(item.user.id)}
              onGreet={onGreet}
              isFollowing={following.has(item.user.id)}
              onToggleFollow={onToggleFollow}
            />
          )
        }
      />

      <FilterSheet visible={filterOpen} filters={filters} onChange={setFilters} onClose={() => setFilterOpen(false)} />
    </SafeAreaView>
  );
}

/** A tile's picture: white glyphs for calls and rooms, the 3D tent and coin for Aile and Jeton Kazan. */
function TileArt({ id, emoji, size }: { id: string; emoji: string; size: number }) {
  const styles = useStyles();
  if (id === 'call')
    return (
      <View style={styles.tileArtRow}>
        <Ionicons name="mic" size={size * 0.62} color="#fff" />
        <Ionicons name="videocam" size={size * 0.7} color="#fff" />
      </View>
    );
  if (id === 'party')
    return (
      <View>
        <Ionicons name="people" size={size * 0.85} color="#fff" />
        <Ionicons name="wifi" size={size * 0.38} color="#fff" style={styles.tileWifi} />
      </View>
    );
  if (id === 'free') return <Icon3D name="coin" size={size * 0.95} />;
  return <EmojiIcon emoji={emoji} size={size * 0.82} />;
}

/**
 * The owners' glossy neon tiles (23 Nov 2026, assets/home/kisayol): each picture is the whole tile, its name written
 * on it, cut out with its glow. `left`, `top` and `width` say where the tile's body sits in the picture, in body widths:
 * the body fills the tile's place in the row and the glow spills around it, never taking room or catching a tap.
 */
const TILE_PICTURES: Record<string, { src: number; left: number; top: number; width: number; height: number; ratio: number }> = {
  call: { src: require('../../../assets/home/kisayol/hemen-tanis.webp'), left: 0.2135, top: 0.238, width: 1.3454, height: 1.3536, ratio: 0.9965 },
  party: { src: require('../../../assets/home/kisayol/canli-odalar.webp'), left: 0.2404, top: 0.1562, width: 1.3654, height: 1.3966, ratio: 1.0024 },
  tribe: { src: require('../../../assets/home/kisayol/aile.webp'), left: 0.2506, top: 0.2458, width: 1.5036, height: 1.5036, ratio: 1.03 },
  free: { src: require('../../../assets/home/kisayol/jeton-kazan.webp'), left: 0.2316, top: 0.2363, width: 1.4893, height: 1.4893, ratio: 1.019 },
};

/** The same pictures without their Turkish lettering, for the other languages: the name is written over them. `at`: where it starts, in the body's height. */
const PLAIN_TILES: Record<string, { src: number; at: number }> = {
  call: { src: require('../../../assets/home/kisayol/hemen-tanis-yazisiz.webp'), at: 0.4 },
  party: { src: require('../../../assets/home/kisayol/canli-odalar-yazisiz.webp'), at: 0.44 },
  tribe: { src: require('../../../assets/home/kisayol/aile-yazisiz.webp'), at: 0.46 },
  free: { src: require('../../../assets/home/kisayol/jeton-kazan-yazisiz.webp'), at: 0.46 },
};

/** One of the four glossy tiles: the owners' picture when there is one, else its colour, a gloss, its picture and name. */
function QuickTile({ id, title, subtitle, emoji, colors: fill, count, onPress }: { id: string; title: string; subtitle?: string; emoji: string; colors: readonly [string, string]; count: number; onPress: () => void }) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const w = Math.floor((Math.min(width, 640) - 32 - (count - 1) * 8) / count);
  const pic = TILE_PICTURES[id];
  const plain = LANG === 'tr' ? undefined : PLAIN_TILES[id];
  if (pic)
    return (
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title} style={({ pressed }) => [{ width: w, height: Math.round(w * pic.ratio) }, pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] }]}>
        <Image source={plain?.src ?? pic.src} style={{ position: 'absolute', left: -w * pic.left, top: -w * pic.top, width: w * pic.width, height: w * pic.height }} resizeMode="stretch" accessibilityIgnoresInvertColors />
        {plain && (
          <View style={[styles.tileWords, { top: Math.round(w * pic.ratio * plain.at) }]}>
            <Text style={[styles.tileName, { fontSize: w * 0.15, lineHeight: w * 0.17 }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>
              {title}
            </Text>
            {subtitle && count === 4 && id === 'call' ? (
              <Text style={[styles.tileName, styles.tileUnder, { fontSize: w * 0.092, lineHeight: w * 0.12 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        )}
      </Pressable>
    );
  // Only the call tile (one of four) has a subtitle: where it shows, every tile keeps that line, so the art stays level.
  const subRow = w >= 88 && count === 4;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title} style={({ pressed }) => pressed && { opacity: 0.85 }}>
      <LinearGradient colors={fill} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={[styles.tile, { width: w, height: Math.max(Math.round(w * 1.12) + (subRow ? 8 : 0), 88), boxShadow: `0 6px 16px ${fill[1]}66` }]}>
        <LinearGradient colors={['rgba(255,255,255,0.42)', 'rgba(255,255,255,0)']} style={styles.tileGloss} pointerEvents="none" />
        <View style={styles.tileArt}>
          <TileArt id={id} emoji={emoji} size={Math.min(40, w * 0.42)} />
        </View>
        <Text style={styles.tileTitle} numberOfLines={2}>
          {title}
        </Text>
        {subRow ? (
          <Text style={styles.tileSub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
            {subtitle ?? ' '}
          </Text>
        ) : null}
      </LinearGradient>
    </Pressable>
  );
}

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
const UserRow = memo(function UserRow({
  user,
  me,
  charm,
  distance,
  greeted,
  onGreet,
  isFollowing,
  onToggleFollow,
}: {
  user: User;
  me: User;
  charm: number;
  distance: string | null;
  greeted: boolean;
  onGreet: (user: User) => void;
  isFollowing: boolean;
  onToggleFollow: (id: string) => void;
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
        <Pressable onPress={() => onToggleFollow(user.id)} hitSlop={6} style={[styles.followBtn, isFollowing && styles.followOn]} accessibilityRole="button" accessibilityLabel={isFollowing ? `${user.name}, takiptesin. Takibi bırak` : `${user.name} kişisini takip et`}>
          <Ionicons name={isFollowing ? 'heart' : 'heart-outline'} size={15} color={isFollowing ? glass.pink : glass.ink} />
          <Text style={[styles.followText, isFollowing && { color: glass.deep }]}>{isFollowing ? 'Takipte' : 'Takip et'}</Text>
        </Pressable>
      </View>
    </Pressable>
    </StillRow>
  );
});

function PromoCard() {
  const room = roomById(DISCOVER_PROMO.roomId);
  const styles = useStyles();
  const { tone } = useTheme();
  return (
    <Pressable style={styles.promoWrap} onPress={() => router.push(`/oda/${room.id}`)}>
      <LinearGradient colors={['rgba(255,101,118,0.22)', inTone(tone, 'rgba(255,95,162,0.22)')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.promo}>
        <View style={styles.promoTop}>
          <Photo uri={room.cover} kind="cover" seed={room.id} style={styles.promoCover} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.promoTitle} numberOfLines={1}>
              {room.title}
            </Text>
            <Text style={styles.promoSub}>{DISCOVER_PROMO.waiting} kişi seni bekliyor</Text>
          </View>
          <View style={styles.goBtn}>
            <Text style={styles.goText}>GİT</Text>
          </View>
        </View>
        <View style={styles.promoAvatars}>
          {DISCOVER_PROMO.avatarIds.map((id) => (
            <Photo key={id} uri={userById(id).avatar} kind="face" style={styles.promoAvatar} />
          ))}
        </View>
      </LinearGradient>
    </Pressable>
  );
}

function FilterSheet({
  visible,
  filters,
  onChange,
  onClose,
}: {
  visible: boolean;
  filters: Filters;
  onChange: (f: Filters) => void;
  onClose: () => void;
}) {
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => onChange({ ...filters, [k]: v });
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      {/* Above the system navigation bar too (edge-to-edge Android draws the sheet under it). */}
      <View style={[styles.sheet, { paddingBottom: Math.max(34, insets.bottom + 8) }]}>
        <Text style={styles.sheetTitle}>Dünya</Text>

        <Text style={styles.sheetLabel}>Hangi ülkeden kişiler görünsün?</Text>
        <View style={styles.optionWrap}>
          {COUNTRIES.map((c) => (
            <Pressable key={c.code} onPress={() => set('country', c.code)} style={[styles.option, styles.optionRow, filters.country === c.code && styles.optionActive]}>
              <Art name={countryArt(c.code)} size={16} />
              <Text style={[styles.optionText, filters.country === c.code && { color: colors.text }]}>{c.name}</Text>
            </Pressable>
          ))}
        </View>

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
          <Button variant="tonal" title="Sıfırla" onPress={() => onChange(DEFAULT_FILTERS)} style={{ flex: 1 }} />
          <Button title="Tamam" onPress={onClose} style={{ flex: 1 }} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ glass, colors, lift, dark, edge }) => ({
  // The greeting on a pink glass bar: the waving hand in its own circle, the hearts on the right.
  greetBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 8,
    height: 52,
    borderRadius: 26,
    paddingLeft: 7,
    paddingRight: 14,
    borderWidth: 1.5,
    borderColor: dark ? glass.rim : 'rgba(255,255,255,0.95)',
    overflow: 'hidden',
    boxShadow: dark ? glass.shadow : '0 6px 16px rgba(226,120,170,0.28)',
  },
  // The glass's light: a wide pale sweep over the bar's right half.
  greetSweep: { position: 'absolute', right: -40, top: -70, width: 260, height: 120, borderRadius: 130, backgroundColor: dark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.38)' },
  greetHand: { width: 40, height: 40, borderRadius: 20, backgroundColor: dark ? glass.tint : '#F9D1E2', alignItems: 'center', justifyContent: 'center' },
  greet: { flex: 1, color: dark ? glass.ink : '#8C1D57', fontSize: 18, fontFamily: fonts.displayBold, letterSpacing: -0.3 },
  greetHearts: { flexDirection: 'row', alignItems: 'flex-start', width: 38, height: 34 },
  greetHeartBig: { position: 'absolute', left: 0, bottom: 0 },
  greetHeartSmall: { position: 'absolute', right: 0, top: 0 },
  tiles: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  tile: { borderRadius: 20, paddingHorizontal: 3, paddingVertical: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'flex-end', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.55)' },
  tileGloss: { position: 'absolute', left: 0, right: 0, top: 0, height: '48%' },
  tileArt: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tileArtRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  tileWifi: { position: 'absolute', right: -8, top: -8 },
  // White on the coloured tile; a soft shadow keeps it readable on the light end of each gradient. Two lines tall
  // (at the largest text too) on every tile, so a one-line title leaves its art level with the others'.
  tileTitle: { color: '#fff', fontFamily: fonts.display, fontSize: 13, lineHeight: 16, minHeight: 37, textAlign: 'center', textAlignVertical: 'center', textShadowColor: 'rgba(0,0,0,0.25)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  tileWords: { position: 'absolute', left: 4, right: 4, bottom: 5, alignItems: 'center', justifyContent: 'center', gap: 1 },
  tileName: { color: '#fff', fontWeight: '800', textAlign: 'center' },
  tileUnder: { fontWeight: '500' },
  tileSub: { color: 'rgba(255,255,255,0.92)', fontSize: 10, textAlign: 'center' },
  tabsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 8,
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 4,
    backgroundColor: dark ? glass.fill : 'rgba(255,240,247,0.97)',
    borderWidth: 1.5,
    borderColor: glass.rim,
    boxShadow: dark ? glass.shadow : '0 0 14px rgba(255,120,190,0.28)',
  },
  tabs: { gap: 2, alignItems: 'center' },
  tabItem: { alignItems: 'center', paddingHorizontal: 10, paddingTop: 5, paddingBottom: 4, borderRadius: 18 },
  tabItemOn: { backgroundColor: glass.tint },
  tab: { color: glass.plum, fontSize: 13, fontWeight: '600' },
  tabActive: { color: glass.deep, fontSize: 14, fontWeight: '800' },
  underline: { height: 3, borderRadius: 2, backgroundColor: glass.pink, marginTop: 2, width: 26 },
  tabFade: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 22 },
  tabSep: { width: 1, height: 22, backgroundColor: glass.line, marginHorizontal: 2 },
  iconBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  filterDot: { position: 'absolute', top: 2, right: 0, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  activeFilters: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 4, backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, ...lift },
  activeText: { flex: 1, color: colors.text, fontSize: 12 },
  cityRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 16, marginTop: 4 },
  cityText: { flex: 1, color: colors.textDim, fontSize: 12 },
  optIn: { alignItems: 'center', gap: 10, padding: 24, marginTop: 20 },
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
  promoWrap: { marginHorizontal: 16, marginVertical: 10 },
  promo: { borderRadius: 20, padding: 14, gap: 12, borderWidth: 1, borderColor: colors.border },
  promoTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  promoCover: { width: 46, height: 46, borderRadius: 10, backgroundColor: colors.cardAlt },
  promoTitle: { color: colors.gold, fontWeight: '900', fontSize: 15, letterSpacing: 1 },
  promoSub: { color: colors.pink, fontSize: 15, fontWeight: '600' },
  promoAvatars: { flexDirection: 'row', justifyContent: 'space-between' },
  promoAvatar: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: colors.pink, backgroundColor: colors.cardAlt },
  goBtn: { alignSelf: 'flex-start', backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 7 },
  goText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  backdrop: { flex: 1, backgroundColor: SCRIM },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, paddingBottom: 34, gap: 10, ...edge.sheet },
  sheetTitle: { color: colors.text, fontWeight: '800', fontSize: 17, textAlign: 'center' },
  sheetLabel: { color: colors.textDim, fontWeight: '700', fontSize: 12, marginTop: 4 },
  optionWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { backgroundColor: colors.cardAlt, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: 'transparent' },
  optionActive: { borderColor: colors.primaryText, backgroundColor: dark ? 'rgba(255,95,162,0.18)' : 'rgba(208,46,120,0.11)' },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  optionText: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
}));
