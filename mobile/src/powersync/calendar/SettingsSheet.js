import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { LastCorrection } from '../NepaliDates';
import { PullSheet } from './PullSheet';
import { WIDE_DAY_COUNTS } from './settings';

// What the calendar shows on this device. `settings` is what useCalendarSettings gives.

const DAY_COUNT_OPTIONS = [1, 2, 3, 5, 7, 14];
const ROW_COUNT_OPTIONS = [1, 2];


export function SettingsSheet({ visible, onClose, settings }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createSettingsStyles(colors), [colors]);
  const { width, height } = useWindowDimensions();
  const isPhone = Math.min(width, height) < 500;

  return (
    <PullSheet visible={visible} title="Calendar Settings" onClose={onClose} testID="calendar-settings">
      {/* Date display */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Date Display</Text>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchLabel}>Gregorian dates</Text>
            <Text style={styles.switchHint}>Show standard calendar dates</Text>
          </View>
          <Switch
            accessibilityLabel="Gregorian dates"
            value={settings.showGregorian}
            onValueChange={settings.setShowGregorian}
            trackColor={{ false: withAlpha(colors.locked, 0.72), true: withAlpha(colors.accentCalendar, 0.42) }}
            thumbColor={settings.showGregorian ? colors.accentCalendar : colors.panelElevated}
          />
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchLabel}>Bikram Samvat dates</Text>
            <Text style={styles.switchHint}>Show Nepali calendar dates in Devanagari</Text>
          </View>
          <Switch
            accessibilityLabel="Bikram Samvat dates"
            value={settings.showBs}
            onValueChange={settings.setShowBs}
            trackColor={{ false: withAlpha(colors.locked, 0.72), true: withAlpha(colors.accentCalendar, 0.42) }}
            thumbColor={settings.showBs ? colors.accentCalendar : colors.panelElevated}
          />
        </View>
        <LastCorrection style={styles.switchRow} />
      </View>

      {/* Day view settings */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Day View</Text>

        <View style={styles.optionGroup}>
          <Text style={styles.optionLabel}>Days visible</Text>
          <View style={styles.optionChips}>
            {DAY_COUNT_OPTIONS.map((n) => {
              const active = settings.visibleDayCount === n;
              return (
                <Pressable
                  key={`dc-${n}`}
                  style={[styles.optionChip, active && styles.optionChipActive]}
                  onPress={() => settings.setVisibleDayCount(n)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Show ${n} day${n > 1 ? 's' : ''}`}
                >
                  <Text style={[styles.optionChipText, active && styles.optionChipTextActive]}>{n}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {isPhone ? (
          <View style={styles.optionGroup}>
            <Text style={styles.optionLabel}>Days visible with the phone on its side</Text>
            <View style={styles.optionChips}>
              {WIDE_DAY_COUNTS.map((n) => {
                const active = settings.wideDayCount === n;
                return (
                  <Pressable
                    key={`wc-${n}`}
                    style={[styles.optionChip, active && styles.optionChipActive]}
                    onPress={() => settings.setWideDayCount(n)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Show ${n} days on its side`}
                  >
                    <Text style={[styles.optionChipText, active && styles.optionChipTextActive]}>{n}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.optionGroup}>
          <Text style={styles.optionLabel}>Rows</Text>
          <View style={styles.optionChips}>
            {ROW_COUNT_OPTIONS.map((n) => {
              const active = settings.dayRowCount === n;
              return (
                <Pressable
                  key={`rc-${n}`}
                  style={[styles.optionChip, active && styles.optionChipActive]}
                  onPress={() => settings.setDayRowCount(n)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${n} row${n > 1 ? 's' : ''}`}
                >
                  <Text style={[styles.optionChipText, active && styles.optionChipTextActive]}>{n}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.optionGroup}>
          <Text style={styles.optionLabel}>Hour height</Text>
          <View style={styles.optionChips}>
            {[32, 44, 60, 80].map((h) => {
              const active = settings.dayHourHeight === h;
              const label = h <= 32 ? 'Compact' : h <= 44 ? 'Default' : h <= 60 ? 'Tall' : 'XL';
              return (
                <Pressable
                  key={`hh-${h}`}
                  style={[styles.optionChip, active && styles.optionChipActive]}
                  onPress={() => settings.setDayHourHeight(h)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${label} hour height`}
                >
                  <Text style={[styles.optionChipText, active && styles.optionChipTextActive]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </PullSheet>
  );
}

const createSettingsStyles = (colors) =>
  StyleSheet.create({
    section: {
      gap: spacing.md,
    },
    sectionTitle: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 16,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.md,
      backgroundColor: colors.panelElevated,
      padding: spacing.md,
    },
    switchLabel: {
      color: colors.ink,
      fontWeight: '700',
      fontSize: 14,
    },
    switchHint: {
      color: colors.inkMuted,
      fontSize: 12,
      marginTop: 2,
    },
    optionGroup: {
      gap: spacing.xs,
    },
    optionLabel: {
      color: colors.inkMuted,
      fontWeight: '700',
      fontSize: 12,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    optionChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    optionChip: {
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    optionChipActive: {
      borderColor: withAlpha(colors.accentCalendar, 0.36),
      backgroundColor: withAlpha(colors.accentCalendar, 0.12),
    },
    optionChipText: {
      color: colors.inkMuted,
      fontWeight: '700',
      fontSize: 13,
    },
    optionChipTextActive: {
      color: colors.accentCalendar,
    },
  });
