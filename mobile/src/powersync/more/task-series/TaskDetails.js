import React, { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { RESPONSE_FIELD_TYPE_LABELS, RESPONSE_FIELD_TYPES } from '../../../../../lib/task-response-types';
import { addResponseField, addTaskAttachment, newId, removeResponseField, removeTaskAttachment, updateTaskDetails } from '../../../lib/data';
import { pickAttachmentDocuments, uploadPendingAttachments } from '../../../lib/attachments';
import { TimePicker } from '../../calendar/TimePicker';
import { confirm } from '../../checkoff';
import { Field, Words } from '../../finance/fields';
import { Button, Chip, Choice } from '../../tasks/pieces';
import { Toggle, useMoreStyles } from '../pieces';

// What a task has besides its title. Each thing is saved as it is changed, on the task itself, which the series' own
// saving leaves alone.

const SAVE_AFTER_MS = 1000;
const FIRST_TIME = '09:00';

async function attempt(what, change) {
  try {
    await change();
    return true;
  } catch (problem) {
    Alert.alert(what, problem?.message || 'Please try again.');
    return false;
  }
}

/** Something written that saves itself: a moment after the last letter, and when it goes away. `read` is what was typed as it is saved, or `undefined` when it cannot be. */
function SavedWords({ value, read = (typed) => typed, onSave, ...props }) {
  const [typed, setTyped] = useState(null);
  const held = useRef({ unsaved: null, timer: null }).current;
  held.onSave = onSave;
  held.read = read;

  const save = () => {
    clearTimeout(held.timer);
    const next = held.unsaved === null ? undefined : held.read(held.unsaved);
    held.unsaved = null;
    if (next !== undefined) held.onSave(next);
  };
  held.save = save;
  // What was typed gives way to what is saved once they are the same.
  useEffect(() => setTyped((current) => (held.unsaved === null && current === value ? null : current)), [held, value]);
  useEffect(() => () => held.save(), [held]);

  return (
    <Words
      value={typed ?? value}
      onChangeText={(text) => {
        setTyped(text);
        held.unsaved = text;
        clearTimeout(held.timer);
        held.timer = setTimeout(() => held.save(), SAVE_AFTER_MS);
      }}
      onBlur={() => {
        save();
        // A number that is not one goes back to what it was.
        setTyped((current) => (current !== null && read(current) === undefined ? null : current));
      }}
      {...props}
    />
  );
}

/** `task` is as the database has it. */
export function TaskDetails({ task, frozen, onOpenFile }) {
  const { styles } = useMoreStyles();
  const [isUploading, setUploading] = useState(false);
  const [isAdding, setAdding] = useState(false);
  const name = task.title || 'this task';
  const update = (changes) => void attempt('Could not save the task', () => updateTaskDetails(task.id, changes));

  async function upload() {
    await attempt('Could not add the file', async () => {
      const files = await pickAttachmentDocuments();
      if (files.length === 0) return;
      setUploading(true);
      for (const file of await uploadPendingAttachments(files, newId)) await addTaskAttachment(task.id, file);
    });
    setUploading(false);
  }

  async function removeFile(file) {
    if (await confirm('Remove this file?', `“${file.name || 'This file'}” is taken off this task. This cannot be undone.`, 'Remove')) await attempt('Could not remove the file', () => removeTaskAttachment(file.id));
  }

  async function removeField(field) {
    if (await confirm('Remove this field?', `“${field.label}”, and anything already handed in for it, will be deleted.`, 'Remove')) await attempt('Could not remove the field', () => removeResponseField(field.id));
  }

  return (
    <View testID={`task-details-${task.id}`} style={own.details}>
      <Field label="Notes">
        <SavedWords isLong editable={!frozen} accessibilityLabel={`Notes for ${name}`} placeholder="Instructions, or anything to know" value={task.notes || ''} onSave={(notes) => update({ notes })} />
      </Field>

      <Field label="Time of day" note="A reminder, not a rule">
        {task.specificTime ? (
          <>
            <TimePicker time={task.specificTime} onPick={(specificTime) => !frozen && update({ specificTime })} />
            <View style={styles.line}><Button label="No Time" disabled={frozen} onPress={() => update({ specificTime: null })} /></View>
          </>
        ) : (
          <View style={styles.line}><Button label="Set a Time" accessibilityLabel={`Set a time for ${name}`} disabled={frozen} onPress={() => update({ specificTime: FIRST_TIME })} /></View>
        )}
      </Field>

      <Field label="Weight" note="For the series’ grade">
        <SavedWords
          editable={!frozen}
          accessibilityLabel={`Weight for ${name}`}
          keyboardType="decimal-pad"
          value={String(task.weight ?? 0)}
          read={(typed) => {
            const weight = Number(typed.replace(',', '.') || 0);
            return weight >= 0 ? weight : undefined;
          }}
          onSave={(weight) => update({ weight })}
        />
      </Field>

      <Toggle title="Allow early completion" about="Whatever the series says about working ahead." value={Boolean(task.overrideWorkAhead)} disabled={frozen} onChange={(overrideWorkAhead) => update({ overrideWorkAhead })} />

      <Field label="Files">
        {task.attachments.map((file) => (
          <View key={file.id} style={styles.between}>
            <View style={styles.copy}><Chip label={file.name || 'Attachment'} accessibilityLabel={`Open ${file.name || 'attachment'}`} onPress={() => onOpenFile(file)} /></View>
            <Chip label="Remove" tone="danger" accessibilityLabel={`Remove ${file.name || 'attachment'}`} disabled={frozen} onPress={() => void removeFile(file)} />
          </View>
        ))}
        <View style={styles.line}><Button label={isUploading ? 'Uploading…' : 'Upload'} accessibilityLabel={`Upload a file for ${name}`} disabled={frozen || isUploading} onPress={() => void upload()} /></View>
      </Field>

      <Field label="Response fields" note={task.responseFields.length === 0 ? 'What to hand in' : null}>
        {task.responseFields.map((field) => (
          <View key={field.id} style={styles.between}>
            <View style={styles.copy}>
              <Text style={styles.label}>{field.label}</Text>
              <Text style={styles.meta}>{[RESPONSE_FIELD_TYPE_LABELS[field.type] || field.type, field.required && 'Required', field.weight > 0 && `Weight ${field.weight}`].filter(Boolean).join(' • ')}</Text>
              {field.description ? <Text style={styles.meta}>{field.description}</Text> : null}
            </View>
            <Chip label="Remove" tone="danger" accessibilityLabel={`Remove the field ${field.label}`} disabled={frozen} onPress={() => void removeField(field)} />
          </View>
        ))}
        {isAdding ? (
          <NewField taskId={task.id} onDone={() => setAdding(false)} />
        ) : (
          <View style={styles.line}><Button label="Add Field" accessibilityLabel={`Add a response field to ${name}`} disabled={frozen} onPress={() => setAdding(true)} /></View>
        )}
      </Field>
    </View>
  );
}

function NewField({ taskId, onDone }) {
  const { styles } = useMoreStyles();
  const [field, setField] = useState({ type: 'rich_text', label: '', description: '', required: false, weight: '' });
  const change = (changes) => setField((current) => ({ ...current, ...changes }));
  const weight = Number(field.weight.replace(',', '.') || 0);

  async function add() {
    // One with no name is called what it is.
    const input = { type: field.type, label: field.label.trim() || RESPONSE_FIELD_TYPE_LABELS[field.type], description: field.description.trim() || null, required: field.required, weight };
    if (await attempt('Could not add the field', () => addResponseField(taskId, input))) onDone();
  }

  return (
    <View style={styles.card}>
      <View style={styles.line}>
        {RESPONSE_FIELD_TYPES.map((type) => <Choice key={type} label={RESPONSE_FIELD_TYPE_LABELS[type]} chosen={field.type === type} onPress={() => change({ type })} />)}
      </View>
      <Words accessibilityLabel="Name of the field" placeholder={RESPONSE_FIELD_TYPE_LABELS[field.type]} value={field.label} onChangeText={(label) => change({ label })} />
      <Words isLong accessibilityLabel="Instructions for the field" placeholder="Instructions for whoever does it" value={field.description} onChangeText={(description) => change({ description })} />
      <Toggle title="Required" about="It has to be filled in before the task is handed in." value={field.required} onChange={(required) => change({ required })} />
      <Words accessibilityLabel="Weight of the field" keyboardType="decimal-pad" placeholder="Weight, if it is graded by itself" value={field.weight} onChangeText={(typed) => change({ weight: typed })} />
      <View style={styles.line}>
        <Button label="Cancel" onPress={onDone} />
        <Button label="Add" accessibilityLabel="Add this field" kind="primary" disabled={!(weight >= 0)} onPress={() => void add()} />
      </View>
    </View>
  );
}

const own = StyleSheet.create({ details: { gap: 14, paddingTop: 4 } });
