import { useRef, useState } from 'react';
import { Platform } from 'react-native';

/**
 * For a Modal with things to choose in it. `go(action)` puts it away and then does what was chosen, since an iPhone
 * shows no other Modal or alert, and brings up no keyboard, while one is still going. `onGone` is for its owner to stop
 * drawing it. Give the Modal what is in `modal`.
 */
export function useGoing(onGone) {
  const [visible, setVisible] = useState(true);
  const next = useRef(null);
  const isDone = useRef(false);
  const done = () => {
    if (isDone.current) return;
    isDone.current = true;
    onGone();
    next.current?.();
  };
  const go = (action) => {
    if (!visible) return;
    next.current = typeof action === 'function' ? action : null;
    setVisible(false);
    if (Platform.OS !== 'ios') done();
  };
  return { go, modal: { visible, onDismiss: done, onRequestClose: () => go() } };
}
