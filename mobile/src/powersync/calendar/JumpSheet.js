import React, { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { DatePicker } from './DatePicker';
import { ANY_WAY_UP } from '../turning';

/**
 * Goes to any day, from the months' names. `asked` is the id of the calendar whose name was tapped, or `null` when
 * closed. `day` is the one chosen now, and `opensAt` one in the month being looked at.
 */
export function JumpSheet({ asked, day, opensAt, today, calendars, onGo, onClose }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { height } = useWindowDimensions();
  const go = (to) => {
    onClose();
    onGo(to);
  };
  return (
    <Modal visible={asked !== null} transparent animationType="fade" onRequestClose={onClose} presentationStyle="overFullScreen" supportedOrientations={ANY_WAY_UP}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { maxHeight: height * 0.92 }]} testID="calendar-jump">
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            <DatePicker day={day} opensAt={opensAt} today={today} calendars={calendars} calendar={calendars.includes(asked) ? asked : calendars[0]} opensOn="months" onPick={go} onPickMonth={go} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.md,
      backgroundColor: withAlpha(colors.ink, 0.35),
    },
    sheet: {
      width: '100%',
      maxWidth: 380,
      borderRadius: radii.lg,
      backgroundColor: colors.panel,
    },
    body: { padding: spacing.md },
  });
