// Dans Pisti's songs (a server room's owner, admins and DJs): a ready-made song opens the room's floor, round and round
// (server/api/music.mjs `dance`), and another one keeps it open. What each level takes is shown, so the person knows
// what they invite the room to; everyone else just sees the floor (components/room/dance-floor).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native';

import { useSheetBottom } from '@/components/room/parts';
import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { danceNumber, type Dance, type DanceMenu, type ReadyTrack } from '@/lib/dance-core';
import { message } from '@/lib/live';
import { danceMenu } from '@/lib/live/dance';
import { mmss, roomMusicAction, type MusicAction } from '@/lib/live/music';
import { useSheetMax } from '@/lib/sheet-space';
import { SCRIM, makeStyles, radius, space, useTheme } from '@/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The server room's id. */
  room: string;
  /** The floor now; null: closed. */
  dance: Dance | null;
  /** The ready-made song playing now (its title; the room's row has no song id). */
  playing: string | null;
  /** The room watches YouTube: no floor over it. */
  video: boolean;
  /** Said in the room chat after an action of mine. */
  onDone?: (text: string) => void;
};

/** A song's pace in words; the number says little to most people. */
const pace = (bpm: number) => (bpm >= 125 ? 'Hızlı' : bpm >= 108 ? 'Orta' : 'Ağır');

export function DanceSheet({ visible, onClose, room, dance, playing, video, onDone }: Props) {
  const s = useStyles();
  const t = useTheme();
  const paddingBottom = useSheetBottom();
  const maxHeight = useSheetMax(0.82);
  const [menu, setMenu] = useState<DanceMenu | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let on = true;
    danceMenu()
      .then((m) => {
        if (!on) return;
        setMenu(m);
        setError(null);
      })
      .catch((e) => on && setError(message(e)));
    return () => {
      on = false;
    };
  }, [visible]);

  const act = (what: string, body: MusicAction, done: string) => {
    if (busy) return;
    setBusy(what);
    roomMusicAction(room, body)
      .then(() => {
        onDone?.(done);
        onClose();
      })
      .catch((e) => showAlert('Dans Pisti değişmedi', message(e)))
      .finally(() => setBusy(null));
  };
  const open = (x: ReadyTrack) => act(x.id, { action: 'dance', track: x.id }, dance ? `🕺 Pistte şimdi: ${x.title}` : `🕺 Dans Pisti açıldı: ${x.title}`);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Kapat" />
      <View style={[s.sheet, { maxHeight, paddingBottom }]}>
        <View style={s.grip} />
        <View style={s.head}>
          <View style={{ flex: 1 }}>
            <Text style={s.title} accessibilityRole="header">
              🕺 Dans Pisti
            </Text>
            <Text style={s.sub}>Bir müzik seç, karakterler dans etsin. Hediye geldikçe seviye yükselir.</Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Kapat" accessibilityRole="button">
            <Ionicons name="close" size={22} color={t.colors.textDim} />
          </Pressable>
        </View>

        {menu && menu.levels.length > 1 && (
          <View style={s.levels}>
            {menu.levels.map((l) => {
              const on = !!dance && dance.level >= l.level;
              return (
                <View key={l.level} style={[s.level, on && s.levelOn]} accessible accessibilityLabel={l.level === 1 ? 'Birinci seviye: açılış, ücretsiz' : `${l.level}. seviye: ${danceNumber(l.coins)} jetonluk hediye`}>
                  <Text style={[s.levelNo, on && s.levelNoOn]}>{l.level}</Text>
                  <Text style={[s.levelCoins, on && s.levelNoOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                    {l.level === 1 ? 'Ücretsiz' : danceNumber(l.coins)}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
        {menu && menu.levels.length > 1 && <Text style={s.note}>Sayılar, pist açıkken odada atılan hediyelerin jetonu. {menu.dropMinutes} dakika hediye gelmezse pist bir seviye iner.</Text>}
        {video && <Text style={s.warn}>YouTube ekranı açıkken pist açılmaz. Önce YouTube’u kapat.</Text>}

        <ScrollView style={s.rows} contentContainerStyle={{ paddingBottom: space.sm }} showsVerticalScrollIndicator={false}>
          {!menu && !error && <ActivityIndicator color={t.semantic.actionText} style={{ marginVertical: space.lg }} />}
          {!menu && error && <Text style={s.empty}>{error}</Text>}
          {menu && !menu.on && <Text style={s.empty}>Dans Pisti şu an kapalı.</Text>}
          {menu?.on &&
            menu.tracks.map((x) => {
              const on = !!dance && playing === x.title;
              return (
                <Pressable
                  key={x.id}
                  style={({ pressed }) => [s.row, on && s.rowOn, pressed && s.rowPressed]}
                  onPress={() => open(x)}
                  disabled={!!busy || video || on}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${x.title}, ${pace(x.bpm)}, ${mmss(x.seconds)}${on ? ', pistte çalıyor' : ''}`}
                >
                  <View style={[s.disc, on && s.discOn]}>
                    <Ionicons name={on ? 'volume-high' : 'musical-note'} size={18} color={on ? t.semantic.actionInk : t.semantic.actionText} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.rowTitle, on && s.rowTitleOn]} numberOfLines={1}>
                      {x.title}
                    </Text>
                    <Text style={s.rowSub} numberOfLines={1}>
                      {[pace(x.bpm), mmss(x.seconds), x.artist].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  {busy === x.id ? <ActivityIndicator size="small" color={t.semantic.actionText} /> : !on && <Ionicons name="play-circle" size={28} color={video ? t.colors.textDim : t.semantic.actionText} />}
                </Pressable>
              );
            })}
        </ScrollView>

        {dance && (
          <Pressable style={s.close} onPress={() => act('stop', { action: 'stop' }, '🕺 Dans Pisti kapandı')} disabled={!!busy} accessibilityRole="button">
            {busy === 'stop' ? <ActivityIndicator size="small" color={t.semantic.tonalText} /> : <Text style={s.closeText}>Pisti kapat</Text>}
          </Pressable>
        )}
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors, semantic, surface, edge, ink }) => ({
  scrim: { flex: 1, backgroundColor: SCRIM },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingHorizontal: space.lg, paddingTop: space.sm, ...edge.sheet },
  grip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: ink(0.18), marginBottom: space.sm },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, marginBottom: space.md },
  title: { color: colors.text, fontSize: 17, fontWeight: '800' },
  sub: { color: colors.textDim, fontSize: 12, marginTop: 2, lineHeight: 17 },
  levels: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  level: { flex: 1, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 2, borderRadius: radius.md, backgroundColor: ink(0.05) },
  levelOn: { backgroundColor: semantic.action },
  levelNo: { color: colors.text, fontSize: 16, fontWeight: '800' },
  levelNoOn: { color: semantic.actionInk },
  levelCoins: { color: colors.textDim, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { color: colors.textDim, fontSize: 11, lineHeight: 16, marginBottom: space.sm },
  warn: { color: semantic.danger, fontSize: 12, fontWeight: '600', marginBottom: space.sm },
  rows: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 9, paddingHorizontal: space.sm, borderRadius: radius.md },
  rowOn: { backgroundColor: semantic.tonal },
  rowPressed: { backgroundColor: surface.pressed },
  disc: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.tonal },
  discOn: { backgroundColor: semantic.action },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  rowTitleOn: { color: semantic.actionText },
  rowSub: { color: colors.textDim, fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  empty: { color: colors.textDim, fontSize: 13, textAlign: 'center', paddingVertical: space.lg },
  close: { height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.tonal, marginTop: space.sm },
  closeText: { color: semantic.tonalText, fontSize: 14, fontWeight: '700' },
}));
