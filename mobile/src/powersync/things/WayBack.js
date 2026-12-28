import React from 'react';
import { Pressable, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useLook } from '../messages/look';
import { TAB_NAMES } from './open';

/** Back to where someone came from to see something, over the foot of the page they are on. */
export function WayBack({ name, onPress }) {
  const { c, styles } = useLook();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Back to ${name}`} style={({ pressed }) => [styles.wayBack, pressed && { opacity: 0.8 }]} onPress={onPress}>
      <Ionicons name="arrow-back" size={18} color={c.back} />
      <Text style={styles.wayBackText} numberOfLines={1}>{`Back to ${name}`}</Text>
    </Pressable>
  );
}

/** Back to another tab, which is as it was left: the conversation is open, with what was half written. */
export function WayBackToTab({ tab }) {
  return TAB_NAMES[tab] ? <WayBack name={TAB_NAMES[tab]} onPress={() => router.navigate(`/${tab}`)} /> : null;
}
