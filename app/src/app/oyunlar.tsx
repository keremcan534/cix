import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BreakoutCard, FloatIcon, GlossButton } from '@/components/fx/float';
import { SCENES } from '@/components/fx/scenes';
import { Backdrop, DepthCard, glassChipOf } from '@/components/fx/surface';
import { icon3dSourceFor } from '@/components/Icon3D';
import { Text } from '@/components/text';
import { Header } from '@/components/ui';
import type { ApiGame } from '@/lib/api-games-core';
import { useApiGames, useGamesOn } from '@/lib/live/api-games';
import { useApp } from '@/store';
import { fonts, makeStyles, useTheme } from '@/theme';

/**
 * Profil › Oyun merkezi (owners, 12 Dec 2026: "eskisini getir", only its look, none of the old games): the old Oyun
 * Merkezi's sea backdrop, pill tabs, lit cards with the icon breaking out over the edge and the gold Oyna button, its
 * shelves now the providers' categories. The games are the server's (TingU, lib/live/api-games); each opens full
 * screen (app/oyun). Only while the server has the games on (Canlı ayarlar › Oyunlar); off, this address says so.
 */

/** Shelves in the order shown, by the server's categories (server/api/game-provider-rules.mjs CATEGORIES). */
const SHELVES: { id: string; title: string; tab: string; hue: string }[] = [
  { id: 'slot', title: 'Makaralı oyunlar', tab: 'Makara', hue: '#F6BD60' },
  { id: 'masa', title: 'Masa oyunları', tab: 'Masa', hue: '#FF5FA2' },
  { id: 'kart', title: 'Kart oyunları', tab: 'Kart', hue: '#7C9CFF' },
  { id: 'crash', title: 'Crash', tab: 'Crash', hue: '#FF8E5A' },
  { id: 'arcade', title: 'Aksiyon', tab: 'Aksiyon', hue: '#3DD6C4' },
  { id: 'bulmaca', title: 'Bulmaca', tab: 'Bulmaca', hue: '#B98BFF' },
  { id: 'spor', title: 'Spor', tab: 'Spor', hue: '#5BD67A' },
  { id: 'diger', title: 'Diğer oyunlar', tab: 'Diğer', hue: '#C7D2E5' },
];
const shelfOf = (g: ApiGame) => SHELVES.find((s) => s.id === g.category) ?? SHELVES[SHELVES.length - 1];
const fmt = (n: number) => n.toLocaleString('tr-TR');

export default function GameCenterScreen() {
  const t = useTheme();
  const s = useStyles();
  const narrow = useWindowDimensions().width < 380;
  const { coins, wealthLevel } = useApp();
  const games = useApiGames();
  // Shown only to someone the server lists games for (below Cömertlik Lv.10 none, but for admins, Coins Bank and
  // approved agency owners: owners, 12 Dec 2026); an old link lands on the plain "closed" line, nothing else.
  const gamesOn = useGamesOn();
  const on = gamesOn && games.games.length > 0;
  // The screen doesn't open for anyone else (owners, 12 Dec 2026: "oyun merkezi de açık olmasın cömertlik 10 değilse"):
  // it reads the server's list once, and with none for me (or the games off) it leaves at once, showing nothing.
  const [checked, setChecked] = useState(false);
  const refresh = games.refresh;
  useEffect(() => {
    let alive = true;
    void (gamesOn ? refresh(true) : Promise.resolve()).then(() => alive && setChecked(true));
    return () => {
      alive = false;
    };
  }, [gamesOn, refresh]);
  useEffect(() => {
    if (!checked || on) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [checked, on]);
  const [tab, setTab] = useState<string>('all');
  const [pulling, setPulling] = useState(false);
  const pull = useCallback(async () => {
    setPulling(true);
    await games.refresh(true);
    setPulling(false);
  }, [games]);

  const shelves = SHELVES.map((shelf) => ({ shelf, games: games.games.filter((g) => shelfOf(g).id === shelf.id) })).filter((x) => x.games.length > 0);
  // A tab for each shelf with games, after Tümü; a tab whose games went away falls back to Tümü.
  const current = tab === 'all' || shelves.some((x) => x.shelf.id === tab) ? tab : 'all';
  const shown = current === 'all' ? shelves : shelves.filter((x) => x.shelf.id === current);
  const open = (g: ApiGame) => router.push({ pathname: '/oyun', params: { id: g.id } });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <Backdrop scene={SCENES.games} />
      <Header title="Oyun Merkezi" />
      {on && shelves.length > 1 && (
        // The gap around the strip is the ScrollView's own: a margin on its content isn't measured on Android, and the
        // strip's bottom (the tabs' letters) was cut by it (owners, 15 Dec 2026).
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabsBar} contentContainerStyle={s.tabs}>
          {[{ id: 'all', label: 'Tümü' }, ...shelves.map((x) => ({ id: x.shelf.id, label: x.shelf.tab }))].map((k) => (
            <Pressable key={k.id} onPress={() => setTab(k.id)} style={[s.tab, current === k.id && s.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: current === k.id }}>
              <Text style={[s.tabText, current === k.id && { color: t.semantic.actionInk }]}>{k.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 90 }} refreshControl={on ? <RefreshControl refreshing={pulling} onRefresh={() => void pull()} /> : undefined}>
        {!on ? null : (
          <>
            <DepthCard style={s.banner}>
              <FloatIcon source={icon3dSourceFor('👑')} size={36} hue={t.semantic.money} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.bannerTitle}>🪙 {fmt(coins)}</Text>
                <Text style={s.dim}>Cömertlik Lv.{wealthLevel} · hediye jetonlarınla oynanır</Text>
              </View>
              <Pressable onPress={() => router.push('/cuzdan')} accessibilityRole="button" accessibilityLabel="Jeton yükle">
                <GlossButton label="Jeton yükle" tone="money" small />
              </Pressable>
            </DepthCard>
            {shown.map(({ shelf, games: list }, k) => (
              <View key={shelf.id} style={{ gap: 2 }}>
                <Text style={s.section}>{shelf.title}</Text>
                <View style={s.grid}>
                  {list.map((g, i) => {
                    // The first game leads the hall; an odd one out at the end of a shelf takes the whole row.
                    const featured = k === 0 && i === 0;
                    const paired = list.length - (k === 0 ? 1 : 0);
                    const wide = featured || (i === list.length - 1 && paired % 2 === 1);
                    return (
                      <View key={g.id} style={wide ? s.full : s.half}>
                        <BreakoutCard
                          icon={g.icon ? { source: { uri: g.icon } } : { emoji: '🎮' }}
                          hue={shelf.hue}
                          iconSize={featured ? 100 : 76}
                          featured={featured}
                          delay={i * 300}
                          label={g.locked ? `${g.name}, Cömertlik Lv.${g.needLevel} ile açılır` : `${g.name} aç`}
                          onPress={() => open(g)}
                        >
                          <Text style={[featured ? s.heroName : s.name, narrow && !featured && s.nameNarrow]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                            {g.name}
                          </Text>
                          <Text style={s.dim} numberOfLines={1}>
                            {shelf.tab}
                            {g.orientation === 'landscape' ? ' · yatay ekran' : ''}
                          </Text>
                          <GlossButton
                            label={g.locked ? (featured ? `Cömertlik Lv.${g.needLevel}` : `Lv.${g.needLevel}`) : 'Oyna'}
                            tone={g.locked ? 'locked' : 'money'}
                            small={!featured}
                            icon={g.locked && <Ionicons name="lock-closed" size={12} color={t.dark ? '#C7D2E5' : t.colors.textDim} />}
                          />
                        </BreakoutCard>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  tabsBar: { flexGrow: 0, flexShrink: 0, marginVertical: 6 },
  tabs: { flexDirection: 'row', gap: 4, marginHorizontal: 16, padding: 4, borderRadius: 999, ...glassChipOf(t) },
  tab: { borderRadius: 999, paddingVertical: 7, paddingHorizontal: 14, alignItems: 'center' },
  tabOn: { backgroundColor: t.semantic.action, boxShadow: '0 3px 12px rgba(255,95,162,0.4)' },
  tabText: { color: t.colors.textDim, fontFamily: fonts.displayBold, fontSize: 13, lineHeight: 18 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, paddingLeft: 18 },
  bannerTitle: { color: t.colors.text, fontFamily: fonts.display, fontSize: 18, lineHeight: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  half: { width: '48.5%' },
  full: { width: '100%' },
  name: { color: t.colors.text, fontFamily: fonts.display, fontSize: 17, lineHeight: 22 },
  nameNarrow: { fontSize: 15.5 },
  heroName: { color: t.colors.text, fontFamily: fonts.display, fontSize: 24, lineHeight: 30 },
  section: { color: t.colors.text, fontFamily: fonts.display, fontSize: 18, lineHeight: 24, marginTop: 4 },
  dim: { color: t.colors.textDim, fontSize: 12, lineHeight: 17, flexShrink: 1 },
}));
