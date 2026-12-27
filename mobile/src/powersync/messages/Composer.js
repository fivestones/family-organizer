import React, { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { newId, sendMessage } from '../../lib/data';
import { captureCameraImage, captureCameraVideo, pickAttachmentDocuments, pickLibraryMedia, uploadPendingAttachments } from '../../lib/attachments';
import { useAppTheme } from '../../theme/ThemeProvider';
import { withAlpha } from '../../theme/tokens';
import { useDraft } from '../drafts';
import { useSession } from '../session';
import { Answered } from './Bubble';
import { IMPORTANCE } from './messages-data';
import { useMessageStyles } from './styles';

const BLANK = { body: '' };
const isBlank = ({ body }) => !body.trim();

const SOURCES = [
  { label: 'Docs', pick: pickAttachmentDocuments, failure: 'Unable to add files' },
  { label: 'Library', pick: pickLibraryMedia, failure: 'Unable to open library' },
  { label: 'Photo', pick: captureCameraImage, failure: 'Unable to take photo' },
  { label: 'Video', pick: captureCameraVideo, failure: 'Unable to record video' },
];

/**
 * Where a message is written. It is as low as one line until there is more in it, and what is seldom used is behind the
 * plus, so that there is room for the thread over the keyboard. `answering` is the message being answered, or `null`.
 */
export function Composer({ threadId, answering, onStopAnswering, onComposing, onSent }) {
  const { colors } = useAppTheme();
  const styles = useMessageStyles();
  const { frozen, member } = useSession();
  const [draft, change, startOver] = useDraft({ kind: 'message', id: threadId, writerId: member.id, blank: BLANK, isEmpty: isBlank });
  const [files, setFiles] = useState([]);
  const [importance, setImportance] = useState('normal');
  const [showsMore, setShowsMore] = useState(false);
  const [isSending, setSending] = useState(false);
  // What was last tried. The same message tried again after its answer was lost is still one message, and its files are not sent twice.
  const lastTry = useRef(null);

  const body = draft?.body ?? '';
  const chosen = IMPORTANCE.find(({ key }) => key === importance);
  const cannotSend = !draft || frozen || isSending || (!body.trim() && files.length === 0);

  async function send() {
    const message = { threadId, body, importance, replyToMessageId: answering?.id ?? null };
    const about = JSON.stringify([message, files.map(({ uri }) => uri)]);
    if (lastTry.current?.about !== about) lastTry.current = { about, clientNonce: newId(), attachments: null };
    const current = lastTry.current;
    setSending(true);
    try {
      current.attachments ??= files.length > 0 ? await uploadPendingAttachments(files, newId) : [];
      await sendMessage({ ...message, attachments: current.attachments, clientNonce: current.clientNonce });
      lastTry.current = null;
      startOver();
      setFiles([]);
      setImportance('normal');
      setShowsMore(false);
      onStopAnswering();
      onComposing(false);
      onSent();
    } catch (problem) {
      Alert.alert('Unable to send message', problem?.message || 'Please try again.');
    } finally {
      setSending(false);
    }
  }

  async function add({ pick, failure }) {
    try {
      const picked = await pick();
      setFiles((current) => [...current, ...picked]);
    } catch (problem) {
      Alert.alert(failure, problem?.message || 'Please try again.');
    }
  }

  const small = (label, onPress, isOn = false) => (
    <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: isOn, disabled: isSending }} disabled={isSending} style={[styles.quick, isOn && styles.quickOn]} onPress={onPress}>
      <Text style={[styles.quickText, isOn && styles.quickTextOn]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.composer} testID="message-composer">
      {answering ? (
        <Answered message={answering} label="Replying to">
          <Pressable accessibilityRole="button" accessibilityLabel="Stop replying" hitSlop={10} onPress={onStopAnswering}>
            <Ionicons name="close" size={18} color={colors.inkMuted} />
          </Pressable>
        </Answered>
      ) : null}

      {files.length > 0 ? (
        <View style={styles.wrap}>
          {files.map((file, index) => (
            <Pressable
              key={`${file.uri}-${index}`}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${file.name}`}
              disabled={isSending}
              style={styles.file}
              onPress={() => setFiles((current) => current.filter((_, at) => at !== index))}
            >
              <Text style={styles.fileText} numberOfLines={1}>{file.name}</Text>
              <Ionicons name="close" size={14} color={colors.inkMuted} />
            </Pressable>
          ))}
        </View>
      ) : null}

      {showsMore ? (
        <>
          {member.role === 'parent' ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
              {IMPORTANCE.map(({ key, label }) => small(label, () => setImportance(key), key === importance))}
            </ScrollView>
          ) : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
            {SOURCES.map((source) => small(source.label, () => void add(source)))}
          </ScrollView>
        </>
      ) : importance !== 'normal' ? (
        <View style={styles.wrap}>{small(chosen.label, () => setShowsMore(true), true)}</View>
      ) : null}

      <View style={styles.composerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={member.role === 'parent' ? 'Add files or set importance' : 'Add files'}
          accessibilityState={{ expanded: showsMore }}
          style={[styles.round, showsMore && styles.quickOn]}
          onPress={() => setShowsMore(!showsMore)}
        >
          <Ionicons name={showsMore ? 'close' : 'add'} size={22} color={showsMore ? colors.accentDashboard : colors.ink} />
        </Pressable>
        <TextInput
          accessibilityLabel="Message"
          value={body}
          onChangeText={(value) => {
            // It is not turned off while a message goes, since that would put the keyboard away.
            if (isSending) return;
            change({ body: value });
            onComposing(Boolean(value));
          }}
          onBlur={() => onComposing(false)}
          editable={Boolean(draft)}
          placeholder="Write a message"
          placeholderTextColor={withAlpha(colors.inkMuted, 0.7)}
          multiline
          style={styles.composerInput}
        />
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: cannotSend, busy: isSending }} disabled={cannotSend} style={[styles.primary, cannotSend && styles.faint]} onPress={send}>
          <Text style={styles.primaryText}>{isSending ? 'Sending…' : 'Send'}</Text>
        </Pressable>
      </View>
    </View>
  );
}
