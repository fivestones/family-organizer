import React, { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { acknowledgeMessage, editMessage, momentName, removeMessage, toggleReaction } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { withAlpha } from '../../theme/tokens';
import { memberName } from '../names';
import { useSession } from '../session';
import { acknowledgedBy, IMPORTANCE, REACTIONS, replyPreview } from './messages-data';
import { useMessageStyles } from './styles';

/** Asks the server for a change. What it says no to is told, and answers `false`. */
export async function attempt(failure, change) {
  try {
    await change();
    return true;
  } catch (problem) {
    Alert.alert(failure, problem?.message || 'Please try again.');
    return false;
  }
}

/** The message another answers, over it or over the box it is written in. */
export function Answered({ message, label, isOnOwn = false, children }) {
  const styles = useMessageStyles();
  const { family } = useSession();
  return (
    <View style={[styles.reply, isOnOwn && styles.replyOnOwn]}>
      <View style={styles.between}>
        <Text style={[styles.replyLabel, isOnOwn && styles.onOwn]}>{`${label} ${memberName(family, message.authorId)}`}</Text>
        {children}
      </View>
      <Text style={[styles.replyText, isOnOwn && styles.onOwnSoft]} numberOfLines={2}>{replyPreview(message)}</Text>
    </View>
  );
}

/** Its writer's words being changed, in place of the message. */
function Edit({ message, onDone }) {
  const styles = useMessageStyles();
  const [body, setBody] = useState(message.body);
  const [isSaving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    if (await attempt('Unable to edit message', () => editMessage(message.id, body))) onDone();
    else setSaving(false);
  };
  const cannotSave = isSaving || !body.trim();
  return (
    <>
      <TextInput accessibilityLabel="Edit message" value={body} onChangeText={setBody} multiline autoFocus style={[styles.input, styles.editInput]} />
      <View style={styles.between}>
        <Pressable accessibilityRole="button" style={styles.quick} onPress={onDone}>
          <Text style={styles.quickText}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: cannotSave }} disabled={cannotSave} style={[styles.quick, cannotSave && styles.faint]} onPress={save}>
          <Text style={[styles.quickText, styles.quickTextOn]}>{isSaving ? 'Saving…' : 'Save'}</Text>
        </Pressable>
      </View>
    </>
  );
}

/**
 * One message with what can be done to it. `now` is the server's time, which says how long its writer may change it.
 * `canTakePart` is `false` for a parent only looking in, who may read it and take it down and nothing else.
 */
export function Bubble({ message, now, today, canTakePart, onReply, onOpenFile }) {
  const { colors } = useAppTheme();
  const styles = useMessageStyles();
  const { family, frozen, member } = useSession();
  const [isEditing, setEditing] = useState(false);

  const isOwn = message.authorId === member.id;
  const isGone = Boolean(message.deletedAt);
  const isStillTheirs = isOwn && Boolean(message.editableUntil) && Date.parse(message.editableUntil) > now;
  const canEdit = isStillTheirs && !isGone && canTakePart;
  const canRemove = !isGone && (isStillTheirs || member.role === 'parent');
  const acknowledged = acknowledgedBy(message);
  const asksForMine = message.importance === 'needs_ack' && !isGone && canTakePart && !isOwn && !acknowledged.includes(member.id);
  const tag = IMPORTANCE.find(({ key, tone }) => key === message.importance && tone);
  const tagColor = tag && colors[tag.tone];

  const askToRemove = () =>
    Alert.alert('Remove this message?', 'What it says and its files are gone for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void attempt('Unable to remove message', () => removeMessage(message.id)) },
    ]);

  const action = (label, onPress) => (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: frozen }} disabled={frozen} hitSlop={6} style={[styles.action, frozen && styles.faint]} onPress={onPress}>
      <Text style={[styles.actionText, isOwn && styles.onOwnSoft]}>{label}</Text>
    </Pressable>
  );

  const reactions = isGone ? [] : REACTIONS.map((emoji) => {
    const from = message.reactions.filter((reaction) => reaction.emoji === emoji);
    return { emoji, count: from.length, isMine: from.some(({ familyMemberId }) => familyMemberId === member.id) };
  }).filter(({ count }) => canTakePart || count > 0);

  return (
    <View testID={`message-${message.id}`} style={[styles.bubble, isOwn ? styles.bubbleOwn : styles.bubbleTheirs]}>
      <View style={styles.between}>
        <Text style={[styles.byline, isOwn && styles.onOwnSoft]} numberOfLines={1}>{memberName(family, message.authorId)}</Text>
        <Text style={[styles.byline, isOwn && styles.onOwnSoft]}>{`${momentName(message.createdAt, 'short', { today })}${message.editedAt && !isGone ? ' · edited' : ''}`}</Text>
      </View>
      {tag && !isGone ? (
        <View style={[styles.under]}>
          <View style={[styles.tag, { backgroundColor: isOwn ? colors.onAccent : withAlpha(tagColor, 0.14) }]}>
            <Text style={[styles.tagText, { color: tagColor }]}>{tag.label}</Text>
          </View>
        </View>
      ) : null}

      {message.replyTo ? <Answered message={message.replyTo} label="Reply to" isOnOwn={isOwn} /> : null}

      {isEditing && canEdit ? (
        <Edit message={message} onDone={() => setEditing(false)} />
      ) : isGone ? (
        <Text style={[styles.said, styles.removed, isOwn ? styles.onOwnSoft : { color: colors.inkMuted }]}>{message.removedReason || 'Message removed'}</Text>
      ) : (
        <>
          {message.body ? <Text selectable style={[styles.said, isOwn && styles.onOwn]}>{message.body}</Text> : null}
          {message.attachments.map((file) => (
            <Pressable key={file.id} accessibilityRole="button" accessibilityLabel={`Open ${file.name}`} style={styles.file} onPress={() => onOpenFile(file)}>
              <Ionicons name={file.kind === 'image' ? 'image-outline' : 'document-outline'} size={14} color={colors.inkMuted} />
              <Text style={styles.fileText} numberOfLines={1}>{file.name}</Text>
            </Pressable>
          ))}
        </>
      )}

      {asksForMine ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: frozen }}
          disabled={frozen}
          style={[styles.quick, { borderColor: withAlpha(colors.success, 0.4), backgroundColor: withAlpha(colors.success, 0.12) }, frozen && styles.faint]}
          onPress={() => void attempt('Unable to acknowledge', () => acknowledgeMessage(message.id, 'acknowledged'))}
        >
          <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
          <Text style={[styles.quickText, { color: colors.success }]}>Acknowledge</Text>
        </Pressable>
      ) : null}
      {message.importance === 'needs_ack' && !isGone && acknowledged.length > 0 ? (
        <Text style={[styles.meta, isOwn && styles.onOwnSoft]}>{`Acknowledged by ${acknowledged.map((id) => memberName(family, id)).join(', ')}`}</Text>
      ) : null}

      {isEditing && canEdit ? null : (
        <View style={styles.under}>
          {reactions.map(({ emoji, count, isMine }) => (
            <Pressable
              key={emoji}
              accessibilityRole="button"
              accessibilityLabel={`${emoji}${count ? `, ${count}` : ''}`}
              accessibilityState={{ selected: isMine, disabled: frozen || !canTakePart }}
              disabled={frozen || !canTakePart}
              style={[styles.reaction, isMine && styles.reactionOn, isOwn && styles.reactionOnOwn, isOwn && isMine && styles.reactionOnOwnOn]}
              onPress={() => void attempt('Unable to react', () => toggleReaction(message.id, emoji))}
            >
              <Text style={[styles.reactionText, isOwn && styles.onOwn]}>{count ? `${emoji} ${count}` : emoji}</Text>
            </Pressable>
          ))}
          <View style={styles.fills} />
          {canTakePart && !isGone ? action('Reply', () => onReply(message.id)) : null}
          {canEdit ? action('Edit', () => setEditing(true)) : null}
          {canRemove ? action('Remove', askToRemove) : null}
        </View>
      )}
    </View>
  );
}
