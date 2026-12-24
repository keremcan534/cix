// Room staff mute someone in a server room (server/api/rooms.mjs POST /api/rooms/mute): chat or mic, for a set
// time. The server enforces it through the voice token, keeps the record and decides who may do it (an admin up
// to 7 days, the owner longer or until lifted; nobody mutes the owner). The first sheet picks what, the second
// for how long; "Mikrofonunu sustur" on a mic already says what, so it opens the second one straight away.
import { useState } from 'react';
import { Platform } from 'react-native';

import { ActionSheet } from '@/components/ActionSheet';
import { showAlert } from '@/lib/alert';
import { roomMute } from '@/lib/api';
import { message, toServer } from '@/lib/live';
import { SHEET_GAP_MS } from '@/lib/sheet-gap';

const TIMES: { label: string; minutes: number | null; ownerOnly?: boolean }[] = [
  { label: '5 dakika', minutes: 5 },
  { label: '15 dakika', minutes: 15 },
  { label: '1 saat', minutes: 60 },
  { label: '1 gün', minutes: 1440 },
  { label: '7 gün', minutes: 10080 },
  { label: '30 gün', minutes: 43200, ownerOnly: true },
  { label: 'Ben kaldırana kadar', minutes: null, ownerOnly: true },
];

type Target = { uid: string; name: string };

/** `start(uid, name, kind?)` opens the sheets; render `sheet`. `owner`: the room's owner (longer times). */
export function useRoomMute(roomId: string, owner: boolean, onDone?: (text: string) => void) {
  // Who and what stay as they are while a sheet closes: an option runs after its sheet has closed (on iPhone
  // SHEET_GAP_MS later, lib/sheet-gap), and a target forgotten at the closing left it with nobody to mute.
  const [target, setTarget] = useState<Target | null>(null);
  const [kind, setKind] = useState<'text' | 'voice' | null>(null);
  const [step, setStep] = useState<'what' | 'long' | null>(null);
  const close = () => setStep(null);
  // One sheet at a time: the second opens once the first has slid away (on iPhone it has, by the time this runs).
  const pick = (k: 'text' | 'voice') => {
    setKind(k);
    setTimeout(() => setStep('long'), Platform.OS === 'ios' ? 0 : 250);
  };
  const apply = async (t: Target, k: 'text' | 'voice', minutes: number | null, label: string) => {
    const user = toServer(t.uid);
    if (!user) return;
    try {
      await roomMute(roomId, user, k, minutes);
      onDone?.(`${t.name} ${k === 'text' ? 'sohbette' : 'mikrofonda'} susturuldu · ${label}`);
    } catch (e) {
      showAlert('Susturulamadı', message(e));
    }
  };

  const sheet = (
    <>
      <ActionSheet
        visible={step === 'what'}
        title={target ? `${target.name} · ne susturulsun?` : ''}
        onClose={close}
        options={[
          { label: 'Oda sohbeti (yazılı)', icon: 'chatbubble-outline', onPress: () => pick('text') },
          { label: 'Mikrofon (sesli)', icon: 'mic-off-outline', onPress: () => pick('voice') },
        ]}
      />
      <ActionSheet
        visible={step === 'long'}
        title="Ne kadar süre?"
        onClose={close}
        options={TIMES.filter((x) => owner || !x.ownerOnly).map((x) => ({
          label: x.label,
          onPress: () => {
            if (target && kind) void apply(target, kind, x.minutes, x.label);
          },
        }))}
      />
    </>
  );
  const start = (uid: string, name: string, k?: 'text' | 'voice') =>
    setTimeout(
      () => {
        setTarget({ uid, name });
        setKind(k ?? null);
        setStep(k ? 'long' : 'what');
      },
      Platform.OS === 'ios' ? SHEET_GAP_MS : 300,
    );
  return { start, sheet };
}
