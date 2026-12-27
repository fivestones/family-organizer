import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { AttachmentPreviewModal } from '../../components/AttachmentPreviewModal';
import { SubscreenScaffold } from '../../components/SubscreenScaffold';
import { dayName, dayToDate, isDay, latestUpdate, seriesQueue, taskStatusLabel, tasksForDate, useChores, useTaskSeriesWithTasks } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { spacing } from '../../theme/tokens';
import { useCheckingOff } from '../CheckingOff';
import { memberName } from '../names';
import { useSession } from '../session';
import { useFamilyDay } from '../time';
import { Composer } from './Composer';
import { openDiscussion, openSeries, openTaskHistory } from './open';
import { Button, single, TaskPageMessage, useTaskStyles } from './pieces';
import { PullForward } from './PullForward';
import { useTaskSteps } from './steps';
import { headingsOf } from './tasks-data';
import { FileChips, UpdateHistory } from './Updates';

// One task on one day: what it asks for, how it is going, and everything said about it. The old page, with its reads
// and writes on PowerSync.

export function TaskPage() {
  const params = useLocalSearchParams();
  const taskId = single(params.taskId);
  const { colors } = useAppTheme();
  const styles = useTaskStyles();
  const isWide = useWindowDimensions().width >= 960;
  const { family, member: currentUser } = useSession();
  const { openHousehold } = useCheckingOff();
  const clock = useFamilyDay();
  const { today } = clock;
  const asked = single(params.date);
  const day = isDay(asked) ? asked : today;
  const [previewing, setPreviewing] = useState(null);

  const allSeries = useTaskSeriesWithTasks();
  const chores = useChores();
  const error = allSeries.error || chores.error || clock.error;
  const isLoading = !error && (allSeries.isLoading || chores.isLoading || clock.isLoading);
  const entry = allSeries.data.find(({ tasks }) => tasks.some((task) => task.id === taskId));
  const task = entry?.tasks.find((candidate) => candidate.id === taskId);
  const chore = (entry && chores.data.find((candidate) => candidate.id === entry.series.choreId)) || null;
  const { busyTaskId, move, why } = useTaskSteps({ day, today, series: entry?.series, chore });

  if (error) return <TaskPageMessage title="Task">{error.message || 'Failed to load this task.'}</TaskPageMessage>;
  if (isLoading) return <TaskPageMessage title="Task">Loading…</TaskPageMessage>;
  if (!task) return <TaskPageMessage title="Task">The task could not be found. Pick one from the Tasks tab and try again.</TaskPageMessage>;

  const { series, tasks } = entry;
  const title = task.title || 'Task';
  const ownerName = series.familyMemberId ? memberName(family, series.familyMemberId) : null;
  const scheduled = chore ? tasksForDate(tasks, chore, dayToDate(day), seriesQueue(series, today)) : [];
  const latest = latestUpdate(task);
  // What is given with a heading is for the tasks under it.
  const headings = headingsOf(task, tasks).filter(({ notes, attachments }) => notes || attachments.length > 0);
  const facts = [
    ['Current State', taskStatusLabel(task.workflowState)],
    ['For Date', dayName(day, 'short', { today })],
    ['Owner', ownerName || 'Unassigned'],
    ['Current Block', `${scheduled.length} active ${scheduled.length === 1 ? 'task' : 'tasks'}`],
  ];

  return (
    <SubscreenScaffold
      title={title}
      subtitle={[series.name, chore?.title || 'Task series'].filter(Boolean).join(' • ')}
      accent={colors.accentMore}
      statusChips={[
        { label: taskStatusLabel(task.workflowState), tone: 'neutral' },
        single(params.review) === '1' ? { label: 'Review mode', tone: 'accent' } : null,
        ownerName ? { label: ownerName, tone: 'accent' } : null,
      ].filter(Boolean)}
    >
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.page}>
        <View style={isWide ? layout.columns : layout.column}>
          <View style={[layout.column, isWide && layout.half]}>
            <View style={styles.card}>
              <Text style={styles.eyebrow}>Overview</Text>
              <Text style={styles.title}>{title}</Text>
              {task.notes ? <Text style={styles.body}>{task.notes}</Text> : null}
              <View style={layout.facts}>
                {facts.map(([label, value]) => (
                  <View key={label} style={layout.fact}>
                    <Text style={styles.eyebrow}>{label}</Text>
                    <Text style={[styles.said, layout.factValue]}>{value}</Text>
                  </View>
                ))}
              </View>
              {latest?.note ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.eyebrow}>Latest activity</Text>
                  <Text style={styles.said}>{latest.note}</Text>
                </View>
              ) : null}
              <View style={styles.line}>
                <Button label="Checklist" onPress={() => openSeries({ seriesId: series.id, date: day, memberId: series.familyMemberId })} />
                <Button label="History" onPress={() => openTaskHistory({ seriesId: series.id, taskId: task.id, title })} />
                <Button label="Discussion" onPress={() => (currentUser ? void openDiscussion(series) : openHousehold())} />
              </View>
            </View>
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
                  onOpenFile={setPreviewing}
                />
              )}
              {day === today ? <PullForward series={series} chore={chore} tasks={tasks} today={today} /> : null}
            </View>
          </View>
          <View style={[layout.column, isWide && layout.half]}>
            <View style={styles.card}>
              <Text style={styles.eyebrow}>Reference</Text>
              <Text style={styles.title}>Instructions and files</Text>
              {task.notes || (headings.length === 0 && task.attachments.length === 0) ? <Text style={styles.body}>{task.notes || 'No saved task notes yet.'}</Text> : null}
              <FileChips files={task.attachments} onOpenFile={setPreviewing} />
              {headings.map((heading) => (
                <View key={heading.id} testID={`task-heading-${heading.id}`} style={styles.row}>
                  <Text style={styles.eyebrow}>{heading.title || 'Untitled'}</Text>
                  {heading.notes ? <Text style={styles.body}>{heading.notes}</Text> : null}
                  <FileChips files={heading.attachments} onOpenFile={setPreviewing} />
                </View>
              ))}
            </View>
            <View style={styles.card}>
              <Text style={styles.eyebrow}>History</Text>
              <Text style={styles.title}>Updates, responses, and feedback</Text>
              <UpdateHistory task={task} onOpenFile={setPreviewing} />
            </View>
          </View>
        </View>
      </ScrollView>
      <AttachmentPreviewModal attachment={previewing} visible={Boolean(previewing)} onClose={() => setPreviewing(null)} />
    </SubscreenScaffold>
  );
}

const layout = StyleSheet.create({
  columns: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  column: { gap: spacing.md },
  half: { flex: 1 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  fact: { flexBasis: '45%', flexGrow: 1, gap: 2 },
  factValue: { fontSize: 14, fontWeight: '700' },
});
