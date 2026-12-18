// A sideways swipe over a vertical page (the VIP levels, the gift sheet's shelves): made once, it calls the latest
// handler. It takes the gesture only when it is clearly sideways (lib/vip-screen isSideMove), so up and down stays
// the page's scroll, and a horizontal list inside keeps its own.
import { PanResponder } from 'react-native';

import { isSideMove, sideSwipeStep } from '@/lib/vip-screen';

export class SideSwipe {
  private on?: (dir: 1 | -1) => void;
  set(on: (dir: 1 | -1) => void) {
    this.on = on;
  }
  readonly pan = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => isSideMove(g.dx, g.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      const dir = sideSwipeStep(g.dx, g.vx);
      if (dir) this.on?.(dir);
    },
  });
}
