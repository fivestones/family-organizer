import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { getTaskUpdateStateLabel, getTaskUpdateVisibleStates, TASK_UPDATE_ALL_STATES } from '../../../../lib/task-update-ui';
import {
  hasResponseContent,
  latestDraft,
  latestResponseUpdate,
  momentName,
  newId,
  taskProgressPlaceholder,
  taskResponseSubmissions,
  taskStatusLabel,
  useGradeTypes,
  validateUpdateSubmission,
} from '../../lib/data';
import { uploadPendingAttachments } from '../../lib/attachments';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { useDraft } from '../drafts';
import { memberName } from '../names';
import { useSession } from '../session';
import { useFamilyDay } from '../time';
import { Evidence, useVoiceNote } from './Evidence';
import { Button, Chip, Choice, useIsNarrow, useTaskStyles } from './pieces';
import { ResponseField } from './ResponseField';
import { hasResponse } from './tasks-data';
import { Submission } from './Updates';

// Saying how a task is going, handing in what it asks for, and, for a parent, answering what was handed in with a word, a
// grade or a new state. The old form, with its reads and writes on PowerSync.

/**
 * What is being written. `nextState` and `mode` are `null` until they are chosen, and then follow the task. `responses`
 * holds only the fields that were changed: the others show what was handed in last.
 */
const BLANK = { nextState: null, mode: null, noteMode: 'feedback', note: '', showGrade: false, gradeValue: '', gradeTypeId: null, responses: {} };

const isBlank = ({ nextState, note, showGrade, gradeValue, responses }) =>
  !nextState && !note.trim() && !showGrade && !gradeValue.trim() && Object.keys(responses).length === 0;

const RESTORE_TIMINGS = [
  { key: 'now', label: 'Restore now' },
  { key: 'next_scheduled', label: 'Next scheduled day' },
];

/** The fields as they were last handed in, or as they are being written on the website. */
function lastResponses(task) {
  const draft = latestDraft(task);
  const source = draft && hasResponseContent(draft) ? draft : latestResponseUpdate(task);
  const values = {};
  for (const value of source?.responseValues || []) {
    const { fieldId, richTextContent, fileUrl, fileName, fileType, fileSizeBytes, thumbnailUrl } = value;
    // A draft's answer becomes this update's. One that was handed in stays with the update it was handed in with.
    values[fieldId] = { fieldId, existingValueId: source.isDraft ? value.id : null, richTextContent, fileUrl, fileName, fileType, fileSizeBytes, thumbnailUrl };
  }
  return { sourceId: source?.id || '', values };
}

/** `move` and `isBusy` are from `useTaskSteps`. `onSaved` hears that an update was saved. */
export function Composer({ task, ownerId, move, isBusy, onSaved, onOpenFile }) {
  const { colors } = useAppTheme();
  const styles = useTaskStyles();
  const isNarrow = useIsNarrow();
  const { family, marker, member: currentUser } = useSession();
  const { today } = useFamilyDay();
  const { data: gradeTypes } = useGradeTypes();
  const [draft, change, startOver] = useDraft({ kind: 'task', id: task.id, writerId: currentUser?.id || marker?.id, blank: BLANK, isEmpty: isBlank });
  const [submissionIndex, setSubmissionIndex] = useState(0);
  const [files, setFiles] = useState([]);
  const [restoreTiming, setRestoreTiming] = useState(null);
  const [sending, setSending] = useState(0);
  // Another one for each update saved, so that the next starts with new editors.
  const [round, setRound] = useState(0);
  const voiceNote = useVoiceNote(useCallback((file) => setFiles((current) => [...current, file]), []));
  const onBusy = useCallback((by) => setSending((count) => count + by), []);
  const { sourceId, values } = useMemo(() => lastResponses(task), [task]);

  const currentState = task.workflowState;
  // Whether to go back into the queue is asked again each time the task leaves it.
  useEffect(() => setRestoreTiming(null), [currentState]);

  if (!draft) return null;

  const isParent = currentUser?.role === 'parent';
  const submissions = taskResponseSubmissions(task);
  const canReview = isParent && submissions.length > 0;
  const mode = draft.mode || (currentState === 'in_progress' || currentState === 'not_started' ? 'response' : 'feedback');
  const isReviewing = canReview && mode === 'feedback';
  const isFeedback = isReviewing && draft.noteMode === 'feedback';
  const submission = (submissions[submissionIndex] || submissions[0])?.update || null;
  const latestResponse = latestResponseUpdate(task);

  const selectedState = draft.nextState || currentState;
  const states = isParent ? TASK_UPDATE_ALL_STATES : getTaskUpdateVisibleStates(currentState);
  const fields = [...task.responseFields].sort((left, right) => left.sortOrder - right.sortOrder);
  const responses = { ...values, ...draft.responses };
  const check = validateUpdateSubmission({
    toState: selectedState,
    requiredFields: fields.filter((field) => field.required),
    filledFieldIds: new Set(fields.map((field) => field.id).filter((id) => hasResponse(responses[id]))),
    isParentReviewingExistingSubmission: isParent,
  });
  const nextState = check.routedState || selectedState;

  const gradeType = gradeTypes.find((type) => type.id === draft.gradeTypeId) || gradeTypes[0] || null;
  const gradeText = draft.gradeValue.trim();
  const isGrading = isParent && draft.showGrade && Boolean(gradeType);
  const isGradeWrong = isGrading && gradeText !== '' && !Number.isFinite(Number(gradeText));
  const isLeavingBucket = currentState === 'blocked' || currentState === 'skipped' || currentState === 'needs_review';

  const changeResponse = (fieldId, changes) =>
    change((current) => ({ responses: { ...current.responses, [fieldId]: { fieldId, ...values[fieldId], ...current.responses[fieldId], ...changes } } }));

  /** Handing in sends every answer. Anything else sends only those that were changed, and feedback sends none. */
  function answers() {
    if (isFeedback) return [];
    const isHandingIn = !isParent && (nextState === 'needs_review' || nextState === 'done');
    return fields.filter((field) => (isHandingIn ? hasResponse(responses[field.id]) : draft.responses[field.id])).map((field) => responses[field.id]);
  }

  async function save() {
    const saved = await move(task, nextState, async () => ({
      note: draft.note.trim() || null,
      restoreTiming,
      attachments: files.length > 0 ? await uploadPendingAttachments(files, newId) : [],
      responseValues: answers(),
      grade: isGrading && gradeText !== '' ? { numericValue: Number(gradeText), displayValue: gradeText, gradeTypeId: gradeType.id, isProvisional: false } : null,
      replyToId: isFeedback ? submission.id : null,
    }));
    if (!saved) return;
    startOver();
    setFiles([]);
    setRestoreTiming(null);
    setSubmissionIndex(0);
    setRound((current) => current + 1);
    onSaved();
  }

  const isBlocked = isBusy || voiceNote.isRecording || sending > 0 || !check.valid || isGradeWrong;
  const saveLabel = voiceNote.isRecording ? 'Stop recording first' : sending > 0 ? 'Sending a file…' : isBusy ? 'Saving…' : `Submit as ${taskStatusLabel(nextState)}`;
  const pairStyle = isNarrow ? layout.stackedPair : layout.pair;

  return (
    <View style={layout.form}>
      {canReview ? (
        <View style={pairStyle}>
          <Choice fill={!isNarrow} label="Submit response" chosen={mode === 'response'} onPress={() => change({ mode: 'response' })} />
          <Choice fill={!isNarrow} label="Feedback on previous response" chosen={mode === 'feedback'} onPress={() => change({ mode: 'feedback' })} />
        </View>
      ) : null}

      {isReviewing ? (
        <View style={pairStyle}>
          <Choice fill={!isNarrow} label="Feedback on a response" chosen={isFeedback} onPress={() => change({ noteMode: 'feedback' })} />
          <Choice fill={!isNarrow} label="General task update" chosen={!isFeedback} onPress={() => change({ noteMode: 'general' })} />
        </View>
      ) : null}

      {isFeedback ? (
        <View style={styles.tinted}>
          <View style={styles.between}>
            <View style={styles.copy}>
              <Text style={styles.tintedLabel}>{memberName(family, submission.actorId || ownerId)}’s response</Text>
              <Text style={styles.meta}>{momentName(submission.createdAt, 'short', { today })}</Text>
            </View>
            {submissions.length > 1 ? (
              <View style={styles.line}>
                <Chip label="Prev" accessibilityLabel="Previous response" disabled={submissionIndex === 0} onPress={() => setSubmissionIndex(submissionIndex - 1)} />
                <Chip label="Next" accessibilityLabel="Next response" disabled={submissionIndex >= submissions.length - 1} onPress={() => setSubmissionIndex(submissionIndex + 1)} />
              </View>
            ) : null}
          </View>
          <Submission update={submission} task={task} onOpenFile={onOpenFile} />
        </View>
      ) : null}

      {!isReviewing && latestResponse ? (
        <View style={styles.tinted}>
          <Text style={styles.tintedLabel}>Latest response</Text>
          <Submission update={latestResponse} task={task} onOpenFile={onOpenFile} />
        </View>
      ) : null}

      {isFeedback ? null : fields.map((field) => (
        <ResponseField
          key={`${round}-${sourceId}-${field.id}`}
          field={field}
          value={responses[field.id]}
          onChange={(changes) => changeResponse(field.id, changes)}
          onBusy={onBusy}
          onOpenFile={onOpenFile}
        />
      ))}

      <TextInput
        multiline
        accessibilityLabel={isFeedback ? 'Feedback' : 'Note'}
        value={draft.note}
        onChangeText={(note) => change({ note })}
        placeholder={isFeedback ? 'Add feedback for this response…' : taskProgressPlaceholder(selectedState)}
        placeholderTextColor={withAlpha(colors.ink, 0.34)}
        style={[styles.input, styles.textArea]}
      />

      <View style={styles.list}>
        <Text style={styles.eyebrow}>Status</Text>
        <View style={styles.line}>
          {states.map((state) => {
            const label = getTaskUpdateStateLabel(currentState, state, { isReviewMode: isReviewing });
            return (
              <Choice
                key={state}
                label={label}
                accessibilityLabel={`Set task state to ${label}`}
                chosen={selectedState === state}
                onPress={() => change({ nextState: state === currentState ? null : state })}
              />
            );
          })}
          {isParent && gradeTypes.length > 0 ? (
            <Chip label={draft.showGrade ? 'Hide grade' : 'Add grade'} tone="success" onPress={() => change({ showGrade: !draft.showGrade })} />
          ) : null}
        </View>
      </View>

      {isGrading ? (
        <View style={[layout.box, { borderColor: withAlpha(colors.success, 0.26), backgroundColor: withAlpha(colors.success, 0.08) }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
            {gradeTypes.map((type) => (
              <Choice key={type.id} label={type.name} accessibilityLabel={`Use ${type.name}`} color={colors.success} chosen={type.id === gradeType.id} onPress={() => change({ gradeTypeId: type.id })} />
            ))}
          </ScrollView>
          <TextInput
            accessibilityLabel="Grade"
            value={draft.gradeValue}
            onChangeText={(gradeValue) => change({ gradeValue })}
            keyboardType="numeric"
            placeholder={`${gradeType.lowValue}–${gradeType.highValue}`}
            placeholderTextColor={withAlpha(colors.ink, 0.34)}
            style={styles.input}
          />
          {isGradeWrong ? <Text style={[styles.meta, { color: colors.danger }]}>A grade is a number.</Text> : null}
        </View>
      ) : null}

      {isLeavingBucket ? (
        <View style={styles.list}>
          <Text style={styles.eyebrow}>Restore timing</Text>
          <View style={styles.line}>
            {RESTORE_TIMINGS.map(({ key, label }) => (
              <Choice key={key} label={label} color={colors.warning} chosen={restoreTiming === key} onPress={() => setRestoreTiming(restoreTiming === key ? null : key)} />
            ))}
          </View>
        </View>
      ) : null}

      <Evidence files={files} onChange={setFiles} voiceNote={voiceNote} />

      {check.message ? (
        <View style={[layout.box, { borderColor: withAlpha(check.valid ? colors.accentMore : colors.warning, 0.28), backgroundColor: withAlpha(check.valid ? colors.accentMore : colors.warning, 0.08) }]}>
          <Text style={[styles.meta, { color: check.valid ? colors.accentMore : colors.warning }]}>{check.message}</Text>
        </View>
      ) : null}

      <Button label={saveLabel} accessibilityLabel="Save task update" kind="primary" disabled={isBlocked} onPress={() => void save()} />
    </View>
  );
}

const layout = StyleSheet.create({
  form: { gap: spacing.md },
  pair: { flexDirection: 'row', gap: spacing.sm },
  stackedPair: { gap: spacing.sm },
  box: { borderRadius: radii.md, borderWidth: 1, padding: spacing.md, gap: spacing.sm },
});
