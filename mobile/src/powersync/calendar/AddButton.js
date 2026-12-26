import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, withAlpha } from '../../theme/tokens';

/** Adds an event. Anyone but a parent is asked for one to log in. */
export function AddButton({ label, canAdd, isPaused, onPress }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isOpen = canAdd && !isPaused;
  return (
    <Pressable
      testID="calendar-add"
      accessibilityRole="button"
      accessibilityLabel={canAdd ? label : 'Parent login'}
      accessibilityState={{ disabled: canAdd && isPaused }}
      disabled={canAdd && isPaused}
      onPress={onPress}
      style={[styles.addButton, !isOpen && styles.addButtonLocked]}
    >
      <Text style={[styles.addButtonText, !isOpen && styles.addButtonTextLocked]}>{canAdd ? '+ Add' : 'Parent Login'}</Text>
    </Pressable>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    addButton: {
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.24),
      backgroundColor: withAlpha(colors.accentCalendar, 0.1),
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    addButtonLocked: {
      backgroundColor: withAlpha(colors.locked, 0.18),
      borderColor: withAlpha(colors.locked, 0.32),
    },
    addButtonText: {
      color: colors.accentCalendar,
      fontWeight: '800',
      fontSize: 12,
    },
    addButtonTextLocked: {
      color: colors.inkMuted,
    },
  });
