import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLook } from '../messages/look';
import { Face } from '../messages/people';

/** As many as stand in the row before the rest are behind a +. */
const IN_THE_ROW = 5;

/** Who the next message goes to. A face that is on gets it. */
export function Faces({ ids, chosen, onChange, people }) {
  const { c, styles } = useLook();
  const [showsAll, setShowsAll] = useState(false);
  // Those who are on are always in sight, however long ago they last talked.
  const first = [...ids.slice(0, IN_THE_ROW), ...ids.slice(IN_THE_ROW).filter((id) => chosen.has(id))];
  const shown = showsAll ? ids : first;
  const more = ids.length - first.length;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.faces} testID="faces">
      <Text style={styles.soft}>To</Text>
      {shown.map((id) => {
        const isOn = chosen.has(id);
        return (
          <Pressable
            key={id}
            accessibilityRole="checkbox"
            accessibilityLabel={people.called(id)}
            accessibilityState={{ checked: isOn }}
            style={({ pressed }) => [styles.faceChip, isOn && styles.faceChipOn, pressed && styles.faint]}
            onPress={() => onChange(new Set(isOn ? [...chosen].filter((each) => each !== id) : [...chosen, id]))}
          >
            <View style={!isOn && { opacity: 0.55 }}><Face id={id} people={people} size={28} /></View>
            <Text style={[styles.faceName, { color: isOn ? c.ink : c.soft }]} numberOfLines={1}>{people.called(id)}</Text>
            {isOn ? <Ionicons name="checkmark-circle" size={17} color={c.blue} /> : null}
          </Pressable>
        );
      })}
      {more > 0 && !showsAll ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${more} more`} style={styles.faceMore} onPress={() => setShowsAll(true)}>
          <Ionicons name="add" size={19} color={c.soft} />
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
