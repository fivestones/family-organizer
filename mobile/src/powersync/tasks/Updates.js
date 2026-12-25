import React from 'react';
import { Text, View } from 'react-native';
import { formatGradeDisplay } from '../../../../lib/grade-utils';
import { feedbackReplies, hasFeedbackContent, hasStateTransition, momentName, taskHistoryEntries, taskStatusLabel, useGradeTypes } from '../../lib/data';
import { memberName } from '../names';
import { useSession } from '../session';
import { useFamilyDay } from '../time';
import { Chip, EmptyBox, Pill, STATE_TONES, useTaskStyles } from './pieces';
import { hasResponse, plainText } from './tasks-data';

// What has been said and handed in for a task: each update with its note, its grade, its answers and files, and the
// feedback on it. `onOpenFile` shows a file.

function useWords() {
  const { family } = useSession();
  const { today } = useFamilyDay();
  const { data: gradeTypes } = useGradeTypes();
  return {
    nameOf: (id) => (id ? memberName(family, id) : null),
    when: (moment) => momentName(moment, 'short', { today }),
    /** A grade as its scale writes it. */
    gradeOf(update) {
      const scale = gradeTypes.find((gradeType) => gradeType.id === update.gradeTypeId);
      const grade = update.gradeNumericValue !== null && scale ? formatGradeDisplay(update.gradeNumericValue, scale) : update.gradeDisplayValue || (update.gradeNumericValue ?? '');
      return grade === '' ? '' : `Grade: ${grade}${update.gradeIsProvisional ? ' (provisional)' : ''}`;
    },
  };
}

export function FileChips({ files, onOpenFile }) {
  const styles = useTaskStyles();
  if (!files?.length) return null;
  return (
    <View style={styles.line}>
      {files.map((file) => <Chip key={file.id || file.url} label={file.name || 'Attachment'} accessibilityLabel={`Open ${file.name || 'attachment'}`} onPress={() => onOpenFile(file)} />)}
    </View>
  );
}

/** What was handed in for each of a task's response fields. */
export function ResponseValues({ update, fields, onOpenFile }) {
  const styles = useTaskStyles();
  const values = update.responseValues.filter(hasResponse);
  if (values.length === 0) return null;
  return (
    <View style={styles.list}>
      {values.map((value) => {
        const text = plainText(value.richTextContent);
        return (
          <View key={value.id} style={styles.row}>
            <Text style={styles.eyebrow}>{fields.find((field) => field.id === value.fieldId)?.label || 'Response'}</Text>
            {text ? <Text style={styles.said}>{text}</Text> : null}
            {value.fileUrl ? <FileChips files={[{ id: value.id, name: value.fileName || 'Response file', type: value.fileType || '', url: value.fileUrl }]} onOpenFile={onOpenFile} /> : null}
          </View>
        );
      })}
    </View>
  );
}

/** What a parent has said about one update, oldest first. */
export function Feedback({ update, task, onOpenFile }) {
  const styles = useTaskStyles();
  const { gradeOf, nameOf, when } = useWords();
  const replies = feedbackReplies(update, task.updates);
  if (replies.length === 0) return null;
  return (
    <View style={styles.list}>
      {replies.map((reply) => (
        <View key={reply.id} style={styles.tinted}>
          <View style={styles.line}>
            {reply.actorId ? <Text style={styles.tintedLabel}>{nameOf(reply.actorId)}</Text> : null}
            <Text style={styles.meta}>{when(reply.createdAt)}</Text>
          </View>
          {hasStateTransition(reply) ? (
            <View style={styles.line}>
              <Pill label={taskStatusLabel(reply.toState)} tone={STATE_TONES[reply.toState]} />
              <Text style={styles.meta}>from {taskStatusLabel(reply.fromState)}</Text>
            </View>
          ) : null}
          {gradeOf(reply) ? <Text style={styles.grade}>{gradeOf(reply)}</Text> : null}
          {reply.note ? <Text style={styles.said}>{reply.note}</Text> : null}
          <FileChips files={reply.attachments} onOpenFile={onOpenFile} />
        </View>
      ))}
    </View>
  );
}

/** One thing handed in, with what was said about it. */
export function Submission({ update, task, onOpenFile }) {
  const styles = useTaskStyles();
  return (
    <>
      {update.note ? <Text style={styles.said}>{update.note}</Text> : null}
      <ResponseValues update={update} fields={task.responseFields} onOpenFile={onOpenFile} />
      <FileChips files={update.attachments} onOpenFile={onOpenFile} />
      <Feedback update={update} task={task} onOpenFile={onOpenFile} />
    </>
  );
}

/** Everything that has happened to a task, the latest first. */
export function UpdateHistory({ task, onOpenFile }) {
  const styles = useTaskStyles();
  const { gradeOf, nameOf, when } = useWords();
  const entries = taskHistoryEntries(task);
  if (entries.length === 0) return <EmptyBox>No saved task updates yet.</EmptyBox>;
  return (
    <View style={styles.list}>
      {entries.map((entry) => {
        const answered = entry.replyToId ? task.updates.find((update) => update.id === entry.replyToId) : null;
        const saysSomething = Boolean(entry.replyToId) && hasFeedbackContent(entry);
        return (
          <View key={entry.id} testID={`task-update-${entry.id}`} style={styles.row}>
            <View style={styles.line}>
              {saysSomething ? <Pill label="Feedback" tone="accent" /> : null}
              <Pill label={taskStatusLabel(entry.toState)} tone={STATE_TONES[entry.toState]} />
              {hasStateTransition(entry) ? <Text style={styles.meta}>from {taskStatusLabel(entry.fromState)}</Text> : null}
              {entry.actorId ? <Text style={styles.meta}>by {nameOf(entry.actorId)}</Text> : null}
              {entry.affectedPersonId && entry.affectedPersonId !== entry.actorId ? <Text style={styles.meta}>for {nameOf(entry.affectedPersonId)}</Text> : null}
              {saysSomething && answered?.actorId ? <Text style={styles.meta}>on {nameOf(answered.actorId)}’s response</Text> : null}
              <Text style={styles.meta}>{when(entry.createdAt)}</Text>
            </View>
            {gradeOf(entry) ? <Text style={styles.grade}>{gradeOf(entry)}</Text> : null}
            <Submission update={entry} task={task} onOpenFile={onOpenFile} />
          </View>
        );
      })}
    </View>
  );
}
