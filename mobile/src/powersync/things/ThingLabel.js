import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { heldBy, HOLD_MS } from '../messages/holding';
import { useLook } from '../messages/look';

const PAGE_ICONS = { tasks: 'list', chores: 'checkbox-outline', calendar: 'calendar-outline', money: 'wallet-outline' };
const KIND_ICONS = { series: 'list', task: 'checkmark-circle-outline', task_file: 'attach', chore: 'checkbox-outline', chore_on: 'checkbox-outline', event: 'calendar-outline', event_on: 'calendar-outline' };
export const iconOf = ({ kind, id }) => (kind === 'all' ? PAGE_ICONS[id] : KIND_ICONS[kind]) || 'pin-outline';

/** A thing's sign, in a circle. */
export function ThingFace({ thing, size = 36 }) {
  const { c } = useLook();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tint }}>
      <Ionicons name={iconOf(thing)} size={Math.round(size * 0.5)} color={c.blue} />
    </View>
  );
}

/**
 * What a message is about: its name, and under it where it belongs and how it stands. It opens it, where there is
 * anything to open. Held, it does `onHold`. `look` is `own` or `other` on a bubble, and `field` over the message being
 * written.
 */
export function ThingLabel({ thing, look, onPress, onHold, onTakeOff }) {
  const { c, styles } = useLook();
  const isOwn = look === 'own';
  const ink = isOwn ? c.onOwn : c.ink;
  const quiet = isOwn ? 'rgba(255,255,255,0.85)' : c.soft;
  const canOpen = thing.opens && Boolean(onPress);
  return (
    <View testID="about" style={[styles.about, { backgroundColor: isOwn ? 'rgba(255,255,255,0.2)' : look === 'field' ? c.tint : c.file }]}>
      <Pressable
        accessibilityRole={canOpen ? 'button' : undefined}
        accessibilityLabel={canOpen ? `About ${thing.name}. Open it` : undefined}
        disabled={!canOpen && !onHold}
        style={({ pressed }) => [styles.aboutRow, pressed && canOpen && styles.faint]}
        onPress={canOpen ? onPress : undefined}
        onLongPress={onHold}
        delayLongPress={HOLD_MS}
      >
        <Ionicons name={iconOf(thing)} size={17} color={look === 'field' ? c.blue : quiet} />
        <View style={styles.aboutWords}>
          <Text {...heldBy(onHold, 'Messages about the same')} style={[styles.aboutName, { color: ink }, thing.isDeleted && { textDecorationLine: 'line-through' }]} numberOfLines={1}>{thing.name}</Text>
          {thing.under ? <Text style={[styles.aboutUnder, { color: quiet }]} numberOfLines={1}>{thing.under}</Text> : null}
        </View>
      </Pressable>
      {onTakeOff ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Not about ${thing.name}`} hitSlop={10} style={{ paddingHorizontal: 10 }} onPress={onTakeOff}>
          <Ionicons name="close" size={20} color={c.soft} />
        </Pressable>
      ) : null}
    </View>
  );
}
