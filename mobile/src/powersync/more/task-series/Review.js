import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { AttachmentPreviewModal } from '../../../components/AttachmentPreviewModal';
import { getDefaultGradeType, getQuickGradeOptions } from '../../../../../lib/grade-utils';
import {
  addDays,
  buildTaskBinEntries,
  clearTaskNote,
  groupByAttention,
  momentName,
  noteTask,
  reviewQueue,
  sortTaskBinEntries,
  taskBinSources,
  taskStatusLabel,
  useChores,
  useFamilyMembers,
  useGradeTypes,
  useTaskSeriesWithTasks,
} from '../../../lib/data';
import { withAlpha } from '../../../theme/tokens';
import { DatePicker } from '../../calendar/DatePicker';
import { FormSheet } from '../../finance/FormSheet';
import { useGoing } from '../../messages/going';
import { memberName } from '../../names';
import { useSession } from '../../session';
import { openTask } from '../../tasks/open';
import { Button, Choice, Pill, single, STATE_TONES } from '../../tasks/pieces';
import { useTaskSteps } from '../../tasks/steps';
import { FileChips } from '../../tasks/Updates';
import { useFamilyDay } from '../../time';
import { MorePage, Notice, ParentOnly, useMoreStyles } from '../pieces';

// Every task across the series, for a parent: what was handed in and is waiting for them, what is late, and all of it.

const NAME = 'Task Review';
const STATES = ['needs_review', 'blocked', 'in_progress', 'not_started', 'skipped', 'done'];
const SORTS = [['status', 'By Status'], ['newest', 'Newest First'], ['oldest', 'Oldest First']];
const EMPTY = {
  review: ['Nothing is waiting for you', 'Work handed in for review shows up here, across every series.'],
  attention: ['Nothing needs attention', 'Every task is on track. “All Tasks” shows them all.'],
  all: ['No task matches', 'Choose fewer filters to see more.'],
};

export function TaskReview() {
  return (
    <ParentOnly title={NAME} why="Log in as a parent to look at what was handed in, to grade it, and to see what is late.">
      <Review />
    </ParentOnly>
  );
}

function Review() {
  const params = useLocalSearchParams();
  const { colors, styles } = useMoreStyles();
  const { frozen } = useSession();
  const { today, isLoading: isDayLoading } = useFamilyDay();
  const openedOn = single(params.seriesId);
  const [view, setView] = useState(openedOn ? 'all' : 'attention');
  const [filters, setFilters] = useState({ status: 'all', familyMemberId: 'all', taskSeriesId: openedOn || 'all', showNoted: false });
  const [sort, setSort] = useState('status');
  const [showsFilters, setShowsFilters] = useState(Boolean(openedOn));
  const [noting, setNoting] = useState(null);
  const [previewing, setPreviewing] = useState(null);
  const choose = (changes) => setFilters((current) => ({ ...current, ...changes }));

  const entries = useTaskSeriesWithTasks();
  const chores = useChores();
  const members = useFamilyMembers();
  const gradeTypes = useGradeTypes();
  const isLoading = isDayLoading || entries.isLoading || chores.isLoading || members.isLoading || gradeTypes.isLoading;
  const error = entries.error || chores.error || members.error;

  const sources = useMemo(() => taskBinSources(entries.data, chores.data), [chores.data, entries.data]);
  // Whatever the filter by status: the queue is a status of its own, and says how much is waiting whichever view is open.
  const queue = useMemo(() => reviewQueue(buildTaskBinEntries(sources, { ...filters, status: 'all', showNoted: true }, today)), [filters, sources, today]);
  const found = useMemo(
    () => sortTaskBinEntries(buildTaskBinEntries(sources, view === 'attention' ? filters : { ...filters, showNoted: true }, today).filter(({ task }) => !task.isDayBreak), sort),
    [filters, sort, sources, today, view]
  );
  const { needsAttention, all } = useMemo(() => groupByAttention(found, filters), [filters, found]);
  const showing = view === 'review' ? queue : view === 'attention' ? needsAttention : all;
  const gradeType = useMemo(() => getDefaultGradeType([...gradeTypes.data]), [gradeTypes.data]);
  const grades = useMemo(() => getQuickGradeOptions(gradeType), [gradeType]);

  const note = async (task, until) => {
    try {
      await (until ? noteTask(task.id, until) : clearTaskNote(task.id));
    } catch (problem) {
      Alert.alert('Could not save that', problem?.message || 'Please try again.');
    }
  };

  const chips = (key, options) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={own.chips}>
      {options.map(([value, label]) => <Choice key={value} label={label} chosen={filters[key] === value} onPress={() => choose({ [key]: value })} />)}
    </ScrollView>
  );
  const header = (
    <View style={own.header}>
      <View style={styles.line}>
        {[['review', 'To Review', queue], ['attention', 'Needs Attention', needsAttention], ['all', 'All Tasks', all]].map(([key, label, listed]) => (
          <Choice key={key} label={(view === key || key === 'review') && listed.length > 0 ? `${label} ${listed.length}` : label} accessibilityLabel={label} chosen={view === key} onPress={() => setView(key)} />
        ))}
      </View>
      <View style={styles.line}>
        <Button label={showsFilters ? 'Hide Filters' : 'Filters'} onPress={() => setShowsFilters(!showsFilters)} />
        {view === 'attention' ? <Button label={filters.showNoted ? 'Hide Noted' : 'Show Noted'} onPress={() => choose({ showNoted: !filters.showNoted })} /> : null}
      </View>
      {showsFilters ? (
        <View style={styles.card}>
          {view === 'review' ? null : chips('status', [['all', 'All'], ...STATES.map((state) => [state, taskStatusLabel(state)])])}
          {chips('familyMemberId', [['all', 'Everyone'], ...members.data.map(({ id, name }) => [id, name])])}
          {chips('taskSeriesId', [['all', 'All Series'], ...entries.data.map(({ series }) => [series.id, series.name || 'Untitled series'])])}
          {view === 'review' ? null : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={own.chips}>
              {SORTS.map(([value, label]) => <Choice key={value} label={label} chosen={sort === value} onPress={() => setSort(value)} />)}
            </ScrollView>
          )}
        </View>
      ) : null}
      {error ? <Notice title="Could not load the tasks">{error.message}</Notice> : isLoading ? <Notice title="Loading…" /> : showing.length === 0 ? <Notice title={EMPTY[view][0]}>{EMPTY[view][1]}</Notice> : null}
    </View>
  );

  return (
    <MorePage title={NAME} subtitle="What was handed in, what is late, and every task.">
      <FlatList
        data={error || isLoading ? [] : showing}
        keyExtractor={({ task }) => task.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        initialNumToRender={8}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <TaskCard
            entry={item}
            today={today}
            colors={colors}
            grades={view === 'review' ? grades : null}
            gradeTypeId={gradeType?.id}
            frozen={frozen}
            onNote={(until) => void note(item.task, until)}
            onNoteUntil={() => setNoting(item.task)}
            onOpenFile={setPreviewing}
          />
        )}
      />
      {noting ? <NoteUntil task={noting} today={today} onClose={() => setNoting(null)} /> : null}
      <AttachmentPreviewModal attachment={previewing} visible={Boolean(previewing)} onClose={() => setPreviewing(null)} />
    </MorePage>
  );
}

/** With `grades`, the task is waiting for review, and is approved from here: as it is, or with one of them. */
function TaskCard({ entry, today, colors, grades, gradeTypeId, frozen, onNote, onNoteUntil, onOpenFile }) {
  const { styles } = useMoreStyles();
  const { family } = useSession();
  const { task, series, seriesName, latestUpdate: latest, isNoted, isOverdue, lateness } = entry;
  const { busyTaskId, move } = useTaskSteps({ day: today, today, series, chore: series.chore });
  const state = task.workflowState;
  const title = task.title || 'Untitled';
  const isHeld = frozen || busyTaskId === task.id;
  const owner = series.familyMemberId ? memberName(family, series.familyMemberId) : null;
  const by = latest?.actorId ? memberName(family, latest.actorId) : null;
  const approve = (option) =>
    void move(task, 'done', option ? { grade: { numericValue: option.numericValue, displayValue: option.label, gradeTypeId, isProvisional: false } } : undefined);

  return (
    <View testID={`review-task-${task.id}`} style={[styles.card, own.card, isNoted && own.noted]}>
      <View style={styles.line}>
        <Pill label={taskStatusLabel(state)} tone={STATE_TONES[state]} />
        {lateness ? <Pill label={lateness.label} tone="warning" /> : null}
        {isNoted ? <Pill label="Noted" /> : null}
        {latest?.gradeDisplayValue ? <Pill label={latest.gradeDisplayValue} tone="success" /> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title}`} style={own.copy} onPress={() => openTask({ taskId: task.id, seriesId: series.id, date: latest?.scheduledFor || today, review: true })}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.body}>{[owner, seriesName].filter(Boolean).join(' • ')}</Text>
        {latest ? <Text style={styles.meta}>{[by && by !== owner ? `by ${by}` : null, momentName(latest.createdAt, 'short', { today })].filter(Boolean).join(' • ')}</Text> : null}
        {latest?.note ? <Text style={styles.body} numberOfLines={3}>{latest.note}</Text> : null}
      </Pressable>
      {latest ? <FileChips files={latest.attachments} onOpenFile={onOpenFile} /> : null}
      {grades ? (
        <View testID={`quick-review-${task.id}`} style={[own.quick, { backgroundColor: withAlpha(colors.accentMore, 0.07) }]}>
          <View style={styles.line}>
            <Button label="Approve" accessibilityLabel={`Approve ${title}`} kind="primary" disabled={isHeld} onPress={() => approve()} />
            {grades.length > 0 ? <Text style={styles.meta}>or approve with</Text> : null}
            {grades.map((option) => <Button key={option.label} label={option.label} accessibilityLabel={`Approve ${title} with ${option.label}`} disabled={isHeld} onPress={() => approve(option)} />)}
          </View>
        </View>
      ) : null}
      <View style={styles.line}>
        <Button label={grades || state === 'needs_review' ? 'Look Closer' : 'Open'} accessibilityLabel={`Review ${title}`} onPress={() => openTask({ taskId: task.id, seriesId: series.id, date: latest?.scheduledFor || today, review: true })} />
        {isNoted ? <Button label="Un-note" accessibilityLabel={`Un-note ${title}`} disabled={frozen} onPress={() => onNote(null)} /> : null}
        {isOverdue && !isNoted ? (
          <>
            <Button label="Noted" accessibilityLabel={`Note ${title} until tomorrow`} disabled={frozen} onPress={() => onNote({ day: addDays(today, 1) })} />
            <Button label="Until…" accessibilityLabel={`Note ${title} until a day`} disabled={frozen} onPress={onNoteUntil} />
            <Button label="For Good" accessibilityLabel={`Note ${title} for good`} disabled={frozen} onPress={() => onNote('indefinitely')} />
          </>
        ) : null}
      </View>
    </View>
  );
}

/** Which day a late task is out of the way until. */
function NoteUntil({ task, today, onClose }) {
  const sheet = useGoing(onClose);
  const [day, setDay] = useState(addDays(today, 7));
  return (
    <FormSheet
      name="note-until"
      sheet={sheet}
      title="Noted Until"
      about="Until then it does not need attention"
      submitLabel="Save"
      reason={day > today ? null : 'Choose a day that is still to come'}
      onSubmit={() => noteTask(task.id, { day })}
    >
      <DatePicker day={day} today={today} calendars={CALENDARS} onPick={setDay} />
    </FormSheet>
  );
}

const CALENDARS = ['gregorian'];

const own = StyleSheet.create({
  header: { gap: 12 },
  chips: { gap: 8 },
  card: { width: '100%', maxWidth: 860, alignSelf: 'center' },
  noted: { opacity: 0.75 },
  copy: { gap: 4 },
  quick: { borderRadius: 14, padding: 10 },
});
