// A room's card picture in the lists: the owner's animated cover while their Rütbe gives it (Dinamik oda kapağı,
// server/api/room-decor.mjs coverAnimUrl), else the still one (Photo). "Animasyonları azalt" keeps it still.
import type { ReactNode } from 'react';
import type { ImageStyle, StyleProp } from 'react-native';

import { MovingImage } from '@/components/moving-image';
import { Photo } from '@/components/photo';
import type { Room } from '@/data/mock';
import { useSettings } from '@/store';

/** `children`: the still picture to draw instead, when the caller sizes it itself (else a Photo of `room.cover`). */
export function RoomCoverPhoto({ room, style, children }: { room: Pick<Room, 'id' | 'cover' | 'coverAnim'>; style?: StyleProp<ImageStyle>; children?: ReactNode }) {
  const still = useSettings().reduceMotion;
  if (room.coverAnim && !still) return <MovingImage source={{ uri: room.coverAnim }} style={style} resizeMode="cover" accessibilityIgnoresInvertColors />;
  return children ?? <Photo uri={room.cover} kind="cover" seed={room.id} style={style} />;
}
