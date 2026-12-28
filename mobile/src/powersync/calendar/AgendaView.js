import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { addDays, dayName } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { AddButton } from './AddButton';
import { eventTime, isImported, monthAfter, monthOf } from './calendar-data';
import { EventPeople, peopleInWords } from './EventPeople';
import { PointedOut } from './PointedOut';
import { RowList } from './RowList';

// The old Calendar tab's agenda: the days that have anything on, from a month ago onward, with what is on each. It goes
// on for as long as there is anything to come.

const DAYS_BEFORE = 30;
const DAYS_AT_FIRST = 30;
/** With no more single events and nothing for longer than between two February 29ths, nothing repeats any more. */
const MONTHS_OF_NOTHING = 12 * 4 + 1;
/** Where the month view ends. */
const LAST_MONTH = '2199-12';
const EVENTS_AT_ONCE = 40;
/** With this many it can stop looking after two years, when a filter leaves something that comes once a year. */
const EVENTS_AT_LEAST = 12;
const DATE_HEADER_HEIGHT = 38;
const EVENT_ROW_HEIGHT = 68;

/**
 * Rows from a month before `opensAt` to a month after it, and on from there until there are 40 events for each time it
 * has `reach`ed further, or no more, when they are all of them: `{ rows, isAll }`. `lastDay` is the last day an event
 * that does not repeat is on.
 */
function agendaRows(eventsOn, opensAt, lastDay, reach) {
  const rows = [];
  let top = 0;
  const add = (row, height) => {
    rows.push({ ...row, top, height });
    top += height;
  };
  const from = addDays(opensAt, -DAYS_BEFORE);
  const atLeastTo = monthOf(addDays(opensAt, DAYS_AT_FIRST));
  let [ahead, monthsAhead, nothingFor] = [0, 0, 0];
  for (let month = monthOf(from); month <= LAST_MONTH; month = monthAfter(month)) {
    // With little on in the months after today, it is likely to have years to look through.
    const days = eventsOn.inMonth(month, monthsAhead >= 2 && ahead < EVENTS_AT_LEAST ? 24 : 1).filter(([day]) => day >= from);
    for (const [day, events] of days) {
      if (day >= opensAt) ahead += events.length;
      add({ type: 'day', isHeading: true, key: day, day, count: events.length }, DATE_HEADER_HEIGHT);
      for (const event of events) add({ type: 'event', key: `${day} ${event.occurrenceKey}`, event, day }, EVENT_ROW_HEIGHT);
    }
    nothingFor = days.length > 0 ? 0 : nothingFor + 1;
    if (nothingFor > MONTHS_OF_NOTHING && month > monthOf(lastDay)) return { rows, isAll: true };
    if (month > monthOf(opensAt)) monthsAhead += 1;
    if (month >= atLeastTo && (ahead >= EVENTS_AT_ONCE * reach || (ahead >= EVENTS_AT_LEAST * reach && monthsAhead >= 24 * reach))) return { rows, isAll: false };
  }
  return { rows, isAll: true };
}

/** The first day from a day on, or the last there is. */
function rowToShow(rows, day) {
  const next = rows.findIndex((row) => row.type === 'day' && row.day >= day);
  return next >= 0 ? next : Math.max(0, rows.findLastIndex((row) => row.type === 'day'));
}

/** `eventsOn`, `jump` and `onScrolled` are as for the month view. `lastDay` is the last with an event that does not repeat. */
export function AgendaView({ today, jump, eventsOn, lastDay, hasFilters, canAdd, isPaused, isLoading, error, family, onAdd, onOpenEvent, onScrolled }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // It opens on today, unless it was somewhere else when someone logged in.
  const [{ opensAt, reach }, setReach] = useState(() => ({ opensAt: jump.first ?? today, reach: 1 }));
  const { rows, isAll } = useMemo(() => agendaRows(eventsOn, opensAt, lastDay, reach), [eventsOn, lastDay, opensAt, reach]);

  const list = useRef(null);
  const jumped = useRef(jump);
  useEffect(() => {
    if (jump === jumped.current) return;
    jumped.current = jump;
    const to = jump.day ?? jump.first;
    if (rows.length > 0 && to >= rows[0].day && to <= rows[rows.length - 1].day) {
      list.current?.scrollTo(rowToShow(rows, to));
      return;
    }
    // Further than it has got to, either way, it begins again from there.
    setReach({ opensAt: to, reach: 1 });
  }, [jump, rows]);

  const handleSight = useCallback((first, last) => onScrolled({ first: first.day, last: last.day, middle: first.day }), [onScrolled]);
  const handleNearEnd = useCallback(() => {
    if (!isAll) setReach((previous) => ({ ...previous, reach: previous.reach + 1 }));
  }, [isAll]);

  const renderRow = useCallback(
    (item) => {
      if (item.type === 'day') {
        const isToday = item.day === today;
        return (
          <View style={[styles.dateHeader, isToday && styles.dateHeaderToday]}>
            <Text style={[styles.dateHeaderText, isToday && styles.dateHeaderTextToday]}>{isToday ? 'Today' : dayName(item.day, 'full', { today })}</Text>
            <Text style={styles.dateHeaderCount}>{item.count}</Text>
          </View>
        );
      }
      const { event } = item;
      return (
        <Pressable
          style={styles.eventRow}
          onPress={() => onOpenEvent(event)}
          accessibilityRole="button"
          accessibilityLabel={[event.title || 'Untitled event', eventTime(event, today), peopleInWords(event.pertainsTo, family)].filter(Boolean).join(', ')}
        >
          <View style={[styles.eventColorBar, event.isAllDay ? styles.colorBarAllDay : styles.colorBarTimed]} />
          <View style={styles.eventContent}>
            <View style={styles.eventTopRow}>
              <Text style={styles.eventTitle} numberOfLines={1}>{event.title || 'Untitled event'}</Text>
              {isImported(event) ? <Ionicons name="cloud-outline" size={12} color={colors.inkMuted} style={{ marginLeft: 4 }} /> : null}
            </View>
            <View style={styles.eventWhen}>
              <Text style={styles.eventTime} numberOfLines={1}>{eventTime(event, today)}</Text>
              <EventPeople people={event.pertainsTo} family={family} />
            </View>
            {event.tags.length > 0 ? (
              <View style={styles.eventTagRow}>
                {event.tags.slice(0, 3).map((tag) => (
                  <View key={tag.id} style={styles.eventTag}>
                    <Text style={styles.eventTagText}>{tag.name}</Text>
                  </View>
                ))}
                {event.tags.length > 3 ? <Text style={styles.eventTagMore}>+{event.tags.length - 3}</Text> : null}
              </View>
            ) : null}
          </View>
          <PointedOut event={event} />
        </Pressable>
      );
    },
    [colors, family, onOpenEvent, styles, today]
  );

  if (error || isLoading) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.emptySubtitle}>{error ? error.message || 'Failed to load' : 'Loading...'}</Text>
      </View>
    );
  }
  if (rows.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="calendar-outline" size={48} color={withAlpha(colors.inkMuted, 0.4)} />
        <Text style={styles.emptyTitle}>No events</Text>
        <Text style={styles.emptySubtitle}>
          {hasFilters ? 'Nothing matches the filters.' : canAdd ? 'Tap + Add to add your first event.' : 'No events found in this range.'}
        </Text>
        {canAdd && !hasFilters ? <AddButton label="Add event" canAdd isPaused={isPaused} onPress={() => onAdd(today)} /> : null}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <RowList
        key={opensAt}
        ref={list}
        testID="calendar-agenda-list"
        rows={rows}
        renderRow={renderRow}
        opensAt={(from) => rowToShow(from, opensAt)}
        onSight={handleSight}
        onNearEnd={handleNearEnd}
      />
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    emptyContainer: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
      gap: spacing.sm,
    },
    emptyTitle: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 18,
    },
    emptySubtitle: {
      color: colors.inkMuted,
      fontSize: 14,
      textAlign: 'center',
    },
    // Date header
    dateHeader: {
      height: DATE_HEADER_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      backgroundColor: colors.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.line,
    },
    dateHeaderToday: {
      backgroundColor: withAlpha(colors.accentCalendar, 0.06),
    },
    dateHeaderText: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 14,
    },
    dateHeaderTextToday: {
      color: colors.accentCalendar,
    },
    dateHeaderCount: {
      color: colors.inkMuted,
      fontWeight: '700',
      fontSize: 12,
    },
    // Event row
    eventRow: {
      height: EVENT_ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      paddingRight: spacing.md,
      backgroundColor: colors.panelElevated,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.line,
    },
    eventColorBar: {
      width: 4,
      height: '100%',
    },
    colorBarAllDay: {
      backgroundColor: colors.accentCalendar,
    },
    colorBarTimed: {
      backgroundColor: colors.warning,
    },
    eventContent: {
      flex: 1,
      paddingHorizontal: spacing.sm,
      paddingVertical: 8,
      gap: 2,
    },
    eventTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    eventTitle: {
      flex: 1,
      color: colors.ink,
      fontWeight: '700',
      fontSize: 14,
    },
    eventWhen: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    eventTime: {
      flexShrink: 1,
      color: colors.inkMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    eventTagRow: {
      flexDirection: 'row',
      gap: 4,
      marginTop: 2,
    },
    eventTag: {
      borderRadius: radii.pill,
      paddingHorizontal: 6,
      paddingVertical: 1,
      backgroundColor: withAlpha(colors.accentCalendar, 0.1),
    },
    eventTagText: {
      color: colors.accentCalendar,
      fontSize: 10,
      fontWeight: '700',
    },
    eventTagMore: {
      color: colors.inkMuted,
      fontSize: 10,
      fontWeight: '700',
      alignSelf: 'center',
    },
  });
