import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PAGE_POINTERS, pointerAt, useDiscussed, useThings, useThingsNamed, useTodaysThings } from '../../lib/data';
import { useLook } from '../messages/look';
import { Sheet } from '../messages/sheets';
import { useFamilyDay } from '../time';
import { ThingFace } from './ThingLabel';

const [MOST_LATELY, MOST_TODAY] = [5, 30];
const SEARCH = 'Search chores, events, tasks and files';

/**
 * "Something in the app": what was talked about lately, what is on today for these `people`, whole pages, and a search
 * over everything's names. `offersNothing` has a way to say that it is about nothing in particular.
 */
export function ThingPicker({ title, threadId, people, offersNothing = false, onPick, onClose }) {
  const { c, isDark, styles } = useLook();
  const [words, setWords] = useState('');
  const { today } = useFamilyDay();
  const { data: discussed } = useDiscussed(threadId);
  const todays = useTodaysThings(people, today);
  const { data: found, isLoading } = useThingsNamed(words);
  const thingOf = useThings([...discussed.lately, ...todays]);
  const lately = discussed.lately.slice(0, MOST_LATELY).map(thingOf).filter(({ opens }) => opens);
  const others = todays.filter(({ address }) => !lately.some((each) => each.address === address)).slice(0, MOST_TODAY).map(thingOf);
  const isSearching = words.trim() !== '';

  return (
    <Sheet title={title} testID="thing-picker" onClose={onClose}>
      {(go) => {
        const row = (thing) => (
          <Pressable key={thing.address} accessibilityRole="button" accessibilityLabel={[thing.name, thing.under].filter(Boolean).join(', ')} style={({ pressed }) => [styles.row, { gap: 12, minHeight: 48 }, pressed && styles.faint]} onPress={() => go(() => onPick(pointerAt(thing)))}>
            <ThingFace thing={thing} />
            <View style={styles.fills}>
              <Text style={styles.choiceName} numberOfLines={1}>{thing.name}</Text>
              {thing.under ? <Text style={styles.soft} numberOfLines={1}>{thing.under}</Text> : null}
            </View>
          </Pressable>
        );
        const group = (name, things) =>
          things.length > 0 ? (
            <View key={name} style={{ gap: 2 }}>
              <Text accessibilityRole="header" style={[styles.soft, { fontWeight: '600' }]}>{name}</Text>
              {things.map(row)}
            </View>
          ) : null;
        return (
          <>
            <View style={[styles.search, { marginHorizontal: 0, marginBottom: 0 }]}>
              <Ionicons name="search" size={17} color={c.soft} />
              <TextInput accessibilityLabel={SEARCH} value={words} onChangeText={setWords} autoCorrect={false} placeholder={SEARCH} placeholderTextColor={c.soft} keyboardAppearance={isDark ? 'dark' : 'light'} style={styles.searchField} />
            </View>
            {isSearching ? (
              found.length > 0 ? (
                <View style={{ gap: 2 }}>{found.map(row)}</View>
              ) : isLoading ? null : (
                <Text style={[styles.note, { padding: 24 }]}>{`Nothing here is called “${words.trim()}”.`}</Text>
              )
            ) : (
              <>
                {offersNothing ? (
                  <Pressable accessibilityRole="button" style={({ pressed }) => [styles.row, { gap: 12, minHeight: 48 }, pressed && styles.faint]} onPress={() => go(() => onPick(null))}>
                    <View style={[styles.addFace, { width: 36, height: 36, borderRadius: 18, backgroundColor: c.field }]}><Ionicons name="remove-circle-outline" size={18} color={c.soft} /></View>
                    <Text style={styles.choiceName}>Nothing in particular</Text>
                  </Pressable>
                ) : null}
                {group('Talked about lately', lately)}
                {group('On today', others)}
                {group('A whole page', PAGE_POINTERS.map(thingOf))}
              </>
            )}
          </>
        );
      }}
    </Sheet>
  );
}
