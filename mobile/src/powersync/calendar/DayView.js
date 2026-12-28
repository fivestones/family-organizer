import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { addDays, dayName, wallClock, weekdayName } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { withAlpha } from '../../theme/tokens';
import { clockTime, daysFrom, endsAt, nepaliDay, startsAt, startOf } from './calendar-data';
import { DraggableEvent, DropArea, DropTarget, useLanding } from './Drag';
import { Strip, useSideways } from './Sideways';

// The old Calendar tab's day view: from one day to fourteen side by side, on their hours, in one row or two. They are
// scrolled through sideways, on and on.

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const HOUR_LABEL_WIDTH = 44;
/** Beside the last day, as wide as the arrow over it. */
const EDGE_WIDTH = 28;
const MIN_COLUMN_WIDTH = 60;
const ALL_DAY_LANE_HEIGHT = 26;
const ALL_DAY_GAP = 2;
/** With more all-day events than this they are scrolled through, the last in sight cut in half to say so. */
const MOST_LANES = { low: 2.5, tall: 5.5 };
/** A day is opened a little before 8 in the morning. */
const OPENS_AT = 8;
/** How much of the hours stays in sight over a time that someone came to see. */
const OVER_GOAL = 80;

/** The part of an event that is on a day, in minutes from its midnight. One that takes no time is given a few to be seen in. */
function minutesOn(event, day) {
  const dayStart = startOf(day);
  const minute = (moment) => {
    if (moment <= dayStart) return 0;
    const clock = wallClock(moment);
    return clock.day === day ? clock.minute : 1440;
  };
  const [startMinute, endMinute] = [minute(startsAt(event)), minute(endsAt(event))];
  return { event, startMinute, endMinute: Math.max(endMinute, Math.min(1440, startMinute + 15)) };
}

/** Puts events that are on at the same time side by side. */
function layoutTimedEvents(segments) {
  const sorted = [...segments].sort((a, b) => {
    const startDiff = a.startMinute - b.startMinute;
    if (startDiff !== 0) return startDiff;
    const endDiff = a.endMinute - b.endMinute;
    if (endDiff !== 0) return endDiff;
    return (a.event.title || '').localeCompare(b.event.title || '');
  });

  const positioned = [];
  let cluster = [];
  let clusterEndMinute = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const columnEnds = [];
    let maxColumnCount = 0;
    const working = cluster.map((seg) => {
      let columnIndex = 0;
      while (columnIndex < columnEnds.length && columnEnds[columnIndex] > seg.startMinute) {
        columnIndex++;
      }
      columnEnds[columnIndex] = seg.endMinute;
      maxColumnCount = Math.max(maxColumnCount, columnIndex + 1);
      return { ...seg, columnIndex };
    });

    for (const seg of working) {
      positioned.push({ ...seg, columnCount: Math.max(1, maxColumnCount) });
    }
    cluster = [];
    clusterEndMinute = -1;
  };

  for (const seg of sorted) {
    if (cluster.length === 0 || seg.startMinute < clusterEndMinute) {
      cluster.push(seg);
      clusterEndMinute = Math.max(clusterEndMinute, seg.endMinute);
    } else {
      flushCluster();
      cluster.push(seg);
      clusterEndMinute = seg.endMinute;
    }
  }
  flushCluster();
  return positioned;
}

/**
 * `hoursAt` is a ref with how far down each row's hours are scrolled, which it opens at and keeps up to date. `sides` is
 * what is left free of the screen at each. `goal` is what someone came to see: its `day`, and
 * the `minute` it is at if it has a time.
 */
export function DayView({ today, now, day, visibleDayCount, dayRowCount, hourHeight, hoursAt, goal, eventsOn, showGregorian, showBs, canEdit, sides, onDay, onOpenEvent, onAdd }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.container}>
      {Array.from({ length: dayRowCount }, (_, index) => (
        <DayRow
          key={index}
          first={addDays(day, index * visibleDayCount)}
          count={visibleDayCount}
          onFirst={onDay}
          row={index}
          rowCount={dayRowCount}
          {...{ today, now, hourHeight, hoursAt, goal, eventsOn, showGregorian, showBs, canEdit, onOpenEvent, onAdd, sides, colors, styles }}
        />
      ))}
    </View>
  );
}

/** Where an event being dragged would be on a day's hours if it were let go of now. */
function Landing({ day, hourHeight, colors, styles }) {
  const landing = useLanding(useCallback((lands) => (lands && !lands.event.isAllDay && day >= lands.first && day <= lands.last ? lands : null), [day]));
  if (!landing) return null;
  const { startMinute, endMinute } = minutesOn(landing.event, day);
  const height = Math.max(16, ((endMinute - startMinute) / 60) * hourHeight);
  return (
    <View pointerEvents="none" testID={`calendar-lands-${day}`} style={[styles.landing, { top: (startMinute / 60) * hourHeight, height }]}>
      <Text style={[styles.landingText, { color: colors.ink }]} numberOfLines={1}>{day === landing.first ? clockTime(startsAt(landing.event)) : ''}</Text>
    </View>
  );
}

const lanesHeight = (lanes) => (lanes > 0 ? lanes * (ALL_DAY_LANE_HEIGHT + ALL_DAY_GAP) + 8 : 0);
const isAllDay = (event) => event.isAllDay;

function DayRow({ row, rowCount, first, count, onFirst, today, now, hourHeight, hoursAt, goal, eventsOn, showGregorian, showBs, canEdit, onOpenEvent, onAdd, sides, colors, styles }) {
  const screen = useWindowDimensions();
  const room = screen.width - sides.left - sides.right - HOUR_LABEL_WIDTH - EDGE_WIDTH;
  const columnWidth = Math.max(MIN_COLUMN_WIDTH, room / count);
  const totalHeight = hourHeight * 24;
  // The second row goes on where the first leaves off, whichever of them is scrolled.
  const handleFirst = useCallback((day) => onFirst(addDays(day, -row * count)), [count, onFirst, row]);
  const sideways = useSideways({ first, count, columnWidth, onFirst: handleFirst });

  // As much room as the days it is at rest at need.
  const laneCount = useMemo(() => Math.max(0, ...daysFrom(first, count).map((day) => eventsOn(day).filter(isAllDay).length)), [count, eventsOn, first]);
  const mostLanes = screen.height < 500 || rowCount > 1 ? MOST_LANES.low : MOST_LANES.tall;
  const isCut = laneCount > Math.ceil(mostLanes);
  const allDayHeight = lanesHeight(isCut ? mostLanes : laneCount);
  const allDay = useRef(null);
  useEffect(() => {
    allDay.current?.scrollTo({ y: 0, animated: false });
    if (isCut) allDay.current?.flashScrollIndicators();
  }, [first, isCut]);

  const hours = useRef(null);
  const isOpened = useRef(false);
  const cameTo = useRef(null);
  useEffect(() => {
    if (!goal || cameTo.current === goal || goal.minute === null || goal.day < first || goal.day >= addDays(first, count)) return;
    cameTo.current = goal;
    hoursAt.current[row] = Math.max(0, (goal.minute / 60) * hourHeight - OVER_GOAL);
    if (isOpened.current) hours.current?.scrollTo({ y: hoursAt.current[row], animated: true });
  }, [count, first, goal, hourHeight, hoursAt, row]);

  const arrow = (step, icon, label) => (
    <Pressable style={styles.jumpButton} onPress={() => onFirst(addDays(first, step * count))} hitSlop={8} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={18} color={colors.accentCalendar} />
    </Pressable>
  );
  const hasArrows = row === 0;

  return (
    <View style={styles.row}>
      <View style={styles.headerRow}>
        <View style={styles.gutter}>
          {hasArrows ? arrow(-1, 'chevron-back', 'Previous days') : null}
          {allDayHeight > 0 ? (
            <View style={[styles.allDayLabelBox, { height: allDayHeight }]}>
              <Text style={styles.allDayLabel}>All day</Text>
              {isCut ? <Text testID="calendar-all-day-count" style={styles.allDayCount}>{laneCount}</Text> : null}
            </View>
          ) : null}
        </View>
        <DropArea testID="calendar-all-day" style={styles.days}>
          <Strip sideways={sideways} name="names" testID={`calendar-day-names-${row}`} style={styles.strip}>
            {sideways.days.map((day) => {
              const isToday = day === today;
              const nepali = showBs ? nepaliDay(day) : null;
              const hasGregorian = showGregorian || nepali === null;
              return (
                <View key={day} style={[styles.dayHeaderCell, styles.dayEdge, isToday && styles.today, { width: columnWidth }]} accessible accessibilityLabel={dayName(day, 'full', { today })}>
                  <Text style={[styles.dayHeaderWeekday, isToday && styles.dayHeaderToday]} numberOfLines={1}>{weekdayName(day, 'short')}</Text>
                  <Text style={[styles.dayHeaderDate, isToday && styles.dayHeaderToday]} numberOfLines={1}>
                    {hasGregorian ? Number(day.slice(8)) : null}
                    {nepali ? <Text style={hasGregorian && [styles.dayHeaderSecond, isToday && styles.dayHeaderToday]}>{`${hasGregorian ? '  ' : ''}${nepali.day}`}</Text> : null}
                  </Text>
                </View>
              );
            })}
          </Strip>
          <ScrollView ref={allDay} testID={`calendar-all-day-scroll-${row}`} style={[styles.strip, allDayHeight > 0 && styles.allDaySection, { height: allDayHeight }]} scrollEnabled={isCut} scrollsToTop={false}>
            <Strip sideways={sideways} name="allDay" style={{ height: lanesHeight(laneCount) }}>
              {sideways.days.map((day) => (
                <DropTarget key={day} day={day} allDayOnly testID={`calendar-all-day-${day}`} style={[styles.allDayColumn, styles.dayEdge, day === today && styles.today, { width: columnWidth, height: lanesHeight(laneCount) }]}>
                  {eventsOn(day).filter(isAllDay).map((event) => (
                    <DraggableEvent
                      key={event.occurrenceKey}
                      event={event}
                      day={day}
                      onPress={onOpenEvent}
                      enabled={canEdit}
                      accessibilityLabel={`${event.title || 'Untitled event'}, all day`}
                    >
                      <View style={styles.allDayChip}>
                        <Text style={styles.allDayChipText} numberOfLines={1}>{event.title || 'Untitled event'}</Text>
                      </View>
                    </DraggableEvent>
                  ))}
                </DropTarget>
              ))}
            </Strip>
          </ScrollView>
        </DropArea>
        <View style={styles.edge}>{hasArrows ? arrow(1, 'chevron-forward', 'Next days') : null}</View>
      </View>

      <DropArea testID="calendar-hours" style={styles.timeGrid}>
        <ScrollView
          ref={hours}
          style={styles.timeGrid}
          contentContainerStyle={{ height: totalHeight }}
          showsVerticalScrollIndicator={false}
          onLayout={() => {
            if (isOpened.current) return;
            isOpened.current = true;
            hours.current?.scrollTo({ y: hoursAt.current[row] ?? hourHeight * OPENS_AT - 20, animated: false });
          }}
          onScroll={({ nativeEvent }) => {
            if (isOpened.current) hoursAt.current[row] = nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={100}
        >
          {HOURS.map((hour) => (
            <View key={hour} style={[styles.hourRow, { top: hour * hourHeight, height: hourHeight }]}>
              <View style={styles.hourLabelColumn}>
                <Text style={[styles.hourLabel, hour === 0 && styles.hourLabelFirst]}>{`${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`}</Text>
              </View>
              <View style={styles.hourLine} />
            </View>
          ))}

          <View style={styles.dayColumnsOverlay}>
            <Strip sideways={sideways} name="hours" testID={`calendar-days-${row}`}>
              {sideways.days.map((day) => (
                <DayColumn
                  key={day}
                  nowMinute={day === today ? wallClock(new Date(now)).minute : null}
                  events={eventsOn(day)}
                  {...{ day, today, columnWidth, hourHeight, canEdit, onOpenEvent, onAdd, colors, styles }}
                />
              ))}
            </Strip>
          </View>
        </ScrollView>
      </DropArea>
    </View>
  );
}

/** A day's hours. */
const DayColumn = React.memo(function DayColumn({ day, today, nowMinute, events, columnWidth, hourHeight, canEdit, onOpenEvent, onAdd, colors, styles }) {
  const timed = useMemo(() => layoutTimedEvents(events.filter((event) => !event.isAllDay).map((event) => minutesOn(event, day))), [day, events]);
  return (
    <DropTarget day={day} hourHeight={hourHeight} testID={`calendar-hours-${day}`} style={[styles.dayEdge, day === today && styles.today, { width: columnWidth, height: hourHeight * 24 }]}>
      {/* An empty hour adds an event. It is under the events, which open. */}
      <Pressable
        testID={`calendar-add-on-${day}`}
        style={StyleSheet.absoluteFill}
        onPress={() => onAdd(day)}
        accessibilityRole="button"
        accessibilityLabel={`Add event on ${dayName(day, 'full', { today })}`}
      />
      {timed.map(({ event, startMinute, endMinute, columnIndex, columnCount }) => {
        const height = Math.max(16, ((endMinute - startMinute) / 60) * hourHeight);
        const width = columnWidth / columnCount;
        return (
          <DraggableEvent
            key={event.occurrenceKey}
            event={event}
            day={day}
            hourHeight={hourHeight}
            onPress={onOpenEvent}
            enabled={canEdit}
            accessibilityLabel={`${event.title || 'Untitled event'}, ${clockTime(event.startDate)}`}
            style={[styles.timedEvent, { top: (startMinute / 60) * hourHeight, left: columnIndex * width + 1, width: width - 2, height: height - 1 }]}
          >
            <View style={styles.timedEventBlock}>
              <Text style={styles.timedEventTitle} numberOfLines={1}>{event.title || 'Untitled event'}</Text>
              {height > 32 ? <Text style={styles.timedEventTime} numberOfLines={1}>{clockTime(event.startDate)}</Text> : null}
            </View>
          </DraggableEvent>
        );
      })}
      <Landing {...{ day, hourHeight, colors, styles }} />
      {nowMinute === null ? null : <View pointerEvents="none" style={[styles.nowIndicator, { top: (nowMinute / 60) * hourHeight }]} />}
    </DropTarget>
  );
});

const createStyles = (colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    row: {
      flex: 1,
    },
    // Header
    headerRow: {
      flexDirection: 'row',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.line,
      backgroundColor: colors.panelElevated,
    },
    gutter: {
      width: HOUR_LABEL_WIDTH,
      justifyContent: 'space-between',
    },
    edge: {
      width: EDGE_WIDTH,
    },
    jumpButton: {
      paddingVertical: 12,
      alignItems: 'center',
    },
    days: {
      flex: 1,
    },
    strip: {
      flexGrow: 0,
    },
    dayHeaderCell: {
      alignItems: 'center',
      paddingVertical: 6,
    },
    dayHeaderWeekday: {
      color: colors.inkMuted,
      fontWeight: '600',
      fontSize: 11,
    },
    dayHeaderDate: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 15,
    },
    // The Nepali date beside it, a little lighter, as in the month.
    dayHeaderSecond: {
      fontWeight: '600',
      color: withAlpha(colors.ink, 0.7),
    },
    dayHeaderToday: {
      color: colors.accentCalendar,
    },
    // All-day section
    allDaySection: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    allDayLabelBox: {
      alignItems: 'center',
      justifyContent: 'center',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    allDayLabel: {
      color: colors.inkMuted,
      fontSize: 10,
      fontWeight: '700',
    },
    allDayCount: {
      color: colors.accentCalendar,
      fontSize: 10,
      fontWeight: '800',
    },
    allDayColumn: {
      overflow: 'hidden',
      paddingHorizontal: 1,
      paddingVertical: 4,
      gap: ALL_DAY_GAP,
    },
    allDayChip: {
      height: ALL_DAY_LANE_HEIGHT,
      backgroundColor: withAlpha(colors.accentCalendar, 0.15),
      borderRadius: 4,
      paddingHorizontal: 4,
      justifyContent: 'center',
    },
    allDayChipText: {
      color: colors.accentCalendar,
      fontSize: 11,
      fontWeight: '700',
    },
    // Time grid
    timeGrid: {
      flex: 1,
    },
    hourRow: {
      position: 'absolute',
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    hourLabelColumn: {
      width: HOUR_LABEL_WIDTH,
      alignItems: 'flex-end',
      paddingRight: 6,
    },
    hourLabel: {
      color: colors.inkMuted,
      fontSize: 10,
      fontWeight: '600',
      marginTop: -6,
    },
    hourLabelFirst: {
      marginTop: 0,
    },
    hourLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.line,
    },
    // Day columns overlay
    dayColumnsOverlay: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: HOUR_LABEL_WIDTH,
      right: EDGE_WIDTH,
    },
    // Between one day and the next, from their names down. The hours' own lines are fainter.
    dayEdge: {
      borderLeftWidth: 1,
      borderLeftColor: withAlpha(colors.inkMuted, 0.42),
    },
    today: {
      backgroundColor: withAlpha(colors.accentCalendar, 0.06),
    },
    nowIndicator: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: 2,
      backgroundColor: colors.danger,
      zIndex: 10,
    },
    landing: {
      position: 'absolute',
      left: 1,
      right: 1,
      zIndex: 8,
      borderWidth: 2,
      borderStyle: 'dashed',
      borderColor: colors.accentCalendar,
      borderRadius: 6,
      backgroundColor: withAlpha(colors.accentCalendar, 0.22),
      paddingHorizontal: 4,
      overflow: 'hidden',
    },
    landingText: {
      fontSize: 11,
      fontWeight: '800',
    },
    timedEvent: {
      position: 'absolute',
      zIndex: 5,
    },
    timedEventBlock: {
      flex: 1,
      backgroundColor: withAlpha(colors.warning, 0.18),
      borderLeftWidth: 3,
      borderLeftColor: colors.warning,
      borderRadius: 4,
      paddingHorizontal: 4,
      paddingVertical: 2,
      overflow: 'hidden',
    },
    timedEventTitle: {
      color: colors.ink,
      fontSize: 11,
      fontWeight: '700',
    },
    timedEventTime: {
      color: colors.inkMuted,
      fontSize: 9,
      fontWeight: '600',
    },
  });
