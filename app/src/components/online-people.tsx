// Who is online now, when nobody joined a Hemen Tanış wait (components/live-match): the women of Benzerler's Ana Sayfa list
// who are in the app, on its own cards. Selam opens or starts the chat, Ara asks for the kind and calls by the usual rules
// (one-on-one-bar callPair: heart level, price, their choices).
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ActionSheet } from '@/components/ActionSheet';
import { callLabel, callPair } from '@/components/one-on-one-bar';
import { PersonRow } from '@/components/person-row';
import { Text } from '@/components/text';
import { useGreet } from '@/components/use-greet';
import type { User } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { message, toServer, useDiscoverPeople } from '@/lib/live';
import { boosts, levelsOf } from '@/lib/live/levels';
import { loadPair, type Pair } from '@/lib/live/one-on-one';
import { useApp } from '@/store';

/** The rest is on Benzerler. */
const SHOWN = 20;

export function OnlinePeople() {
  const { me, blocked } = useApp();
  const { hasGreeted, greet } = useGreet();
  const people = useDiscoverPeople('home');
  const [calling, setCalling] = useState<{ user: User; pair: Pair } | null>(null);
  const online = (people ?? []).filter((u) => u.online && u.gender === 'Kadın' && u.id !== 'me' && !blocked.has(u.id)).slice(0, SHOWN);
  if (!online.length) return null;
  const call = (user: User) => {
    const to = toServer(user.id);
    if (!to) return;
    void loadPair(to)
      .then((pair) => setCalling({ user, pair }))
      .catch((e) => showAlert('Arama başlatılamadı', message(e)));
  };
  return (
    <View style={s.wrap}>
      <Text style={s.title}>Çevrim içi olanlar</Text>
      {online.map((u) => (
        <PersonRow key={u.id} user={u} me={me} charm={boosts(u.id) ? (levelsOf(u.id)?.charm ?? 0) : 0} distance={null} greeted={hasGreeted(u.id)} onGreet={greet} onCall={call} />
      ))}
      <ActionSheet
        visible={!!calling}
        title={calling ? `${calling.user.name} ile arama` : ''}
        onClose={() => setCalling(null)}
        options={
          calling
            ? [
                { label: callLabel(calling.pair, 'voice'), icon: 'call-outline', onPress: () => callPair(calling.user.id, calling.pair, 'voice') },
                { label: callLabel(calling.pair, 'video'), icon: 'videocam-outline', onPress: () => callPair(calling.user.id, calling.pair, 'video') },
              ]
            : []
        }
      />
    </View>
  );
}

const s = StyleSheet.create({
  // The cards bring their own side margins.
  wrap: { marginHorizontal: -16 },
  title: { color: '#54103C', fontSize: 15, fontWeight: '800', marginHorizontal: 18, marginBottom: 8 },
});
