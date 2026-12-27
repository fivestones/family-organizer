import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { addDays, daysBetween } from '../../lib/data';
import { daysFrom, monthsInSight, weekStart } from './calendar-data';

// The weeks of the month view, one under another, from 1900 to 2200: further than anyone will scroll. Every week is as
// tall as the next, so where one is needs no measuring, and only those near what is in sight are drawn.

const FIRST_WEEK = weekStart('1900-01-01');
const WEEK_COUNT = rowOf('2200-01-01');
/** Drawn above and below what is in sight, for a list that is scrolling fast. */
const SPARE = 8;
/** The weeks drawn are changed this many at a time. */
const STEP = 2;
/** Further than this is not scrolled through on the way to a day. */
const FAR = 10;

function rowOf(day) {
  return Math.floor(daysBetween(FIRST_WEEK, day) / 7);
}
const within = (row) => Math.max(0, Math.min(WEEK_COUNT - 1, row));
const drawnFrom = (topRow) => Math.max(0, Math.floor(topRow / STEP) * STEP - SPARE);

/**
 * The week to begin at to show a day: a week or two above it, so that the months it is in are those that are named and
 * colored, whichever part of them it is in.
 */
export function weekToShow(day, count) {
  const week = weekStart(day);
  const month = monthsInSight(day, day);
  const isRight = (above) => {
    const first = addDays(week, -7 * above);
    const seen = monthsInSight(first, addDays(first, count * 7 - 1));
    return above < count && seen.gregorian === month.gregorian && seen.nepali === month.nepali;
  };
  return addDays(week, -7 * ([2, 1, 3, 0, 4].find(isRight) ?? Math.min(2, Math.max(0, count - 1))));
}

const Week = React.memo(function Week({ row, weekHeight, renderWeek }) {
  return <View style={[styles.week, { top: row * weekHeight, height: weekHeight }]}>{renderWeek(daysFrom(addDays(FIRST_WEEK, row * 7), 7))}</View>;
});

/**
 * `jump` is what to show, a new one each time someone asks to be taken somewhere: `{ day }`, or `{ first }` for the week
 * to begin at. `onSight` is given the first and the last day in sight. When `weekHeight` changes, it stays at its week.
 */
export function Weeks({ jump, weekHeight, renderWeek, onSight, testID }) {
  const list = useRef(null);
  const weeksIn = useCallback((room) => Math.ceil(room / weekHeight) + STEP + 2 * SPARE, [weekHeight]);
  const height = useRef(0);
  const topFor = (to) => {
    const first = to.first ?? weekToShow(to.day, height.current > 0 ? Math.max(1, Math.round(height.current / weekHeight)) : 5);
    const lowest = WEEK_COUNT * weekHeight - height.current;
    return Math.min(lowest, within(rowOf(first)) * weekHeight);
  };
  const [opensAt] = useState(() => topFor(jump));
  const top = useRef(opensAt);
  // It opens with only what is about to be in sight.
  const [{ from, count }, setDrawn] = useState(() => ({ from: Math.floor(opensAt / weekHeight), count: 8 }));
  const slots = weeksIn(useWindowDimensions().height);

  const sight = useRef('');
  const look = useCallback(() => {
    if (height.current === 0) return;
    const next = drawnFrom(top.current / weekHeight);
    const wanted = Math.min(WEEK_COUNT - next, weeksIn(height.current));
    setDrawn((drawn) => (drawn.from === next && drawn.count === wanted ? drawn : { from: next, count: wanted }));
    // A week is in sight when half of it is.
    const first = within(Math.round(top.current / weekHeight));
    const last = Math.max(first, within(Math.round((top.current + height.current) / weekHeight) - 1));
    if (sight.current === `${first} ${last}`) return;
    sight.current = `${first} ${last}`;
    onSight(addDays(FIRST_WEEK, first * 7), addDays(FIRST_WEEK, last * 7 + 6));
  }, [onSight, weekHeight, weeksIn]);

  const drawnAt = useRef(weekHeight);
  useLayoutEffect(() => {
    if (weekHeight === drawnAt.current) return;
    top.current = Math.round(top.current / drawnAt.current) * weekHeight;
    drawnAt.current = weekHeight;
    list.current?.scrollTo({ y: top.current, animated: false });
    look();
  }, [look, weekHeight]);

  const jumped = useRef(jump);
  useEffect(() => {
    if (jump === jumped.current) return;
    jumped.current = jump;
    const to = topFor(jump);
    // Years are not flown past: it goes most of the way at once, and scrolls the rest.
    if (Math.abs(to - top.current) > FAR * weekHeight) {
      const near = to + Math.sign(top.current - to) * (SPARE - STEP) * weekHeight;
      top.current = Math.max(0, near);
      look();
      list.current?.scrollTo({ y: top.current, animated: false });
    }
    list.current?.scrollTo({ y: to, animated: true });
  }); // `topFor` is of this drawing, and there is nothing to do unless `jump` is new.

  return (
    <ScrollView
      ref={list}
      testID={testID}
      contentOffset={{ x: 0, y: opensAt }}
      contentContainerStyle={{ height: WEEK_COUNT * weekHeight }}
      onLayout={({ nativeEvent }) => {
        const isFirst = height.current === 0;
        height.current = nativeEvent.layout.height;
        if (isFirst) {
          top.current = topFor(jumped.current);
          list.current?.scrollTo({ y: top.current, animated: false });
        }
        look();
      }}
      onScroll={({ nativeEvent }) => {
        top.current = Math.max(0, nativeEvent.contentOffset.y);
        look();
      }}
      scrollEventThrottle={16}
      // A tap on the clock would go back to 1900.
      scrollsToTop={false}
      showsVerticalScrollIndicator={false}
    >
      {Array.from({ length: Math.min(count, slots) }, (_, index) => (
        // A week that has gone out of reach is drawn again as one that is coming.
        <Week key={(from + index) % slots} row={from + index} weekHeight={weekHeight} renderWeek={renderWeek} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  week: { position: 'absolute', left: 0, right: 0 },
});
