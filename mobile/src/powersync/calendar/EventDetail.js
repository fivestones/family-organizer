import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { dayName, repeatsInWords, wallClock } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { memberName } from '../names';
import { useSession } from '../session';
import { eventTime, isImported, startsAt } from './calendar-data';

/** What there is to know about an event. `series` is the repeating event it is a date of, if it is one. */
export function EventDetail({ event, series, today, canEdit, isPaused, onEdit, onClose }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createDetailStyles(colors), [colors]);
  const { bottom } = useSafeAreaInsets();
  const { family } = useSession();
  const repeats = series ? repeatsInWords(series) || series.rrule : null;

  return (
    <View style={styles.backdrop} testID="calendar-event">
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: Math.max(spacing.lg, bottom) }]}>
        <View style={styles.handle} />

        <View style={styles.header}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.title}>{event.title || 'Untitled event'}</Text>
            <Text style={styles.rangeLabel}>{eventTime(event, today)}</Text>
            <Text style={styles.dateLabel}>{dayName(wallClock(startsAt(event)).day, 'full', { today })}</Text>
          </View>
          <Pressable style={styles.closeButton} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={20} color={colors.inkMuted} />
          </Pressable>
        </View>

        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator={false}>
          <View style={styles.badgeRow}>
            <View style={[styles.badge, event.isAllDay ? styles.badgeAllDay : styles.badgeTimed]}>
              <Text style={[styles.badgeText, event.isAllDay ? styles.badgeTextAllDay : styles.badgeTextTimed]}>
                {event.isAllDay ? 'All day' : 'Timed'}
              </Text>
            </View>
            {isImported(event) ? (
              <View style={styles.badgeImported}>
                <Text style={styles.badgeImportedText}>Apple Calendar{event.sourceCalendarName ? ` · ${event.sourceCalendarName}` : ''}</Text>
              </View>
            ) : null}
          </View>

          {event.description ? (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Description</Text>
              <Text style={styles.descriptionText}>{event.description}</Text>
            </View>
          ) : null}

          {event.location ? (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Location</Text>
              <Text style={styles.sectionText}>{event.location}</Text>
            </View>
          ) : null}

          {event.tags.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Tags</Text>
              <View style={styles.tagRow}>
                {event.tags.map((tag) => (
                  <View key={tag.id} style={styles.tag}>
                    <Text style={styles.tagText}>{tag.name}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {event.pertainsTo.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>People</Text>
              <View style={styles.tagRow}>
                {event.pertainsTo.map((member) => (
                  <View key={member.id} style={styles.memberChip}>
                    <Text style={styles.memberChipText}>{memberName(family, member.id)}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {repeats ? (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Recurrence</Text>
              <Text style={styles.sectionText}>{repeats}</Text>
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.actions}>
          {!canEdit ? (
            <Text style={styles.readOnlyHint}>Read only. A parent can change events.</Text>
          ) : isPaused ? (
            <Text style={styles.readOnlyHint}>Changes are paused on the family server.</Text>
          ) : (
            <Pressable style={styles.editButton} onPress={onEdit} accessibilityRole="button" accessibilityLabel="Edit this event">
              <Ionicons name="pencil" size={16} color={colors.onAccent} />
              <Text style={styles.editButtonText}>Edit</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const createDetailStyles = (colors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: withAlpha(colors.ink, 0.35),
      justifyContent: 'flex-end',
    },
    scrim: {
      flex: 1,
    },
    sheet: {
      maxHeight: '75%',
      backgroundColor: colors.panel,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: colors.line,
      paddingTop: spacing.sm,
    },
    handle: {
      alignSelf: 'center',
      width: 46,
      height: 5,
      borderRadius: 999,
      backgroundColor: withAlpha(colors.locked, 0.76),
      marginBottom: spacing.sm,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingHorizontal: spacing.lg,
      gap: spacing.sm,
    },
    title: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 20,
      lineHeight: 26,
    },
    rangeLabel: {
      color: colors.accentCalendar,
      fontWeight: '700',
      fontSize: 13,
    },
    dateLabel: {
      color: colors.inkMuted,
      fontSize: 12,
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
      marginTop: spacing.md,
    },
    bodyContent: {
      gap: spacing.md,
      paddingBottom: spacing.md,
    },
    badgeRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    badge: {
      borderRadius: radii.pill,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderWidth: 1,
    },
    badgeAllDay: {
      backgroundColor: withAlpha(colors.accentCalendar, 0.1),
      borderColor: withAlpha(colors.accentCalendar, 0.24),
    },
    badgeTimed: {
      backgroundColor: withAlpha(colors.warning, 0.12),
      borderColor: withAlpha(colors.warning, 0.24),
    },
    badgeText: {
      fontSize: 11,
      fontWeight: '700',
    },
    badgeTextAllDay: {
      color: colors.accentCalendar,
    },
    badgeTextTimed: {
      color: colors.warning,
    },
    badgeImported: {
      borderRadius: radii.pill,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderWidth: 1,
      borderColor: withAlpha(colors.inkMuted, 0.24),
      backgroundColor: withAlpha(colors.inkMuted, 0.08),
    },
    badgeImportedText: {
      color: colors.inkMuted,
      fontSize: 11,
      fontWeight: '700',
    },
    section: {
      gap: 4,
    },
    sectionLabel: {
      color: colors.inkMuted,
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    sectionText: {
      color: colors.ink,
      fontSize: 14,
      lineHeight: 20,
    },
    descriptionText: {
      color: colors.ink,
      fontSize: 14,
      lineHeight: 20,
    },
    tagRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    tag: {
      borderRadius: radii.pill,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.24),
      backgroundColor: withAlpha(colors.accentCalendar, 0.1),
    },
    tagText: {
      color: colors.accentCalendar,
      fontSize: 11,
      fontWeight: '700',
    },
    memberChip: {
      borderRadius: radii.pill,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderWidth: 1,
      borderColor: withAlpha(colors.ink, 0.16),
      backgroundColor: withAlpha(colors.ink, 0.06),
    },
    memberChipText: {
      color: colors.ink,
      fontSize: 11,
      fontWeight: '700',
    },
    actions: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.line,
    },
    editButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderRadius: 12,
      backgroundColor: colors.accentCalendar,
      paddingVertical: 12,
    },
    editButtonText: {
      color: colors.onAccent,
      fontWeight: '800',
      fontSize: 15,
    },
    readOnlyHint: {
      color: colors.inkMuted,
      textAlign: 'center',
      fontSize: 13,
      fontWeight: '600',
    },
  });
