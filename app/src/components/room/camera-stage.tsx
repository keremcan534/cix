// Draws the stage of a layout with camera seats (owners, 1 Jan 2027: the cameras as big as they can be): every tile and
// mic where lib/camera-stage puts it, edge to edge. The seats are the room's own (live-room renderSeat); this adds the
// buttons on the pictures: my camera on or off, its side, and Güzellik ve filtre on mine, "büyüt" on the others'. With
// one enlarged, the others are small pictures down the right side, under the button that brings the stage back.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, type ReactNode } from 'react';
import { BackHandler, Pressable, ScrollView, View } from 'react-native';

import type { CamLook } from '@/components/room/cam-seat';
import type { ArenaSlot } from '@/components/room/pk';
import type { Beside } from '@/lib/bond-link';
import type { TrackRef } from '@/lib/call-media';
import { placeCameras, type CamShape } from '@/lib/camera-stage';
import { tileSeat } from '@/lib/stage-rows';
import { semantic, tonedSheet } from '@/theme';

const THUMB = { w: 58, h: 78 };

export function CameraStage({
  shape,
  width,
  face,
  tile,
  seats,
  kept,
  full,
  big,
  others,
  videoOf,
  camOn,
  onCamera,
  onFlip,
  onBeauty,
  onBig,
  onSmall,
  renderSeat,
}: {
  shape: CamShape;
  width: number;
  /** What fits (lib/camera-stage fitCameras). */
  face: number;
  tile?: number;
  seats: (string | null)[];
  /** An empty seat that is locked or kept for someone: drawn as such, as any mic. */
  kept: (index: number) => boolean;
  /** Tam ekran: the one picture is the room's back (room/full-camera). */
  full: boolean;
  /** The seat this phone enlarged; its picture is the room's back too. */
  big: number | null;
  /** The other camera seats with someone on them, while one is enlarged. */
  others: number[];
  /** The seat holder's live camera (lib/live/room-cams). */
  videoOf: (uid: string) => TrackRef | null;
  camOn: boolean;
  /** Turns my camera on or off. */
  onCamera: () => void;
  /** Front or back camera. */
  onFlip: () => void;
  /** Opens Güzellik ve filtre (none: this phone has no panel). */
  onBeauty?: () => void;
  onBig: (index: number) => void;
  onSmall: () => void;
  renderSeat: (index: number, slot: { slot?: ArenaSlot; cam?: CamLook; next?: Beside; prev?: Beside; layer?: number }) => ReactNode;
}) {
  const at = placeCameras(shape, width, { face, tile });
  const enlarged = big !== null;
  // The phone's back button brings the stage back before it does anything to the room.
  useEffect(() => {
    if (!enlarged) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (onSmall(), true));
    return () => sub.remove();
  }, [enlarged, onSmall]);
  const beside = (k: number, step: 1 | -1): Beside | undefined => {
    const a = at.mics[k];
    const b = at.mics[k + step];
    return b && b.y === a.y && b.x === a.x + step * a.w ? { index: b.index, gap: 0 } : undefined;
  };
  return (
    <View style={{ width: Math.min(width, 640), height: at.height, alignSelf: 'center' }}>
      {at.tiles.map((t) => {
        const uid = seats[t.index];
        const track = uid ? videoOf(uid) : null;
        const middle = track || (!uid && !kept(t.index)) ? null : tileSeat(t.w, t.h);
        const small = t.w < 110;
        return (
          <View key={t.index} style={[st.tile, { left: t.x, top: t.y, width: t.w, height: t.h }]}>
            {middle ? (
              <View style={[st.off, !full && st.offBack]}>
                <View style={{ marginTop: middle.y }}>{renderSeat(t.index, { slot: { width: middle.width, size: middle.size, top: middle.top } })}</View>
              </View>
            ) : (
              renderSeat(t.index, { cam: { w: t.w, h: t.h, track, behind: !!track && (full || enlarged) } })
            )}
            {uid === 'me' && (
              <Pressable style={[st.button, { left: 6 }]} onPress={onCamera} hitSlop={8} accessibilityRole="button" accessibilityLabel={camOn ? 'Kamerayı kapat' : 'Kamerayı aç'}>
                <Ionicons name={camOn ? 'videocam' : 'videocam-off'} size={14} color={camOn ? semantic.live : '#fff'} />
              </Pressable>
            )}
            {uid === 'me' && camOn && (
              <Pressable style={[st.button, small && !enlarged ? { left: 6, top: 38 } : { left: 38 }]} onPress={onFlip} hitSlop={4} accessibilityRole="button" accessibilityLabel="Kamerayı çevir">
                <Ionicons name="camera-reverse" size={15} color="#fff" />
              </Pressable>
            )}
            {uid === 'me' && onBeauty && (
              <Pressable style={[st.button, enlarged ? { left: 70 } : { right: 6 }]} onPress={onBeauty} hitSlop={8} accessibilityRole="button" accessibilityLabel="Güzellik ve filtre ayarlarını aç">
                <Ionicons name="sparkles" size={14} color="#fff" />
              </Pressable>
            )}
            {track && uid !== 'me' && !full && !enlarged && (
              <Pressable style={[st.button, small ? st.buttonSmall : { right: 6 }]} onPress={() => onBig(t.index)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Görüntüyü büyüt">
                <Ionicons name="expand" size={small ? 12 : 14} color="#fff" />
              </Pressable>
            )}
          </View>
        );
      })}
      {at.mics.map((m, k) => (
        <View key={m.index} style={{ position: 'absolute', left: m.x, top: m.y, width: m.w, zIndex: m.layer }}>
          {renderSeat(m.index, { slot: { width: m.w, size: face, top: m.top }, next: beside(k, 1), prev: beside(k, -1) })}
        </View>
      ))}
      {enlarged && (
        <View style={[st.column, { height: at.block - 12 }]} pointerEvents="box-none">
          <Pressable style={st.shrink} onPress={onSmall} accessibilityRole="button" accessibilityLabel="Görüntüyü küçült">
            <Ionicons name="contract" size={20} color="#fff" />
          </Pressable>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }} showsVerticalScrollIndicator={false}>
            {others.map((i) => (
              <View key={i}>{renderSeat(i, { cam: { ...THUMB, track: seats[i] ? videoOf(seats[i]!) : null, thumb: true } })}</View>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const st = tonedSheet({
  tile: { position: 'absolute', overflow: 'hidden' },
  // The camera is off: the person's own seat stands in the tile's middle (lib/stage-rows tileSeat).
  off: { flex: 1, alignItems: 'center' },
  offBack: { backgroundColor: 'rgba(255,255,255,0.05)' },
  button: { position: 'absolute', top: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  buttonSmall: { top: 3, right: 3, width: 22, height: 22, borderRadius: 11 },
  column: { position: 'absolute', right: 8, top: 6, width: THUMB.w, alignItems: 'center', gap: 6, zIndex: 20 },
  shrink: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
});
