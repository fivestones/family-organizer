import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';

// Chooses a time with two or three taps: its hour, its minutes to the nearest five, and which half of the day.

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const twoDigits = (value) => String(value).padStart(2, '0');

/** `time` is written `HH:mm`, and so is what `onPick` is given. */
export function TimePicker({ time, onPick }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [hour, minute] = time.split(':').map(Number);
  const isAfternoon = hour >= 12;
  const pick = (nextHour, nextMinute) => onPick(`${twoDigits(nextHour)}:${twoDigits(nextMinute)}`);
  // One that was typed may be between fives.
  const minutes = MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort((left, right) => left - right);
  const choice = (key, label, isOn, onPress, name) => (
    <Pressable key={key} style={[styles.choice, isOn && styles.choiceOn]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: isOn }} accessibilityLabel={name}>
      <Text style={[styles.text, isOn && styles.textOn]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.picker} testID="time-picker">
      <View style={styles.halves}>
        {['AM', 'PM'].map((half) => {
          const isOn = (half === 'PM') === isAfternoon;
          return (
            <Pressable key={half} style={[styles.half, isOn && styles.halfOn]} onPress={() => pick((hour % 12) + (half === 'PM' ? 12 : 0), minute)} accessibilityRole="button" accessibilityState={{ selected: isOn }}>
              <Text style={[styles.halfText, isOn && styles.halfTextOn]}>{half}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.label}>Hour</Text>
      <View style={styles.choices}>
        {HOURS.map((value) => choice(value, String(value), (hour % 12 || 12) === value, () => pick((value % 12) + (isAfternoon ? 12 : 0), minute), `${value} o’clock`))}
      </View>
      <Text style={styles.label}>Minutes</Text>
      <View style={styles.choices}>
        {minutes.map((value) => choice(value, `:${twoDigits(value)}`, minute === value, () => pick(hour, value), `${value} minutes past`))}
      </View>
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    picker: { gap: 6 },
    halves: {
      flexDirection: 'row',
      borderRadius: radii.pill,
      padding: 3,
      backgroundColor: withAlpha(colors.locked, 0.22),
    },
    half: { flex: 1, alignItems: 'center', borderRadius: radii.pill, paddingVertical: 7 },
    halfOn: { backgroundColor: colors.panel },
    halfText: { color: colors.inkMuted, fontSize: 14, fontWeight: '700' },
    halfTextOn: { color: colors.ink },
    label: { color: colors.inkMuted, fontSize: 12, fontWeight: '700', marginTop: spacing.xs },
    choices: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
    choice: {
      width: '16.666%',
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
    },
    choiceOn: { backgroundColor: colors.accentCalendar },
    text: { color: colors.ink, fontSize: 16, fontWeight: '700' },
    textOn: { color: colors.onAccent },
  });
