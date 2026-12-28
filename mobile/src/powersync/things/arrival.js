import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

// Coming to a page to see one thing on it: the page scrolls to it and flashes it, once.

const FLASH_MS = 1500;
/** What is above it may still be coming in for this long. */
const SETTLING_MS = 350;
/** How much of the page stays in sight over it. */
const OVER = 120;

/**
 * For a page that was opened to see what is at `address`, once it is there to be drawn (`isReady`). Give the page's
 * ScrollView `scroll` as its ref and a View around all that is in it `content`, and draw each thing in a `Place`.
 */
export function useArrival(address, isReady) {
  const scroll = useRef(null);
  const content = useRef(null);
  const places = useRef(new Map());
  const [flashing, setFlashing] = useState(null);

  useEffect(() => {
    if (!address || !isReady) return undefined;
    let end;
    const go = setTimeout(() => {
      const place = places.current.get(address);
      if (!place) return;
      content.current?.measureInWindow((_x, top) => place.measureInWindow((_left, y) => scroll.current?.scrollTo({ y: Math.max(0, y - top - OVER), animated: true })));
      setFlashing(address);
      end = setTimeout(() => setFlashing(null), FLASH_MS);
    }, SETTLING_MS);
    return () => {
      clearTimeout(go);
      clearTimeout(end);
    };
  }, [address, isReady]);

  const put = useCallback((at, view) => (view ? places.current.set(at, view) : places.current.delete(at)), []);
  return { scroll, content, put, flashing };
}

/** Where a page draws the thing at `address`. Of several, the last one drawn is gone to. */
export function Place({ arrival, address, style, testID, children }) {
  const { put, flashing } = arrival;
  const hold = useCallback((view) => put(address, view), [address, put]);
  return (
    <View ref={hold} testID={testID} collapsable={false} style={style}>
      {children}
      {flashing === address ? <Animated.View testID="pointed-out" pointerEvents="none" entering={FadeIn.duration(150)} exiting={FadeOut.duration(500)} style={styles.light} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  light: { position: 'absolute', top: -4, bottom: -4, left: -4, right: -4, borderRadius: 18, borderWidth: 4, borderColor: '#F5C343', backgroundColor: 'rgba(245,195,67,0.15)' },
});
