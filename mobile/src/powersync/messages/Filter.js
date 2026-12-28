import React, { Fragment } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { authorsIn, chooseFrom, countOf, filterOn, inMessages, isNarrowed } from '../../lib/data';
import { useLook } from './look';
import { Sheet } from './sheets';

// Narrowing a conversation down to what was said about something: a bar over it, and a sheet to choose in.

/**
 * Over a conversation that is filtered: what it shows, the way through the matches, and the way out of it. `place` is the
 * match being looked at in the conversation, counted from the oldest, or 0.
 */
export function FilterBar({ filter, read, people, place, onStep, onOpen, onStop }) {
  const { c, styles } = useLook();
  const total = read.ids.length;
  const arrow = (name, icon, by, disabled) => (
    <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ disabled }} disabled={disabled} hitSlop={{ top: 6, bottom: 6 }} style={[styles.filterArrow, disabled && styles.faint]} onPress={() => onStep(by)}>
      <Ionicons name={icon} size={22} color={c.ink} />
    </Pressable>
  );
  const from = filter.authorId ? ` from ${people.called(filter.authorId)}` : '';
  const how = read.isLoading ? '' : ` · ${inMessages(total)}`;
  return (
    <View style={styles.filterBar} testID="filter-bar">
      <Pressable accessibilityRole="button" accessibilityLabel={`Showing ${read.name}${from}${how}. Change it`} style={({ pressed }) => [styles.filterWords, pressed && styles.faint]} onPress={onOpen}>
        <Ionicons name="filter" size={17} color={c.blue} />
        <Text style={[styles.soft, { flexShrink: 1 }]} numberOfLines={1}>
          <Text style={{ color: c.ink, fontWeight: '600' }}>{read.name}</Text>
          {`${from}${how}`}
        </Text>
      </Pressable>
      {!filter.isAlone && total > 0 ? (
        <>
          <Text accessibilityLiveRegion="polite" style={styles.underText}>{place > 0 ? `${place} of ${total}` : `${total} found`}</Text>
          {arrow('The match before', 'chevron-up', -1, place === 1)}
          {arrow('The match after', 'chevron-down', 1, place === total)}
        </>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Stop filtering" hitSlop={{ top: 6, bottom: 6, right: 6 }} style={styles.filterArrow} onPress={onStop}>
        <Ionicons name="close" size={20} color={c.ink} />
      </Pressable>
    </View>
  );
}

/** What to show: a line for each way up from a thing, and every step on it says how many messages it has. */
export function FilterSheet({ filter, read, people, onChange, onClose }) {
  const { c, styles } = useLook();
  const chip = (key, name, isChosen, onPress, count) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={count === undefined ? name : `${name}, ${inMessages(count)}`}
      accessibilityState={{ selected: isChosen }}
      style={({ pressed }) => [styles.filterChip, isChosen && styles.faceChipOn, pressed && styles.faint]}
      onPress={onPress}
    >
      <Text style={[styles.filterName, count === 0 && !isChosen && { color: c.soft }]} numberOfLines={1}>{name}</Text>
      {count === undefined ? null : <Text style={{ color: isChosen ? c.blue : c.soft, fontSize: 13 }}>{countOf(count)}</Text>}
    </Pressable>
  );
  const isOn = isNarrowed(filter);
  return (
    <Sheet title="Show messages about" subtitle={isOn && !read.isLoading ? `${read.name} · ${inMessages(read.ids.length)}` : undefined} testID="filter-sheet" onClose={onClose}>
      {read.lines.map((line) => (
        <View key={line.name} testID={`filter-${line.name}`} style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={[styles.soft, { fontWeight: '600' }]}>{line.name}</Text>
          <View style={styles.filterLine}>
            {line.choices.map(({ step, name, count }, index) => (
              <Fragment key={step}>
                {line.isWay && index > 0 ? <Ionicons name="chevron-forward" size={14} color={c.soft} /> : null}
                {chip(step, name, filter.step === step, () => onChange(chooseFrom(filter, line, step)), count)}
              </Fragment>
            ))}
          </View>
        </View>
      ))}
      {filter.thing ? (
        <Pressable accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'flex-start' }} onPress={() => onChange({ ...filterOn(null), withInside: filter.withInside, authorId: filter.authorId })}>
          <Text style={styles.word}>Something else</Text>
        </Pressable>
      ) : null}
      <View style={[styles.option, { paddingHorizontal: 0 }]}>
        <Text style={styles.said}>Include everything in it</Text>
        <Switch accessibilityLabel="Include everything in it" value={filter.withInside} onValueChange={(withInside) => onChange({ ...filter, withInside })} trackColor={{ true: c.blue }} />
      </View>
      <View testID="filter-From" style={{ gap: 6 }}>
        <Text accessibilityRole="header" style={[styles.soft, { fontWeight: '600' }]}>From</Text>
        <View style={styles.filterLine}>
          {[null, ...authorsIn(read.outline)].map((id) => chip(id ?? 'anyone', id ? people.called(id) : 'Anyone', filter.authorId === id, () => onChange({ ...filter, authorId: id })))}
        </View>
      </View>
      {isOn ? (
        <View style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={[styles.soft, { fontWeight: '600' }]}>How to show them</Text>
          <View style={styles.filterLine}>
            {chip('alone', 'Only these', filter.isAlone, () => onChange({ ...filter, isAlone: true }))}
            {chip('among', 'In the conversation', !filter.isAlone, () => onChange({ ...filter, isAlone: false }))}
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}
