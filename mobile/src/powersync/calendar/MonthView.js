import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { addDays, dayName, daysBetween, monthName } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { AddButton } from './AddButton';
import { WEEKDAY_LABELS, daysFrom, eventTime, monthOf, monthTitles, nepaliDay, weekStart } from './calendar-data';
import { DraggableEvent, DropArea, DropTarget } from './Drag';

// The old Calendar tab's month view: weeks to scroll through, and under them what is on the day chosen.

const WEEKS_BEFORE = 104;
const WEEKS_AFTER = 156;
const WEEK_ROW_HEIGHT = 72;
const MONTH_HEADER_HEIGHT = 36;
const VIEWABILITY = { itemVisiblePercentThreshold: 50, minimumViewTime: 100 };
const typeOf = (row) => row.type;
const keyOf = (row) => row.key;

/** The month a day is in, in the calendar the days are named by. */
const monthIn = (day, showGregorian) => (showGregorian ? monthOf(day) : nepaliDay(day)?.monthAndYear || monthOf(day));

/** A row for every week around a day, each month's name above the week it begins in. */
function weekRows(center, showGregorian) {
  const rows = [];
  let named = null;
  for (let index = -WEEKS_BEFORE; index <= WEEKS_AFTER; index += 1) {
    const days = daysFrom(addDays(weekStart(center), index * 7), 7);
    const month = monthIn(days[6], showGregorian);
    if (month !== named) {
      rows.push({ type: 'month', key: `month-${month}`, label: monthTitles(days[6], { showGregorian, showBs: !showGregorian })[0] });
      named = month;
    }
    rows.push({ type: 'week', key: days[0], days });
  }
  return rows;
}

/** The row to begin at to show a day: its month's name, or two weeks above its own where the month would not fit. */
function rowToShow(rows, day) {
  const week = rows.findIndex((row) => row.key === weekStart(day));
  const month = rows.findLastIndex((row, index) => row.type === 'month' && index < week);
  return Math.max(0, month, week - 2);
}

const DayCell = React.memo(function DayCell({ day, isFirst, isOtherMonth, isSelected, isToday, allDayCount, timedCount, showGregorian, showBs, onPress, styles }) {
  const nepali = showBs ? nepaliDay(day) : null;
  const isNepaliOnly = !showGregorian && nepali !== null;
  const eventCount = allDayCount + timedCount;
  const dots = [...Array(Math.min(allDayCount, 2)).fill(styles.dayEventDotAllDay), ...Array(Math.min(timedCount, 2)).fill(styles.dayEventDotTimed)];
  return (
    <DropTarget
      day={day}
      testID={`calendar-cell-${day}`}
      style={[
        styles.dayCell,
        isOtherMonth && styles.dayCellOutsideMonth,
        !isFirst && styles.dayCellDividerLeft,
        isSelected && styles.dayCellSelected,
        isToday && !isSelected && styles.dayCellToday,
      ]}
    >
      <Pressable
        testID={`calendar-day-${day}`}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        accessibilityLabel={`${dayName(day, 'full')}, ${eventCount} event${eventCount === 1 ? '' : 's'}`}
        style={styles.dayPressable}
        onPress={() => onPress(day)}
      >
        <View style={styles.dayHeader}>
          <View style={styles.dayHeaderLeft}>
            <Text
              style={[
                styles.dayNumber,
                isOtherMonth && styles.dayNumberOutsideMonth,
                isSelected && styles.dayNumberSelected,
                isToday && !isSelected && styles.dayNumberToday,
              ]}
            >
              {isNepaliOnly ? nepali.day : Number(day.slice(8))}
            </Text>
            {!isNepaliOnly && day.endsWith('-01') ? (
              <Text
                style={[styles.gregorianMonthTransition, isOtherMonth && styles.gregorianMonthTransitionMuted, isSelected && styles.accentText]}
                numberOfLines={1}
              >
                {monthName(day, 'short')}
              </Text>
            ) : null}
          </View>
          <View style={styles.dayHeaderRight}>
            {nepali?.isFirst ? (
              <Text style={[styles.bsMonthTransition, isOtherMonth && styles.bsLabelMuted, isSelected && styles.accentText]} numberOfLines={1}>
                {nepali.month}
              </Text>
            ) : null}
            {nepali && !isNepaliOnly ? (
              <Text style={[styles.bsDayNumber, isOtherMonth && styles.bsLabelMuted, isSelected && styles.accentText]} numberOfLines={1}>
                {nepali.day}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.dayEventDots}>
          {dots.map((dot, index) => (
            <View key={index} style={[styles.dayEventDot, dot]} />
          ))}
          {eventCount > dots.length ? <Text style={[styles.moreCount, isSelected && styles.accentText]}>+{eventCount - dots.length}</Text> : null}
        </View>
      </Pressable>
    </DropTarget>
  );
});

/**
 * `eventsOn` gives a day's events. `jump` is `{ day }`, a new one each time someone asks to be taken to a day, and
 * `onScrolled` is told the days in sight: `{ first, last, middle }`.
 */
export function MonthView({ today, selectedDay, jump, eventsOn, showGregorian, showBs, canAdd, canEdit, isPaused, isLoading, error, personName, onSelectDay, onAdd, onOpenEvent, onScrolled }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createMonthViewStyles(colors), [colors]);

  // The weeks are those around today, unless the day to show is years from it.
  const isFar = Math.abs(daysBetween(today, selectedDay)) > (WEEKS_BEFORE - 4) * 7;
  const center = isFar ? selectedDay : today;
  const rows = useMemo(() => weekRows(center, showGregorian), [center, showGregorian]);

  const list = useRef(null);
  const jumped = useRef(jump);
  useEffect(() => {
    if (jump === jumped.current) return;
    jumped.current = jump;
    void list.current?.scrollToIndex({ index: rowToShow(rows, jump.day), animated: true });
  }, [jump, rows]);

  const handleViewable = useCallback(
    ({ viewableItems }) => {
      const weeks = viewableItems.filter(({ item }) => item?.type === 'week');
      if (weeks.length === 0) return;
      const daysOf = (index) => weeks[index].item.days;
      onScrolled({ first: daysOf(0)[0], last: daysOf(weeks.length - 1)[6], middle: daysOf(Math.floor((weeks.length - 1) / 2))[3] });
    },
    [onScrolled]
  );

  const renderItem = useCallback(
    ({ item }) => {
      if (item.type === 'month') {
        return (
          <View style={styles.monthHeaderRow}>
            <Text style={styles.monthHeaderText}>{item.label}</Text>
          </View>
        );
      }
      // A week belongs to the month its Wednesday is in.
      const month = monthIn(item.days[3], showGregorian);
      return (
        <View style={styles.weekRow}>
          {item.days.map((day, index) => {
            const events = eventsOn(day);
            const allDayCount = events.filter((event) => event.isAllDay).length;
            return (
              <DayCell
                key={index}
                day={day}
                isFirst={index === 0}
                isOtherMonth={monthIn(day, showGregorian) !== month}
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
      );
    },
    [eventsOn, onSelectDay, selectedDay, showBs, showGregorian, styles, today]
  );

  const events = eventsOn(selectedDay);
  return (
    <View style={styles.container}>
      <View style={styles.weekdayRow}>
        {WEEKDAY_LABELS.map((label) => (
          <Text key={label} style={styles.weekdayLabel}>{label}</Text>
        ))}
      </View>

      <DropArea testID="calendar-weeks" style={styles.gridContainer}>
        <FlashList
          // Other weeks altogether are another list, which opens at the day to show.
          key={`${center}-${showGregorian}`}
          ref={list}
          data={rows}
          renderItem={renderItem}
          getItemType={typeOf}
          keyExtractor={keyOf}
          initialScrollIndex={rowToShow(rows, selectedDay)}
          onViewableItemsChanged={handleViewable}
          viewabilityConfig={VIEWABILITY}
          showsVerticalScrollIndicator={false}
        />
      </DropArea>

      <View style={styles.panel} testID="calendar-day-panel">
        <View style={styles.panelHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.panelTitle}>{dayName(selectedDay, 'full', { today })}</Text>
            <Text style={styles.metaText}>
              {events.length} event{events.length === 1 ? '' : 's'}
              {personName ? ` · ${personName}` : ''}
            </Text>
          </View>
          <AddButton label="Add event for selected day" canAdd={canAdd} isPaused={isPaused} onPress={() => onAdd(selectedDay)} />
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

const createMonthViewStyles = (colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      paddingHorizontal: spacing.sm,
    },
    weekdayRow: {
      flexDirection: 'row',
      paddingVertical: 6,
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
    monthHeaderRow: {
      height: MONTH_HEADER_HEIGHT,
      justifyContent: 'flex-end',
      paddingHorizontal: spacing.md,
      paddingBottom: 4,
    },
    monthHeaderText: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 14,
    },
    weekRow: {
      flexDirection: 'row',
      height: WEEK_ROW_HEIGHT,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    // Day cell
    dayCell: {
      flex: 1,
      paddingHorizontal: 3,
      paddingVertical: 3,
      backgroundColor: colors.panelElevated,
    },
    dayPressable: {
      flex: 1,
      gap: 2,
    },
    dayCellDividerLeft: {
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderLeftColor: colors.line,
    },
    dayCellOutsideMonth: {
      backgroundColor: withAlpha(colors.locked, 0.08),
    },
    dayCellSelected: {
      backgroundColor: withAlpha(colors.accentCalendar, 0.12),
    },
    dayCellToday: {
      backgroundColor: withAlpha(colors.accentCalendar, 0.05),
    },
    dayHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 2,
      minHeight: 24,
    },
    dayHeaderLeft: {
      minWidth: 12,
      gap: 1,
    },
    dayHeaderRight: {
      flex: 1,
      alignItems: 'flex-end',
      justifyContent: 'flex-start',
      gap: 1,
    },
    dayNumber: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.ink,
      lineHeight: 15,
    },
    dayNumberOutsideMonth: {
      color: colors.inkMuted,
    },
    dayNumberSelected: {
      color: colors.accentCalendar,
    },
    dayNumberToday: {
      color: colors.accentCalendar,
    },
    accentText: {
      color: colors.accentCalendar,
    },
    gregorianMonthTransition: {
      fontSize: 7,
      lineHeight: 9,
      fontWeight: '700',
      color: colors.inkMuted,
    },
    gregorianMonthTransitionMuted: {
      color: withAlpha(colors.inkMuted, 0.7),
    },
    bsMonthTransition: {
      fontSize: 7,
      fontWeight: '700',
      color: colors.inkMuted,
      lineHeight: 9,
      maxWidth: '100%',
    },
    bsDayNumber: {
      fontSize: 9,
      fontWeight: '700',
      color: colors.inkMuted,
      lineHeight: 11,
    },
    bsLabelMuted: {
      color: withAlpha(colors.inkMuted, 0.7),
    },
    dayEventDots: {
      minHeight: 9,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      flexWrap: 'wrap',
      marginTop: 'auto',
    },
    dayEventDot: {
      width: 5,
      height: 5,
      borderRadius: 999,
    },
    dayEventDotAllDay: {
      backgroundColor: colors.accentCalendar,
    },
    dayEventDotTimed: {
      backgroundColor: colors.warning,
    },
    moreCount: {
      fontSize: 9,
      color: colors.inkMuted,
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
      fontSize: 11,
      lineHeight: 15,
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
