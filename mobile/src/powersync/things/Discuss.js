import React, { createContext, useContext } from 'react';
import { Pressable, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useDiscussedCounts } from '../../lib/data';
import { useCheckingOff } from '../CheckingOff';
import { useLook } from '../messages/look';
import { useSession } from '../session';
import { openThing } from './open';

const Counts = createContext(new Map());

/** Counts the messages about each thing once, for every page that shows how many there are. */
export function DiscussedCounts({ children }) {
  return <Counts.Provider value={useDiscussedCounts().data}>{children}</Counts.Provider>;
}

const inWords = (count) => `${count} message${count === 1 ? '' : 's'}`;

/** For a page's own button to talk about something: what it says, and what it does. A message is someone's own, so it needs whoever it is to log in. */
export function useDiscuss() {
  const counts = useContext(Counts);
  const { member } = useSession();
  const { openHousehold } = useCheckingOff();
  return (pointer) => {
    const count = counts.get(pointer.address) ?? 0;
    return {
      count,
      label: count > 0 ? `Discuss this (${count})` : 'Discuss this',
      onPress: () => (member ? openThing(pointer, { toDiscuss: true }) : openHousehold()),
    };
  };
}

/** On a row of a list, once there are messages about what is on it. */
export function DiscussedCount({ pointer }) {
  const { c, styles } = useLook();
  const { count, onPress } = useDiscuss()(pointer);
  if (count === 0) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${inWords(count)} about ${pointer.name}`} hitSlop={8} style={({ pressed }) => [styles.discussed, pressed && styles.faint]} onPress={onPress}>
      <Ionicons name="chatbubble" size={11} color={c.blue} />
      <Text style={styles.discussedText}>{count}</Text>
    </Pressable>
  );
}
