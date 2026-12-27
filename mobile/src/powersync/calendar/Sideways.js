import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { runOnJS, scrollTo, useAnimatedRef, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { addDays, daysBetween } from '../../lib/data';
import { daysFrom } from './calendar-data';

// Days beside each other, scrolled through sideways for as far as anyone goes, and always at rest at the beginning of
// one. They are drawn in strips, one over another, which move as one: whichever a finger is on, the others go along.

/** Days either way of the one it opened at. Near an end, once it is at rest, it begins again from the day it is at. */
const SPAN = 1000;
const NEAR_END = 100;
/** Further than this many times what is in sight is not scrolled through on the way to a day. */
const FAR = 2;

/** One strip's part in it: it leads while it was the last to be touched. */
function useStrip(name, led, page, pageWidth, [mine, one, other], onPage, onRest) {
  const onScroll = useAnimatedScrollHandler(
    {
      onBeginDrag: () => {
        led.value = name;
      },
      onScroll: ({ contentOffset: { x } }) => {
        if (led.value !== name) return;
        scrollTo(one, x, 0, false);
        scrollTo(other, x, 0, false);
        const at = Math.floor(x / pageWidth);
        if (at !== page.value) {
          page.value = at;
          runOnJS(onPage)(at);
        }
      },
      onEndDrag: ({ contentOffset: { x } }) => {
        if (led.value === name) runOnJS(onRest)(x);
      },
      onMomentumEnd: ({ contentOffset: { x } }) => {
        if (led.value === name) runOnJS(onRest)(x);
      },
    },
    [name, one, onPage, onRest, other, pageWidth]
  );
  return { ref: mine, onScroll };
}

/**
 * `first` is the day it is to be at, `count` how many are in sight, and `onFirst` is told when someone has scrolled to
 * another. Gives the days to draw, `days`, and what each `Strip` needs.
 */
export function useSideways({ first, count, columnWidth, onFirst }) {
  const [anchor, setAnchor] = useState(first);
  const step = Math.max(count, 3);
  const [names, allDay, hours] = [useAnimatedRef(), useAnimatedRef(), useAnimatedRef()];
  const led = useSharedValue('hours');
  const page = useSharedValue(Math.floor(SPAN / step));
  const [drawnPage, setDrawnPage] = useState(() => Math.floor((SPAN + daysBetween(anchor, first)) / step));

  const restsAt = useRef(null);
  const rest = useCallback(
    (x) => {
      const index = Math.round(x / columnWidth);
      // Let go of between two days, it goes on to one of them.
      if (Math.abs(index * columnWidth - x) > 1) return;
      const day = addDays(anchor, index - SPAN);
      if (day === restsAt.current?.first) return;
      restsAt.current = { ...restsAt.current, first: day };
      onFirst(day);
    },
    [anchor, columnWidth, onFirst]
  );
  const pageWidth = step * columnWidth;
  const strips = {
    names: useStrip('names', led, page, pageWidth, [names, allDay, hours], setDrawnPage, rest),
    allDay: useStrip('allDay', led, page, pageWidth, [allDay, names, hours], setDrawnPage, rest),
    hours: useStrip('hours', led, page, pageWidth, [hours, names, allDay], setDrawnPage, rest),
  };

  const place = useCallback(() => {
    const x = (SPAN + daysBetween(anchor, restsAt.current.first)) * columnWidth;
    for (const strip of [names, allDay, hours]) strip.current?.scrollTo({ x, y: 0, animated: false });
  }, [allDay, anchor, columnWidth, hours, names]);

  useLayoutEffect(() => {
    const before = restsAt.current;
    const isAsItWas = before?.anchor === anchor && before.columnWidth === columnWidth && before.step === step;
    const index = SPAN + daysBetween(anchor, first);
    if (index < NEAR_END || index > 2 * SPAN - NEAR_END) {
      setAnchor(first);
      return;
    }
    // Someone scrolled to it.
    if (isAsItWas && before.first === first) return;
    restsAt.current = { first, anchor, columnWidth, step };
    if (isAsItWas && Math.abs(daysBetween(before.first, first)) <= FAR * count) {
      led.value = 'hours';
      hours.current?.scrollTo({ x: index * columnWidth, y: 0, animated: true });
      return;
    }
    const at = Math.floor(index / step);
    page.value = at;
    setDrawnPage(at);
    place();
  }, [anchor, columnWidth, count, first, hours, led, page, place, step]);

  // What is in sight, and as much again on either side of it.
  const from = (drawnPage - 1) * step;
  return {
    days: daysFrom(addDays(anchor, from - SPAN), 3 * step + count),
    strips,
    // Every day but the drawn ones is room for it.
    before: from * columnWidth,
    width: (2 * SPAN + count) * columnWidth,
    opensAt: SPAN * columnWidth,
    onLayout: place,
    snapping: { snapToInterval: columnWidth, decelerationRate: 'fast', disableIntervalMomentum: count === 1 },
  };
}

/** A row of what the days have, as wide as every day there is. `sideways` is what `useSideways` gave, `name` this one's. */
export function Strip({ sideways, name, testID, style, children }) {
  const { ref, onScroll } = sideways.strips[name];
  const [contentOffset] = useState(() => ({ x: sideways.opensAt, y: 0 }));
  const isPlaced = useRef(false);
  return (
    <Animated.ScrollView
      ref={ref}
      testID={testID}
      horizontal
      style={style}
      contentOffset={contentOffset}
      contentContainerStyle={{ width: sideways.width }}
      onLayout={() => {
        if (isPlaced.current) return;
        isPlaced.current = true;
        sideways.onLayout();
      }}
      onScroll={onScroll}
      scrollEventThrottle={1}
      {...sideways.snapping}
      directionalLockEnabled
      scrollsToTop={false}
      showsHorizontalScrollIndicator={false}
    >
      <View style={{ width: sideways.before }} />
      {children}
    </Animated.ScrollView>
  );
}
