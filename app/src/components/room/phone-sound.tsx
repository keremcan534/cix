// Telefon sesi (lib/live/phone-sound, docs/TELEFON_SESI.md): what another app plays on this phone goes to the room. Its
// row in the music sheet and its page there (components/room/room-music), and the bar every phone in the room shows
// while someone's phone is heard. On Android 10 and newer builds only: elsewhere the row isn't there, the bar is.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Switch } from '@/components/luxe-switch';
import { VolumeSlider } from '@/components/room/volume-slider';
import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { message, myServerId } from '@/lib/live';
import { djLiveGet, type DjLiveInfo } from '@/lib/live/dj-live';
import { START_TEXT, endText, quietWatch } from '@/lib/live/phone-sound';
import { phoneSound, usePhoneSound } from '@/lib/phone-sound';
import { setSpeakerMusic } from '@/lib/room-session';
import { makeStyles, radius, space, useTheme } from '@/theme';
import { phoneSoundAvailable, phoneSoundLevel } from '../../../modules/similar-phone-sound';

type Mic = { seated: boolean; on: boolean; open: () => void };

/** The last thing the server said about it, so the row doesn't come and go each time the sheet opens. */
let openNow = true;

/** What the server says now; read again when it starts or ends here. */
function useInfo(room: string, on: boolean) {
  const [info, setInfo] = useState<DjLiveInfo | null>(null);
  useEffect(() => {
    let live = true;
    djLiveGet(room)
      .then((x) => {
        openNow = x.phone.open;
        if (live) setInfo(x);
      })
      // Not read: starting asks the server anyway and says why not.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [room, on]);
  return info;
}

/** The music sheet's row: opens the page; with a stop on it while the sound goes. For who may play music here. */
export function PhoneSoundRow({ room, onOpen }: { room: string; onOpen: () => void }) {
  if (!phoneSoundAvailable()) return null;
  return <Row room={room} onOpen={onOpen} />;
}

function Row({ room, onOpen }: { room: string; onOpen: () => void }) {
  const s = useStyles();
  const t = useTheme();
  const { on } = usePhoneSound();
  const info = useInfo(room, on);
  if (!on && !(info ? info.phone.open : openNow)) return null;
  return (
    <Pressable style={[s.row, on && s.rowOn]} onPress={onOpen} accessibilityRole="button">
      <Ionicons name="phone-portrait-outline" size={18} color={on ? t.semantic.actionText : t.colors.text} />
      <Text style={[s.rowText, on && s.rowTextOn]} numberOfLines={1}>
        {on ? 'Telefonunun sesi odaya gidiyor' : 'Telefonunda çalanı odaya ver'}
      </Text>
      {on ? (
        <Pressable style={s.rowStop} onPress={phoneSound.stop} hitSlop={8} accessibilityRole="button" accessibilityLabel="Telefon sesini durdur">
          <Text style={s.rowStopText}>Durdur</Text>
        </Pressable>
      ) : (
        <Ionicons name="chevron-forward" size={16} color={t.colors.textDim} />
      )}
    </Pressable>
  );
}

/** Nothing has come from the phone for a while: no app plays, or it doesn't give its sound. */
function useQuiet(on: boolean) {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (!on) return;
    const watch = quietWatch(Date.now());
    const id = setInterval(() => setQuiet(watch(phoneSoundLevel(), Date.now())), 1000);
    return () => {
      clearInterval(id);
      setQuiet(false);
    };
  }, [on]);
  return quiet;
}

const STEPS = [
  'Başlat’a bas. Android ekran paylaşma izni sorar, onayla. Ekranın görülmez; odaya yalnızca ses gider.',
  'YouTube gibi bir uygulamada müziği aç. Oda arkada açık kalır.',
  'Bitince buradan ya da bildirimden durdur.',
];
const NOTES = [
  'Telefonda çalan başka videolar ve sesler de odaya gider.',
  'Mikrofonunu kapatırsan müzik de durur.',
  'Chrome gibi bazı uygulamalar sesini vermez; onlarda odaya ses gitmez.',
  'Kulaklık takarsan ses odaya daha temiz gider.',
];

/** The music sheet's page. */
export function PhoneSoundView({ room, mic, onBack, onClose, onDone }: { room: string; mic: Mic; onBack: () => void; onClose: () => void; onDone?: (text: string) => void }) {
  const s = useStyles();
  const t = useTheme();
  const st = usePhoneSound();
  const info = useInfo(room, st.on);
  const quiet = useQuiet(st.on);
  const others = (info?.live ?? []).filter((p) => p.id !== myServerId()).map((p) => p.name);

  const start = async () => {
    if (st.starting) return;
    if (!mic.seated) return showAlert('Önce mikrofona çık', 'Telefonunun sesi mikrofonundan gider. Bir mikrofona otur, sonra başlat.');
    try {
      const r = await phoneSound.start(room, {
        title: 'Telefonunun sesi odaya gidiyor',
        text: 'Telefonda çalanı odadakiler duyuyor.',
        stop: 'Durdur',
        channel: 'Telefon sesi',
      });
      const why = START_TEXT[r];
      if (why) return showAlert('Telefon sesi açılmadı', why);
      if (r !== 'on') return;
      setSpeakerMusic(false);
      onDone?.('📱 Telefonunun sesi odaya gidiyor');
    } catch (e) {
      showAlert('Telefon sesi açılmadı', message(e));
    }
  };

  const off = st.on && !mic.on;
  const status = off ? 'Mikrofonun kapalı, odaya ses gitmiyor.' : quiet ? 'Şu an telefondan ses gelmiyor. Bir uygulamada müzik aç; açıksa o uygulama sesini vermiyor.' : 'Odadakiler telefonunda çalanı duyuyor.';
  return (
    <>
      <View style={s.head}>
        <Pressable onPress={onBack} hitSlop={10} accessibilityRole="button" accessibilityLabel="Çalma listesine dön">
          <Ionicons name="chevron-back" size={22} color={t.colors.text} />
        </Pressable>
        <Text style={s.title} accessibilityRole="header">
          Telefon sesi
        </Text>
        <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Kapat" accessibilityRole="button">
          <Ionicons name="close" size={22} color={t.colors.textDim} />
        </Pressable>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: space.md, paddingBottom: space.md }}>
        {st.on ? (
          <>
            <View style={s.status}>
              <Ionicons name={off ? 'mic-off' : quiet ? 'volume-mute' : 'radio'} size={18} color={off || quiet ? t.colors.textDim : t.semantic.actionText} />
              <Text style={s.statusText}>{status}</Text>
              {off && (
                <Pressable style={s.pill} onPress={mic.open} hitSlop={8} accessibilityRole="button">
                  <Text style={s.pillText}>Mikrofonu aç</Text>
                </Pressable>
              )}
            </View>
            <View style={s.line}>
              <Text style={s.label}>Odaya giden ses</Text>
              <VolumeSlider value={st.volume} onChange={phoneSound.setVolume} label="Telefonunun odaya giden sesi" />
            </View>
            <View style={s.line}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Sesim de gitsin</Text>
                <Text style={s.dim}>Kapatırsan odaya yalnızca telefonda çalan gider.</Text>
              </View>
              <Switch value={st.voice} onValueChange={phoneSound.setVoice} accessibilityLabel="Sesim de gitsin" />
            </View>
          </>
        ) : (
          <>
            <Text style={s.lead}>Telefonunda ne çalıyorsa odadakiler de duyar.</Text>
            {STEPS.map((x, i) => (
              <View key={x} style={s.step}>
                <Text style={s.stepNo}>{i + 1}</Text>
                <Text style={s.stepText}>{x}</Text>
              </View>
            ))}
            {!!others.length && <Text style={s.dim}>Şu an çalan: {others.join(', ')}. O durunca başlatabilirsin.</Text>}
          </>
        )}
        <View style={s.notes}>
          {NOTES.map((x) => (
            <Text key={x} style={s.dim}>
              • {x}
            </Text>
          ))}
        </View>
      </ScrollView>

      <Pressable style={[s.main, st.on && s.mainStop]} onPress={st.on ? phoneSound.stop : start} disabled={st.starting} accessibilityRole="button">
        {st.starting ? (
          <ActivityIndicator size="small" color={t.semantic.actionInk} />
        ) : (
          <Text style={[s.mainText, st.on && s.mainStopText]}>{st.on ? 'Durdur' : 'Başlat'}</Text>
        )}
      </Pressable>
    </>
  );
}

/** Says in the room's chat, to me alone, that it has ended and why. */
export function usePhoneSoundEnd(tell: (text: string) => void) {
  const st = usePhoneSound();
  const was = useRef(st.on);
  const to = useRef(tell);
  useEffect(() => {
    to.current = tell;
  });
  useEffect(() => {
    if (was.current && !st.on) endText(st).forEach((x) => to.current(x));
    was.current = st.on;
  }, [st]);
}

/** Every phone in the room: whose phone is heard now; mine opens its page. */
export function PhoneSoundBar({ names, me, micOn, onOpen }: { names: string[]; me: boolean; micOn: boolean; onOpen: () => void }) {
  const s = useStyles();
  if (!names.length && !me) return null;
  const text = me ? (micOn ? 'Telefonunun sesi odaya gidiyor' : 'Mikrofonun kapalı, telefonunun sesi gitmiyor') : `${names.join(', ')} telefonundan çalıyor`;
  return (
    <Pressable style={s.bar} onPress={onOpen} disabled={!me} accessibilityRole={me ? 'button' : 'text'} accessibilityLabel={text}>
      <Ionicons name={me && !micOn ? 'mic-off' : 'phone-portrait-outline'} size={14} color="#fff" />
      <Text style={s.barText} numberOfLines={1}>
        {text}
      </Text>
      {me && <Ionicons name="chevron-forward" size={14} color="#fff" />}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, semantic, ink }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, height: 40, paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: ink(0.06), marginBottom: space.sm },
  rowOn: { backgroundColor: semantic.tonal },
  rowText: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '600' },
  rowTextOn: { color: semantic.tonalText, fontWeight: '700' },
  rowStop: { paddingHorizontal: space.md, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: ink(0.12) },
  rowStopText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md, minHeight: 32 },
  title: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '800' },
  lead: { color: colors.text, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  step: { flexDirection: 'row', gap: space.md },
  stepNo: { width: 22, height: 22, borderRadius: 11, backgroundColor: semantic.tonal, color: semantic.tonalText, fontSize: 12, fontWeight: '800', textAlign: 'center', lineHeight: 22, overflow: 'hidden' },
  stepText: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 19 },
  notes: { gap: 4, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderColor: ink(0.12) },
  dim: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: ink(0.06) },
  statusText: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  pill: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: semantic.tonal },
  pillText: { color: semantic.tonalText, fontSize: 12, fontWeight: '700' },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 40 },
  label: { color: colors.text, fontSize: 13, fontWeight: '600' },
  main: { height: 46, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.action, marginTop: space.sm },
  mainText: { color: semantic.actionInk, fontSize: 15, fontWeight: '800' },
  mainStop: { backgroundColor: ink(0.08) },
  mainStopText: { color: semantic.danger },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 12, marginTop: 4, backgroundColor: 'rgba(124,58,237,0.55)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  barText: { color: '#fff', fontSize: 12, fontWeight: '700', flex: 1 },
}));
