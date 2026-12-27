import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { openThread } from '../../lib/data';
import { attempt } from './attempt';
import { useLook } from './look';
import { Face } from './people';

/**
 * Who a new message is to. One person is a conversation with them, the one there already is if there is one, and several
 * are a group, which may have a name. `onOpen` is given the thread it is written in.
 */
export function NewMessage({ people, frozen, onOpen, onClose }) {
  const { c, isDark, styles } = useLook();
  const [to, setTo] = useState([]);
  const [name, setName] = useState('');
  const [isStarting, setStarting] = useState(false);
  const others = people.ids.filter((id) => id !== people.me);
  const isGroup = to.length > 1;
  const cannotStart = frozen || isStarting || to.length === 0;

  async function start() {
    setStarting(true);
    const thread = isGroup ? { threadType: 'group', participantIds: to, title: name.trim() } : { threadType: 'direct', participantIds: to };
    const isDone = await attempt('Unable to start the conversation', async () => onOpen(await openThread(thread)));
    if (!isDone) setStarting(false);
  }

  return (
    <View style={styles.fills} testID="new-message">
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to all messages" style={styles.iconButton} onPress={onClose}>
          <Ionicons name="chevron-back" size={24} color={c.ink} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.smallTitle}>New message</Text>
      </View>
      <Text style={[styles.soft, { paddingHorizontal: 16, paddingBottom: 6 }]}>Choose one person, or several for a group.</Text>
      <ScrollView style={styles.fills} keyboardShouldPersistTaps="handled">
        {others.map((id) => {
          const isIn = to.includes(id);
          return (
            <Pressable key={id} accessibilityRole="checkbox" accessibilityLabel={people.called(id)} accessibilityState={{ checked: isIn }} style={({ pressed }) => [styles.person, pressed && styles.threadOn]} onPress={() => setTo(isIn ? to.filter((one) => one !== id) : [...to, id])}>
              <Face id={id} people={people} size={40} />
              <Text style={styles.personName} numberOfLines={1}>{people.called(id)}</Text>
              <View style={[styles.check, isIn && styles.checkOn]}>{isIn ? <Ionicons name="checkmark" size={15} color={c.onOwn} /> : null}</View>
            </Pressable>
          );
        })}
        {others.length === 0 ? <Text style={[styles.note, { padding: 32 }]}>There is nobody else in the family yet.</Text> : null}
      </ScrollView>
      <View style={styles.foot}>
        {isGroup ? (
          <TextInput accessibilityLabel="Group name (optional)" value={name} onChangeText={setName} placeholder="Group name (optional)" placeholderTextColor={c.soft} keyboardAppearance={isDark ? 'dark' : 'light'} style={styles.nameField} />
        ) : null}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: cannotStart, busy: isStarting }} disabled={cannotStart} style={[styles.main, cannotStart && styles.mainOff]} onPress={() => void start()}>
          {isStarting ? <ActivityIndicator color={c.soft} /> : <Text style={[styles.mainText, cannotStart && styles.mainTextOff]}>{isGroup ? `Start a group of ${to.length + 1}` : to.length === 1 ? `Message ${people.called(to[0])}` : 'Choose who it’s to'}</Text>}
        </Pressable>
      </View>
    </View>
  );
}
