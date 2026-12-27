import React, { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { openThread } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { withAlpha } from '../../theme/tokens';
import { Face } from '../CheckingOff';
import { memberName } from '../names';
import { useSession } from '../session';
import { attempt } from './Bubble';
import { useMessageStyles } from './styles';

/** Chooses who a new thread is with: one person when `kind` is `direct`, and any number with a title for a `group`. */
export function NewThread({ kind, onOpen, onClose }) {
  const { colors } = useAppTheme();
  const styles = useMessageStyles();
  const { family, frozen, member } = useSession();
  const [title, setTitle] = useState('');
  const [chosen, setChosen] = useState([]);
  const [isCreating, setCreating] = useState(false);
  const isGroup = kind === 'group';
  const cannotCreate = frozen || isCreating || chosen.length === 0;

  const choose = (id) => setChosen((current) => (!isGroup ? [id] : current.includes(id) ? current.filter((one) => one !== id) : [...current, id]));

  async function create() {
    setCreating(true);
    const isDone = await attempt('Unable to create thread', async () => onOpen(await openThread({ threadType: kind, participantIds: chosen, ...(isGroup && { title: title.trim() }) })));
    if (!isDone) setCreating(false);
  }

  return (
    <View style={[styles.card, { flexShrink: 1 }]} testID="new-thread">
      <Text style={styles.cardTitle}>{isGroup ? 'Create a group thread' : 'Start a direct message'}</Text>
      {isGroup ? (
        <TextInput accessibilityLabel="Group title" value={title} onChangeText={setTitle} placeholder="Group title" placeholderTextColor={withAlpha(colors.inkMuted, 0.7)} style={styles.input} />
      ) : null}
      <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled">
        {family.filter(({ id }) => id !== member.id).map((person) => {
          const isChosen = chosen.includes(person.id);
          const name = memberName(family, person.id);
          return (
            <Pressable key={person.id} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: isChosen }} style={[styles.person, isChosen && styles.personOn]} onPress={() => choose(person.id)}>
              <Face person={person} name={name} size={28} />
              <Text style={[styles.personText, isChosen && styles.personTextOn]}>{name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.between}>
        <Pressable accessibilityRole="button" style={styles.quick} onPress={onClose}>
          <Text style={styles.quickText}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: cannotCreate, busy: isCreating }} disabled={cannotCreate} style={[styles.primary, cannotCreate && styles.faint]} onPress={create}>
          <Text style={styles.primaryText}>{isCreating ? 'Creating…' : 'Create'}</Text>
        </Pressable>
      </View>
    </View>
  );
}
