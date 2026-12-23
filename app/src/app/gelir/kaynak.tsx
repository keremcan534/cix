// Gelir › Gelir kaynakları › one source (owner, 23 Dec 2026: "bunlara tıklayınca açılacak mı detayları"): the very records its line adds
// up, for the period that was chosen there or any other, and who they came from.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DiamondRecords } from '@/components/diamond-records';
import { PeriodBar } from '@/components/diamond-rows';
import { SOURCE_ICON } from '@/components/income-sources';
import { useTrDay } from '@/lib/diamond-hooks';
import { dayFor, periodStart, type Period } from '@/lib/diamond-ledger';
import { useTheme } from '@/theme';

export default function SourceRecords() {
  const p = useLocalSearchParams<{ ad?: string; baslik?: string; donem?: string }>();
  const { colors } = useTheme();
  const phoneDay = useTrDay();
  const [period, setPeriod] = useState<Period>(p.donem === 'day' || p.donem === 'week' || p.donem === 'all' ? p.donem : 'month');
  // Null: the current day, week or month.
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? periodStart(period, phoneDay);
  const goTo = (to: Period, s: string) => {
    setPeriod(to);
    setPicked(s === periodStart(to, phoneDay) ? null : s);
  };
  const source = p.ad || 'other';
  return (
    <DiamondRecords
      title={p.baslik || 'Gelir kaynakları'}
      q={{ period, day, kind: 'all', source }}
      art={
        <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardAlt }}>
          <Ionicons name={SOURCE_ICON[source] ?? 'diamond-outline'} size={20} color={colors.primaryText} />
        </View>
      }
      bar={(today, first) => <PeriodBar all period={period} start={day} today={today} first={first} onPeriod={(to) => goTo(to, periodStart(to, dayFor(period, day, today)))} onStart={(s) => goTo(period, s)} />}
    />
  );
}
