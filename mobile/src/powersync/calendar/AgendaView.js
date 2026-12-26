import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import Ionicons from '@expo/vector-icons/Ionicons';
import { addDays, dayName } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { AddButton } from './AddButton';
import { eventTime, isImported } from './calendar-data';

// The old Calendar tab's agenda: the days that have anything on, from a month ago onward, with what is on each.

const DAYS_BEFORE = 30;
const DAYS_AFTER = 365 * 3;
const DAYS_AT_FIRST = 30;
const EVENTS_AT_ONCE = 40;
const DATE_HEADER_HEIGHT = 38;
const EVENT_ROW_HEIGHT = 68;
const VIEWABILITY = { itemVisiblePercentThreshold: 50, minimumViewTime: 100 };
const typeOf = (row) => row.type;
const keyOf = (row) => row.key;

/** Rows from a month ago to a month ahead, and on from there past `opensAt` and until there are `wanted` events from today or no more. */
function agendaRows(eventsOn, today, opensAt, wanted) {
  const rows = [];
  let ahead = 0;
  for (let offset = -DAYS_BEFORE; offset <= DAYS_AFTER; offset += 1) {
    const day = addDays(today, offset);
    if (offset > DAYS_AT_FIRST && ahead >= wanted && day > opensAt) break;
    const events = eventsOn(day);
    if (events.length === 0) continue;
    if (offset >= 0) ahead += events.length;
    rows.push({ type: 'day', key: day, day, count: events.length });
    for (const event of events) rows.push({ type: 'event', key: `${day} ${event.occurrenceKey}`, event, day });
  }
  return rows;
}

/** The first day from a day on, or the last there is. */
function rowToShow(rows, day) {
  const next = rows.findIndex((row) => row.type === 'day' && row.day >= day);
  return next >= 0 ? next : Math.max(0, rows.findLastIndex((row) => row.type === 'day'));
}

/** `eventsOn`, `jump` and `onScrolled` are as for the month view. */
export function AgendaView({ today, jump, eventsOn, hasFilters, canAdd, isPaused, isLoading, error, onAdd, onOpenEvent, onScrolled }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [wanted, setWanted] = useState(EVENTS_AT_ONCE);
  // It opens on today, unless it was somewhere else when someone logged in.
  const [opensAt] = useState(jump.first ?? today);
  const rows = useMemo(() => agendaRows(eventsOn, today, opensAt, wanted), [eventsOn, opensAt, today, wanted]);

  const list = useRef(null);
  const jumped = useRef(jump);
  useEffect(() => {
    if (jump === jumped.current) return;
    jumped.current = jump;
    void list.current?.scrollToIndex({ index: rowToShow(rows, jump.day ?? jump.first), animated: true });
  }, [jump, rows]);

  const handleViewable = useCallback(
    ({ viewableItems }) => {
      const seen = viewableItems.filter(({ item }) => item).map(({ item }) => item.day);
      if (seen.length > 0) onScrolled({ first: seen[0], last: seen[seen.length - 1], middle: seen[0] });
    },
    [onScrolled]
  );

  const renderItem = useCallback(
    ({ item }) => {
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
          accessibilityLabel={`${event.title || 'Untitled event'}, ${eventTime(event, today)}`}
        >
          <View style={[styles.eventColorBar, event.isAllDay ? styles.colorBarAllDay : styles.colorBarTimed]} />
          <View style={styles.eventContent}>
            <View style={styles.eventTopRow}>
              <Text style={styles.eventTitle} numberOfLines={1}>{event.title || 'Untitled event'}</Text>
              {isImported(event) ? <Ionicons name="cloud-outline" size={12} color={colors.inkMuted} style={{ marginLeft: 4 }} /> : null}
            </View>
            <Text style={styles.eventTime} numberOfLines={1}>{eventTime(event, today)}</Text>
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
        </Pressable>
      );
    },
    [colors, onOpenEvent, styles, today]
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
      <FlashList
        ref={list}
        data={rows}
        renderItem={renderItem}
        getItemType={typeOf}
        keyExtractor={keyOf}
        initialScrollIndex={rowToShow(rows, opensAt)}
        onEndReached={() => setWanted((count) => count + EVENTS_AT_ONCE)}
        onEndReachedThreshold={0.5}
        onViewableItemsChanged={handleViewable}
        viewabilityConfig={VIEWABILITY}
        showsVerticalScrollIndicator={false}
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
    eventTime: {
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
