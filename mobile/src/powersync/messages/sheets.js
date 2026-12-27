import React from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { momentName, reactionsOn, receivedBy, stopWatchingThread, updateThreadPreferences } from '../../lib/data';
import { ModalSheet } from '../calendar/ModalSheet';
import { useSession } from '../session';
import { ANY_WAY_UP } from '../turning';
import { attempt } from './attempt';
import { useGoing } from './going';
import { useLook } from './look';
import { Face } from './people';

// What comes up from the bottom of Messages: a list of things to do, who has read a message, and who is in a thread.

/** `children` may be a function of `go`, which puts the sheet away and then does what it is given. */
export function Sheet({ title, subtitle, testID, onClose, children }) {
  const { styles } = useLook();
  const { go, modal } = useGoing(onClose);
  return (
    <Modal {...modal} transparent animationType="slide" supportedOrientations={ANY_WAY_UP}>
      <ModalSheet
        testID={testID}
        onClose={() => go()}
        header={
          <View style={styles.between}>
            <View style={styles.fills}>
              <Text style={styles.sheetTitle} numberOfLines={2}>{title}</Text>
              {subtitle ? <Text style={styles.soft}>{subtitle}</Text> : null}
            </View>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={() => go()}>
              <Text style={styles.word}>Done</Text>
            </Pressable>
          </View>
        }
      >
        {typeof children === 'function' ? children(go) : children}
      </ModalSheet>
    </Modal>
  );
}

/** One thing to do in a sheet. `isOn` puts a check at its end, for one that is turned on and off. */
export function Action({ icon, label, isOn, isDanger = false, disabled = false, onPress }) {
  const { c, styles } = useLook();
  const color = isDanger ? c.danger : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, ...(isOn !== undefined && { checked: isOn }) }}
      disabled={disabled}
      style={({ pressed }) => [styles.action, (pressed || disabled) && styles.faint]}
      onPress={onPress}
    >
      <Ionicons name={icon} size={22} color={color} />
      <Text style={[styles.actionText, { color }]}>{label}</Text>
      {isOn ? <Ionicons name="checkmark" size={22} color={c.blue} /> : null}
    </Pressable>
  );
}

/**
 * What can be done with a thread. `onSearch` and `onPeople` are there from inside it. `onGone` is for when it was put
 * away or left, and so is no longer to be looked at.
 */
export function ThreadActions({ thread, words, onSearch, onPeople, onGone, onClose }) {
  const { frozen } = useSession();
  const { membership } = thread;
  const isMuted = membership?.notificationLevel === 'mute';
  const change = (failure, preferences) => attempt(failure, () => updateThreadPreferences(thread.id, preferences));
  const putAway = async () => {
    const isArchived = !membership.isArchived;
    if ((await change('Unable to archive the conversation', { isArchived })) && isArchived) onGone();
  };
  const leave = async () => {
    if (await attempt('Unable to stop watching', () => stopWatchingThread(thread.id))) onGone();
  };
  return (
    <Sheet title={words.name} testID="thread-actions" onClose={onClose}>
      {(go) => (
        <View>
          {onSearch ? <Action icon="search" label="Search" onPress={() => go(onSearch)} /> : null}
          {onPeople ? <Action icon="people-outline" label="People" onPress={() => go(onPeople)} /> : null}
          {membership ? (
            <>
              <Action
                icon={isMuted ? 'notifications-outline' : 'notifications-off-outline'}
                label={isMuted ? 'Unmute notifications' : 'Mute notifications'}
                disabled={frozen}
                onPress={() => go(() => change('Unable to change the notifications', { notificationLevel: isMuted ? 'all' : 'mute' }))}
              />
              <Action icon="pin-outline" label={membership.pinnedAt ? 'Unpin' : 'Pin to the top'} disabled={frozen} onPress={() => go(() => change('Unable to pin the conversation', { isPinned: !membership.pinnedAt }))} />
              <Action icon="archive-outline" label={membership.isArchived ? 'Unarchive' : 'Archive'} disabled={frozen} onPress={() => go(putAway)} />
            </>
          ) : null}
          {membership?.memberRole === 'watcher' ? <Action icon="eye-off-outline" label="Stop watching" disabled={frozen} onPress={() => go(leave)} /> : null}
        </View>
      )}
    </Sheet>
  );
}

function Section({ title, ids, people, note }) {
  const { styles } = useLook();
  if (ids.length === 0) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={[styles.soft, { fontWeight: '600' }]}>{title}</Text>
      {ids.map((id) => (
        <View key={id} style={[styles.row, { gap: 12, minHeight: 36 }]}>
          <Face id={id} people={people} size={34} />
          <Text style={styles.personName} numberOfLines={1}>{people.called(id)}</Text>
          {note?.(id)}
        </View>
      ))}
    </View>
  );
}

/** When a message was sent, who has read it, who has acknowledged it, and who gave it what. */
export function MessageDetails({ message, thread, people, today, onRemoveReaction, onClose }) {
  const { styles } = useLook();
  const { read, unread, acknowledged, awaited } = receivedBy(message, thread);
  const said = (at) => momentName(at, 'short', { today });
  return (
    <Sheet
      title="Message details"
      subtitle={`Sent ${said(message.createdAt)}${message.editedAt && !message.deletedAt ? `\nEdited ${said(message.editedAt)}` : ''}`}
      testID="message-details"
      onClose={onClose}
    >
      {reactionsOn(message, people.me).map(({ emoji, by }) => (
        <Section
          key={emoji}
          title={emoji}
          ids={by}
          people={people}
          note={(id) =>
            id === people.me && onRemoveReaction ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${emoji}`} hitSlop={10} onPress={() => onRemoveReaction(emoji)}>
                <Text style={[styles.word, { fontSize: 15 }]}>Remove</Text>
              </Pressable>
            ) : null
          }
        />
      ))}
      <Section title="Acknowledged" ids={acknowledged} people={people} />
      <Section title="Not acknowledged yet" ids={awaited} people={people} />
      <Section title="Read by" ids={read} people={people} />
      <Section title="Not read yet" ids={unread} people={people} />
    </Sheet>
  );
}

/** Who is in a thread, and which of them have it open. */
export function ThreadPeople({ thread, words, people, here, onClose }) {
  const { styles } = useLook();
  const roleOf = new Map(thread.members.map(({ familyMemberId, memberRole }) => [familyMemberId, memberRole]));
  const ids = people.ids.filter((id) => roleOf.has(id));
  return (
    <Sheet title={words.name} subtitle={ids.length === 1 ? '1 person' : `${ids.length} people`} testID="thread-people" onClose={onClose}>
      <Section
        title="In this conversation"
        ids={ids}
        people={people}
        note={(id) => <Text style={styles.soft}>{[roleOf.get(id) === 'watcher' && 'Watching', here.includes(id) && 'Here now'].filter(Boolean).join(' · ')}</Text>}
      />
    </Sheet>
  );
}
