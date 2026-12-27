import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { dayName } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { WEEKDAY_LABELS, daysFrom, weekStart } from './calendar-data';
import { CALENDARS, monthFor, monthsOn, readYear } from './months';

// Chooses a day in either calendar. Its days are a month of the one chosen, with the other's date under each. A tap on
// the month's name goes to its year's months, and a year is stepped to or typed.

const DAY_HEIGHT = 42;

/**
 * `day` is the one chosen, `opensAt` one in the month to begin at when that is another, `opensOn` whether it opens on a month's `days` or a year's `months`, and `calendars` the ids
 * of those there are. `onPick` is given a day, and the id of the calendar it was chosen in. With `onPickMonth`, a month can be chosen without one of its days.
 */
export function DatePicker({ day, opensAt = day, today, calendars, calendar: first = calendars[0], opensOn = 'days', onPick, onPickMonth }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [shown, setShown] = useState(() => ({ id: first, on: opensOn, at: monthFor(CALENDARS[first], opensAt), typed: null }));
  const calendar = CALENDARS[shown.id];
  const other = calendars.length > 1 ? CALENDARS[shown.id === 'gregorian' ? 'nepali' : 'gregorian'] : null;
  const { at, on } = shown;
  const change = (changed) => setShown((previous) => ({ ...previous, typed: null, ...changed }));
  const step = (by) => change({ at: monthsOn(calendar, at, on === 'days' ? by : by * 12) });
  const chosen = calendar.of(day);

  const [monthStarts, monthEnds] = [calendar.first(at), calendar.last(at)];
  const begins = weekStart(monthStarts);
  const days = daysFrom(begins, 42).filter((_, index, all) => all[index - (index % 7)] <= monthEnds);

  return (
    <View style={styles.picker} testID="date-picker">
      {other ? (
        <View style={styles.calendars}>
          {calendars.map((id) => {
            const isOn = id === shown.id;
            return (
              <Pressable
                key={id}
                style={[styles.calendar, isOn && styles.calendarOn]}
                onPress={() => !isOn && change({ id, at: monthFor(CALENDARS[id], at.year === chosen?.year && at.month === chosen?.month ? day : monthStarts) })}
                accessibilityRole="button"
                accessibilityState={{ selected: isOn }}
              >
                <Text style={[styles.calendarText, isOn && styles.calendarTextOn]}>{CALENDARS[id].label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.top}>
        <Pressable style={styles.step} onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel={on === 'days' ? 'Previous month' : 'Previous year'}>
          <Ionicons name="chevron-back" size={20} color={colors.accentCalendar} />
        </Pressable>
        {on === 'days' ? (
          <Pressable style={styles.name} onPress={() => change({ on: 'months' })} accessibilityRole="button" accessibilityLabel={`${calendar.name(at)}. Choose another month`}>
            <Text style={styles.nameText}>{calendar.name(at)}</Text>
            <Ionicons name="chevron-down" size={14} color={colors.inkMuted} />
          </Pressable>
        ) : (
          <TextInput
            accessibilityLabel="Year"
            style={[styles.nameText, styles.year]}
            value={shown.typed ?? calendar.yearName(at.year)}
            onChangeText={(typed) => {
              const year = readYear(calendar, typed);
              setShown((previous) => ({ ...previous, typed, ...(year !== null && { at: { ...previous.at, year } }) }));
            }}
            onBlur={() => change({})}
            keyboardType="number-pad"
            maxLength={4}
            selectTextOnFocus
          />
        )}
        <Pressable style={styles.step} onPress={() => step(1)} accessibilityRole="button" accessibilityLabel={on === 'days' ? 'Next month' : 'Next year'}>
          <Ionicons name="chevron-forward" size={20} color={colors.accentCalendar} />
        </Pressable>
      </View>

      {on === 'days' ? (
        <View>
          <View style={styles.week}>
            {WEEKDAY_LABELS.map((label) => (
              <Text key={label} style={styles.weekday}>{label}</Text>
            ))}
          </View>
          {Array.from({ length: days.length / 7 }, (_, week) => (
            <View key={week} style={styles.week}>
              {days.slice(week * 7, week * 7 + 7).map((date) => {
                const isOutside = date < monthStarts || date > monthEnds;
                const isChosen = date === day;
                return (
                  <Pressable
                    key={date}
                    testID={`date-picker-${date}`}
                    style={[styles.day, date === today && styles.dayToday, isChosen && styles.dayChosen, isOutside && styles.dayOutside]}
                    onPress={() => onPick(date, shown.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isChosen }}
                    accessibilityLabel={dayName(date, 'full')}
                  >
                    <Text style={[styles.date, isChosen && styles.dateChosen]}>{calendar.date(date) || CALENDARS.gregorian.date(date)}</Text>
                    {other ? <Text style={[styles.otherDate, isChosen && styles.dateChosen]}>{other.date(date)}</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          ))}
          {onPickMonth ? (
            <Pressable style={styles.whole} onPress={() => onPickMonth(monthStarts)} accessibilityRole="button">
              <Text style={styles.wholeText}>Go to {calendar.name(at)}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={styles.monthNames}>
          {Array.from({ length: 12 }, (_, month) => {
            const isChosen = chosen?.year === at.year && chosen.month === month;
            return (
              <Pressable
                key={month}
                style={[styles.month, isChosen && styles.dayChosen]}
                onPress={() => change({ on: 'days', at: { ...at, month } })}
                accessibilityRole="button"
                accessibilityState={{ selected: isChosen }}
                accessibilityLabel={calendar.name({ ...at, month })}
              >
                <Text style={[styles.monthText, isChosen && styles.dateChosen]}>{calendar.shortName(month)}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    picker: { gap: spacing.sm },
    calendars: {
      flexDirection: 'row',
      borderRadius: radii.pill,
      padding: 3,
      backgroundColor: withAlpha(colors.locked, 0.22),
    },
    calendar: {
      flex: 1,
      alignItems: 'center',
      borderRadius: radii.pill,
      paddingVertical: 7,
    },
    calendarOn: { backgroundColor: colors.panel },
    calendarText: { color: colors.inkMuted, fontSize: 13, fontWeight: '700' },
    calendarTextOn: { color: colors.ink },
    top: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    step: {
      width: 44,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
    },
    name: {
      minHeight: 40,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: spacing.sm,
    },
    nameText: { color: colors.ink, fontSize: 17, fontWeight: '800' },
    year: {
      minWidth: 96,
      textAlign: 'center',
      paddingVertical: 7,
      borderRadius: radii.sm,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
    },
    week: { flexDirection: 'row' },
    weekday: {
      flex: 1,
      textAlign: 'center',
      color: colors.inkMuted,
      fontSize: 11,
      fontWeight: '700',
      paddingBottom: 4,
    },
    day: {
      flex: 1,
      height: DAY_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: 'transparent',
    },
    dayOutside: { opacity: 0.35 },
    dayToday: { borderColor: colors.accentCalendar },
    dayChosen: { backgroundColor: colors.accentCalendar, borderColor: colors.accentCalendar },
    date: { color: colors.ink, fontSize: 16, lineHeight: 20, fontWeight: '700' },
    otherDate: { color: colors.inkMuted, fontSize: 11, lineHeight: 14, fontWeight: '600' },
    dateChosen: { color: colors.onAccent },
    monthNames: { flexDirection: 'row', flexWrap: 'wrap' },
    month: {
      width: '33.333%',
      height: 46,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
    },
    monthText: { color: colors.ink, fontSize: 16, fontWeight: '700' },
    whole: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      marginTop: spacing.sm,
      borderRadius: radii.pill,
      backgroundColor: withAlpha(colors.accentCalendar, 0.12),
    },
    wholeText: { color: colors.accentCalendar, fontSize: 15, fontWeight: '800' },
  });
