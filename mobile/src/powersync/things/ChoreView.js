import React from 'react';
import { Text, View } from 'react-native';
import { assigneesOn, choreOn, dayName, dayToDate, dayToShow, listed, nextOccurrence, dayKey, pointerToSeries, repeats, repeatsInWords, sortForDay, useChoreBoard, useTaskSeriesWithTasks } from '../../lib/data';
import { CheckingOffStrip } from '../CheckingOff';
import { doneInWords, standingOf, useCheckoff } from '../checkoff';
import { ChoreTags, MarkButton } from '../ChoreParts';
import { memberName } from '../names';
import { useSession } from '../session';
import { Button, useTaskStyles } from '../tasks/pieces';
import { useFamilyDay, useNow } from '../time';
import { openThing } from './open';

/** A chore on a day, to read and to check off as on its card, or the chore itself: how often it comes, and whose it is. */
export function ChoreView({ id, day }) {
  const { today } = useFamilyDay();
  const chore = useChoreBoard(day ?? today).data.chores.find((each) => each.id === id);
  if (!chore) return null;
  const shown = day ?? dayToShow(chore, today);
  return <OnDay key={shown} chore={choreOn(chore, shown)} day={shown} isEveryTime={!day && repeats(chore)} />;
}

function OnDay({ chore, day, isEveryTime }) {
  const styles = useTaskStyles();
  const { family } = useSession();
  const { today, schedule } = useFamilyDay();
  const now = useNow(60_000);
  const { chores, completions, markers } = useChoreBoard(day).data;
  const series = useTaskSeriesWithTasks().data.filter((entry) => entry.series.choreId === chore.id);
  const date = dayToDate(day);
  const people = assigneesOn(chore, date);
  const names = (ids) => listed(ids.map((id) => memberName(family, id)));
  const next = isEveryTime ? nextOccurrence(chore, dayToDate(today), true) : null;
  const [sorted] = sortForDay([chore], { date, now: new Date(now), markers, chores, completions, schedule }, () => false);

  return (
    <>
      <View testID="chore-view" style={styles.card}>
        {isEveryTime ? null : <Text style={styles.title}>{dayName(day, 'full', { today })}</Text>}
        <Text style={isEveryTime ? styles.title : styles.body}>{repeatsInWords({ id: chore.id, rrule: chore.rrule, startDate: chore.startDate, endDate: chore.startDate, isAllDay: true, timeZone: null }) || 'Once'}</Text>
        {isEveryTime && chore.assigneeIds.length > 0 ? <Text style={styles.body}>{names(chore.assigneeIds)}</Text> : null}
        {isEveryTime ? <Text style={styles.body}>{next ? `Next due ${dayName(dayKey(next), 'full', { today })}${people.length > 0 && !chore.isUpForGrabs ? ` · ${names(people)}` : ''}` : 'Not due again'}</Text> : null}
        <ChoreTags chore={chore} timing={sorted?.timing} />
        {chore.description ? <Text style={styles.said}>{chore.description}</Text> : null}
      </View>
      {isEveryTime || people.length === 0 ? null : (
        <View style={styles.card}>
          <CheckingOffStrip />
          {people.map((id) => <Turn key={id} chore={chore} day={day} memberId={id} completions={completions} />)}
        </View>
      )}
      {series.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.eyebrow}>Its tasks</Text>
          <View style={styles.line}>{series.map((entry) => <Button key={entry.series.id} label={entry.series.name || 'Untitled series'} onPress={() => openThing(pointerToSeries(entry.series))} />)}</View>
        </View>
      ) : null}
    </>
  );
}

/** How it stands for one person that day, with the button on its card in their list. */
function Turn({ chore, day, memberId, completions }) {
  const styles = useTaskStyles();
  const { family } = useSession();
  const { today, schedule, timeZone } = useFamilyDay();
  const { isPastForThem, isReadOnly, notices, pendingChoreIds, toggle } = useCheckoff({ day, today, memberId });
  const row = standingOf(chore, completions, memberId);
  const nameOf = (id) => memberName(family, id);
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.between}>
        <View style={styles.copy}>
          <Text style={styles.title}>{nameOf(memberId)}</Text>
          <Text style={styles.meta}>{row.blocked ? `Done by ${nameOf(row.claimedBy)}` : doneInWords(row, { day, today, schedule, timeZone, nameOf })}</Text>
        </View>
        <MarkButton row={row} memberId={memberId} memberName={nameOf(memberId)} isBusy={pendingChoreIds.has(chore.id)} isReadOnly={isReadOnly} onPress={() => toggle(row)} />
      </View>
      {[isPastForThem && 'Only a parent can change a past day.', ...notices].filter(Boolean).map((words) => <Text key={words} style={styles.meta}>{words}</Text>)}
    </View>
  );
}
