import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

// Coming to a page to see one thing on it: the page scrolls to it and flashes it, once.

export const FLASH_MS = 1500;
/** What is above it may still be coming in for this long. */
const SETTLING_MS = 350;
/** How much of the page stays in sight over it. */
const OVER = 120;

const single = (value) => (Array.isArray(value) ? value[0] : value) || '';

/**
 * What a tab was asked to show by a page that led to it: the thing `at` an address, and the tab they came from
 * (`backTo`), or `null`. It is taken once and put away, so that asking for the same again is seen again. It is over when
 * they go on to another page.
 */
export function useAsked() {
  const params = useLocalSearchParams();
  const [at, backTo] = [single(params.at), single(params.backTo)];
  const [asked, setAsked] = useState(null);
  useEffect(() => {
    if (!at) return;
    setAsked({ at, backTo });
    router.setParams({ at: undefined, backTo: undefined });
  }, [at, backTo]);
  useFocusEffect(useCallback(() => () => setAsked(null), []));
  return asked;
}

/**
 * For a page that was opened to see what is at `address`, once it is there to be drawn (`isReady`). Give the page's
 * ScrollView `scroll` as its ref and a View around all that is in it `content`, and draw each thing in a `Place`. `asked`
 * is another each time it is asked for, on a page that stays.
 */
export function useArrival(address, isReady, asked) {
  const scroll = useRef(null);
  const content = useRef(null);
  const places = useRef(new Map());
  const [flashing, setFlashing] = useState(null);
  // What they came for is shown once, however often the page is ready for it.
  const shown = useRef(null);

  useEffect(() => {
    const goal = asked ?? address;
    if (!address || !isReady || shown.current === goal) return undefined;
    const go = setTimeout(() => {
      const place = places.current.get(address);
      if (!place) return;
      shown.current = goal;
      content.current?.measureInWindow((_x, top) => place.measureInWindow((_left, y) => scroll.current?.scrollTo({ y: Math.max(0, y - top - OVER), animated: true })));
      setFlashing(address);
    }, SETTLING_MS);
    return () => clearTimeout(go);
  }, [address, asked, isReady]);
  useEffect(() => {
    if (!flashing) return undefined;
    const end = setTimeout(() => setFlashing(null), FLASH_MS);
    return () => clearTimeout(end);
  }, [flashing]);

  const put = useCallback((at, view) => (view ? places.current.set(at, view) : places.current.delete(at)), []);
  return { scroll, content, put, flashing };
}

/** The light over what is pointed out, as large as what it is drawn in. */
export function Light() {
  return <Animated.View testID="pointed-out" pointerEvents="none" entering={FadeIn.duration(150)} exiting={FadeOut.duration(500)} style={styles.light} />;
}

/** Where a page draws the thing at `address`. Of several, the last one drawn is gone to. */
export function Place({ arrival, address, style, testID, children }) {
  const { put, flashing } = arrival;
  const hold = useCallback((view) => put(address, view), [address, put]);
  return (
    <View ref={hold} testID={testID} collapsable={false} style={style}>
      {children}
      {flashing === address ? <Light /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  light: { position: 'absolute', top: -4, bottom: -4, left: -4, right: -4, borderRadius: 18, borderWidth: 4, borderColor: '#F5C343', backgroundColor: 'rgba(245,195,67,0.15)' },
});
