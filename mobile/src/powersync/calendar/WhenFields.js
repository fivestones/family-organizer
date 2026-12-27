import React, { useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { COMMON_REPEATS, commonRepeatOf, commonRule, dayName, keepsToChoices, keepsToHint, keepsToOf, placeInMonth, placeName, repeatsInWords, untilOf, weekdayOf, withUntil } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { clockTime, nepaliDay, startOf } from './calendar-data';
import { DatePicker } from './DatePicker';
import { changedWhen, datesOf } from './event-form';
import { TimePicker } from './TimePicker';

// When an event is and how it repeats, each a button with what it is now. Tapped, it opens under itself what changes it,
// one at a time.

const REPEATS = {
  daily: () => 'Every day',
  weekly: () => 'Every week',
  biweekly: () => 'Every 2 weeks',
  monthly: () => 'Every month',
  monthlyOn: (day) => `Every month on the ${placeName({ weekday: weekdayOf(day), place: placeInMonth(day) })}`,
  yearly: () => 'Every year',
};

const timeName = (time) => {
  const moment = startOf('2027-01-01');
  moment.setHours(Number(time.slice(0, 2)), Number(time.slice(3)));
  return clockTime(moment);
};

/**
 * `rrule` is how it repeats, on the day it is on now, and `except` the days it is then not on. Without `onRepeat` there is no saying how. `keeping` is how it could
 * keep to its Nepali date, or `null` where there is no choice, and `nepaliStart` the one it does keep to, if it does.
 * `onWhen` is given the calendar a day was chosen in. `onReveal` is given how far down these fields to scroll to.
 */
export function WhenFields({ when, rrule, except, keeping, nepaliStart, today, calendars, disabled, onWhen, onRepeat, onKeep, onReveal }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(null);
  const tops = useRef({});
  const { isAllDay, startDate, endDate, startTime, endTime } = when;
  const isBackward = datesOf(when) === null;
  const until = rrule ? untilOf(rrule) : null;
  const common = rrule ? commonRepeatOf(rrule, startDate) : null;
  // Its own clock is all that a rule asks about, so that may as well be UTC.
  const [start, end] = isAllDay ? [startDate, startDate] : [`${startDate}T${startTime}:00.000Z`, `${startDate}T${startTime}:00.000Z`];
  const inWords = rrule ? repeatsInWords({ id: 'form', rrule, isAllDay, startDate: start, endDate: end, timeZone: isAllDay ? null : 'UTC', nepaliStart }) ?? 'On its own schedule' : 'Never';
  // The end is on a line of its own.
  const pattern = inWords.replace(/, (?:until .*|\d+ times?)$/, '');
  const count = /, (\d+ times?)$/.exec(inWords)?.[1];

  const toggle = (name, row) => {
    Keyboard.dismiss();
    const next = open === name ? null : name;
    setOpen(next);
    if (next) onReveal(tops.current[row] ?? 0);
  };
  const row = (name) => ({ onLayout: ({ nativeEvent }) => (tops.current[name] = nativeEvent.layout.y) });
  const value = (name, inRow, label, said, { under, isWrong } = {}) => (
    <Pressable
      style={[styles.value, open === name && styles.valueOpen, isWrong && styles.valueWrong]}
      disabled={disabled}
      onPress={() => toggle(name, inRow)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open === name, disabled }}
      accessibilityLabel={label}
      accessibilityValue={{ text: said }}
    >
      <Text style={[styles.valueText, isWrong && styles.wrongText]}>{said}</Text>
      {under ? <Text style={styles.under}>{under}</Text> : null}
    </Pressable>
  );
  const dayValue = (name, inRow, label, day, isWrong) => {
    const nepali = calendars.includes('nepali') ? nepaliDay(day) : null;
    return value(name, inRow, label, dayName(day, 'short', { today }), { under: nepali && `${nepali.month} ${nepali.day}`, isWrong });
  };
  const picksDay = (day, pick) => (
    <DatePicker
      day={day}
      today={today}
      calendars={calendars}
      calendar={nepaliStart && calendars.includes('nepali') ? 'nepali' : calendars[0]}
      onPick={(picked, calendar) => {
        setOpen(null);
        pick(picked, calendar);
      }}
    />
  );
  const choice = (key, label, isOn, onPress) => (
    <Pressable key={key} style={[styles.choice, isOn && styles.choiceOn]} disabled={disabled} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: isOn, disabled }}>
      <Text style={[styles.choiceText, isOn && styles.choiceTextOn]}>{label}</Text>
    </Pressable>
  );
  const change = (changed, calendar) => onWhen(changedWhen(when, changed), calendar);
  const repeat = (rule) => {
    setOpen(null);
    onRepeat(rule);
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>All day</Text>
        <Switch
          accessibilityLabel="All-day event"
          value={isAllDay}
          onValueChange={(value) => {
            setOpen(null);
            change({ isAllDay: value });
          }}
          disabled={disabled}
          trackColor={{ false: withAlpha(colors.locked, 0.72), true: withAlpha(colors.accentCalendar, 0.42) }}
          thumbColor={isAllDay ? colors.accentCalendar : colors.panelElevated}
        />
      </View>

      <View style={[styles.row, styles.next]} {...row('start')}>
        <Text style={styles.label}>Starts</Text>
        <View style={styles.values}>
          {dayValue('startDate', 'start', 'Event start date', startDate)}
          {isAllDay ? null : value('startTime', 'start', 'Event start time', timeName(startTime))}
        </View>
      </View>
      {open === 'startDate' ? picksDay(startDate, (day, calendar) => change({ startDate: day }, keeping && calendar)) : null}
      {open === 'startTime' ? <TimePicker time={startTime} onPick={(time) => change({ startTime: time })} /> : null}

      <View style={[styles.row, styles.next]} {...row('end')}>
        <Text style={styles.label}>Ends</Text>
        <View style={styles.values}>
          {dayValue('endDate', 'end', 'Event end date', endDate, isBackward)}
          {isAllDay ? null : value('endTime', 'end', 'Event end time', timeName(endTime), { isWrong: isBackward })}
        </View>
      </View>
      {isBackward ? <Text style={styles.wrongText}>It ends before it starts.</Text> : null}
      {open === 'endDate' ? picksDay(endDate, (day) => change({ endDate: day })) : null}
      {open === 'endTime' ? <TimePicker time={endTime} onPick={(time) => change({ endTime: time })} /> : null}

      {keeping ? (
        <View style={styles.next}>
          <View style={styles.row}>
            <Text style={styles.label}>Keeps to</Text>
            <View style={styles.values}>
              {keepsToChoices(startDate, keeping).map(({ keeps, name }) => choice(keeps, name, keeps === keepsToOf(nepaliStart), () => onKeep(keeps)))}
            </View>
          </View>
          {nepaliStart ? <Text style={styles.hint}>{keepsToHint(nepaliStart)}</Text> : null}
        </View>
      ) : null}

      {onRepeat ? (
        <View style={[styles.row, styles.next]} {...row('repeat')}>
          <Text style={styles.label}>Repeats</Text>
          <View style={styles.values}>{value('repeat', 'repeat', 'How the event repeats', pattern)}</View>
        </View>
      ) : null}
      {open === 'repeat' ? (
        <View style={styles.choices}>
          {choice('never', 'Never', !rrule, () => repeat(null))}
          {COMMON_REPEATS.map((name) => choice(name, REPEATS[name](startDate), common === name, () => repeat(withUntil(commonRule(name, startDate), until))))}
          {rrule && !common ? choice('own', pattern, true, () => setOpen(null)) : null}
        </View>
      ) : null}
      {rrule && except?.length > 0 ? <Text style={styles.hint}>{`Not on ${except.map((day) => dayName(day, 'short', { today })).join(', or on ')}.`}</Text> : null}
      {onRepeat && rrule ? (
        <View style={[styles.row, styles.next]} {...row('until')}>
          <Text style={styles.label}>Until</Text>
          <View style={styles.values}>
            {until ? dayValue('until', 'until', 'Last day it repeats', until, until < startDate) : value('until', 'until', 'Last day it repeats', count ?? 'No end')}
          </View>
        </View>
      ) : null}
      {open === 'until' && rrule ? (
        <View style={styles.until}>
          <View style={styles.choices}>{choice('forever', 'No end', !until && !count, () => repeat(withUntil(rrule, null)))}</View>
          {picksDay(until ?? startDate, (day) => onRepeat(withUntil(rrule, day)))}
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    card: {
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.md,
      backgroundColor: colors.panelElevated,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      gap: spacing.xs,
    },
    row: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    next: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
    label: { color: colors.ink, fontSize: 15, fontWeight: '700' },
    values: { flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, paddingVertical: 5 },
    value: {
      minHeight: 36,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: 'transparent',
      backgroundColor: withAlpha(colors.accentCalendar, 0.1),
      paddingHorizontal: 11,
      paddingVertical: 4,
    },
    valueOpen: { borderColor: colors.accentCalendar },
    valueWrong: { backgroundColor: withAlpha(colors.danger, 0.1) },
    valueText: { color: colors.ink, fontSize: 15, fontWeight: '700' },
    under: { color: colors.inkMuted, fontSize: 12, lineHeight: 16, fontWeight: '600' },
    wrongText: { color: colors.danger, fontSize: 14, fontWeight: '700' },
    hint: { color: colors.inkMuted, fontSize: 13, lineHeight: 18, paddingBottom: spacing.sm },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: spacing.xs },
    choice: {
      minHeight: 38,
      justifyContent: 'center',
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
      paddingHorizontal: 13,
    },
    choiceOn: { backgroundColor: colors.accentCalendar, borderColor: colors.accentCalendar },
    choiceText: { color: colors.ink, fontSize: 14, fontWeight: '700' },
    choiceTextOn: { color: colors.onAccent },
    until: { gap: spacing.xs },
  });
