import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { RESPONSE_FIELD_TYPE_LABELS } from '../../../../lib/task-response-types';
import { newId } from '../../lib/data';
import { captureCameraImage, captureCameraVideo, pickAttachmentDocuments, pickLibraryMedia, uploadPendingAttachments } from '../../lib/attachments';
import { Chip, useTaskStyles } from './pieces';
import { RichTextEditor } from './RichTextEditor';
import { FileChips } from './Updates';

// One thing a task asks to be handed in: something written, or a file. A file is sent as it is picked, and becomes part
// of the update when that is saved.

/** The ways to get a file for each kind of field. */
const SOURCES = {
  photo: [
    { label: 'Library', pick: async () => (await pickLibraryMedia()).filter((file) => file.kind === 'image') },
    { label: 'Camera', pick: captureCameraImage },
  ],
  video: [
    { label: 'Library', pick: async () => (await pickLibraryMedia()).filter((file) => file.kind === 'video') },
    { label: 'Video', pick: captureCameraVideo },
  ],
  file: [{ label: 'Choose File', pick: pickAttachmentDocuments }],
};

const NO_FILE = { fileUrl: null, fileName: null, fileType: null, fileSizeBytes: null, thumbnailUrl: null };

/** `onChange` hears what changed in the field's `value`. `onBusy` hears when a file starts and stops being sent. */
export function ResponseField({ field, value, onChange, onBusy, onOpenFile }) {
  const styles = useTaskStyles();
  const [isSending, setIsSending] = useState(false);
  const label = field.label || 'Response';

  async function send(pick) {
    try {
      const [file] = await pick();
      if (!file) return;
      setIsSending(true);
      onBusy(1);
      try {
        const [sent] = await uploadPendingAttachments([file], newId);
        onChange({ fileUrl: sent.url, fileName: sent.name, fileType: sent.type, fileSizeBytes: sent.sizeBytes ?? null, thumbnailUrl: sent.thumbnailUrl || null });
      } finally {
        setIsSending(false);
        onBusy(-1);
      }
    } catch (problem) {
      Alert.alert('Unable to add the file', problem?.message || 'Please try again.');
    }
  }

  return (
    <View style={styles.row} testID={`response-field-${field.id}`}>
      <View>
        <Text style={styles.title}>{label}{field.required ? ' *' : ''}</Text>
        {field.description ? <Text style={styles.meta}>{field.description}</Text> : null}
      </View>
      {field.type === 'rich_text' ? (
        <RichTextEditor value={value?.richTextContent || ''} placeholder={label} onChange={(richTextContent) => onChange({ richTextContent })} />
      ) : (
        <>
          {value?.fileUrl ? (
            <FileChips
              files={[{ id: field.id, name: value.fileName || RESPONSE_FIELD_TYPE_LABELS[field.type] || 'Response file', type: value.fileType || '', url: value.fileUrl, thumbnailUrl: value.thumbnailUrl }]}
              onOpenFile={onOpenFile}
            />
          ) : null}
          <View style={styles.line}>
            {(SOURCES[field.type] || SOURCES.file).map((source) => (
              <Chip key={source.label} label={source.label} accessibilityLabel={`${source.label} for ${label}`} disabled={isSending} onPress={() => void send(source.pick)} />
            ))}
            {value?.fileUrl ? <Chip label="Remove" accessibilityLabel={`Clear ${label}`} tone="danger" disabled={isSending} onPress={() => onChange(NO_FILE)} /> : null}
            {isSending ? <Text style={styles.meta}>Sending…</Text> : null}
          </View>
        </>
      )}
    </View>
  );
}
