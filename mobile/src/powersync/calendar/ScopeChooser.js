import React, { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { ANY_WAY_UP } from '../turning';

// Which dates of a repeating event a change is for.

const VERBS = { Edit: 'modify', Move: 'move', Delete: 'delete' };
const SCOPES = {
  single: { label: 'This event only', icon: 'ellipse-outline', describe: (verb) => `Only ${verb} this one occurrence.` },
  following: { label: 'This and following events', icon: 'arrow-forward-outline', describe: (verb) => `${verb} this and all future occurrences.` },
  all: { label: 'All events in series', icon: 'repeat-outline', describe: (verb) => `${verb} every occurrence of this recurring event.` },
};
const capitalized = (words) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * Drawn over whatever is open. iOS shows one sheet at a time, so inside one this is a part of it. `action` is "Edit",
 * "Move" or "Delete", and `scopes` are the choices there are.
 */
export function ScopeChooser({ action, scopes, onChoose, onClose }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createScopeStyles(colors), [colors]);
  return (
    <View style={styles.backdrop} accessibilityViewIsModal testID="calendar-scope">
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Cancel" />
      <View style={styles.sheet}>
        <Text style={styles.title}>{action} recurring event</Text>
        <Text style={styles.subtitle}>This event is part of a series. What would you like to {action.toLowerCase()}?</Text>

        <View style={styles.options}>
          {scopes.map((scope) => {
            const { label, icon, describe } = SCOPES[scope];
            return (
              <Pressable key={scope} style={styles.option} onPress={() => onChoose(scope)} accessibilityRole="button" accessibilityLabel={label}>
                <Ionicons name={icon} size={22} color={colors.accentCalendar} />
                <View style={styles.optionText}>
                  <Text style={styles.optionLabel}>{label}</Text>
                  <Text style={styles.optionDescription}>{capitalized(describe(VERBS[action]))}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} />
              </Pressable>
            );
          })}
        </View>

        <Pressable style={styles.cancelButton} onPress={onClose} accessibilityRole="button">
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** The same, on a sheet of its own. */
export function ScopeSheet({ visible, onClose, ...choice }) {
  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose} presentationStyle="overFullScreen" supportedOrientations={ANY_WAY_UP}>
      <ScopeChooser onClose={onClose} {...choice} />
    </Modal>
  );
}

const createScopeStyles = (colors) =>
  StyleSheet.create({
    backdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: withAlpha(colors.ink, 0.4),
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.lg,
    },
    scrim: {
      ...StyleSheet.absoluteFillObject,
    },
    sheet: {
      width: '100%',
      maxWidth: 380,
      backgroundColor: colors.panel,
      borderRadius: radii.lg,
      padding: spacing.lg,
      gap: spacing.md,
      elevation: 8,
    },
    title: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 18,
    },
    subtitle: {
      color: colors.inkMuted,
      fontSize: 13,
      lineHeight: 18,
    },
    options: {
      gap: spacing.xs,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
    },
    optionText: {
      flex: 1,
    },
    optionLabel: {
      color: colors.ink,
      fontWeight: '700',
      fontSize: 14,
    },
    optionDescription: {
      color: colors.inkMuted,
      fontSize: 12,
      marginTop: 2,
    },
    cancelButton: {
      alignSelf: 'center',
      paddingVertical: 8,
      paddingHorizontal: 20,
    },
    cancelText: {
      color: colors.inkMuted,
      fontWeight: '700',
      fontSize: 14,
    },
  });
