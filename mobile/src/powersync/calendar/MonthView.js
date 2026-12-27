import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { addDays, dayName, monthName } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { AddButton } from './AddButton';
import { WEEKDAY_LABELS, eventTime, monthOf, monthsInSight, nepaliDay } from './calendar-data';
import { DraggableEvent, DropArea, DropTarget } from './Drag';
import { monthTints } from './tints';
import { Weeks, weekToShow } from './Weeks';

// The month view: weeks to scroll through without end, and under them what is on the day chosen. It is two calendars at
// once and neither is the main one, so no month is set apart from the next. The month being looked at in each is named
// at the top and colored in the weeks, and the names and colors move on together as it is scrolled. On its side, a phone
// has what is on the day beside the weeks.

const WEEK_HEIGHT = 72;
/** On a phone on its side. */
const LOW_WEEK_HEIGHT = 50;
/** How long one month takes to give way to the next. One that passes sooner is not faded in at all. */
const FADE_MS = 450;

const DayCell = React.memo(function DayCell({ day, isFirst, isSelected, isToday, allDayCount, timedCount, showGregorian, showBs, onPress, styles }) {
  const nepali = showBs ? nepaliDay(day) : null;
  const hasGregorian = showGregorian || nepali === null;
  const begins = hasGregorian && day.endsWith('-01') ? monthName(day, 'short') : nepali?.date === 1 ? nepali.month : null;
  const eventCount = allDayCount + timedCount;
  const dots = [...Array(Math.min(allDayCount, 2)).fill(styles.dayEventDotAllDay), ...Array(Math.min(timedCount, 2)).fill(styles.dayEventDotTimed)];
  return (
    <DropTarget day={day} testID={`calendar-cell-${day}`} style={[styles.dayCell, !isFirst && styles.dayCellDividerLeft]}>
      <Pressable
        testID={`calendar-day-${day}`}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        accessibilityLabel={`${dayName(day, 'full')}, ${eventCount} event${eventCount === 1 ? '' : 's'}`}
        style={styles.dayPressable}
        onPress={() => onPress(day)}
      >
        <View style={[styles.dayNumbers, isToday && styles.dayNumbersToday]}>
          {hasGregorian ? (
            <Text style={[styles.dayNumber, isToday && styles.dayNumberToday]}>{Number(day.slice(8))}</Text>
          ) : null}
          {nepali ? (
            <Text style={[styles.dayNumber, styles.dayNumberNepali, isToday && styles.dayNumberToday]}>{nepali.day}</Text>
          ) : null}
        </View>
        {begins ? (
          <Text style={[styles.monthBegins, hasGregorian && !day.endsWith('-01') && styles.monthBeginsNepali]} numberOfLines={1}>{begins}</Text>
        ) : null}

        <View style={styles.dayEventDots}>
          {dots.map((dot, index) => (
            <View key={index} style={[styles.dayEventDot, dot]} />
          ))}
          {eventCount > dots.length ? <Text style={styles.moreCount}>+{eventCount - dots.length}</Text> : null}
        </View>
      </Pressable>
      {isSelected ? <View pointerEvents="none" style={styles.selectedRing} /> : null}
    </DropTarget>
  );
});

/** The days of a week that are in the same month as each other: `{ month, from, to }`. */
function monthsIn(days, monthOfDay) {
  const runs = [];
  days.forEach((day, index) => {
    const month = monthOfDay(day);
    const last = runs[runs.length - 1];
    if (last && last.month === month) last.to = index + 1;
    else runs.push({ month, from: index, to: index + 1 });
  });
  return runs.filter(({ month }) => month !== null);
}

/** One calendar's color over a week, under its days. Every month's is there, and all but the one looked at are clear. */
function MonthColor({ calendar, days, runs, shown, color, isFaded, styles }) {
  return runs.map(({ month, from, to }, index) => (
    <Animated.View
      key={index}
      pointerEvents="none"
      testID={`calendar-color-${calendar}-${days[from]}-${days[to - 1]}`}
      style={[
        styles.monthColor,
        {
          left: `${(from / 7) * 100}%`,
          width: `${((to - from) / 7) * 100}%`,
          backgroundColor: color,
          opacity: month === shown ? 1 : 0,
          transitionProperty: 'opacity',
          transitionDuration: isFaded ? FADE_MS : 0,
          transitionTimingFunction: 'ease-in-out',
        },
      ]}
    />
  ));
}

/** Says which month is being looked at in each calendar, in the color its days have, and takes one to another. */
function MonthNames({ months, showGregorian, showBs, tints, onPick, styles }) {
  const { colors } = useAppTheme();
  const isKnown = months.nepali !== null;
  const month = (calendar, name, isFaded, isEnd) => (
    <Pressable
      style={[styles.month, isEnd && styles.monthAtEnd, name ? { backgroundColor: tints[calendar].name, borderColor: tints[calendar].edge } : styles.monthUnknown]}
      onPress={() => onPick(calendar)}
      accessibilityRole="button"
      accessibilityLabel={`${name ?? 'No BS dates here'}. Go to another date`}
    >
      <Animated.Text key={name} entering={isFaded ? FadeIn.duration(FADE_MS) : undefined} style={[styles.monthName, !name && styles.monthNameUnknown]} numberOfLines={1} accessibilityRole="header">
        {name ?? 'No BS dates here'}
      </Animated.Text>
      <Ionicons name="chevron-down" size={13} color={colors.inkMuted} />
    </Pressable>
  );
  return (
    <View style={styles.months} testID="calendar-months">
      {showGregorian || !isKnown ? month('gregorian', monthName(`${months.gregorian}-01`, 'full'), months.fadesGregorian, false) : null}
      {showBs ? month('nepali', months.nepali, months.fadesNepali, showGregorian || !isKnown) : null}
    </View>
  );
}

/** Which of the months that change are to fade: not one that comes before the last has finished. `at` is when each changed. */
function fades(previous, next, at) {
  const now = Date.now();
  const fadesIn = (calendar) => {
    if (previous[calendar] === next[calendar]) return true;
    const isSlow = now - at[calendar] > FADE_MS;
    at[calendar] = now;
    return isSlow;
  };
  return { fadesGregorian: fadesIn('gregorian'), fadesNepali: fadesIn('nepali') };
}

/**
 * `eventsOn` gives a day's events. `jump` is what to show, a new one each time someone asks to be taken somewhere, and
 * `onScrolled` is told the days in sight: `{ first, last, middle }`. `onPickMonth` is given the calendar whose month's
 * name was tapped. `isWide` is for a screen on its side, and `isLow` for one that is a phone's.
 */
export function MonthView({ today, selectedDay, jump, eventsOn, showGregorian, showBs, canAdd, canEdit, isPaused, isLoading, error, personName, onSelectDay, onAdd, onLogin, onOpenEvent, onScrolled, onPickMonth, isWide, isLow }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createMonthViewStyles(colors, isLow), [colors, isLow]);
  const tints = useMemo(() => monthTints(colors), [colors]);

  const [months, setMonths] = useState(() => {
    const first = jump.first ?? weekToShow(jump.day, 5);
    return monthsInSight(first, addDays(first, 34));
  });
  const seen = useRef({ months, at: { gregorian: 0, nepali: 0 } });
  const handleSight = useCallback(
    (first, last) => {
      const next = monthsInSight(first, last);
      const { months: previous, at } = seen.current;
      if (previous.gregorian !== next.gregorian || previous.nepali !== next.nepali) {
        seen.current.months = next;
        setMonths({ ...next, ...fades(previous, next, at) });
      }
      onScrolled({ first, last, middle: first });
    },
    [onScrolled]
  );

  const renderWeek = useCallback(
    (days) => (
      <View style={styles.weekRow}>
        <MonthColor calendar="gregorian" days={days} runs={monthsIn(days, (day) => (showGregorian || nepaliDay(day) === null ? monthOf(day) : null))} shown={months.gregorian} color={tints.gregorian.layer} isFaded={months.fadesGregorian} styles={styles} />
        {showBs ? <MonthColor calendar="nepali" days={days} runs={monthsIn(days, (day) => nepaliDay(day)?.monthAndYear ?? null)} shown={months.nepali} color={tints.nepali.layer} isFaded={months.fadesNepali} styles={styles} /> : null}
        {days.map((day, index) => {
          const events = eventsOn(day);
          const allDayCount = events.filter((event) => event.isAllDay).length;
          return (
            <DayCell
              key={index}
              day={day}
              isFirst={index === 0}
              isSelected={day === selectedDay}
              isToday={day === today}
              allDayCount={allDayCount}
              timedCount={events.length - allDayCount}
              showGregorian={showGregorian}
              showBs={showBs}
              onPress={onSelectDay}
              styles={styles}
            />
          );
        })}
      </View>
    ),
    [eventsOn, months, onSelectDay, selectedDay, showBs, showGregorian, styles, tints, today]
  );

  const events = eventsOn(selectedDay);
  const nepaliSelected = showBs ? nepaliDay(selectedDay) : null;
  return (
    <View style={[styles.container, isWide && styles.containerWide]}>
      <View style={isWide ? styles.weeksWide : styles.weeks}>
        <MonthNames {...{ months, showGregorian, showBs, tints, styles }} onPick={onPickMonth} />
        <View style={styles.weekdayRow}>
          {WEEKDAY_LABELS.map((label) => (
            <Text key={label} style={styles.weekdayLabel}>{label}</Text>
          ))}
        </View>
        <DropArea testID="calendar-weeks" style={styles.gridContainer}>
          <Weeks testID="calendar-weeks-list" weekHeight={isLow ? LOW_WEEK_HEIGHT : WEEK_HEIGHT} jump={jump} renderWeek={renderWeek} onSight={handleSight} />
        </DropArea>
      </View>

      <View style={isWide ? styles.panelWide : styles.panel} testID="calendar-day-panel">
        <View style={styles.panelHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.panelTitle}>{dayName(selectedDay, 'full', { today })}</Text>
            <Text style={styles.metaText}>
              {nepaliSelected ? <Text style={styles.panelNepali}>{`${nepaliSelected.month} ${nepaliSelected.day}`}</Text> : null}
              {`${nepaliSelected ? ' · ' : ''}${events.length} event${events.length === 1 ? '' : 's'}${personName ? ` · ${personName}` : ''}`}
            </Text>
          </View>
          <AddButton label="Add event for selected day" canAdd={canAdd} isPaused={isPaused} onPress={() => (canAdd ? onAdd(selectedDay) : onLogin())} />
        </View>

        {error ? (
          <Text style={styles.errorText}>{error.message || 'Failed to load'}</Text>
        ) : isLoading ? (
          <Text style={styles.emptyText}>Loading...</Text>
        ) : events.length === 0 ? (
          <Text style={styles.emptyText}>No events</Text>
        ) : (
          <ScrollView style={styles.eventScroll} contentContainerStyle={styles.eventList} showsVerticalScrollIndicator={false}>
            {events.map((event) => (
              <DraggableEvent
                key={event.occurrenceKey}
                event={event}
                day={selectedDay}
                onPress={onOpenEvent}
                enabled={canEdit}
                accessibilityLabel={`${event.title || 'Untitled event'}, ${eventTime(event, today)}`}
              >
                <View style={[styles.eventCard, !canEdit && styles.eventCardReadOnly]}>
                  <View style={styles.eventRowTop}>
                    <Text style={styles.eventTitle} numberOfLines={1}>{event.title || 'Untitled event'}</Text>
                    <View style={[styles.eventBadge, event.isAllDay ? styles.eventBadgeAllDay : styles.eventBadgeTimed]}>
                      <Text style={[styles.eventBadgeText, event.isAllDay ? styles.eventBadgeTextAllDay : styles.eventBadgeTextTimed]}>
                        {event.isAllDay ? 'All day' : 'Timed'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.eventMeta}>{eventTime(event, today)}</Text>
                  {event.tags.length ? (
                    <View style={styles.eventTagRow}>
                      {event.tags.map((tag) => (
                        <View key={tag.id} style={styles.eventTag}>
                          <Text style={styles.eventTagText}>{tag.name}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              </DraggableEvent>
            ))}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const createMonthViewStyles = (colors, isLow) =>
  StyleSheet.create({
    container: {
      flex: 1,
      paddingHorizontal: spacing.sm,
    },
    containerWide: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    weeks: { flex: 1 },
    weeksWide: { flex: 1.35 },
    weekdayRow: {
      flexDirection: 'row',
      paddingVertical: isLow ? 3 : 6,
      backgroundColor: colors.bg,
    },
    weekdayLabel: {
      flex: 1,
      textAlign: 'center',
      color: colors.inkMuted,
      fontWeight: '700',
      fontSize: 12,
    },
    gridContainer: {
      flex: 1,
    },
    months: {
      flexDirection: 'row',
      gap: spacing.xs,
      paddingBottom: 2,
    },
    month: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: radii.sm,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: isLow ? 0 : 3,
    },
    monthAtEnd: {
      justifyContent: 'flex-end',
    },
    monthUnknown: {
      borderColor: 'transparent',
    },
    monthName: {
      flexShrink: 1,
      color: colors.ink,
      fontWeight: '800',
      fontSize: 17,
      lineHeight: 26,
    },
    monthNameUnknown: {
      color: colors.inkMuted,
      fontWeight: '600',
      fontSize: 13,
    },
    monthColor: {
      position: 'absolute',
      top: 0,
      bottom: 0,
    },
    weekRow: {
      flexDirection: 'row',
      height: isLow ? LOW_WEEK_HEIGHT : WEEK_HEIGHT,
      backgroundColor: colors.panelElevated,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    // Day cell
    dayCell: {
      flex: 1,
      padding: 3,
    },
    dayPressable: {
      flex: 1,
    },
    dayCellDividerLeft: {
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderLeftColor: colors.line,
    },
    selectedRing: {
      ...StyleSheet.absoluteFillObject,
      borderWidth: 2,
      borderRadius: 8,
      borderColor: colors.accentCalendar,
    },
    dayNumbers: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderRadius: 7,
      paddingHorizontal: 2,
    },
    dayNumbersToday: {
      backgroundColor: colors.accentCalendar,
    },
    dayNumber: {
      fontSize: 16,
      lineHeight: 22,
      fontWeight: '800',
      color: colors.ink,
    },
    // Devanagari numerals are drawn smaller than others of the same size.
    dayNumberNepali: {
      fontSize: 17,
    },
    dayNumberToday: {
      color: colors.onAccent,
      fontWeight: '800',
    },
    monthBegins: {
      color: colors.ink,
      fontSize: isLow ? 10 : 12,
      lineHeight: isLow ? 12 : 19,
      fontWeight: '800',
      paddingHorizontal: 2,
    },
    monthBeginsNepali: {
      textAlign: 'right',
    },
    dayEventDots: {
      minHeight: isLow ? 8 : 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      marginTop: 'auto',
      paddingHorizontal: 2,
      paddingBottom: 1,
    },
    dayEventDot: {
      width: 6,
      height: 6,
      borderRadius: 999,
    },
    dayEventDotAllDay: {
      backgroundColor: colors.accentCalendar,
    },
    dayEventDotTimed: {
      backgroundColor: colors.warning,
    },
    moreCount: {
      fontSize: 11,
      lineHeight: 12,
      color: colors.ink,
      fontWeight: '700',
    },
    // Selected day panel
    panel: {
      backgroundColor: colors.panelElevated,
      borderTopWidth: 1,
      borderTopColor: colors.line,
      padding: spacing.md,
      gap: spacing.sm,
      maxHeight: 240,
    },
    panelWide: {
      flex: 1,
      backgroundColor: colors.panelElevated,
      borderWidth: 1,
      borderColor: colors.line,
      borderTopLeftRadius: radii.md,
      borderTopRightRadius: radii.md,
      borderBottomWidth: 0,
      padding: spacing.md,
      gap: spacing.sm,
    },
    panelHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    panelTitle: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 15,
      lineHeight: 20,
    },
    metaText: {
      color: colors.inkMuted,
      fontSize: 12,
      lineHeight: 18,
    },
    panelNepali: {
      color: colors.ink,
      fontSize: 13,
      fontWeight: '700',
    },
    emptyText: {
      color: colors.inkMuted,
      fontSize: 13,
    },
    errorText: {
      color: colors.danger,
      fontSize: 13,
      fontWeight: '600',
    },
    eventScroll: {
      flexGrow: 0,
      flexShrink: 1,
    },
    eventList: {
      gap: spacing.xs,
    },
    eventCard: {
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.sm,
      backgroundColor: colors.panel,
      padding: spacing.sm,
      gap: 4,
    },
    eventCardReadOnly: {
      backgroundColor: withAlpha(colors.locked, 0.08),
    },
    eventRowTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    eventTitle: {
      flex: 1,
      color: colors.ink,
      fontWeight: '700',
      fontSize: 14,
    },
    eventBadge: {
      borderRadius: radii.pill,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderWidth: 1,
    },
    eventBadgeAllDay: {
      backgroundColor: withAlpha(colors.accentCalendar, 0.1),
      borderColor: withAlpha(colors.accentCalendar, 0.24),
    },
    eventBadgeTimed: {
      backgroundColor: withAlpha(colors.warning, 0.12),
      borderColor: withAlpha(colors.warning, 0.24),
    },
    eventBadgeText: {
      fontSize: 10,
      fontWeight: '700',
    },
    eventBadgeTextAllDay: {
      color: colors.accentCalendar,
    },
    eventBadgeTextTimed: {
      color: colors.warning,
    },
    eventMeta: {
      color: colors.inkMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    eventTagRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
    },
    eventTag: {
      borderRadius: radii.pill,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.24),
      backgroundColor: withAlpha(colors.accentCalendar, 0.08),
    },
    eventTagText: {
      color: colors.accentCalendar,
      fontSize: 10,
      fontWeight: '700',
    },
  });
