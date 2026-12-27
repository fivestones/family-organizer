import React, { useCallback, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

// Rows one under another, each as tall as it says it is. Where one goes is known without measuring any of them, so the
// list can be given other rows at any moment, far fewer or far more, and only those near what is in sight are drawn.

/** Drawn above and below what is in sight, in screens. */
const SPARE = 1;
/** The rows drawn are looked at again each time it has gone this much of a screen. */
const STEP = 0.5;

/** The first row that ends under `y`, or the last there is. */
function rowAt(rows, y) {
  let [low, high] = [0, rows.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (rows[middle].top + rows[middle].height > y) high = middle;
    else low = middle + 1;
  }
  return Math.max(0, low);
}
/** How long the list is where `room` of it is in sight: there is space at its end for the last heading to come to the top. */
function lengthOf(rows, room) {
  if (rows.length === 0) return 0;
  const last = rows[rows.length - 1];
  const heading = rows.findLast((row) => row.isHeading) ?? last;
  return Math.max(last.top + last.height, heading.top + room);
}

/**
 * `rows` are `{ key, top, height, isHeading }` and whatever `renderRow` needs of them. It opens at the row `opensAt` finds among
 * them, and given other rows it stays at the one at the top, or at `opensAt` of the new ones until someone scrolls. A
 * new `opensAt` alone does not move it. `onSight` is given the first and last row that are in sight, and `onNearEnd` is
 * called once for each `rows` whose end is near. By its ref it is told to `scrollTo` a row.
 */
export const RowList = React.forwardRef(function RowList({ rows, renderRow, opensAt, onSight, onNearEnd, testID }, ref) {
  const list = useRef(null);
  const height = useRef(0);
  const [room, setRoom] = useState(0);
  const [first] = useState(() => rows[opensAt(rows)]?.top ?? 0);
  const top = useRef(first);
  const [seenFrom, setSeenFrom] = useState(first);
  // The row someone scrolled to, and how far into it. Until then it is at the one it was opened at.
  const scrolledTo = useRef(null);
  // It comes to rest after it was put somewhere as well, which nobody chose.
  const isTouched = useRef(false);

  const sight = useRef('');
  const asked = useRef(null);
  const look = useCallback(() => {
    if (height.current === 0 || rows.length === 0) return;
    setSeenFrom((from) => (Math.abs(from - top.current) >= height.current * STEP ? top.current : from));
    // A row is in sight when more than half of it is.
    const isMostly = (row) => Math.min(row.top + row.height, top.current + height.current) - Math.max(row.top, top.current) > row.height / 2;
    let [start, end] = [rowAt(rows, top.current), rowAt(rows, top.current + height.current - 1)];
    if (start < end && !isMostly(rows[start])) start += 1;
    if (end > start && !isMostly(rows[end])) end -= 1;
    if (sight.current !== `${rows[start].key} ${rows[end].key}`) {
      sight.current = `${rows[start].key} ${rows[end].key}`;
      onSight(rows[start], rows[end]);
    }
    if (asked.current !== rows && rows[rows.length - 1].top - top.current < height.current * 2) {
      asked.current = rows;
      onNearEnd();
    }
  }, [onNearEnd, onSight, rows]);

  const goTo = useCallback(
    (to, animated) => {
      isTouched.current = false;
      const y = Math.max(0, Math.min(lengthOf(rows, height.current) - height.current, to));
      if (!animated) top.current = y;
      list.current?.scrollTo({ y, animated });
      look();
    },
    [look, rows]
  );

  const shown = useRef(rows);
  useLayoutEffect(() => {
    if (shown.current === rows) return;
    const before = shown.current[rowAt(shown.current, top.current)];
    shown.current = rows;
    const isWhereItWas = before && rows[rowAt(rows, before.top)]?.key === before.key && rows[rowAt(rows, before.top)].top === before.top;
    // With more under it, it goes on scrolling as it was.
    if (isWhereItWas && (scrolledTo.current || before.key === rows[opensAt(rows)].key)) {
      look();
      return;
    }
    const at = scrolledTo.current;
    const row = at ? rows.find(({ key }) => key === at.key) : null;
    goTo(row ? row.top + at.into : rows[opensAt(rows)]?.top ?? 0, false);
  }); // `goTo` and `opensAt` are of this drawing, and there is nothing to do unless the rows are others.

  useImperativeHandle(ref, () => ({
    scrollTo: (index) => {
      scrolledTo.current = { key: rows[index].key, into: 0 };
      goTo(rows[index].top, true);
    },
  }), [goTo, rows]);

  const keepPlace = () => {
    const row = isTouched.current ? rows[rowAt(rows, top.current)] : null;
    if (row) scrolledTo.current = { key: row.key, into: top.current - row.top };
  };

  const about = room || 700;
  const from = rowAt(rows, seenFrom - about * (SPARE + STEP));
  const to = rowAt(rows, seenFrom + about * (1 + SPARE + STEP));
  return (
    <ScrollView
      ref={list}
      testID={testID}
      contentOffset={{ x: 0, y: first }}
      contentContainerStyle={{ height: lengthOf(rows, about) }}
      onLayout={({ nativeEvent }) => {
        const isFirst = height.current === 0;
        height.current = nativeEvent.layout.height;
        setRoom(height.current);
        if (isFirst) goTo(first, false);
        else look();
      }}
      onScroll={({ nativeEvent }) => {
        top.current = Math.max(0, nativeEvent.contentOffset.y);
        look();
      }}
      onScrollBeginDrag={() => {
        isTouched.current = true;
      }}
      onScrollEndDrag={keepPlace}
      onMomentumScrollEnd={keepPlace}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
    >
      {rows.slice(from, to + 1).map((row) => (
        <View key={row.key} style={[styles.row, { top: row.top, height: row.height }]}>
          {renderRow(row)}
        </View>
      ))}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 0, right: 0 },
});
