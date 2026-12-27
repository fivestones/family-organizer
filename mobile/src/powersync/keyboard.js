import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, useWindowDimensions } from 'react-native';

const [SHOWN, HIDDEN] = Platform.OS === 'ios' ? ['keyboardWillChangeFrame', 'keyboardWillHide'] : ['keyboardDidShow', 'keyboardDidHide'];

/**
 * For a view that ends at the bottom of its page with something to write in there: how much of it the keyboard is over,
 * for it to leave free. Give the view `ref` and `onLayout`. It is measured where it is, since the tab bar goes while the
 * keyboard is up and the view is then taller.
 */
export function useKeyboardRoom() {
  const { height: screenHeight } = useWindowDimensions();
  const ref = useRef(null);
  const keyboardTop = useRef(null);
  const [room, setRoom] = useState(0);

  const measure = useCallback(() => {
    if (keyboardTop.current === null) {
      setRoom(0);
      return;
    }
    ref.current?.measureInWindow((_left, top, _width, height) => setRoom(Math.max(0, Math.round(top + height - keyboardTop.current))));
  }, []);

  useEffect(() => {
    const subscriptions = [
      Keyboard.addListener(SHOWN, (event) => {
        const { screenY, height } = event.endCoordinates;
        // An iPad's keyboard can be pulled loose, and is then over nothing for good.
        const isAtTheBottom = height > 0 && screenY + height >= screenHeight - 1;
        keyboardTop.current = isAtTheBottom ? screenY : null;
        if (Platform.OS === 'ios') Keyboard.scheduleLayoutAnimation(event);
        measure();
      }),
      Keyboard.addListener(HIDDEN, (event) => {
        keyboardTop.current = null;
        if (Platform.OS === 'ios') Keyboard.scheduleLayoutAnimation(event);
        measure();
      }),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [measure, screenHeight]);

  return { ref, onLayout: measure, room };
}
