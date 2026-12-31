// Görüntü kalitesi of my camera in video calls (lib/call-quality): 720p for everyone, 1080p by the person's own choice.
// The chips are in Ayarlar; in a call the sheet also reads what really goes and comes, every two seconds while it is open.
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ChoiceChips } from '@/components/list';
import { Sheet } from '@/components/room/community';
import { Text } from '@/components/text';
import { readCallVideo, type CallReading } from '@/lib/call-media';
import { chooseCallQuality, limitCallQuality, useCallQuality } from '@/lib/call-quality';
import type { CallQuality, Reading } from '@/lib/call-quality-core';
import { useSettings } from '@/store';
import { colors, ThemeScope, tonedSheet } from '@/theme';

const READ_MS = 2000;
const OPTIONS: [CallQuality, string][] = [
  ['std', '720p · Standart'],
  ['hd', '1080p · Yüksek'],
];

/** Tells the camera whether Düşük veri modu is on; mounted once above the screens. */
export function CallQualityKeeper() {
  const { lowData } = useSettings();
  useEffect(() => limitCallQuality(lowData), [lowData]);
  return null;
}

export function CallQualityChips() {
  const q = useCallQuality();
  return <ChoiceChips value={q.chosen} options={OPTIONS} onChange={(v) => v !== q.chosen && chooseCallQuality(v)} />;
}

/** Why 1080p was chosen and 720p goes, or null. */
export function useQualityNote() {
  const q = useCallQuality();
  if (q.chosen !== 'hd') return null;
  if (q.low) return 'Düşük veri modu açık: 720p gidiyor.';
  return q.noHd ? 'Bu telefonun kamerası 1080p vermiyor: 720p gidiyor.' : null;
}

function useReading() {
  const [reading, setReading] = useState<CallReading | null>(null);
  useEffect(() => {
    let last: CallReading | null = null;
    let open = true;
    const read = () =>
      void readCallVideo(last).then((r) => {
        if (!open) return;
        last = r;
        setReading(r);
      });
    read();
    const t = setInterval(read, READ_MS);
    return () => {
      open = false;
      clearInterval(t);
    };
  }, []);
  return reading;
}

const mbps = (kbps: number) => (kbps / 1000).toFixed(1).replace('.', ',');
function Line({ title, r }: { title: string; r?: Reading }) {
  return (
    <View style={s.line}>
      <Text style={s.who}>{title}</Text>
      <View style={{ flex: 1 }}>
        <Text style={s.value}>{!r?.p ? 'Görüntü yok' : r.kbps === null ? `${r.p}p · ${r.fps} kare` : `${r.p}p · ${r.fps} kare · ${mbps(r.kbps)} Mbps`}</Text>
        {!!r?.tech && <Text style={s.tech}>{r.tech}</Text>}
      </View>
    </View>
  );
}

function Body() {
  const note = useQualityNote();
  const reading = useReading();
  const limit = reading?.sent.limit;
  return (
    <>
      <ThemeScope scheme="dark">
        <CallQualityChips />
      </ThemeScope>
      <Text style={s.dim}>Senin kameran için; karşı tarafınkini o seçer. 1080p daha net görünür, dakikada yaklaşık 37 MB gönderir (720p: 23 MB) ve telefonu daha çok ısıtır. Zayıf internette görüntü kendiliğinden küçülür.</Text>
      {note && <Text style={s.note}>{note}</Text>}
      <View style={s.box}>
        <Line title="Giden" r={reading?.sent} />
        <Line title="Gelen" r={reading?.got} />
        {limit && <Text style={s.note}>{limit === 'net' ? 'Görüntünü şu an internetin küçültüyor.' : 'Görüntünü şu an telefonun küçültüyor: yoruldu ya da ısındı.'}</Text>}
      </View>
    </>
  );
}

export function CallQualitySheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Görüntü kalitesi">
      {visible && <Body />}
    </Sheet>
  );
}

const s = tonedSheet({
  dim: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  note: { color: colors.gold, fontSize: 12, fontWeight: '700' },
  box: { gap: 8, padding: 12, borderRadius: 14, backgroundColor: colors.cardAlt },
  line: { flexDirection: 'row', gap: 10 },
  who: { width: 48, color: colors.textDim, fontSize: 13 },
  value: { color: colors.text, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  tech: { color: colors.textDim, fontSize: 11 },
});
