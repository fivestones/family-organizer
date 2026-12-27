import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { dayName } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { AddButton } from './AddButton';
import { eventTime, nepaliDay } from './calendar-data';
import { DraggableEvent } from './Drag';
import { EventPeople, peopleInWords } from './EventPeople';
import { usePull } from './pull';

// What is on the day chosen in the month view: under the weeks, or beside them on a screen on its side. A handle makes it
// larger or smaller, and what it gives up goes to the weeks. Pulled small enough, it closes, and only the handle is left.

const HANDLE = 22;
const SETTLE_MS = 180;
/** Until it has been pulled to a size, one under the weeks is as tall as what is on the day, up to this. */
const TALLEST_BY_ITSELF = 240;
const BY_ITSELF = -1;
/** What it can be pulled to: no smaller than its text needs, and no larger than leaves the weeks some room. */
const TALL = { least: 88, closesUnder: 60, most: 0.62 };
const WIDE = { least: 170, closesUnder: 120, most: 0.5 };

const between = (least, value, most) => Math.max(least, Math.min(most, value));

/**
 * `size` is what was kept for it: none until it is first pulled, and less than none while it is closed, when it is the
 * size it opens to again. `onSize` is given the next.
 */
export function DayPanel({ isWide, size, onSize, day, today, events, showBs, canAdd, canEdit, isPaused, isLoading, error, personName, family, bottom, onAdd, onLogin, onOpenEvent }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width, height } = useWindowDimensions();
  const { least, closesUnder, most } = isWide ? WIDE : TALL;
  const fit = (value) => between(least, value, Math.round((isWide ? width : height) * most));

  const isOpen = size >= 0;
  const openTo = Math.abs(size) >= least ? fit(Math.abs(size)) : isWide ? Math.round(between(210, width * 0.28, 340)) : BY_ITSELF;
  const closed = isWide ? 0 : HANDLE;
  const target = isOpen ? openTo : closed;

  const extent = useSharedValue(target);
  useEffect(() => {
    extent.value = target === BY_ITSELF || extent.value === BY_ITSELF ? target : withTiming(target, { duration: SETTLE_MS });
  }, [extent, target]);
  const measured = useRef(0);
  const from = useRef(0);
  // Pulled open again, it shows what is on it as it comes.
  const [isPulled, setIsPulled] = useState(false);
  const isSeen = isOpen || isPulled;

  const pull = usePull(
    {
      onStart: () => {
        from.current = isOpen ? measured.current : closed;
        setIsPulled(true);
      },
      onPull: (more) => {
        extent.value = between(closed, from.current + more, fit(Infinity));
      },
      onLetGo: (more) => {
        const reached = from.current + more;
        setIsPulled(false);
        if (reached < closesUnder) {
          extent.value = withTiming(closed, { duration: SETTLE_MS });
          onSize(-Math.max(1, Math.abs(size)));
        } else {
          extent.value = withTiming(fit(reached), { duration: SETTLE_MS });
          onSize(fit(reached));
        }
      },
    },
    isWide
  );
  const toggle = () => {
    if (!pull.wasPulled()) onSize(isOpen ? -Math.max(1, size) : Math.abs(size) >= least ? Math.abs(size) : 0);
  };
  const place = useAnimatedStyle(() => {
    if (isWide) return { width: extent.value };
    return extent.value === BY_ITSELF ? { height: 'auto', maxHeight: TALLEST_BY_ITSELF } : { height: extent.value, maxHeight: '100%' };
  });

  const nepali = showBs ? nepaliDay(day) : null;
  const handle = (
    <Pressable
      testID="calendar-panel-handle"
      style={isWide ? styles.handleWide : styles.handleTall}
      hitSlop={isWide ? { left: 8, right: 8 } : { top: 8 }}
      onPress={toggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: isOpen }}
      accessibilityLabel={isOpen ? 'Hide the day’s events' : 'Show the day’s events'}
      accessibilityHint="Pull it to make them larger or smaller"
    >
      <View style={isWide ? styles.gripWide : styles.gripTall} />
    </Pressable>
  );
  const header = (
    <View style={styles.header}>
      <View style={styles.names}>
        <Text style={styles.title}>{dayName(day, 'full', { today })}</Text>
        <Text style={styles.meta}>
          {nepali ? <Text style={styles.nepali}>{`${nepali.month} ${nepali.day}`}</Text> : null}
          {`${nepali ? ' · ' : ''}${events.length} event${events.length === 1 ? '' : 's'}${personName ? ` · ${personName}` : ''}`}
        </Text>
      </View>
      <AddButton label="Add event for selected day" canAdd={canAdd} isPaused={isPaused} onPress={() => (canAdd ? onAdd(day) : onLogin())} />
    </View>
  );
  const list = error ? (
    <Text style={styles.error}>{error.message || 'Failed to load'}</Text>
  ) : isLoading ? (
    <Text style={styles.empty}>Loading...</Text>
  ) : events.length === 0 ? (
    <Text style={styles.empty}>No events</Text>
  ) : (
    <ScrollView style={styles.scroll} contentContainerStyle={[styles.list, { paddingBottom: bottom }]} showsVerticalScrollIndicator={false}>
      {events.map((event) => (
        <DraggableEvent
          key={event.occurrenceKey}
          event={event}
          day={day}
          onPress={onOpenEvent}
          enabled={canEdit}
          accessibilityLabel={[event.title || 'Untitled event', eventTime(event, today), peopleInWords(event.pertainsTo, family)].filter(Boolean).join(', ')}
        >
          <View style={[styles.card, !canEdit && styles.cardReadOnly]}>
            <View style={styles.cardTop}>
              <Text style={styles.cardTitle} numberOfLines={isWide ? 2 : 1}>{event.title || 'Untitled event'}</Text>
              {/* Beside the weeks there is room for its name or for this, and the time under it says the same. */}
              {isWide ? null : (
                <View style={[styles.badge, event.isAllDay ? styles.badgeAllDay : styles.badgeTimed]}>
                  <Text style={[styles.badgeText, event.isAllDay ? styles.badgeTextAllDay : styles.badgeTextTimed]}>{event.isAllDay ? 'All day' : 'Timed'}</Text>
                </View>
              )}
            </View>
            <View style={styles.cardWhen}>
              <Text style={styles.cardMeta}>{eventTime(event, today)}</Text>
              <EventPeople people={event.pertainsTo} family={family} />
            </View>
            {event.tags.length ? (
              <View style={styles.tags}>
                {event.tags.map((tag) => (
                  <View key={tag.id} style={styles.tag}>
                    <Text style={styles.tagText}>{tag.name}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </DraggableEvent>
      ))}
    </ScrollView>
  );
  const measure = ({ nativeEvent }) => {
    measured.current = isWide ? nativeEvent.layout.width : nativeEvent.layout.height;
  };

  if (isWide) {
    return (
      <>
        <GestureDetector gesture={pull.gesture}>{handle}</GestureDetector>
        <Animated.View style={[styles.wide, place]} onLayout={measure} testID="calendar-day-panel">
          {/* It keeps its width while it closes, so that nothing on it is squeezed on the way. */}
          <View style={[styles.wideBody, { minWidth: least }]}>
            {header}
            {list}
          </View>
        </Animated.View>
      </>
    );
  }
  return (
    <Animated.View style={[styles.tall, place]} onLayout={measure} testID="calendar-day-panel">
      <GestureDetector gesture={pull.gesture}>
        <View collapsable={false}>
          {handle}
          {isSeen ? header : null}
        </View>
      </GestureDetector>
      {isSeen ? list : null}
    </Animated.View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    tall: {
      backgroundColor: colors.panelElevated,
      borderTopWidth: 1,
      borderTopColor: colors.line,
      paddingHorizontal: spacing.md,
      gap: spacing.sm,
      overflow: 'hidden',
    },
    handleTall: { height: HANDLE, alignItems: 'center', justifyContent: 'center' },
    gripTall: { width: 46, height: 5, borderRadius: 999, backgroundColor: withAlpha(colors.locked, 0.76) },
    handleWide: { width: HANDLE, alignItems: 'center', justifyContent: 'center' },
    gripWide: { width: 5, height: 46, borderRadius: 999, backgroundColor: withAlpha(colors.locked, 0.76) },
    wide: { overflow: 'hidden' },
    wideBody: {
      flex: 1,
      backgroundColor: colors.panelElevated,
      borderWidth: 1,
      borderColor: colors.line,
      borderTopLeftRadius: radii.md,
      borderTopRightRadius: radii.md,
      borderBottomWidth: 0,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      gap: spacing.sm,
    },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    names: { flex: 1 },
    title: { color: colors.ink, fontWeight: '800', fontSize: 15, lineHeight: 20 },
    meta: { color: colors.inkMuted, fontSize: 12, lineHeight: 18 },
    nepali: { color: colors.ink, fontSize: 13, fontWeight: '700' },
    empty: { color: colors.inkMuted, fontSize: 13, paddingBottom: spacing.md },
    error: { color: colors.danger, fontSize: 13, fontWeight: '600', paddingBottom: spacing.md },
    scroll: { flexGrow: 0, flexShrink: 1 },
    list: { gap: spacing.xs },
    card: {
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.sm,
      backgroundColor: colors.panel,
      padding: spacing.sm,
      gap: 4,
    },
    cardReadOnly: { backgroundColor: withAlpha(colors.locked, 0.08) },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    cardTitle: { flex: 1, color: colors.ink, fontWeight: '700', fontSize: 14 },
    badge: { borderRadius: radii.pill, paddingHorizontal: 7, paddingVertical: 2, borderWidth: 1 },
    badgeAllDay: { backgroundColor: withAlpha(colors.accentCalendar, 0.1), borderColor: withAlpha(colors.accentCalendar, 0.24) },
    badgeTimed: { backgroundColor: withAlpha(colors.warning, 0.12), borderColor: withAlpha(colors.warning, 0.24) },
    badgeText: { fontSize: 10, fontWeight: '700' },
    badgeTextAllDay: { color: colors.accentCalendar },
    badgeTextTimed: { color: colors.warning },
    cardWhen: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 },
    cardMeta: { color: colors.inkMuted, fontSize: 11, fontWeight: '600' },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    tag: {
      borderRadius: radii.pill,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.24),
      backgroundColor: withAlpha(colors.accentCalendar, 0.08),
    },
    tagText: { color: colors.accentCalendar, fontSize: 10, fontWeight: '700' },
  });
