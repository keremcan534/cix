// A sideways swipe that goes to the next (1) or previous (-1) step: the shop's tabs, the room levels. Made once per
// screen; it calls the latest handler. Up and down stays the page's scroll.
import { PanResponder } from 'react-native';

export class SwipeSteps {
  private on?: (dir: 1 | -1) => void;
  set(on: (dir: 1 | -1) => void) {
    this.on = on;
  }
  readonly pan = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 18 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) > 50 || Math.abs(g.vx) > 0.5) this.on?.(g.dx < 0 ? 1 : -1);
    },
  });
}
