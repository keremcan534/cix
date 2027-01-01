// "Otomatik Mesajlar" on the Abonelik tab (owners, 31 Dec 2026): one switch, in the same card and inset box as
// "Seviyeyi Gizle" above it. On: the system's automatic messages reach me, as they do everyone; a subscriber may turn
// them off. What the switch does is the screen's (live: the server's autoReceive, privacy.mjs).
import { StyleSheet, View } from 'react-native';

import { Switch } from '@/components/luxe-switch';
import { Text } from '@/components/text';
import { SUB } from './sub-look';

export function SubAutoMessages({ on, busy, onToggle }: { on: boolean; busy?: boolean; onToggle: (v: boolean) => void }) {
  return (
    <View style={s.card}>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>Otomatik mesaj al</Text>
          <Text style={s.line}>{on ? 'Kapatırsan otomatik mesaj gelmez' : 'Kapalı: otomatik mesaj gelmiyor'}</Text>
        </View>
        <Switch size="sm" value={on} disabled={busy} onValueChange={onToggle} accessibilityLabel="Otomatik mesaj al" />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 12.4, backgroundColor: '#FEFEFE', boxShadow: SUB.cardShadow, paddingVertical: 9.5, paddingHorizontal: 10.8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 46, borderRadius: 9.2, backgroundColor: '#F6F4F6', paddingLeft: 15.3, paddingRight: 14.5, paddingVertical: 6, gap: 10 },
  label: { color: '#5F2C51', fontSize: 12.5, lineHeight: 16, fontWeight: '400' },
  line: { color: SUB.mauveSoft, fontSize: 10.5, lineHeight: 14 },
});
