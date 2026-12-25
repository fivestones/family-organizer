import React, { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { addDays, dayName, monthDayName, weekdayName } from '../lib/data';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../theme/tokens';
import { Face } from './CheckingOff';
import { memberName } from './names';
import { useSession } from './session';

// The sheets a screen drops down to choose whose day it shows, and which day. `accent` is the screen's own color.

function Sheet({ visible, heading, onClose, styles, children }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <View style={styles.sheet}>
          <Text style={styles.heading}>{heading}</Text>
          {children}
        </View>
      </Pressable>
    </Modal>
  );
}

export function MemberPicker({ visible, heading, members, selectedId, labelFor, accent, onPick, onClose }) {
  const styles = usePickerStyles(accent);
  const { family } = useSession();
  return (
    <Sheet visible={visible} heading={heading} onClose={onClose} styles={styles}>
      <ScrollView style={styles.members}>
        {members.map((member) => {
          const selected = member.id === selectedId;
          const name = memberName(family, member.id);
          return (
            <Pressable
              key={member.id}
              accessibilityRole="button"
              accessibilityLabel={labelFor(name)}
              onPress={() => {
                onPick(member.id);
                onClose();
              }}
              style={[styles.memberRow, selected && styles.memberRowSelected]}
            >
              <Face person={member} name={name} size={32} />
              <Text style={[styles.memberName, selected && styles.memberNameSelected]}>{name}</Text>
              {selected ? <Ionicons name="checkmark-circle" size={18} color={accent} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

/** The day showing and three on either side of it. A day's chip has the test id `testID` and the day. */
export function DayPicker({ visible, day, today, testID, labelFor, accent, onPick, onClose }) {
  const styles = usePickerStyles(accent);
  return (
    <Sheet visible={visible} heading="Choose a date" onClose={onClose} styles={styles}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
        {Array.from({ length: 7 }, (_, index) => addDays(day, index - 3)).map((dateKey) => {
          const isSelected = dateKey === day;
          return (
            <Pressable
              key={dateKey}
              testID={`${testID}-${dateKey}`}
              accessibilityRole="button"
              accessibilityLabel={labelFor(dayName(dateKey, 'full', { today }))}
              style={[styles.day, isSelected && styles.daySelected]}
              onPress={() => {
                onPick(dateKey);
                onClose();
              }}
            >
              <Text style={[styles.dayWeekday, isSelected && styles.dayTextSelected]}>{weekdayName(dateKey, 'short')}</Text>
              <Text style={[styles.dayDate, isSelected && styles.dayTextSelected]}>{monthDayName(dateKey)}</Text>
              {!isSelected && dateKey === today ? <View style={styles.dayTodayDot} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

function usePickerStyles(accent) {
  const { colors, themeName } = useAppTheme();
  return useMemo(() => createPickerStyles(colors, themeName === 'dark', accent), [accent, colors, themeName]);
}

/** Also for a screen's own sheet that drops down as these do. */
export const createSheetStyles = (colors) => ({
  overlay: {
    flex: 1,
    backgroundColor: withAlpha(colors.canvasStrong, 0.48),
    justifyContent: 'flex-start',
    paddingTop: 100,
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  sheet: {
    flexShrink: 1,
    backgroundColor: colors.panel,
    borderRadius: 20,
    padding: spacing.md,
    gap: spacing.xs,
    ...shadows.float,
  },
  heading: {
    color: colors.inkMuted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: spacing.xs,
  },
});

const createPickerStyles = (colors, isDark, accent) =>
  StyleSheet.create({
    ...createSheetStyles(colors),
    members: { flexGrow: 0, flexShrink: 1 },
    memberRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: 10,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.md,
    },
    memberRowSelected: { backgroundColor: withAlpha(accent, 0.08) },
    memberName: { flex: 1, color: colors.ink, fontSize: 15, fontWeight: '700' },
    memberNameSelected: { color: accent },
    days: { gap: spacing.sm, paddingVertical: spacing.xs },
    day: {
      minWidth: 76,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 18,
      backgroundColor: withAlpha(colors.canvasText, 0.06),
      borderWidth: 1,
      borderColor: colors.line,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    daySelected: {
      backgroundColor: isDark ? colors.canvasText : accent,
      borderColor: isDark ? colors.canvasText : accent,
    },
    dayWeekday: { color: colors.inkMuted, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: '800' },
    dayDate: { color: colors.ink, fontSize: 14, fontWeight: '800', marginTop: 2 },
    dayTextSelected: { color: isDark ? colors.canvasStrong : colors.onAccent },
    dayTodayDot: { position: 'absolute', bottom: 6, width: 5, height: 5, borderRadius: radii.pill, backgroundColor: accent },
  });
