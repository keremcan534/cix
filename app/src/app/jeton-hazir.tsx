// "Jetonun hazır" (owners, 31 Dec 2026): a streamer called, the call was cut because I had no coins, and now I have some.
// "Haber ver" sends her "Şimdi müsaitim, arayabilirsin", free; she calls again herself (lib/live/call-ready). Closing it
// is a no: it doesn't come back for that call. Her name takes no suffix, so the sentence is right for any name.
import { useEffect, useRef, useState } from 'react';

import { CallEnd } from '@/components/call-end';
import { currentCut, dropCut, tellReady, type Told } from '@/lib/live/call-ready';
import { goBack } from '@/lib/nav';

export default function ReadyScreen() {
  // Kept from the start: the store forgets the call once she is told.
  const [cut] = useState(currentCut);
  const [told, setTold] = useState<Told | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  useEffect(() => {
    // A link from outside, or an old one: nothing to say.
    if (!cut) return goBack();
    return () => dropCut(cut.id);
  }, [cut]);
  if (!cut) return null;

  const tell = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setTold(await tellReady(cut.id));
    setBusy(false);
    sending.current = false;
  };
  const sent = told?.kind === 'sent';
  return (
    <CallEnd
      name={sent ? 'Haber verildi' : 'Jetonun hazır'}
      avatar={cut.avatarUrl}
      seed={cut.peer}
      reason={sent ? `${cut.name} müsait olunca seni yeniden arayabilir.` : told ? told.text : `Haber ver, ${cut.name} seni yeniden arasın.`}
      video={cut.mode === 'video'}
      onClose={() => goBack()}
      action={sent || told?.kind === 'over' ? undefined : { label: 'Haber ver', note: '“Şimdi müsaitim, arayabilirsin”', busy, onPress: () => void tell() }}
    />
  );
}
