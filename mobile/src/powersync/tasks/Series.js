import React, { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { AttachmentPreviewModal } from '../../components/AttachmentPreviewModal';
import { SubscreenScaffold } from '../../components/SubscreenScaffold';
import {
  bucketedTasks,
  dayName,
  isDay,
  latestUpdate,
  momentName,
  pullSeriesForward,
  taskStatusLabel,
  undoSeriesPullForward,
  updateTime,
  useChores,
  useTaskSeriesWithTasks,
  validateUpdateSubmission,
} from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { spacing } from '../../theme/tokens';
import { useCheckingOff } from '../CheckingOff';
import { memberName } from '../names';
import { useSession } from '../session';
import { useFamilyDay } from '../time';
import { openDiscussion, openLink, openTask, openTaskHistory } from './open';
import { Button, Chip, EmptyBox, Pill, single, STATE_TONES, TaskPageMessage, useIsNarrow, useTaskStyles } from './pieces';
import { useTaskSteps } from './steps';
import { driftTone, hasResponse, pullLater, responseSummary, seriesOnDay, taskLine, taskLinks, tasksWithHeadings } from './tasks-data';

// One series on one day: what is to be done, what is stuck, waiting for a parent, passed over or done, and moving any of
// it on. The old page, with its reads and writes on PowerSync.

const BUCKETS = ['blocked', 'needs_review', 'skipped', 'done'];

export function Series() {
  const params = useLocalSearchParams();
  const seriesId = single(params.seriesId);
  const { colors } = useAppTheme();
  const styles = useTaskStyles();
  const isNarrow = useIsNarrow();
  const isWide = useWindowDimensions().width >= 980;
  const { family, frozen, member: currentUser } = useSession();
  const { openHousehold } = useCheckingOff();
  const clock = useFamilyDay();
  const { today } = clock;
  const asked = single(params.date);
  const day = isDay(asked) ? asked : today;
  const [previewing, setPreviewing] = useState(null);
  const [pulledSeriesId, setPulledSeriesId] = useState(null);
  const [isPulling, setIsPulling] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState(null);

  const allSeries = useTaskSeriesWithTasks();
  const chores = useChores();
  const error = allSeries.error || chores.error || clock.error;
  const isLoading = !error && (allSeries.isLoading || chores.isLoading || clock.isLoading);
  const entry = allSeries.data.find(({ series }) => series.id === seriesId);
  const chore = (entry && chores.data.find((candidate) => candidate.id === entry.series.choreId)) || null;
  const item = useMemo(() => (entry && !isLoading ? seriesOnDay(entry, chore, day, today) : null), [chore, day, entry, isLoading, today]);
  const { busyTaskId, move, why } = useTaskSteps({ day, today, series: entry?.series, chore });

  if (error) return <TaskPageMessage title="Task Series">{error.message || 'Failed to load this series.'}</TaskPageMessage>;
  if (isLoading) return <TaskPageMessage title="Task Series">Loading…</TaskPageMessage>;
  if (!item) return <TaskPageMessage title="Task Series">The series could not be found. Open it from the Tasks tab and try again.</TaskPageMessage>;

  const { series, tasks, drift } = item;
  const later = pullLater(item, day, today);
  const isParent = currentUser?.role === 'parent';
  const ownerId = series.familyMemberId || single(params.memberId);
  const ownerName = ownerId ? memberName(family, ownerId) : 'Unassigned';
  const shortDay = (value) => dayName(value, 'short', { today });
  const active = item.scheduled.filter((task) => task.workflowState !== 'done');
  const rows = tasksWithHeadings(active, tasks);
  const selected = tasks.find((task) => task.id === selectedTaskId) || active[0] || null;
  const latest = tasks.map(latestUpdate).filter(Boolean).sort((left, right) => updateTime(right) - updateTime(left))[0];
  const open = (task, review = false) => openTask({ taskId: task.id, seriesId: series.id, date: day, review });

  /** Done, unless the task asks for a response that has not been handed in: then its page, where there is room for it. */
  function finish(task) {
    const handedIn = new Set(task.updates.filter((update) => !update.isDraft).flatMap((update) => update.responseValues.filter(hasResponse).map((value) => value.fieldId)));
    const check = validateUpdateSubmission({
      toState: 'done',
      requiredFields: task.responseFields.filter((field) => field.required),
      filledFieldIds: handedIn,
      isParentReviewingExistingSubmission: isParent,
    });
    if (check.valid) return void move(task, check.routedState || 'done');
    Alert.alert('A response is needed first', `${task.title || 'This task'} asks for a response before it can be done.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open Task', onPress: () => open(task) },
    ]);
  }

  async function pull(work) {
    setIsPulling(true);
    try {
      await work();
    } catch (problem) {
      Alert.alert('Unable to change the schedule', problem?.message || 'Please try again.');
    } finally {
      setIsPulling(false);
    }
  }
  const pullForward = () => pull(async () => {
    await pullSeriesForward(series.id, item.pullable, chore?.id || null);
    setPulledSeriesId(series.id);
  });
  const undoPull = () => pull(async () => {
    await undoSeriesPullForward(series.id);
    setPulledSeriesId(null);
  });

  function headingRow({ task, percent }) {
    return (
      <View key={task.id} style={[styles.row, { marginLeft: task.indentationLevel * 14 }]}>
        <Text style={styles.title}>{task.title}</Text>
        {percent !== null ? <Text style={styles.body}>{percent}% complete</Text> : null}
        {task.notes ? <Text style={styles.body}>{task.notes}</Text> : null}
        <View style={styles.line}>
          <Button label="Open" accessibilityLabel={`Open ${task.title}`} onPress={() => open(task)} />
        </View>
      </View>
    );
  }

  function taskRow(task, bucket = null) {
    const state = task.workflowState;
    const title = task.title || 'Untitled';
    const line = taskLine(task);
    const links = taskLinks(task);
    const summary = responseSummary(task);
    const locked = Boolean(why) || busyTaskId === task.id;
    const pill = <Pill label={taskStatusLabel(state)} tone={state === 'in_progress' ? undefined : STATE_TONES[state]} />;
    return (
      <View key={task.id} testID={`series-task-${task.id}`} style={[styles.row, { marginLeft: bucket ? 0 : task.indentationLevel * 14 }]}>
        <View style={isNarrow ? layout.stacked : styles.between}>
          <View style={isNarrow ? layout.stacked : styles.copy}>
            <Text style={styles.title}>{title}</Text>
            {line && !isNarrow ? <Text style={styles.body}>{line}</Text> : null}
          </View>
          {pill}
          {line && isNarrow ? <Text style={styles.body}>{line}</Text> : null}
        </View>
        {isWide ? <Button label="Select" accessibilityLabel={`Select ${title}`} onPress={() => setSelectedTaskId(task.id)} /> : null}
        {links.length > 0 ? (
          <View style={styles.line}>
            {links.map((link) => <Chip key={link.key} label={link.label} onPress={() => (link.file ? setPreviewing(link.file) : void openLink(link.url))} />)}
          </View>
        ) : null}
        {summary ? (
          <View style={styles.tinted}>
            <Text style={styles.tintedLabel}>Latest response</Text>
            {summary.response ? <Text style={styles.said} numberOfLines={6}>{summary.response}</Text> : null}
            {summary.feedback ? <Text style={styles.body}>{summary.feedback}</Text> : null}
          </View>
        ) : null}
        <View style={styles.line}>
          <Button label="Open" accessibilityLabel={`Open ${title}`} onPress={() => open(task, bucket === 'needs_review')} />
          {state === 'not_started' ? <Button label="Start" accessibilityLabel={`Start ${title}`} disabled={locked} onPress={() => void move(task, 'in_progress')} /> : null}
          {state === 'done' ? <Button label="Undo" accessibilityLabel={`Mark ${title} not done`} disabled={locked} onPress={() => void move(task, task.lastActiveState)} /> : null}
          {state === 'blocked' || state === 'skipped' || state === 'needs_review' ? (
            <Button label="Restore" accessibilityLabel={`Restore ${title}`} disabled={locked} onPress={() => void move(task, task.lastActiveState, { restoreTiming: 'now' })} />
          ) : null}
          {state !== 'done' && state !== 'needs_review' ? (
            <Button label="Done" accessibilityLabel={`Mark ${title} done`} kind="primary" disabled={locked} onPress={() => finish(task)} />
          ) : null}
          {state === 'needs_review' && isParent ? (
            <Button label="Approve" accessibilityLabel={`Approve ${title}`} kind="primary" disabled={locked} onPress={() => void move(task, 'done')} />
          ) : null}
        </View>
      </View>
    );
  }

  const sidePane = (
    <View style={isWide ? layout.sideColumn : layout.pane}>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>Overview</Text>
        <Text style={styles.title}>{series.name || 'Untitled series'}</Text>
        <Text style={styles.body}>{[ownerName, chore?.title, shortDay(day)].filter(Boolean).join(' • ')}</Text>
        <View style={styles.line}>
          <Pill label={drift.label} tone={driftTone(drift)} />
          {item.pullable ? <Text style={styles.body}>Next {shortDay(item.pullable.day)}</Text> : null}
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.max(8, (item.completedBlocks / Math.max(item.totalBlocks, 1)) * 100)}%` }]} />
        </View>
        <Text style={styles.body}>
          Days {item.completedBlocks}/{item.totalBlocks}
          {item.plannedEnd ? ` • Planned ${shortDay(item.plannedEnd)}` : ''}
          {item.projectedEnd ? ` • Projected ${shortDay(item.projectedEnd)}` : ''}
        </Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>Actions</Text>
        <View style={styles.line}>
          <Button label="Discussion" onPress={() => (currentUser ? void openDiscussion(series) : openHousehold())} />
          <Button label="History" onPress={() => openTaskHistory({ seriesId: series.id, title: series.name || 'Task Series History' })} />
          {isParent ? <Button label="Edit" onPress={() => router.push(`/sync/more/task-series/${series.id}`)} /> : null}
          {isParent ? <Button label="Review Queue" onPress={() => router.push({ pathname: '/sync/more/task-series/review', params: { seriesId: series.id } })} /> : null}
          {/* Which sitting comes next is a parent's to say. */}
          {isParent && item.canPullNow ? <Button label="Pull Forward" kind="primary" disabled={isPulling || frozen} onPress={() => void pullForward()} /> : null}
          {pulledSeriesId ? <Button label="Undo Pull" disabled={isPulling || frozen} onPress={() => void undoPull()} /> : null}
        </View>
        {isParent && later ? <Text style={styles.body}>{later}</Text> : null}
      </View>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>Latest activity</Text>
        {latest ? (
          <View style={styles.row}>
            <View style={styles.line}>
              <Pill label={taskStatusLabel(latest.toState)} tone={STATE_TONES[latest.toState]} />
              {latest.actorId ? <Text style={styles.meta}>by {memberName(family, latest.actorId)}</Text> : null}
              <Text style={styles.meta}>{momentName(latest.createdAt, 'short', { today })}</Text>
            </View>
            {latest.note ? <Text style={styles.said}>{latest.note}</Text> : null}
          </View>
        ) : <EmptyBox>No updates have been saved yet for this series.</EmptyBox>}
      </View>
      {selected ? (
        <View style={styles.card}>
          <Text style={styles.eyebrow}>Selected task</Text>
          <Text style={styles.title}>{selected.title || 'Untitled'}</Text>
          {selected.notes ? <Text style={styles.body}>{selected.notes}</Text> : null}
          <View style={styles.line}>
            <Button label="Open Task" kind="primary" onPress={() => open(selected)} />
          </View>
        </View>
      ) : null}
    </View>
  );

  const listPane = (
    <View style={isWide ? layout.listColumn : layout.pane}>
      {why ? (
        <View style={styles.card}>
          <Text style={styles.body}>{why}</Text>
        </View>
      ) : null}
      <View style={styles.card} testID="series-active">
        {rows.length > 0 ? (
          <>
            <Text style={styles.eyebrow}>Active work</Text>
            <View style={styles.list}>{rows.map((row) => (row.isHeading ? headingRow(row) : taskRow(row.task)))}</View>
          </>
        ) : <Text style={styles.body}>No active tasks are scheduled {day === today ? 'right now' : 'for this day'}.</Text>}
      </View>
      {BUCKETS.map((bucket) => {
        const inBucket = bucketedTasks(tasks, bucket);
        if (inBucket.length === 0) return null;
        return (
          <View key={bucket} testID={`series-${bucket}`} style={styles.bucket}>
            <Text style={styles.title}>{taskStatusLabel(bucket)}</Text>
            {inBucket.map((task) => taskRow(task, bucket))}
          </View>
        );
      })}
    </View>
  );

  return (
    <SubscreenScaffold
      title={series.name || 'Task Series'}
      subtitle={[ownerName, chore?.title || 'Checklist', shortDay(day)].join(' • ')}
      accent={colors.accentMore}
      statusChips={[
        { label: active.length > 0 ? `${active.length} active` : 'No active tasks', tone: active.length > 0 ? 'accent' : 'neutral' },
        { label: drift.label, tone: driftTone(drift) },
      ]}
    >
      <ScrollView style={layout.flex} showsVerticalScrollIndicator={false} contentContainerStyle={styles.page}>
        {isWide ? <View style={layout.split}>{listPane}{sidePane}</View> : <>{sidePane}{listPane}</>}
      </ScrollView>
      <AttachmentPreviewModal attachment={previewing} visible={Boolean(previewing)} onClose={() => setPreviewing(null)} />
    </SubscreenScaffold>
  );
}

const layout = StyleSheet.create({
  flex: { flex: 1 },
  pane: { gap: spacing.md },
  stacked: { gap: spacing.xs },
  split: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  listColumn: { flex: 1.35, gap: spacing.md },
  sideColumn: { flex: 0.85, gap: spacing.md },
});
