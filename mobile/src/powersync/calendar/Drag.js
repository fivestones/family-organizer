import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { daysBetween } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { withAlpha } from '../../theme/tokens';
import { daysOf, movedDates, whenIs } from './calendar-data';
import { PointedOut } from './PointedOut';

// Moving an event by holding it and dragging it to another day or, on a day's hours, to another time. It moves by as far
// as it was dragged, wherever in it the finger was. All the while, the calendar shows where it would land if it were let
// go of now, and letting go puts it there.

const HOLD_MS = 500;
const GHOST = { width: 200, height: 50 };
/** The event is carried above the finger, which would hide where it is going. */
const ABOVE_FINGER = 30;
const STEP_MINUTES = 15;
const MEASURED_FOR_MS = 400;

const DragContext = createContext(null);
const AreaContext = createContext(null);

const frameOf = (ref) =>
  new Promise((resolve) => {
    if (ref.current) ref.current.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
    else resolve(null);
  });
const isIn = (frame, x, y) => frame !== null && x >= frame.x && x <= frame.x + frame.width && y >= frame.y && y <= frame.y + frame.height;

/** `onMove` is given what was dragged: `{ event, days, minutes }`, how far it went. */
export function DragProvider({ onMove, today, style, children }) {
  const { colors } = useAppTheme();
  const [ghost, setGhost] = useState(null);
  const container = useRef(null);
  const left = useSharedValue(0);
  const top = useSharedValue(0);
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.85);

  const moved = useRef(onMove);
  useEffect(() => {
    moved.current = onMove;
  }, [onMove]);

  const drag = useMemo(() => {
    const targets = new Set();
    const heard = new Set();
    let held = null;
    let landing = null;
    let origin = { x: 0, y: 0, width: 0 };
    let frames = [];
    let measuring = null;
    let measuredAt = 0;
    let fading = null;

    const place = (x, y) => {
      const furthest = Math.max(4, origin.width - GHOST.width - 4);
      left.value = Math.max(4, Math.min(furthest, x - origin.x - GHOST.width / 2));
      top.value = y - origin.y - GHOST.height - ABOVE_FINGER;
    };
    const land = (next) => {
      if (landing?.days === next?.days && landing?.minutes === next?.minutes && landing?.event.id === next?.event.id) return;
      if (landing && next) void Haptics.selectionAsync();
      landing = next;
      heard.forEach((hear) => hear());
    };
    const letGo = () => {
      held = null;
      land(null);
      heard.forEach((hear) => hear());
      opacity.value = withTiming(0, { duration: 120 });
      scale.value = withTiming(0.85, { duration: 120 });
      clearTimeout(fading);
      fading = setTimeout(() => setGhost(null), 140);
    };
    // Where everything is. A list may have been scrolled since it was laid out, and what is scrolled out of its area is
    // under something else, so it is looked at as a drag begins and again now and then while it lasts.
    const measure = () => {
      const areas = new Map();
      const areaOf = (ref) => {
        if (ref && !areas.has(ref)) areas.set(ref, frameOf(ref));
        return ref ? areas.get(ref) : null;
      };
      return (measuring ??= Promise.all(
        Array.from(targets, async (target) => {
          const [frame, area] = await Promise.all([frameOf(target.ref), areaOf(target.area)]);
          return { target, frame, area };
        })
      ).then((found) => {
        frames = found;
        measuredAt = Date.now();
        measuring = null;
      }));
    };
    /** Where what is held would land from here: how far that is from where it was, or `null` off every day. */
    const aim = (x, y) => {
      const target = frames.find(({ target: { area: hasArea }, frame, area }) => isIn(frame, x, y) && (!hasArea || isIn(area, x, y)))?.target;
      if (!target) return null;
      const days = daysBetween(held.day, target.day);
      const isOnHours = target.hourHeight && held.hourHeight && !held.event.isAllDay;
      const minutes = isOnHours ? Math.round((((y - held.y) / target.hourHeight) * 60) / STEP_MINUTES) * STEP_MINUTES : 0;
      const event = { ...held.event, ...movedDates(held.event, days, minutes) };
      const [first, last] = daysOf(event);
      return { event, days, minutes, first, last };
    };

    return {
      stop: () => clearTimeout(fading),
      register(target) {
        targets.add(target);
        return () => targets.delete(target);
      },
      subscribe(hear) {
        heard.add(hear);
        return () => heard.delete(hear);
      },
      landing: () => landing,
      held: () => held,
      async start(thing, x, y) {
        const mine = { ...thing, x, y };
        held = mine;
        heard.forEach((hear) => hear());
        clearTimeout(fading);
        setGhost(thing.event.title || 'Untitled');
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        frames = [];
        const [frame] = await Promise.all([frameOf(container), measure()]);
        if (frame) origin = frame;
        if (held !== mine) return;
        place(mine.atX ?? x, mine.atY ?? y);
        land(aim(mine.atX ?? x, mine.atY ?? y));
        opacity.value = withTiming(0.95, { duration: 150 });
        scale.value = withSpring(1, { damping: 14, stiffness: 200 });
      },
      move(x, y) {
        if (!held) return;
        Object.assign(held, { atX: x, atY: y });
        place(x, y);
        if (frames.length > 0) land(aim(x, y));
        if (Date.now() - measuredAt > MEASURED_FOR_MS) void measure();
      },
      async drop(x, y) {
        const thing = held;
        if (!thing) return;
        if (frames.length === 0) await measure();
        if (held !== thing) return;
        const lands = aim(x, y);
        letGo();
        void Haptics.notificationAsync(lands ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
        if (lands && (lands.days !== 0 || lands.minutes !== 0)) moved.current({ event: thing.event, days: lands.days, minutes: lands.minutes });
      },
      /** Lets go of it where it was. With an `owner`, only if that is what is being dragged. */
      cancel(owner) {
        if (held && (!owner || held.owner === owner)) letGo();
      },
    };
  }, [left, opacity, scale, top]);
  useEffect(() => drag.stop, [drag]);

  const ghostStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: left.value }, { translateY: top.value }, { scale: scale.value }],
    opacity: opacity.value,
  }));

  return (
    <DragContext.Provider value={drag}>
      <View ref={container} style={style} collapsable={false}>
        {children}
        {ghost === null ? null : (
          <Animated.View pointerEvents="none" testID="calendar-dragged" style={[styles.ghost, { backgroundColor: colors.accentCalendar }, ghostStyle]}>
            <Animated.Text style={[styles.ghostText, { color: colors.onAccent }]} numberOfLines={1}>{ghost}</Animated.Text>
            <WhereTo today={today} style={[styles.ghostWhere, { color: colors.onAccent }]} />
          </Animated.View>
        )}
      </View>
    </DragContext.Provider>
  );
}

/** Live. What `select` makes of where the event being dragged would land: `{ event, days, minutes, first, last }`, or `null`. */
export function useLanding(select) {
  const drag = useContext(DragContext);
  return useSyncExternalStore(drag.subscribe, () => select(drag.landing()));
}

function WhereTo({ today, style }) {
  const where = useLanding(useCallback((landing) => (landing && (landing.days !== 0 || landing.minutes !== 0) ? whenIs(landing.event, today) : 'Stays where it is'), [today]));
  return <Animated.Text style={style} numberOfLines={1}>{where}</Animated.Text>;
}

/** An event to tap, or to hold and drag. `day` is the day it is drawn on, and `hourHeight` is given where it is drawn at its time. */
export function DraggableEvent({ event, day, hourHeight, enabled, onPress, accessibilityLabel, style, children }) {
  const drag = useContext(DragContext);
  const owner = useRef({}).current;
  const isHeld = useSyncExternalStore(drag.subscribe, () => drag.held()?.event.occurrenceKey === event.occurrenceKey);
  // One taken off the screen as it is dragged, by a change from another device, has nowhere to be put.
  useEffect(() => () => drag.cancel(owner), [drag, owner]);
  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(enabled)
        .activateAfterLongPress(HOLD_MS)
        .runOnJS(true)
        .onStart((touch) => void drag.start({ event, day, hourHeight, owner }, touch.absoluteX, touch.absoluteY))
        .onUpdate((touch) => drag.move(touch.absoluteX, touch.absoluteY))
        .onEnd((touch, succeeded) => (succeeded ? void drag.drop(touch.absoluteX, touch.absoluteY) : drag.cancel(owner))),
    [day, drag, enabled, event, hourHeight, owner]
  );
  return (
    <GestureDetector gesture={gesture}>
      <View style={[style, isHeld && styles.held]} collapsable={false}>
        <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={() => onPress(event)} style={style ? styles.fill : null}>
          {children}
        </Pressable>
        <PointedOut event={event} />
      </View>
    </GestureDetector>
  );
}

/** What of a scrolled list can be seen: an event is dropped only on a day inside it. */
export function DropArea({ testID, style, children }) {
  const ref = useRef(null);
  return (
    <AreaContext.Provider value={ref}>
      <View ref={ref} testID={testID} style={style} collapsable={false}>
        {children}
      </View>
    </AreaContext.Provider>
  );
}

/**
 * A day an event can be dropped on, which is marked while one would land on it. With `hourHeight` it is that day's
 * hours, from midnight, and whoever draws those marks the time. With `allDayOnly` an event at a time is not marked.
 */
export function DropTarget({ day, hourHeight, allDayOnly, testID, style, children }) {
  const drag = useContext(DragContext);
  const area = useContext(AreaContext);
  const ref = useRef(null);
  useEffect(() => drag.register({ ref, area, day, hourHeight }), [area, day, drag, hourHeight]);
  return (
    <View ref={ref} testID={testID} style={style} collapsable={false}>
      {children}
      {hourHeight ? null : <LandsHere day={day} allDayOnly={allDayOnly} />}
    </View>
  );
}

function LandsHere({ day, allDayOnly }) {
  const { colors } = useAppTheme();
  const lands = useLanding((landing) => landing !== null && day >= landing.first && day <= landing.last && (!allDayOnly || landing.event.isAllDay));
  if (!lands) return null;
  return (
    <View
      pointerEvents="none"
      testID={`calendar-lands-${day}`}
      style={[StyleSheet.absoluteFill, styles.lands, { borderColor: colors.accentCalendar, backgroundColor: withAlpha(colors.accentCalendar, 0.3) }]}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  held: { opacity: 0.35 },
  lands: { borderWidth: 2, borderRadius: 8 },
  ghost: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: GHOST.width,
    height: GHOST.height,
    borderRadius: 10,
    paddingHorizontal: 10,
    justifyContent: 'center',
    zIndex: 9999,
    elevation: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  ghostText: { fontWeight: '800', fontSize: 13 },
  ghostWhere: { fontWeight: '700', fontSize: 12, marginTop: 1 },
});
