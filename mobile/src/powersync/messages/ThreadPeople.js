import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { addToGroup, renameGroup } from '../../lib/data';
import { useSession } from '../session';
import { attempt } from './attempt';
import { useLook } from './look';
import { Face } from './people';
import { Section, Sheet } from './sheets';

/** Who is in a thread, and which of them have it open. Anyone in a group can name it here, and add people to it. */
export function ThreadPeople({ thread, words, people, here, onClose }) {
  const { c, isDark, styles } = useLook();
  const { frozen } = useSession();
  // The name being written, and those chosen to be added, while either is being done.
  const [name, setName] = useState(null);
  const [adding, setAdding] = useState(null);
  const [isBusy, setBusy] = useState(false);
  const roleOf = new Map(thread.members.map(({ familyMemberId, memberRole }) => [familyMemberId, memberRole]));
  const ids = people.ids.filter((id) => roleOf.has(id));
  const outside = people.ids.filter((id) => !roleOf.has(id));
  const canChange = thread.threadType === 'group' && Boolean(thread.membership) && !frozen;
  // One that nobody named is called by its people, whose names are under it.
  const isNamed = words.people !== '';

  async function change(what, make, end) {
    setBusy(true);
    if (await attempt(what, make)) end();
    setBusy(false);
  }
  const rename = () => change('Unable to rename the group', () => renameGroup(thread.id, name.trim()), () => setName(null));
  const add = () => change('Unable to add to the group', () => addToGroup(thread.id, adding), () => setAdding(null));

  const act = (label, onPress, disabled = false) => (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || isBusy, busy: isBusy }} disabled={disabled || isBusy} style={[styles.main, styles.fills, disabled && styles.mainOff]} onPress={onPress}>
      {isBusy ? <ActivityIndicator color={c.onOwn} /> : <Text style={[styles.mainText, disabled && styles.mainTextOff]}>{label}</Text>}
    </Pressable>
  );
  const cancel = (onPress) => (
    <Pressable accessibilityRole="button" hitSlop={8} style={{ paddingHorizontal: 12 }} onPress={onPress}>
      <Text style={styles.word}>Cancel</Text>
    </Pressable>
  );

  return (
    <Sheet title={words.name} subtitle={ids.length === 1 ? '1 person' : `${ids.length} people`} testID="thread-people" onClose={onClose}>
      {canChange && name === null ? (
        <Pressable accessibilityRole="button" style={({ pressed }) => [styles.row, { gap: 12, minHeight: 40 }, pressed && styles.faint]} onPress={() => setName(isNamed ? words.name : '')}>
          <View style={[styles.addFace, { backgroundColor: c.tint }]}><Ionicons name="pencil" size={17} color={c.blue} /></View>
          <Text style={styles.word}>{isNamed ? 'Rename the group' : 'Name the group'}</Text>
        </Pressable>
      ) : null}
      {name !== null ? (
        <View style={{ gap: 10 }}>
          <TextInput accessibilityLabel="Group name" value={name} onChangeText={setName} autoFocus maxLength={200} returnKeyType="done" onSubmitEditing={() => void rename()} placeholder="Group name" placeholderTextColor={c.soft} keyboardAppearance={isDark ? 'dark' : 'light'} style={styles.nameField} />
          {isNamed ? <Text style={styles.soft}>Leave it empty to go by its people.</Text> : null}
          <View style={styles.row}>
            {cancel(() => setName(null))}
            {act('Save', () => void rename())}
          </View>
        </View>
      ) : null}

      <Section
        title="In this conversation"
        ids={ids}
        people={people}
        note={(id) => <Text style={styles.soft}>{[roleOf.get(id) === 'watcher' && 'Watching', here.includes(id) && 'Here now'].filter(Boolean).join(' · ')}</Text>}
      />

      {canChange && outside.length > 0 && adding === null ? (
        <Pressable accessibilityRole="button" style={({ pressed }) => [styles.row, { gap: 12, minHeight: 40 }, pressed && styles.faint]} onPress={() => setAdding([])}>
          <View style={[styles.addFace, { backgroundColor: c.tint }]}><Ionicons name="person-add" size={17} color={c.blue} /></View>
          <Text style={styles.word}>Add people</Text>
        </Pressable>
      ) : null}
      {adding !== null ? (
        <View style={{ gap: 4 }}>
          <Text accessibilityRole="header" style={[styles.soft, { fontWeight: '600' }]}>Add to it</Text>
          {outside.map((id) => {
            const isChosen = adding.includes(id);
            return (
              <Pressable key={id} accessibilityRole="checkbox" accessibilityLabel={people.called(id)} accessibilityState={{ checked: isChosen }} style={({ pressed }) => [styles.row, { gap: 12, minHeight: 46 }, pressed && styles.faint]} onPress={() => setAdding(isChosen ? adding.filter((one) => one !== id) : [...adding, id])}>
                <Face id={id} people={people} size={34} />
                <Text style={styles.personName} numberOfLines={1}>{people.called(id)}</Text>
                <View style={[styles.check, isChosen && styles.checkOn]}>{isChosen ? <Ionicons name="checkmark" size={15} color={c.onOwn} /> : null}</View>
              </Pressable>
            );
          })}
          <Text style={[styles.soft, { marginBottom: 8 }]}>They will see everything already said here.</Text>
          <View style={styles.row}>
            {cancel(() => setAdding(null))}
            {act(adding.length === 1 ? `Add ${people.called(adding[0])}` : adding.length === 0 ? 'Add' : `Add ${adding.length} people`, () => void add(), adding.length === 0)}
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}
