// Google ölçümü izni (docs/GOOGLE_OLCUMU.md): the box on the welcome screen and the switch in Ayarlar, beside Reklam ölçümü's
// and apart from it. Both are off until the person turns them on, and neither shows in a build that doesn't measure.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, View } from 'react-native';

import { ListSwitch } from '@/components/list';
import { Text } from '@/components/text';
import { useGoogleMeasure } from '@/lib/google-measure';
import { makeStyles, useTheme } from '@/theme';

export function GoogleConsentBox() {
  const { offered, allowed, setAllowed } = useGoogleMeasure();
  const { colors } = useTheme();
  const styles = useStyles();
  if (!offered) return null;
  return (
    <Pressable onPress={() => setAllowed(!allowed)} style={styles.row} accessibilityRole="checkbox" accessibilityState={{ checked: allowed }}>
      <Ionicons name={allowed ? 'checkbox' : 'square-outline'} size={20} color={allowed ? colors.primaryText : colors.textDim} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>18 yaşından büyüğüm, Google ölçümüne izin veriyorum (isteğe bağlı)</Text>
        <Text style={styles.text}>Uygulamayı kullanman, üye olman, odaya girmen, hediye göndermen ve jeton alman (Google Play&apos;de tutarıyla), telefonunun reklam kimliği ve cihaz bilgileriyle Google&apos;a bildirilir. Adın, mesajların ve sesin gitmez. Ayarlar&apos;dan kapatabilirsin.</Text>
      </View>
    </Pressable>
  );
}

export function GoogleConsentSwitch() {
  const { offered, allowed, setAllowed } = useGoogleMeasure();
  if (!offered) return null;
  return (
    <ListSwitch
      icon="stats-chart-outline"
      title="Google ölçümü"
      subtitle="Açıkken uygulamayı kullanman, üye olman, odaya girmen, hediye göndermen ve jeton alman (Google Play'de tutarıyla), telefonunun reklam kimliği ve cihaz bilgileriyle Google'a bildirilir. Adın, mesajların ve sesin gitmez. Kapatınca yeni bilgi gitmez."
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
