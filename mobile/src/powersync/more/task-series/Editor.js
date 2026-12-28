import React, { memo, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { AttachmentPreviewModal } from '../../../components/AttachmentPreviewModal';
import { dayName, deletionImpact, newId, pointerToSeries, taskHasData, useChores, useFamilyMembers, useTaskSeriesWithTasks } from '../../../lib/data';
import { withAlpha } from '../../../theme/tokens';
import { DatePicker } from '../../calendar/DatePicker';
import { confirm } from '../../checkoff';
import { Field, Words } from '../../finance/fields';
import { useSession } from '../../session';
import { openSeries, openTask, openTaskHistory } from '../../tasks/open';
import { Button, Choice, single } from '../../tasks/pieces';
import { useDiscuss } from '../../things/Discuss';
import { useFamilyDay } from '../../time';
import { MorePage, Notice, ParentOnly, Section, Toggle, useMoreStyles } from '../pieces';
import { newLine, useSeriesDraft } from './draft';
import { addBelow, indent, moveDown, moveUp, remove } from './lines';
import { openReview } from './Manager';
import { TaskDetails } from './TaskDetails';

// Writes a task series: what it is and whose, and its tasks, a day's between each two day breaks.

const NAME = 'Task Series Editor';
const CALENDARS = ['gregorian'];

export function TaskSeriesEditor() {
  return (
    <ParentOnly title={NAME} why="Log in as a parent to write task series.">
      <Editor />
    </ParentOnly>
  );
}

function Editor() {
  const { styles } = useMoreStyles();
  const { frozen } = useSession();
  const asked = single(useLocalSearchParams().seriesId);
  const isNew = !asked || asked === 'new';
  const [seriesId] = useState(() => (isNew ? newId() : asked));
  const { today, isLoading: isDayLoading } = useFamilyDay();
  const entries = useTaskSeriesWithTasks();
  const chores = useChores();
  const members = useFamilyMembers();
  const entry = useMemo(() => entries.data.find(({ series }) => series.id === seriesId), [entries.data, seriesId]);
  const isReady = !isDayLoading && !entries.isLoading;
  const { draft, change, save, isSaving, problem } = useSeriesDraft({ seriesId, entry, isReady, today });

  const discuss = useDiscuss()(pointerToSeries({ id: seriesId, name: entry?.series.name ?? null }));
  const [openTaskId, setOpenTaskId] = useState(null);
  const [newestId, setNewestId] = useState(null);
  const [previewing, setPreviewing] = useState(null);
  const saved = useMemo(() => new Map((entry?.tasks || []).map((task) => [task.id, task])), [entry]);
  const latest = useRef(null);
  latest.current = { saved, save };

  // The same from one drawing to the next, so that a letter typed in one task does not draw all of them again.
  const act = useMemo(() => {
    const changeLines = (next) => change((current) => {
      const lines = next(current.lines);
      return lines === current.lines ? current : { ...current, lines };
    });
    const add = (into, isAfterBreak) => {
      const line = newLine();
      const added = isAfterBreak ? [newLine(true), line] : [line];
      setNewestId(line.id);
      changeLines((lines) => (into ? addBelow(lines, into, added) : [...lines, ...added]));
    };
    return {
      add,
      write: (id, title) => changeLines((lines) => lines.map((line) => (line.id === id ? { ...line, title } : line))),
      up: (id) => changeLines((lines) => moveUp(lines, id)),
      down: (id) => changeLines((lines) => moveDown(lines, id)),
      indent: (id, by) => changeLines((lines) => indent(lines, id, by)),
      async remove(id) {
        const task = latest.current.saved.get(id);
        if (task && taskHasData(task) && !(await confirm('Delete this task?', deletionImpact([id], latest.current.saved).message, 'Delete'))) return;
        changeLines((lines) => remove(lines, id));
      },
      // Its details are on the task itself, so it has to be saved before it has any.
      async open(id) {
        if (await latest.current.save({ evenBlank: true })) setOpenTaskId((current) => (current === id ? null : id));
        else Alert.alert('Could not save the series', 'A task’s details can be filled in once it is saved.');
      },
    };
  }, [change]);

  const error = entries.error || chores.error || members.error;
  const isGone = isReady && !entry && !isNew;
  if (error || isGone || !draft) {
    return (
      <MorePage title={NAME}>
        {error ? <Notice title="Could not load this series">{error.message}</Notice> : isGone ? <Notice title="This series isn’t here">It may have been deleted on another device.</Notice> : <Notice title="Loading…" />}
      </MorePage>
    );
  }

  const { details, lines } = draft;
  const set = (changes) => change((current) => ({ ...current, details: { ...current.details, ...changes } }));
  const taskCount = lines.filter((line) => !line.isDayBreak).length;
  const standing = frozen ? 'Changes are paused on the family server.' : problem ? `Not saved: ${problem}` : isSaving ? 'Saving…' : entry ? 'Saved' : 'Saves itself as you write.';

  const header = (
    <View style={own.header}>
      <Section title="The Series" about={standing} testID="task-series-editor-details">
        <Field label="Name">
          <Words testID="task-series-editor-name" accessibilityLabel="Name of the series" editable={!frozen} placeholder="7th Grade Math…" value={details.name} onChangeText={(name) => set({ name })} />
        </Field>
        <Field label="Description">
          <Words isLong accessibilityLabel="Description of the series" editable={!frozen} placeholder="What it covers" value={details.description} onChangeText={(description) => set({ description })} />
        </Field>
        <Field label="Whose it is">
          <Options none="Unassigned" options={members.data.map(({ id, name }) => [id, name])} chosen={details.familyMemberId} disabled={frozen} onChoose={(familyMemberId) => set({ familyMemberId })} />
        </Field>
        <Field label="Chore that brings it up">
          <Options none="None" options={chores.data.map(({ id, title }) => [id, title])} chosen={details.choreId} disabled={frozen} onChoose={(choreId) => set({ choreId })} />
        </Field>
        <DayField label="Starts" day={details.startDate} today={today} disabled={frozen} onPick={(startDate) => set({ startDate })} />
        <DayField label="Should end by" day={details.targetEndDate} today={today} canClear disabled={frozen} onPick={(targetEndDate) => set({ targetEndDate })} />
        <Toggle title="Allow working ahead" about="Once a day’s tasks are done, the child can go on to the next day’s." value={details.workAheadAllowed} disabled={frozen} onChange={(workAheadAllowed) => set({ workAheadAllowed })} />
        {entry ? (
          <View style={styles.line}>
            <Button label="Checklist" onPress={() => openSeries({ seriesId, date: today, memberId: details.familyMemberId })} />
            <Button label="Review" onPress={() => openReview(seriesId)} />
            <Button label="History" onPress={() => openTaskHistory({ seriesId, title: details.name })} />
            <Button label={discuss.label} onPress={discuss.onPress} />
          </View>
        ) : null}
      </Section>
      <View style={styles.between}>
        <Text style={styles.sectionTitle} accessibilityRole="header">Tasks</Text>
        <Text style={styles.meta}>{[`${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}`, `${lines.length - taskCount + 1} ${taskCount === lines.length ? 'day' : 'days'}`].join(' • ')}</Text>
      </View>
    </View>
  );
  let [number, day] = [0, 1];
  const rows = lines.map((line) => ({ line, number: line.isDayBreak ? (day += 1) : (number += 1) }));

  return (
    <MorePage title={NAME}>
      <FlatList
        data={rows}
        keyExtractor={({ line }) => line.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        ListHeaderComponent={header}
        ListFooterComponent={
          <View style={[styles.line, own.wide]}>
            <Button testID="task-series-editor-add" label="Add Task" kind="primary" disabled={frozen} onPress={() => act.add(null)} />
            <Button label="Add Day Break" disabled={frozen} onPress={() => act.add(null, true)} />
          </View>
        }
        renderItem={({ item: { line, number: at } }) =>
          line.isDayBreak ? (
            <DayBreak id={line.id} day={at} frozen={frozen} act={act} />
          ) : (
            <TaskLine line={line} number={at} task={saved.get(line.id)} isOpen={openTaskId === line.id} isNewest={newestId === line.id} frozen={frozen} seriesId={seriesId} today={today} act={act} onOpenFile={setPreviewing} />
          )
        }
      />
      <AttachmentPreviewModal attachment={previewing} visible={Boolean(previewing)} onClose={() => setPreviewing(null)} />
    </MorePage>
  );
}

const DayBreak = memo(function DayBreak({ id, day, frozen, act }) {
  const { colors, styles } = useMoreStyles();
  const rule = [own.rule, { backgroundColor: withAlpha(colors.warning, 0.35) }];
  return (
    <View testID={`task-line-${id}`} style={[own.break, own.wide]}>
      <View style={own.breakTop}>
        <View style={rule} />
        <Text style={[own.breakText, { color: colors.warning }]}>Day {day}</Text>
        <View style={rule} />
      </View>
      <View style={[styles.line, own.breakActions]}>
        <Button label="Up" accessibilityLabel={`Move the start of day ${day} up`} disabled={frozen} onPress={() => act.up(id)} />
        <Button label="Down" accessibilityLabel={`Move the start of day ${day} down`} disabled={frozen} onPress={() => act.down(id)} />
        <Button label="Remove Break" accessibilityLabel={`Remove the break before day ${day}`} disabled={frozen} onPress={() => void act.remove(id)} />
      </View>
    </View>
  );
});

const TaskLine = memo(function TaskLine({ line, number, task, isOpen, isNewest, frozen, seriesId, today, act, onOpenFile }) {
  const { styles } = useMoreStyles();
  const { id, title, indentationLevel } = line;
  const name = title || `task ${number}`;
  const updates = task?.updates.filter((update) => !update.isDraft).length || 0;
  const action = (label, about, onPress, more) => <Button label={label} accessibilityLabel={`${about}: ${name}`} disabled={frozen} onPress={onPress} {...more} />;
  return (
    <View testID={`task-line-${id}`} style={[styles.card, own.wide, { marginLeft: Math.min(indentationLevel, 4) * 16 }]}>
      <View style={styles.between}>
        <Text style={styles.meta}>Task {number}</Text>
        {updates > 0 ? <Button label={`${updates} ${updates === 1 ? 'update' : 'updates'}`} accessibilityLabel={`Open ${name}`} onPress={() => openTask({ taskId: id, seriesId, date: today })} /> : null}
      </View>
      <Words
        accessibilityLabel={`Title of task ${number}`}
        placeholder="New task"
        editable={!frozen}
        autoFocus={isNewest}
        value={title}
        onChangeText={(typed) => act.write(id, typed)}
        // Return goes on to the next task.
        returnKeyType="next"
        submitBehavior={title.trim() ? 'submit' : 'blurAndSubmit'}
        onSubmitEditing={() => title.trim() && act.add(id)}
      />
      <View style={styles.line}>
        {action('Up', 'Move up', () => act.up(id))}
        {action('Down', 'Move down', () => act.down(id))}
        {action('Outdent', 'Outdent', () => act.indent(id, -1), { disabled: frozen || indentationLevel === 0 })}
        {action('Indent', 'Indent', () => act.indent(id, 1))}
      </View>
      <View style={styles.line}>
        {action('Add Below', 'Add a task below', () => act.add(id))}
        {action('Day Break', 'Add a day break below', () => act.add(id, true))}
        {action(isOpen ? 'Hide Details' : 'Details', isOpen ? 'Hide the details' : 'Details', () => void act.open(id), { disabled: frozen && !task })}
        {action('Delete', 'Delete', () => void act.remove(id), { kind: 'danger' })}
      </View>
      {isOpen && task ? <TaskDetails task={task} frozen={frozen} onOpenFile={onOpenFile} /> : null}
    </View>
  );
});

/** One of many, side by side, or none of them. */
function Options({ none, options, chosen, disabled, onChoose }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={own.options}>
      {[[null, none], ...options].map(([id, label]) => <Choice key={id || 'none'} label={label} chosen={chosen === id} onPress={() => !disabled && onChoose(id)} />)}
    </ScrollView>
  );
}

/** A day, chosen from a calendar that opens under it. */
function DayField({ label, day, today, canClear, disabled, onPick }) {
  const { styles } = useMoreStyles();
  const [isOpen, setOpen] = useState(false);
  const pick = (picked) => {
    setOpen(false);
    onPick(picked);
  };
  return (
    <Field label={label}>
      <View style={styles.line}>
        <Button label={day ? dayName(day, 'full', { today }) : 'No day'} accessibilityLabel={`${label}: ${day ? dayName(day, 'full', { today }) : 'no day'}`} disabled={disabled} onPress={() => setOpen(!isOpen)} />
        {canClear && day ? <Button label="Clear" accessibilityLabel={`Clear ${label.toLowerCase()}`} disabled={disabled} onPress={() => pick(null)} /> : null}
      </View>
      {isOpen ? <DatePicker day={day || today} today={today} calendars={CALENDARS} onPick={pick} /> : null}
    </Field>
  );
}

const own = StyleSheet.create({
  header: { gap: 12 },
  wide: { maxWidth: 860 },
  break: { gap: 8, paddingVertical: 4 },
  breakTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  breakText: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  breakActions: { justifyContent: 'center' },
  rule: { flex: 1, height: 1 },
  options: { gap: 8 },
});
