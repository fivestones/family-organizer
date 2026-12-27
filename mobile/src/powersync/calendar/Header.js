import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../../theme/tokens';
import { ANY_WAY_UP } from '../turning';
import { WIDE_DAY_COUNTS } from './settings';

// The old Calendar tab's header: which view, which month, today, and the two sheets.

const VIEW_MODE_LABELS = {
  month: 'Month',
  day: 'Day',
  agenda: 'Agenda',
};

const VIEW_MODE_OPTIONS = ['month', 'day', 'agenda'];

/**
 * `titles` are what is being looked at, `{ calendar, name }` in each of the calendars that are shown: the month view
 * says so itself. `onPickDate` is given the calendar whose name was tapped. With `isLow` it takes up less height, and
 * with `onDayCountChange` it offers how many days are shown.
 * `children` go beside the filter and settings, such as whether everything has been sent.
 */
export function Header({
  viewMode,
  onViewModeChange,
  titles = [],
  onPickDate,
  isLow,
  dayCount,
  onDayCountChange,
  showTodayButton,
  onTodayPress,
  hasActiveFilters,
  onFilterPress,
  onSettingsPress,
  children,
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createHeaderStyles(colors), [colors]);
  const [dropdownVisible, setDropdownVisible] = useState(false);

  return (
    <View style={[styles.container, isLow && styles.containerLow]}>
      {/* Left: View mode dropdown */}
      <Pressable
        style={styles.viewPicker}
        onPress={() => setDropdownVisible(true)}
        accessibilityRole="button"
        accessibilityLabel={`Current view: ${VIEW_MODE_LABELS[viewMode]}. Tap to change.`}
      >
        <Text style={styles.viewPickerText}>{VIEW_MODE_LABELS[viewMode]}</Text>
        <Ionicons name="chevron-down" size={14} color={colors.accentCalendar} />
      </Pressable>

      {/* Center: what is being looked at, and back to today */}
      <View style={styles.center}>
        {titles.length > 0 ? (
          <View style={isLow ? styles.titlesLow : styles.titles} testID="calendar-titles">
            {titles.map(({ calendar, name }) => (
              <Pressable key={calendar} style={styles.titleButton} onPress={() => onPickDate(calendar)} hitSlop={{ left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel={`${name}. Go to another date`}>
                <Text style={styles.title} numberOfLines={1}>{name}</Text>
                <Ionicons name="chevron-down" size={11} color={colors.inkMuted} />
              </Pressable>
            ))}
          </View>
        ) : null}
        {onDayCountChange ? (
          <View style={styles.dayCounts}>
            {WIDE_DAY_COUNTS.map((count) => {
              const isOn = count === dayCount;
              return (
                <Pressable key={count} style={[styles.dayCount, isOn && styles.dayCountOn]} onPress={() => onDayCountChange(count)} accessibilityRole="button" accessibilityState={{ selected: isOn }} accessibilityLabel={`Show ${count} days`}>
                  <Text style={[styles.dayCountText, isOn && styles.dayCountTextOn]}>{count}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {showTodayButton ? (
          <Pressable
            style={styles.todayButton}
            onPress={onTodayPress}
            accessibilityRole="button"
            accessibilityLabel="Jump to today"
          >
            <Text style={styles.todayButtonText}>Today</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Right: Filter + Settings icons */}
      <View style={styles.rightIcons}>
        {children}
        <Pressable
          style={styles.iconButton}
          onPress={onFilterPress}
          accessibilityRole="button"
          accessibilityLabel="Open filters"
        >
          <Ionicons name="funnel-outline" size={18} color={hasActiveFilters ? colors.accentCalendar : colors.inkMuted} />
          {hasActiveFilters ? <View style={styles.filterBadge} /> : null}
        </Pressable>
        <Pressable
          style={styles.iconButton}
          onPress={onSettingsPress}
          accessibilityRole="button"
          accessibilityLabel="Calendar settings"
        >
          <Ionicons name="settings-outline" size={18} color={colors.inkMuted} />
        </Pressable>
      </View>

      {/* View mode dropdown modal */}
      <Modal
        visible={dropdownVisible}
        transparent
        animationType="fade"
        supportedOrientations={ANY_WAY_UP}
        onRequestClose={() => setDropdownVisible(false)}
      >
        {/* Not a thing to VoiceOver itself, or it would hide the views in it. */}
        <Pressable accessible={false} style={styles.dropdownOverlay} onPress={() => setDropdownVisible(false)}>
          <View style={styles.dropdownSheet}>
            <Text style={styles.dropdownHeading}>Calendar View</Text>
            {VIEW_MODE_OPTIONS.map((mode) => {
              const active = mode === viewMode;
              return (
                <Pressable
                  key={mode}
                  style={[styles.dropdownOption, active && styles.dropdownOptionActive]}
                  onPress={() => {
                    onViewModeChange(mode);
                    setDropdownVisible(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Switch to ${VIEW_MODE_LABELS[mode]} view`}
                >
                  <Text style={[styles.dropdownOptionText, active && styles.dropdownOptionTextActive]}>
                    {VIEW_MODE_LABELS[mode]}
                  </Text>
                  {active ? (
                    <Ionicons name="checkmark" size={18} color={colors.accentCalendar} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const createHeaderStyles = (colors) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      gap: spacing.xs,
      minHeight: 44,
    },
    containerLow: {
      minHeight: 38,
      paddingVertical: 2,
    },
    viewPicker: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.24),
      backgroundColor: withAlpha(colors.accentCalendar, 0.08),
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    viewPickerText: {
      color: colors.accentCalendar,
      fontWeight: '700',
      fontSize: 13,
    },
    center: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
    },
    titles: {
      flexShrink: 1,
      alignItems: 'center',
    },
    titlesLow: {
      flexShrink: 1,
      flexDirection: 'row',
      gap: spacing.md,
    },
    titleButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
    },
    dayCounts: {
      flexDirection: 'row',
      borderRadius: radii.pill,
      padding: 2,
      backgroundColor: withAlpha(colors.locked, 0.22),
    },
    dayCount: {
      minWidth: 34,
      alignItems: 'center',
      borderRadius: radii.pill,
      paddingVertical: 4,
    },
    dayCountOn: { backgroundColor: colors.panel },
    dayCountText: { color: colors.inkMuted, fontSize: 13, fontWeight: '800' },
    dayCountTextOn: { color: colors.accentCalendar },
    // Two calendars, neither of them the main one.
    title: {
      flexShrink: 1,
      color: colors.ink,
      fontWeight: '800',
      fontSize: 14,
      lineHeight: 21,
      textAlign: 'center',
    },
    todayButton: {
      borderRadius: radii.pill,
      backgroundColor: colors.accentCalendar,
      paddingHorizontal: 11,
      paddingVertical: 5,
    },
    todayButtonText: {
      color: colors.onAccent,
      fontWeight: '700',
      fontSize: 13,
    },
    rightIcons: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
    },
    iconButton: {
      padding: 6,
      position: 'relative',
    },
    filterBadge: {
      position: 'absolute',
      top: 4,
      right: 4,
      width: 7,
      height: 7,
      borderRadius: 999,
      backgroundColor: colors.accentCalendar,
    },
    // Dropdown modal
    dropdownOverlay: {
      flex: 1,
      backgroundColor: withAlpha(colors.canvasStrong, 0.48),
      justifyContent: 'flex-start',
      paddingTop: 100,
    },
    dropdownSheet: {
      marginHorizontal: spacing.xl,
      backgroundColor: colors.panel,
      borderRadius: radii.lg,
      padding: spacing.lg,
      gap: spacing.sm,
      ...shadows.float,
    },
    dropdownHeading: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 17,
      marginBottom: spacing.xs,
    },
    dropdownOption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 12,
      paddingHorizontal: spacing.md,
      borderRadius: radii.sm,
    },
    dropdownOptionActive: {
      backgroundColor: withAlpha(colors.accentCalendar, 0.1),
    },
    dropdownOptionText: {
      color: colors.ink,
      fontWeight: '600',
      fontSize: 15,
    },
    dropdownOptionTextActive: {
      color: colors.accentCalendar,
      fontWeight: '800',
    },
  });
