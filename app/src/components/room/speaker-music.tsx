// "Hoparlörden çalanı duyur" (docs/TELEFON_SESI.md): the music sheet's switch that lets my mic hear what another app plays
// on this phone's speaker. No permission window, unlike Telefon sesi above it; the sound goes through the air, so it is
// less clean and my voice goes without noise cleaning. For this stay on the mic only (lib/room-session setSpeakerMusic).
// Android builds with the mic's newer part only: iPhones and older apps don't show it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, View } from 'react-native';

import { Switch } from '@/components/luxe-switch';
import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { usePhoneSound } from '@/lib/phone-sound';
import { setSpeakerMusic, useRoomSession } from '@/lib/room-session';
import { makeStyles, radius, space, useTheme } from '@/theme';
import { plainMicAvailable } from '../../../modules/similar-denoise';

type Props = { mic: { seated: boolean; on: boolean; open: () => void }; onDone?: (text: string) => void };

export function SpeakerMusicRow(props: Props) {
  // While the phone's own sound goes to the room, the mic is part of its mixer: the switch would do nothing.
  const phone = usePhoneSound();
  return plainMicAvailable() && !phone.on ? <Row {...props} /> : null;
}

function Row({ mic, onDone }: Props) {
  const s = useStyles();
  const t = useTheme();
  const on = useRoomSession().session?.speakerMusic ?? false;
  const change = (next: boolean) => {
    if (next && !mic.seated) return showAlert('Önce mikrofona çık', 'Müzik odaya mikrofonundan gider. Bir mikrofona otur, sonra aç.');
    setSpeakerMusic(next);
    if (next && !mic.on) mic.open();
    onDone?.(next ? '🔊 Hoparlöründen çalan müzik artık odaya gidiyor' : 'Hoparlöründen çalan müzik artık odaya gitmiyor');
  };
  return (
    <Pressable style={[s.row, on && s.rowOn]} onPress={() => change(!on)} accessible={false}>
      <Ionicons name="volume-high-outline" size={18} color={on ? t.semantic.actionText : t.colors.text} />
      <View style={s.words}>
        <Text style={[s.text, on && s.textOn]} numberOfLines={1}>
          Hoparlörden çalanı duyur
        </Text>
        {on && <Text style={s.hint}>{mic.on ? 'Müziği bu telefonun hoparlöründen aç. Kulaklık takılıyken gitmez.' : 'Mikrofonun kapalı, odaya müzik gitmiyor.'}</Text>}
      </View>
      <Switch value={on} onValueChange={change} accessibilityLabel="Hoparlörden çalanı duyur" />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, semantic, ink }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: ink(0.06), marginBottom: space.sm },
  rowOn: { backgroundColor: semantic.tonal, paddingVertical: 6 },
  words: { flex: 1 },
  text: { color: colors.text, fontSize: 13, fontWeight: '600' },
  textOn: { color: semantic.tonalText, fontWeight: '700' },
  hint: { color: semantic.tonalText, fontSize: 12, lineHeight: 16 },
}));
