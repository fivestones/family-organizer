import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';

// A sheet over the bottom of the calendar that leaves the rest of it in use, so that what is changed on the sheet is
// seen behind it. Its top is pulled up to show more of it and down to show less, and all the way down to put it away.

const SLIDE_MS = 220;
/** The least there is of it: its top, and a little of what is under that. */
const LEAST = 132;
/** What is left of the calendar over the most there is of it. */
const LEFT_OVER = 24;
/** Let go of while moving, it goes on for this long. */
const CARRY_SECONDS = 0.15;

/** How much of a sheet can be shown: a little, half, or as much as there is room for or it has. */
function stopsFor(room, needed) {
  const most = Math.max(LEAST, Math.min(room - LEFT_OVER, needed));
  return [LEAST, Math.round(room * 0.46), most].filter((stop, index, all) => index === 2 || (stop < most - 40 && stop > (all[index - 1] ?? 0)));
}

/** `actions` go beside the close button. */
export function PullSheet({ visible, title, actions, onClose, testID, children }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [isDrawn, setDrawn] = useState(visible);
  if (visible && !isDrawn) setDrawn(true);

  const over = useRef(null);
  const [room, setRoom] = useState(0);
  const [topHeight, setTopHeight] = useState(0);
  const [bodyHeight, setBodyHeight] = useState(0);
  const [keyboardTop, setKeyboardTop] = useState(null);
  const [covered, setCovered] = useState(0);
  const isMeasured = room > 0 && topHeight > 0 && bodyHeight > 0;
  const stops = useMemo(() => stopsFor(room, topHeight + bodyHeight), [bodyHeight, room, topHeight]);

  // Which stop it is at, counted from the least. It opens at half, or whole when it is no bigger.
  const [wantedStop, setStop] = useState(1);
  const stop = Math.min(wantedStop, stops.length - 1);
  // The keyboard takes from the bottom, and the sheet goes up by as much.
  const shown = Math.min(room - LEFT_OVER, stops[stop] + covered);

  const hidden = useSharedValue(10_000);
  useEffect(() => {
    if (!isDrawn) return undefined;
    if (visible) {
      if (!isMeasured) return undefined;
      // It comes up from under the calendar's edge.
      if (hidden.value > room) hidden.value = room;
      hidden.value = withTiming(room - shown, { duration: SLIDE_MS });
      return undefined;
    }
    hidden.value = withTiming(room, { duration: SLIDE_MS });
    const gone = setTimeout(() => {
      setDrawn(false);
      setStop(1);
      hidden.value = 10_000;
    }, SLIDE_MS);
    return () => clearTimeout(gone);
  }, [hidden, isDrawn, isMeasured, room, shown, visible]);

  useEffect(() => {
    if (!visible) return undefined;
    const [shows, hides] = Platform.OS === 'ios' ? ['keyboardWillShow', 'keyboardWillHide'] : ['keyboardDidShow', 'keyboardDidHide'];
    const subscriptions = [
      Keyboard.addListener(shows, ({ endCoordinates }) => setKeyboardTop(endCoordinates.screenY)),
      Keyboard.addListener(hides, () => setKeyboardTop(null)),
    ];
    return () => {
      subscriptions.forEach((subscription) => subscription.remove());
      setKeyboardTop(null);
    };
  }, [visible]);
  // Looked at again as the room changes, since the tab bar goes away for the keyboard.
  useEffect(() => {
    if (keyboardTop === null) setCovered(0);
    else over.current?.measureInWindow((_x, y, _width, height) => setCovered(Math.max(0, y + height - keyboardTop)));
  }, [keyboardTop, room]);

  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  const pull = useMemo(() => {
    let from = 0;
    let to = shown;
    return Gesture.Pan()
      .runOnJS(true)
      .onStart(({ absoluteY }) => {
        from = absoluteY;
        to = shown;
      })
      .onUpdate(({ absoluteY }) => {
        to = Math.max(0, Math.min(room - LEFT_OVER, shown + from - absoluteY));
        hidden.value = room - to;
      })
      .onEnd(({ velocityY = 0 }) => {
        const goesTo = to - velocityY * CARRY_SECONDS - covered;
        if (goesTo < LEAST * 0.6) {
          Keyboard.dismiss();
          close.current();
          return;
        }
        const nearest = stops.reduce((best, height, index) => (Math.abs(height - goesTo) < Math.abs(stops[best] - goesTo) ? index : best), 0);
        setStop(nearest);
        // Back to where it was, if that is the nearest: nothing else would say so.
        hidden.value = withTiming(room - Math.min(room - LEFT_OVER, stops[nearest] + covered), { duration: SLIDE_MS });
      });
  }, [covered, hidden, room, shown, stops]);

  const place = useAnimatedStyle(() => ({ transform: [{ translateY: hidden.value }] }));
  if (!isDrawn) return null;

  const isMost = stop === stops.length - 1;
  const resize = (by) => {
    if (stop + by < 0) onClose();
    else setStop(Math.min(stops.length - 1, stop + by));
  };
  return (
    <View ref={over} style={styles.over} pointerEvents="box-none" collapsable={false} onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.height)}>
      <Animated.View testID={testID} style={[styles.sheet, { height: room }, place]}>
        <GestureDetector gesture={pull}>
          <View onLayout={({ nativeEvent }) => setTopHeight(nativeEvent.layout.height)} collapsable={false}>
            <Pressable
              accessibilityRole="adjustable"
              accessibilityLabel={`${title}, show more or less`}
              accessibilityValue={{ text: `${Math.round((stops[stop] / Math.max(1, room)) * 100)}% open` }}
              accessibilityActions={[{ name: 'increment', label: 'Show more' }, { name: 'decrement', label: 'Show less' }]}
              onAccessibilityAction={({ nativeEvent }) => resize(nativeEvent.actionName === 'increment' ? 1 : -1)}
              onPress={() => resize(isMost ? -stop : 1)}
              style={styles.handleArea}
            >
              <View style={styles.handle} />
            </Pressable>
            <View style={styles.header}>
              <Text style={styles.title} accessibilityRole="header">{title}</Text>
              <View style={styles.headerActions}>
                {actions}
                <Pressable style={styles.closeButton} onPress={onClose} hitSlop={6} accessibilityRole="button" accessibilityLabel="Close">
                  <Ionicons name="close" size={20} color={colors.inkMuted} />
                </Pressable>
              </View>
            </View>
          </View>
        </GestureDetector>
        {/* What is under the edge or the keyboard is room to scroll by, so that all of it can be brought into sight. */}
        <ScrollView
          contentContainerStyle={{ paddingBottom: Math.max(0, room - shown + covered) }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.body} onLayout={({ nativeEvent }) => setBodyHeight(nativeEvent.layout.height)}>{children}</View>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    over: {
      ...StyleSheet.absoluteFillObject,
      overflow: 'hidden',
    },
    sheet: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      backgroundColor: colors.panel,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: colors.line,
      shadowColor: colors.canvasStrong,
      shadowOffset: { width: 0, height: -6 },
      shadowOpacity: 0.16,
      shadowRadius: 16,
      elevation: 12,
    },
    handleArea: {
      alignItems: 'center',
      paddingTop: 10,
      paddingBottom: 8,
    },
    handle: {
      width: 46,
      height: 5,
      borderRadius: 999,
      backgroundColor: withAlpha(colors.locked, 0.76),
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
    },
    title: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 20,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    closeButton: {
      padding: 6,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
    },
    body: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.lg,
      gap: spacing.lg,
    },
  });
