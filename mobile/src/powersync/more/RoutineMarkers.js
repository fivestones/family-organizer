import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { addDays, clearRoutineMarker, dayName, markRoutineMarker, monthDayName, useChoreBoard, weekdayName } from '../../lib/data';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { memberName } from '../names';
import { useSession } from '../session';
import { Button, Pill } from '../tasks/pieces';
import { useFamilyDay, useShownDay } from '../time';
import { Intro, MorePage, Notice, ParentOnly, useMoreStyles } from './pieces';

// When the household's moments, such as getting up and lights out, happened on a day. Chores can be timed by them.

const NAME = 'Routine Markers';

const timeOf = (moment) => new Date(moment).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** A time of day written `HH:mm`, in words. */
function clockTimeName(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return timeOf(new Date(2000, 0, 1, hours, minutes));
}

export function RoutineMarkers() {
  return (
    <ParentOnly title={NAME} why="Log in as a parent to note when the household’s moments happened. They set the time of everyone’s chores.">
      <Moments />
    </ParentOnly>
  );
}

function Moments() {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  const { family, frozen } = useSession();
  const clock = useFamilyDay();
  const { today, schedule } = clock;
  const [day, setDay] = useShownDay(today);
  const board = useChoreBoard(day);
  const [busyKey, setBusyKey] = useState(null);
  const isToday = day === today;
  const error = clock.error || board.error;
  const isLoading = clock.isLoading || board.isLoading;
  const statuses = new Map(board.data.markers.map((status) => [status.markerKey, status]));

  async function change(key, action) {
    setBusyKey(key);
    try {
      await action();
    } catch (problem) {
      Alert.alert('Could not save that', problem?.message || 'Please try again.');
    } finally {
      setBusyKey(null);
    }
  }

  /** It happened now. One already under way keeps when it began. */
  const markHappened = (key) => change(key, async () => {
    if (!statuses.get(key)?.startedAt) await markRoutineMarker(day, key, 'started');
    await markRoutineMarker(day, key, 'finished');
  });

  return (
    <MorePage
      title={NAME}
      subtitle="When the household’s moments happened. Chores timed by one follow it."
      chips={isToday ? [] : [{ label: 'Another day', tone: 'neutral' }]}
      action={<Pill label={monthDayName(day)} tone="accent" />}
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Intro eyebrow="Household schedule" title={isToday ? 'Mark today as it happens' : dayName(day, 'full', { today })}>
          {isToday ? 'Press the button as each moment happens. Reset one that was pressed by mistake.' : 'Only today’s can be changed. Other days are here to look back on.'}
        </Intro>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Choose a date</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={own.days}>
            {Array.from({ length: 7 }, (_, index) => addDays(day, index - 3)).map((each) => {
              const isChosen = each === day;
              return (
                <Pressable
                  key={each}
                  testID={`routine-markers-date-chip-${each}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Show ${dayName(each, 'full', { today })}`}
                  accessibilityState={{ selected: isChosen }}
                  onPress={() => setDay(each)}
                  style={[own.day, isChosen && own.dayChosen]}
                >
                  <Text style={[own.dayWeekday, isChosen && own.dayTextChosen]}>{weekdayName(each, 'short')}</Text>
                  <Text style={[own.dayDate, isChosen && own.dayTextChosen]}>{monthDayName(each)}</Text>
                  {each === today && !isChosen ? <View style={own.dayToday} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {frozen ? <Notice title="Changes are paused on the family server" /> : null}
        {error ? <Notice title="Could not load the routine markers">{error.message}</Notice>
          : isLoading ? <Notice title="Loading…" />
          : schedule.routineMarkers.map((marker) => {
            const status = statuses.get(marker.key);
            const at = status?.completedAt || status?.startedAt;
            const by = status?.completedAt ? status.completedBy : status?.startedBy;
            const isHeld = !isToday || frozen || busyKey === marker.key;
            return (
              <View key={marker.key} testID={`routine-marker-${marker.key}`} style={styles.card}>
                <View style={styles.cardTop}>
                  <View style={styles.copy}>
                    <Text style={styles.cardTitle}>{marker.label}</Text>
                    <Text style={styles.meta}>{marker.defaultTime ? `Usually ${clockTimeName(marker.defaultTime)}` : 'No usual time'}</Text>
                  </View>
                  <Pill label={status?.completedAt ? 'Done' : status?.startedAt ? 'Under way' : 'Open'} tone={status?.completedAt ? 'success' : 'warning'} />
                </View>
                <Text style={styles.body}>
                  {at ? `${status.completedAt ? 'Happened' : 'Began'} ${timeOf(at)}${by ? `, marked by ${memberName(family, by)}` : ''}` : 'Not marked'}
                </Text>
                {isToday ? (
                  <View style={styles.line}>
                    <Button kind="primary" label="Mark happened" accessibilityLabel={`Mark ${marker.label} happened`} disabled={isHeld} onPress={() => void markHappened(marker.key)} />
                    <Button label="Reset" accessibilityLabel={`Reset ${marker.label}`} disabled={isHeld || !at} onPress={() => void change(marker.key, () => clearRoutineMarker(day, marker.key))} />
                  </View>
                ) : null}
              </View>
            );
          })}
      </ScrollView>
    </MorePage>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    days: { gap: spacing.sm, paddingVertical: spacing.xs },
    day: {
      minWidth: 76,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: withAlpha(colors.canvasText, 0.06),
    },
    dayChosen: { backgroundColor: colors.accentMore, borderColor: colors.accentMore },
    dayWeekday: { color: colors.inkMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
    dayDate: { marginTop: 2, color: colors.ink, fontSize: 14, fontWeight: '800' },
    dayTextChosen: { color: colors.onAccent },
    dayToday: { position: 'absolute', bottom: 5, width: 5, height: 5, borderRadius: radii.pill, backgroundColor: colors.accentMore },
  });
