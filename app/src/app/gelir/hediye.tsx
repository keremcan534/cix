// Gelir › Kazanç Detayları › one gift: how much of it came in the period, everyone who sent it, and its records one by one.
import { useLocalSearchParams } from 'expo-router';

import { GiftArt } from '@/components/GiftArt';
import { DiamondRecords } from '@/components/diamond-records';
import { useTrDay } from '@/lib/diamond-hooks';
import { isDayText, periodStart, type Period } from '@/lib/diamond-ledger';

export default function GiftRecords() {
  const p = useLocalSearchParams<{ ad?: string; baslik?: string; tur?: string; no?: string; donem?: string; gun?: string }>();
  const today = useTrDay();
  const period: Period = p.donem === 'week' || p.donem === 'month' ? p.donem : 'day';
  const day = isDayText(p.gun) ? p.gun : periodStart(period, today);
  return <DiamondRecords title={p.baslik || p.ad || 'Hediye'} q={{ period, day, kind: p.tur || 'gift', gift: p.ad || 'Hediye' }} art={<GiftArt giftId={p.no || undefined} emoji="🎁" size={44} />} bySender />;
}
