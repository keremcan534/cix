// Güzellik ve filtre, opened: my camera over the whole screen with the panel under it. The same in a video call, on a
// room's camera seat and from Ayarlar. In a call or a room it shows the very picture that goes out (`track`); with no
// camera on, it opens one that only this phone sees.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BeautyPanel } from '@/components/beauty/panel';
import { SelfCamera, type SelfCameraState } from '@/components/beauty/self-camera';
import { CallVideo } from '@/components/call-video';
import { Text } from '@/components/text';
import { changeBeauty, useBeauty } from '@/lib/beauty';
import type { TrackRef } from '@/lib/call-media';
import { colors, tonedSheet } from '@/theme';
import { originalPicture } from '../../../modules/similar-beauty';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** My camera's track in the call or the room, null while it is off there. */
  track?: TrackRef | null;
  /** It is on there: while its picture isn't up yet, a second camera isn't opened over it. */
  busy?: boolean;
  /** Whether that camera is the front one (seen as in a mirror). */
  front?: boolean;
  /** Turns that camera around. */
  onFlip?: () => void;
  /** What stays in sight over my picture: the other person in a call. */
  corner?: ReactNode;
};

export function BeautyStudio(p: Props) {
  return (
    <Modal visible={p.visible} animationType="slide" onRequestClose={p.onClose} statusBarTranslucent navigationBarTranslucent>
      {p.visible && <Studio {...p} />}
    </Modal>
  );
}

function Studio({ onClose, track, busy, front = true, onFlip, corner }: Props) {
  const inset = useSafeAreaInsets();
  const state = useBeauty();
  const [mineFront, setMineFront] = useState(true);
  const [camera, setCamera] = useState<SelfCameraState>('opening');
  const live = !!track || !!busy;
  const mirror = live ? front : mineFront;
  const compare = useCompare();
  const flip = live ? onFlip : () => setMineFront((f) => !f);
  return (
    <View style={s.root}>
      {track ? <CallVideo track={track} style={s.fill} mirror={mirror} /> : busy ? null : <SelfCamera front={mineFront} onState={setCamera} />}
      {compare.picture && <Image source={{ uri: compare.picture }} style={[StyleSheet.absoluteFill, mirror && { transform: [{ scaleX: -1 }] }]} resizeMode="cover" fadeDuration={0} />}
      <StudioFrame top={inset.top} bottom={inset.bottom} onClose={onClose} onFlip={flip} corner={corner} comparing={!!compare.picture}>
        {!track && (busy || camera !== 'on') && (
          <View style={s.note}>
            <Text style={s.noteText}>{busy || camera === 'opening' ? 'Kamera açılıyor…' : camera === 'denied' ? 'Kendini görmek için kamera izni ver.' : 'Kamera açılamadı. Başka bir uygulama kullanıyor olabilir.'}</Text>
            {!busy && camera === 'denied' && (
              <Pressable style={s.noteBtn} onPress={() => void Linking.openSettings()} accessibilityRole="button">
                <Text style={s.noteBtnText}>Ayarları aç</Text>
              </Pressable>
            )}
          </View>
        )}
        <BeautyPanel state={state} onChange={changeBeauty} onCompare={compare.hold} />
      </StudioFrame>
    </View>
  );
}

/** What stands over the picture: back, the title and "Tamam" on top, the panel (`children`) at the bottom. */
export function StudioFrame({ top, bottom, onClose, onFlip, corner, comparing, children }: { top: number; bottom: number; onClose: () => void; onFlip?: () => void; corner?: ReactNode; comparing?: boolean; children: ReactNode }) {
  return (
    <>
      <LinearGradient colors={['rgba(0,0,0,0.5)', 'transparent']} style={[s.shade, { height: top + 90 }]} pointerEvents="none" />
      <View style={[s.top, { paddingTop: top + 8 }]}>
        <Pressable onPress={onClose} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Geri">
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </Pressable>
        <Text style={s.title} numberOfLines={1}>
          {comparing ? 'İlk hâli' : 'Güzellik ve filtre'}
        </Text>
        {onFlip && (
          <Pressable onPress={onFlip} hitSlop={6} style={s.round} accessibilityRole="button" accessibilityLabel="Kamerayı çevir">
            <Ionicons name="camera-reverse-outline" size={20} color="#fff" />
          </Pressable>
        )}
        <Pressable onPress={onClose} hitSlop={8} style={s.done} accessibilityRole="button">
          <Text style={s.doneText}>Tamam</Text>
        </Pressable>
      </View>
      {corner && <View style={[s.corner, { top: top + 60 }]}>{corner}</View>}
      <View style={{ flex: 1 }} pointerEvents="none" />
      <View style={s.bottom}>
        {children}
        <View style={{ height: bottom, backgroundColor: 'rgba(22,14,18,0.78)' }} />
      </View>
    </>
  );
}

/**
 * "Karşılaştır": while it is held, my picture as it was before the effects, one after another. Only I see it: the
 * others' picture keeps its effects, so holding it never shows them the face I didn't choose to show.
 */
function useCompare() {
  const [picture, setPicture] = useState<string | null>(null);
  const held = useRef(false);
  const hold = useCallback((on: boolean) => {
    held.current = on;
    if (!on) return setPicture(null);
    void (async () => {
      while (held.current) {
        const next = await originalPicture();
        if (!held.current) break;
        if (next) setPicture(next);
        await new Promise((r) => setTimeout(r, next ? 30 : 150));
      }
      setPicture(null);
    })();
  }, []);
  useEffect(() => () => void (held.current = false), []);
  return { picture, hold };
}

const s = tonedSheet({
  root: { flex: 1, backgroundColor: '#05080F' },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  shade: { position: 'absolute', top: 0, left: 0, right: 0 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  round: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '800' },
  done: { height: 34, paddingHorizontal: 16, borderRadius: 17, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  doneText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  corner: { position: 'absolute', right: 14, width: 84, height: 126, borderRadius: 14, overflow: 'hidden', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)', backgroundColor: '#1B2333' },
  bottom: { justifyContent: 'flex-end' },
  note: { alignSelf: 'center', alignItems: 'center', gap: 10, marginBottom: 24, marginHorizontal: 24 },
  noteText: { color: '#fff', fontSize: 14, fontWeight: '600', textAlign: 'center' },
  noteBtn: { height: 34, paddingHorizontal: 16, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center' },
  noteBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
