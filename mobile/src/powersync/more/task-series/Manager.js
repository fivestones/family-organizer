import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatGradeDisplay } from '../../../../../lib/grade-utils';
import { catchUpSeriesSchedule, duplicateTaskSeries, pointerToSeries, removeTaskSeries, seriesOverviews, useChores, useFamilyMembers, useGradeTypes, useTaskSeriesWithTasks } from '../../../lib/data';
import { withAlpha } from '../../../theme/tokens';
import { confirm } from '../../checkoff';
import { useSession } from '../../session';
import { openSeries, openTaskHistory } from '../../tasks/open';
import { Button, Choice, Pill } from '../../tasks/pieces';
import { driftTone } from '../../tasks/tasks-data';
import { useDiscuss } from '../../things/Discuss';
import { useFamilyDay } from '../../time';
import { MorePage, Notice, ParentOnly, useMoreStyles } from '../pieces';

// Every task series, for a parent to look after: how each is going, and changing, copying or deleting it.

const NAME = 'Task Series';
const STATUSES = { draft: ['Draft'], pending: ['Pending', 'warning'], in_progress: ['In Progress', 'accent'], archived: ['Archived', 'success'] };
const FILTERS = [['all', 'All'], ...Object.entries(STATUSES).map(([status, [label]]) => [status, label])];

export const openEditor = (seriesId) => router.push(`/more/task-series/${seriesId}`);
export const openReview = (seriesId) => router.push({ pathname: '/more/task-series/review', params: { seriesId: seriesId || '' } });

export function TaskSeriesManager() {
  return (
    <ParentOnly title={NAME} why="Log in as a parent to write task series, and to see how each is going.">
      <Manager />
    </ParentOnly>
  );
}

const nameOf = (series) => series.name || 'Untitled series';

function Manager() {
  const { styles } = useMoreStyles();
  const { frozen } = useSession();
  const { today, isLoading: isDayLoading } = useFamilyDay();
  const entries = useTaskSeriesWithTasks();
  const chores = useChores();
  const members = useFamilyMembers();
  const gradeTypes = useGradeTypes();
  const [status, setStatus] = useState('all');
  const [selected, setSelected] = useState([]);

  const isLoading = isDayLoading || entries.isLoading || chores.isLoading || members.isLoading;
  const error = entries.error || chores.error || members.error;
  const all = useMemo(
    () => (isLoading ? [] : seriesOverviews(entries.data, { chores: chores.data, members: members.data, gradeTypes: gradeTypes.data, today })),
    [chores.data, entries.data, gradeTypes.data, isLoading, members.data, today]
  );
  const showing = status === 'all' ? all : all.filter((item) => item.status === status);
  const isAllSelected = showing.length > 0 && showing.every(({ series }) => selected.includes(series.id));

  async function attempt(what, change) {
    try {
      return await change();
    } catch (problem) {
      Alert.alert(what, problem?.message || 'Please try again.');
      return null;
    }
  }

  async function remove(ids) {
    const about = ids.length === 1 ? `“${nameOf(all.find(({ series }) => series.id === ids[0]).series)}” and all its tasks` : `${ids.length} task series and all their tasks`;
    if (!(await confirm('Delete for good?', `This deletes ${about}. The people and chores they are for stay as they are.`, 'Delete'))) return;
    await attempt('Could not delete', async () => {
      await removeTaskSeries(ids);
      setSelected((current) => current.filter((id) => !ids.includes(id)));
    });
  }

  async function copy(series) {
    const id = await attempt('Could not copy this series', () => duplicateTaskSeries(series.id));
    if (id) openEditor(id);
  }

  const catchUp = ({ series, projectedEnd, totalBlocks, chore }) =>
    void attempt('Could not catch up', () => catchUpSeriesSchedule(series.id, { newPlannedEndDate: projectedEnd, currentDayBreakCount: totalBlocks, choreId: chore?.id || null }));

  const header = (
    <View style={own.header}>
      <View style={styles.line}>
        {FILTERS.map(([key, label]) => <Choice key={key} label={label} chosen={status === key} onPress={() => setStatus(key)} />)}
      </View>
      {showing.length > 0 ? (
        <View style={styles.line}>
          <Button label={isAllSelected ? 'Clear Selection' : 'Select All'} onPress={() => setSelected(isAllSelected ? [] : showing.map(({ series }) => series.id))} />
          {selected.length > 0 ? <Button kind="danger" label={`Delete ${selected.length} Selected`} disabled={frozen} onPress={() => void remove(selected)} /> : null}
        </View>
      ) : null}
    </View>
  );
  const nothing = error ? (
    <Notice title="Could not load the task series">{error.message}</Notice>
  ) : isLoading ? (
    <Notice title="Loading…" />
  ) : (
    <Notice title={all.length === 0 ? 'No task series yet' : 'None of them match'}>{all.length === 0 ? 'A series is a list of tasks that a chore brings up a day at a time, such as a school course.' : null}</Notice>
  );

  return (
    <MorePage
      title={NAME}
      subtitle="What each one is, whose it is, and how it is going."
      action={
        <View style={styles.line}>
          <Button testID="task-series-manager-review" label="Review" onPress={() => openReview()} />
          <Button testID="task-series-manager-new" label="New" kind="primary" disabled={frozen} onPress={() => openEditor('new')} />
        </View>
      }
    >
      <FlatList
        data={error ? [] : showing}
        keyExtractor={({ series }) => series.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        initialNumToRender={6}
        ListHeaderComponent={<>{header}{error || isLoading || showing.length === 0 ? nothing : null}</>}
        renderItem={({ item }) => (
          <SeriesCard
            item={item}
            today={today}
            frozen={frozen}
            isSelected={selected.includes(item.series.id)}
            onSelect={() => setSelected((current) => (current.includes(item.series.id) ? current.filter((id) => id !== item.series.id) : [...current, item.series.id]))}
            onCatchUp={() => catchUp(item)}
            onCopy={() => void copy(item.series)}
            onDelete={() => void remove([item.series.id])}
          />
        )}
      />
    </MorePage>
  );
}

function SeriesCard({ item, today, frozen, isSelected, onSelect, onCatchUp, onCopy, onDelete }) {
  const { colors, styles } = useMoreStyles();
  const { series, member, chore, status, drift, grade, totalTasks, completedTasks, totalBlocks, completedBlocks, pullForwardCount } = item;
  const name = nameOf(series);
  const discuss = useDiscuss()(pointerToSeries(series));
  const [statusLabel, statusTone] = STATUSES[status];
  const showsDrift = drift.status !== 'on_target' || (status === 'in_progress' && totalBlocks > 0);
  const action = (key, label, onPress, more) => <Button key={key} testID={`task-series-manager-${key}-${series.id}`} label={label} accessibilityLabel={`${label}: ${name}`} onPress={onPress} {...more} />;

  return (
    <View testID={`task-series-${series.id}`} style={[styles.card, own.card, isSelected && { borderColor: colors.accentMore, backgroundColor: withAlpha(colors.accentMore, 0.06) }]}>
      <View style={styles.cardTop}>
        <Pressable accessibilityRole="checkbox" accessibilityLabel={`Select ${name}`} accessibilityState={{ checked: isSelected }} hitSlop={10} onPress={onSelect}>
          <Ionicons name={isSelected ? 'checkbox' : 'square-outline'} size={22} color={isSelected ? colors.accentMore : colors.inkMuted} />
        </Pressable>
        <Pressable style={styles.copy} accessibilityRole="button" accessibilityLabel={`Open ${name}`} onPress={() => openEditor(series.id)}>
          <Text style={styles.cardTitle}>{name}</Text>
          {series.description ? <Text style={styles.body} numberOfLines={3}>{series.description}</Text> : null}
          <Text style={styles.body}>{[member?.name || 'Unassigned', chore?.title || 'No chore'].join(' • ')}</Text>
        </Pressable>
      </View>
      <View style={styles.line}>
        <Pill label={statusLabel} tone={statusTone} />
        {showsDrift ? <Pill label={drift.label} tone={driftTone(drift)} /> : null}
        {pullForwardCount > 0 ? <Pill label={`${pullForwardCount} pulled forward`} /> : null}
      </View>
      {totalTasks > 0 ? <Progress label="Tasks" done={completedTasks} of={totalTasks} /> : <Text style={styles.meta}>No tasks yet</Text>}
      {totalBlocks > 0 ? <Progress label="Days" done={completedBlocks} of={totalBlocks} /> : null}
      {grade?.gradedCount > 0 ? (
        <Text style={styles.body}>
          Grade {grade.gradeType ? formatGradeDisplay(grade.average, grade.gradeType) : grade.average.toFixed(1)} • {grade.gradedCount} of {grade.totalGradable} graded
        </Text>
      ) : null}
      <View style={styles.line}>
        {action('checklist', 'Checklist', () => openSeries({ seriesId: series.id, date: today, memberId: series.familyMemberId }))}
        {action('edit', 'Edit', () => openEditor(series.id))}
        {action('open-review', 'Review', () => openReview(series.id))}
        {action('history', 'History', () => openTaskHistory({ seriesId: series.id, title: name }))}
        {action('discussion', discuss.label, discuss.onPress)}
        {drift.status === 'behind' && item.projectedEnd ? action('catch-up', 'Catch Up', onCatchUp, { disabled: frozen }) : null}
        {action('duplicate', 'Duplicate', onCopy, { disabled: frozen })}
        {action('delete', 'Delete', onDelete, { kind: 'danger', disabled: frozen })}
      </View>
    </View>
  );
}

function Progress({ label, done, of }) {
  const { colors, styles } = useMoreStyles();
  return (
    <View style={own.progress}>
      <View style={styles.between}>
        <Text style={styles.meta}>{label}</Text>
        <Text style={styles.meta}>{done}/{of}</Text>
      </View>
      <View style={[own.track, { backgroundColor: withAlpha(colors.ink, 0.08) }]}>
        <View style={[own.track, { width: `${(done / of) * 100}%`, backgroundColor: colors.accentMore }]} />
      </View>
    </View>
  );
}

const own = StyleSheet.create({
  header: { gap: 12 },
  // On an iPad, no wider than reads well.
  card: { width: '100%', maxWidth: 860, alignSelf: 'center' },
  progress: { gap: 4 },
  track: { height: 7, borderRadius: 999, overflow: 'hidden' },
});
