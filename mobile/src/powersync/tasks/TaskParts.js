import React from 'react';
import { Alert, Text, View } from 'react-native';
import { isDay, useChores, useTaskSeriesWithTasks } from '../../lib/data';
import { useFamilyDay } from '../time';
import { Composer } from './Composer';
import { useTaskStyles } from './pieces';
import { PullForward } from './PullForward';
import { useTaskSteps } from './steps';
import { headingsOf } from './tasks-data';
import { FileChips, UpdateHistory } from './Updates';

// The parts of a task, for its page and for wherever else it is opened.

/** One task on one day, today unless a day is `asked` for: the series it is in, its chore, and moving it on. */
export function useTask(taskId, asked) {
  const clock = useFamilyDay();
  const { today } = clock;
  const day = isDay(asked) ? asked : today;
  const allSeries = useTaskSeriesWithTasks();
  const chores = useChores();
  const entry = allSeries.data.find(({ tasks }) => tasks.some((task) => task.id === taskId));
  const chore = (entry && chores.data.find((candidate) => candidate.id === entry.series.choreId)) || null;
  const steps = useTaskSteps({ day, today, series: entry?.series, chore });
  const error = allSeries.error || chores.error || clock.error;
  return {
    error,
    isLoading: !error && (allSeries.isLoading || chores.isLoading || clock.isLoading),
    task: entry?.tasks.find((candidate) => candidate.id === taskId) ?? null,
    series: entry?.series ?? null,
    tasks: entry?.tasks ?? [],
    chore,
    day,
    today,
    ...steps,
  };
}

/** Saying how it is going, handing it in and answering what was handed in. `shown` is from `useTask`. */
export function TaskUpdateCard({ shown, onOpenFile }) {
  const styles = useTaskStyles();
  const { busyTaskId, chore, day, move, series, task, tasks, today, why } = shown;
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Task update</Text>
      <Text style={styles.title}>Respond, review, and grade</Text>
      {why ? (
        <Text style={styles.body}>{why}</Text>
      ) : (
        <Composer
          key={task.id}
          task={task}
          ownerId={series.familyMemberId}
          move={move}
          isBusy={busyTaskId === task.id}
          onSaved={() => Alert.alert('Task updated', 'The task update was saved.')}
          onOpenFile={onOpenFile}
        />
      )}
      {day === today ? <PullForward series={series} chore={chore} tasks={tasks} today={today} /> : null}
    </View>
  );
}

/** What it asks for, with what was given with each heading it is under. */
export function TaskReferenceCard({ shown: { task, tasks }, onOpenFile }) {
  const styles = useTaskStyles();
  const headings = headingsOf(task, tasks).filter(({ notes, attachments }) => notes || attachments.length > 0);
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Reference</Text>
      <Text style={styles.title}>Instructions and files</Text>
      {task.notes || (headings.length === 0 && task.attachments.length === 0) ? <Text style={styles.body}>{task.notes || 'No saved task notes yet.'}</Text> : null}
      <FileChips files={task.attachments} onOpenFile={onOpenFile} />
      {headings.map((heading) => (
        <View key={heading.id} testID={`task-heading-${heading.id}`} style={styles.row}>
          <Text style={styles.eyebrow}>{heading.title || 'Untitled'}</Text>
          {heading.notes ? <Text style={styles.body}>{heading.notes}</Text> : null}
          <FileChips files={heading.attachments} onOpenFile={onOpenFile} />
        </View>
      ))}
    </View>
  );
}

export function TaskHistoryCard({ shown: { task }, onOpenFile }) {
  const styles = useTaskStyles();
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>History</Text>
      <Text style={styles.title}>Updates, responses, and feedback</Text>
      <UpdateHistory task={task} onOpenFile={onOpenFile} />
    </View>
  );
}
