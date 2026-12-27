import React, { useState } from 'react';
import { Platform } from 'react-native';
import { runOnJS, SensorType, useAnimatedReaction, useAnimatedSensor } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWayUp } from '../turning';

// An iPhone on its side says to keep clear of both its ends, and only one of them has the island. Which one it is, is
// known from which way the screen was turned.

/** From the edge of the screen, at the end without the island. */
const FREE_END = 10;
const LOOKS_EVERY_MS = 400;
/** How far the screen is turned with the island on the left, and on the right. */
const ISLAND_AT = { 90: 'left', 270: 'right' };

/** Draws nothing. The motion sensor comes with which way the screen is turned, and is only listened to while this is there. */
function TurnWatch({ onTurn }) {
  const { sensor } = useAnimatedSensor(SensorType.ACCELEROMETER, { interval: LOOKS_EVERY_MS });
  useAnimatedReaction(
    () => sensor.value.interfaceOrientation,
    (turned, before) => {
      if (turned !== before) runOnJS(onTurn)(turned);
    }
  );
  return null;
}

/**
 * How much to leave free at each side: `{ sides: { left, right }, watch }`, where `watch` is to be drawn anywhere. Both
 * ends are kept clear until it is known which has the island.
 */
export function useSides() {
  const { left, right } = useSafeAreaInsets();
  const { isLow } = useWayUp();
  const [turned, setTurned] = useState(0);
  const isEither = Platform.OS === 'ios' && isLow && left > FREE_END && left === right;
  const island = isEither ? ISLAND_AT[turned] : null;
  return {
    sides: { left: island === 'right' ? FREE_END : left, right: island === 'left' ? FREE_END : right },
    watch: isEither ? <TurnWatch onTurn={setTurned} /> : null,
  };
}
