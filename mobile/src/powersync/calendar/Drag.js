import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { daysBetween } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';

// Moving an event by holding it and dragging it to another day or, on a day's hours, to another time. It moves by as far
// as it was dragged, wherever in it the finger was.

const HOLD_MS = 500;
const GHOST = { width: 140, height: 44 };
const STEP_MINUTES = 15;

const DragContext = createContext(null);
const AreaContext = createContext(null);

const frameOf = (ref) =>
  new Promise((resolve) => {
    if (ref.current) ref.current.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
    else resolve(null);
  });
const isIn = (frame, x, y) => frame !== null && x >= frame.x && x <= frame.x + frame.width && y >= frame.y && y <= frame.y + frame.height;

/** `onMove` is given what was dragged: `{ event, days, minutes }`, how far it went. */
export function DragProvider({ onMove, style, children }) {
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
    let held = null;
    let origin = { x: 0, y: 0 };
    let fading = null;

    const place = (x, y) => {
      left.value = x - origin.x - GHOST.width / 2;
      top.value = y - origin.y - GHOST.height / 2;
    };
    const letGo = () => {
      held = null;
      opacity.value = withTiming(0, { duration: 120 });
      scale.value = withTiming(0.85, { duration: 120 });
      clearTimeout(fading);
      fading = setTimeout(() => setGhost(null), 140);
    };
    // Where everything is as it is dropped: a list may have been scrolled since it was laid out, and what is scrolled
    // out of its area is under something else.
    const targetAt = async (x, y) => {
      const found = await Promise.all(
        Array.from(targets, async (target) => {
          const [frame, area] = await Promise.all([frameOf(target.ref), target.area ? frameOf(target.area) : null]);
          return isIn(frame, x, y) && (!target.area || isIn(area, x, y)) ? target : null;
        })
      );
      return found.find(Boolean) || null;
    };

    return {
      stop: () => clearTimeout(fading),
      register(target) {
        targets.add(target);
        return () => targets.delete(target);
      },
      async start(thing, x, y) {
        held = { ...thing, x, y };
        clearTimeout(fading);
        setGhost(thing.event.title || 'Untitled');
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const frame = await frameOf(container);
        if (frame) origin = frame;
        if (!held) return;
        place(x, y);
        opacity.value = withTiming(0.9, { duration: 150 });
        scale.value = withSpring(1.05, { damping: 12, stiffness: 200 });
      },
      move(x, y) {
        if (held) place(x, y);
      },
      async drop(x, y) {
        const thing = held;
        if (!thing) return;
        letGo();
        const target = await targetAt(x, y);
        const days = target ? daysBetween(thing.day, target.day) : 0;
        const isOnHours = target?.hourHeight && thing.hourHeight && !thing.event.isAllDay;
        const minutes = isOnHours ? Math.round((((y - thing.y) / target.hourHeight) * 60) / STEP_MINUTES) * STEP_MINUTES : 0;
        void Haptics.notificationAsync(target ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
        if (days !== 0 || minutes !== 0) moved.current({ event: thing.event, days, minutes });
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
          <Animated.View pointerEvents="none" style={[styles.ghost, { backgroundColor: colors.accentCalendar }, ghostStyle]}>
            <Animated.Text style={[styles.ghostText, { color: colors.onAccent }]} numberOfLines={1}>{ghost}</Animated.Text>
          </Animated.View>
        )}
      </View>
    </DragContext.Provider>
  );
}

/** An event to tap, or to hold and drag. `day` is the day it is drawn on, and `hourHeight` is given where it is drawn at its time. */
export function DraggableEvent({ event, day, hourHeight, enabled, onPress, accessibilityLabel, style, children }) {
  const drag = useContext(DragContext);
  const owner = useRef({}).current;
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
      <View style={style} collapsable={false}>
        <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={() => onPress(event)} style={style ? styles.fill : null}>
          {children}
        </Pressable>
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

/** A day an event can be dropped on. With `hourHeight` it is that day's hours, from midnight. */
export function DropTarget({ day, hourHeight, testID, style, children }) {
  const drag = useContext(DragContext);
  const area = useContext(AreaContext);
  const ref = useRef(null);
  useEffect(() => drag.register({ ref, area, day, hourHeight }), [area, day, drag, hourHeight]);
  return (
    <View ref={ref} testID={testID} style={style} collapsable={false}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  ghost: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: GHOST.width,
    height: GHOST.height,
    borderRadius: 8,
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
});
