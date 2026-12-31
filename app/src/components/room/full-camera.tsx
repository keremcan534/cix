// Tam ekran (data/room-layouts video-1-full; owners, 1 Jan 2027): the one camera fills the room's whole back. The seat,
// the chat, the Balkon bar and the controls stand on it, so it is darkened under the header and under the chat, where
// their words are read. It takes no touches: the stage's empty part opens the person's card (room/stage-layout).
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { CallVideo } from '@/components/call-video';
import type { TrackRef } from '@/lib/call-media';

export function FullCamera({ track, mirror }: { track: TrackRef; mirror?: boolean }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <CallVideo track={track} style={StyleSheet.absoluteFill as object} mirror={mirror} />
      <LinearGradient colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.62)', 'rgba(0,0,0,0.78)']} locations={[0, 0.18, 0.4, 0.6, 1]} style={StyleSheet.absoluteFill} />
    </View>
  );
}
