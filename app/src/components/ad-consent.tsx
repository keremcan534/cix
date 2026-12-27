// Reklam ölçümü izni (docs/REKLAM_OLCUMU.md): the box on the welcome screen and the switch in Ayarlar. Both are off until
// the person turns them on, and neither shows in a build that doesn't measure (lib/ad-measure).
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, View } from 'react-native';

import { ListSwitch } from '@/components/list';
import { Text } from '@/components/text';
import { useAdMeasure } from '@/lib/ad-measure';
import { makeStyles, useTheme } from '@/theme';

export function AdConsentBox() {
  const { offered, allowed, setAllowed } = useAdMeasure();
  const { colors } = useTheme();
  const styles = useStyles();
  if (!offered) return null;
  return (
    <Pressable onPress={() => setAllowed(!allowed)} style={styles.row} accessibilityRole="checkbox" accessibilityState={{ checked: allowed }}>
      <Ionicons name={allowed ? 'checkbox' : 'square-outline'} size={20} color={allowed ? colors.primaryText : colors.textDim} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>18 yaşından büyüğüm, reklam ölçümüne izin veriyorum (isteğe bağlı)</Text>
        <Text style={styles.text}>Uygulamayı kurduğun ve üye olduğun, telefonunun reklam kimliği ve cihaz bilgileriyle TikTok&apos;a bildirilir. Ayarlar&apos;dan kapatabilirsin.</Text>
      </View>
    </Pressable>
  );
}

export function AdConsentSwitch() {
  const { offered, allowed, setAllowed } = useAdMeasure();
  if (!offered) return null;
  return (
    <ListSwitch
      icon="megaphone-outline"
      title="Reklam ölçümü"
      subtitle="Açıkken uygulamayı kurduğun ve üye olduğun, telefonunun reklam kimliği ve cihaz bilgileriyle TikTok'a bildirilir. Kapatınca yeni bilgi gitmez."
      value={allowed}
      onChange={setAllowed}
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, minHeight: 44, paddingVertical: 2 },
  title: { color: colors.text, fontSize: 12, fontWeight: '600', lineHeight: 16 },
  text: { color: colors.textDim, fontSize: 11, lineHeight: 15 },
}));
