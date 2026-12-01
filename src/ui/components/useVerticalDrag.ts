import {useMemo, useRef} from 'react';
import {usePanGesture} from 'react-native-gesture-handler';

// A touch-and-drag gesture for the vertical sliders. It goes through
// react-native-gesture-handler rather than React Native's responder system,
// which lets only one view own a touch at a time: with the gesture handler
// each slider tracks its own finger, so two throttles (and their buttons) can
// be used at once.
//
// `onOffset` gets the finger's distance from the view's top edge, on touch
// down and on every move. It may fall outside 0..height once the finger
// leaves the view; the gesture keeps tracking it until the finger is lifted,
// so dragging down past the edge always reaches the bottom.
export const useVerticalDrag = (
  onOffset: (offset: number) => void,
  enabled: boolean,
) => {
  // The latest callback (it closes over the current value), read through a
  // ref so the gesture config stays the same object between renders and is
  // not re-sent to the native side on every speed change.
  const latest = useRef(onOffset);
  latest.current = onOffset;

  const config = useMemo(
    () => ({
      enabled,
      // Act on touch down, without waiting for movement.
      minDistance: 0,
      // Plain JS callbacks: the app does not use Reanimated.
      disableReanimated: true,
      runOnJS: true,
      onBegin: (event: {y: number}) => {
        latest.current(event.y);
      },
      onUpdate: (event: {y: number}) => {
        latest.current(event.y);
      },
    }),
    [enabled],
  );
  return usePanGesture(config);
};
