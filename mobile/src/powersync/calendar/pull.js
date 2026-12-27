import { useEffect, useMemo, useRef } from 'react';
import { Gesture } from 'react-native-gesture-handler';

/** Let go of while moving, what is pulled goes on for this long. */
const CARRY_SECONDS = 0.15;
/** A press ends with the pull it began, and is not one. */
const STILL_PULLING_MS = 250;

/**
 * A handle being pulled: `{ gesture, wasPulled }`. `onPull` is given how far up it has been pulled since `onStart`, less
 * than none when that is down, and `onLetGo` how far it would have gone. One that `goesSideways` is pulled to the left
 * instead of up. What is remembered from one to the next is kept outside the gesture's own functions, because the
 * phone's build gives each of those a copy of what it uses.
 */
export function usePull(handlers, goesSideways = false) {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  return useMemo(() => {
    const pulled = { from: 0, at: 0 };
    const start = (place) => {
      pulled.from = place;
      latest.current.onStart?.();
    };
    const follow = (place) => latest.current.onPull(pulled.from - place);
    const letGo = (place, velocity) => {
      pulled.at = Date.now();
      latest.current.onLetGo(pulled.from - place - velocity * CARRY_SECONDS);
    };
    const gesture = Gesture.Pan()
      .runOnJS(true)
      .onStart((touch) => start(goesSideways ? touch.absoluteX : touch.absoluteY))
      .onUpdate((touch) => follow(goesSideways ? touch.absoluteX : touch.absoluteY))
      .onEnd((touch) => letGo(goesSideways ? touch.absoluteX : touch.absoluteY, (goesSideways ? touch.velocityX : touch.velocityY) ?? 0));
    return { gesture, wasPulled: () => Date.now() - pulled.at < STILL_PULLING_MS };
  }, [goesSideways]);
}
