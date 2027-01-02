// Which screen a report is about (lib/reporting): the route's own name ("kullanici/[id]"), never who or which room, and
// whether a room is open. Mounted only in a build that reports; draws nothing.
import { useSegments } from 'expo-router';
import { useEffect } from 'react';

import { reportWhere } from '@/lib/reporting';
import { useRoomSession } from '@/lib/room-session';

export function ReportWhere() {
  const screen = useSegments().join('/') || 'ana';
  const { session } = useRoomSession();
  const room = !session || session.status === 'ended' ? 'yok' : session.status;
  useEffect(() => reportWhere(screen, room), [screen, room]);
  return null;
}
