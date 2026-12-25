import React from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { captureCameraImage, captureCameraVideo, createRecordedAudioAttachment, pickAttachmentDocuments, pickLibraryMedia } from '../../lib/attachments';
import { useAppTheme } from '../../theme/ThemeProvider';
import { spacing } from '../../theme/tokens';
import { Chip, EmptyBox, useTaskStyles } from './pieces';

/** Recording a voice note. `onRecorded` hears the file once it is stopped. */
export function useVoiceNote(onRecorded) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 200);

  async function start() {
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Microphone required', 'Allow microphone access to record audio evidence.');
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
  }

  async function stop() {
    // Read first: stopping puts the time back to nothing.
    const { durationMillis } = state;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    const uri = recorder.uri || state.uri;
    if (uri) onRecorded(createRecordedAudioAttachment({ uri, durationMillis }));
  }

  return {
    isRecording: state.isRecording,
    seconds: Math.round((state.durationMillis || 0) / 1000),
    toggle: () =>
      (state.isRecording ? stop() : start()).catch((problem) =>
        Alert.alert(state.isRecording ? 'Unable to stop recording' : 'Unable to record audio', problem?.message || 'Please try again.')
      ),
  };
}

/** The photos, documents, recordings and videos that go with an update. They are sent when it is saved. */
export function Evidence({ files, onChange, voiceNote }) {
  const { colors } = useAppTheme();
  const styles = useTaskStyles();
  const add = (pick) => async () => {
    try {
      const picked = await pick();
      if (picked.length > 0) onChange((current) => [...current, ...picked]);
    } catch (problem) {
      Alert.alert('Unable to add the file', problem?.message || 'Please try again.');
    }
  };
  const sources = [
    { label: 'Files', onPress: add(pickAttachmentDocuments) },
    { label: 'Library', onPress: add(pickLibraryMedia) },
    { label: 'Photo', onPress: add(captureCameraImage) },
    { label: 'Video', onPress: add(captureCameraVideo) },
    { label: voiceNote.isRecording ? `Stop ${voiceNote.seconds}s` : 'Audio', name: voiceNote.isRecording ? 'Stop recording' : 'Add Audio', tone: voiceNote.isRecording ? 'danger' : undefined, onPress: voiceNote.toggle },
  ];

  return (
    <View style={styles.list}>
      <Text style={styles.eyebrow}>Evidence</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
        {sources.map(({ label, name, tone, onPress }) => <Chip key={name || label} label={label} accessibilityLabel={name || `Add ${label}`} tone={tone} onPress={() => void onPress()} />)}
      </ScrollView>
      {files.length === 0 ? <EmptyBox>Attach photos, documents, audio, or video for this update.</EmptyBox> : null}
      {files.map((file, index) => (
        <View key={`${file.uri}-${index}`} style={[styles.row, styles.between]}>
          <View style={styles.copy}>
            <Text style={[styles.said, { fontWeight: '700' }]} numberOfLines={1}>{file.name}</Text>
            <Text style={styles.meta}>{file.kind || 'file'}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} hitSlop={10} onPress={() => onChange((current) => current.filter((_, at) => at !== index))}>
            <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700' }}>Remove</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}
