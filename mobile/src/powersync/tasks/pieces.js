import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SubscreenScaffold } from '../../components/SubscreenScaffold';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../../theme/tokens';

// What the task pages are drawn with.

/** Too narrow for two things side by side, so each has the whole width. */
export const useIsNarrow = () => useWindowDimensions().width < 720;

export function useTaskStyles() {
  const { colors } = useAppTheme();
  return useMemo(() => createStyles(colors), [colors]);
}

/** A page's params as single values: expo-router gives a repeated one as a list. */
export const single = (value) => (Array.isArray(value) ? value[0] : value) || '';

/** `tone` is `success`, `warning`, `danger` or `accent`. `accent` is that tone's color, the More tab's unless it is given. */
export function Pill({ label, tone, accent }) {
  const { colors } = useAppTheme();
  const color = tone === 'accent' ? accent || colors.accentMore : tone && colors[tone];
  return (
    <View
      style={[
        fixed.pill,
        { borderColor: color ? withAlpha(color, 0.26) : colors.line, backgroundColor: color ? withAlpha(color, 0.12) : colors.panel },
      ]}
    >
      <Text style={[fixed.pillText, { color: color || colors.inkMuted }]}>{label}</Text>
    </View>
  );
}

export const STATE_TONES = { done: 'success', needs_review: 'warning', blocked: 'danger', in_progress: 'accent' };

/** `kind` is `primary`, `danger` or left out. A `disabled` button is faint and does nothing. */
export function Button({ label, onPress, kind, disabled = false, testID, accessibilityLabel }) {
  const styles = useTaskStyles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, kind === 'primary' && styles.buttonPrimary, kind === 'danger' && styles.buttonDanger, disabled && styles.faint]}
    >
      <Text style={[styles.buttonText, kind === 'primary' && styles.buttonTextPrimary, kind === 'danger' && styles.buttonTextDanger]}>{label}</Text>
    </Pressable>
  );
}

/** One of a few to choose from. `color` is what it is filled with when it is the one chosen. */
export function Choice({ label, chosen, onPress, color, accessibilityLabel, fill = false }) {
  const { colors } = useAppTheme();
  const tint = color || colors.accentMore;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ selected: chosen }}
      onPress={onPress}
      style={[fixed.choice, fill && fixed.choiceFill, { borderColor: chosen ? tint : colors.line, backgroundColor: chosen ? tint : colors.panel }]}
    >
      <Text style={[fixed.choiceText, { color: chosen ? colors.onAccent : colors.inkMuted }]}>{label}</Text>
    </Pressable>
  );
}

/** A small round button with a word on it, as for a file or a link. */
export function Chip({ label, onPress, tone, disabled = false, accessibilityLabel }) {
  const { colors } = useAppTheme();
  const color = tone && colors[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        fixed.chip,
        { borderColor: color ? withAlpha(color, 0.28) : colors.line, backgroundColor: color ? withAlpha(color, 0.08) : colors.panelElevated },
        disabled && fixed.faint,
      ]}
    >
      <Text style={[fixed.chipText, { color: color || colors.ink }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** Words in a dashed box, where something would be and is not. */
export function EmptyBox({ children }) {
  const styles = useTaskStyles();
  return (
    <View style={styles.emptyBox}>
      <Text style={styles.emptyText}>{children}</Text>
    </View>
  );
}

/** A page with nothing on it but why: it is being read, or what it was opened for is not there. */
export function TaskPageMessage({ title, children }) {
  const { colors } = useAppTheme();
  const styles = useTaskStyles();
  return (
    <SubscreenScaffold title={title} accent={colors.accentMore}>
      <View style={styles.card}>
        <Text style={styles.body}>{children}</Text>
      </View>
    </SubscreenScaffold>
  );
}

const fixed = StyleSheet.create({
  pill: { alignSelf: 'flex-start', borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  pillText: { fontSize: 11, fontWeight: '800' },
  choice: { minHeight: 36, borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, alignItems: 'center', justifyContent: 'center' },
  choiceFill: { flex: 1, minHeight: 40 },
  choiceText: { fontSize: 12, fontWeight: '800', textAlign: 'center' },
  chip: { minHeight: 32, maxWidth: '100%', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  chipText: { fontSize: 12, fontWeight: '700' },
  faint: { opacity: 0.5 },
});

const createStyles = (colors) =>
  StyleSheet.create({
    page: { gap: spacing.md, paddingBottom: spacing.xxl },
    card: {
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      padding: spacing.md,
      gap: spacing.sm,
      ...shadows.card,
    },
    bucket: {
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: withAlpha(colors.ink, 0.03),
      padding: spacing.md,
      gap: spacing.sm,
    },
    row: {
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
      padding: spacing.md,
      gap: spacing.sm,
    },
    tinted: {
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentMore, 0.24),
      backgroundColor: withAlpha(colors.accentMore, 0.06),
      padding: spacing.md,
      gap: spacing.sm,
    },
    title: { color: colors.ink, fontSize: 16, fontWeight: '800' },
    body: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
    said: { color: colors.ink, fontSize: 13, lineHeight: 18 },
    meta: { color: colors.inkMuted, fontSize: 12, lineHeight: 17 },
    eyebrow: { color: colors.inkMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
    tintedLabel: { color: colors.accentMore, fontSize: 12, fontWeight: '800' },
    grade: { color: colors.success, fontSize: 13, fontWeight: '800' },
    line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    copy: { flex: 1, minWidth: 0, gap: 4 },
    list: { gap: spacing.sm },
    track: { height: 8, borderRadius: radii.pill, backgroundColor: withAlpha(colors.ink, 0.08), overflow: 'hidden' },
    fill: { height: '100%', borderRadius: radii.pill, backgroundColor: colors.accentMore },
    button: {
      minHeight: 40,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: withAlpha(colors.accentMore, 0.22),
      backgroundColor: colors.panel,
    },
    buttonPrimary: { backgroundColor: colors.accentMore, borderColor: colors.accentMore },
    buttonDanger: { backgroundColor: withAlpha(colors.danger, 0.12), borderColor: withAlpha(colors.danger, 0.28) },
    buttonText: { color: colors.ink, fontWeight: '800', fontSize: 13 },
    buttonTextPrimary: { color: colors.onAccent },
    buttonTextDanger: { color: colors.danger },
    faint: { opacity: 0.5 },
    input: {
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
      color: colors.ink,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      fontSize: 15,
    },
    textArea: { minHeight: 110, paddingVertical: spacing.md, textAlignVertical: 'top' },
    emptyBox: {
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.line,
      borderStyle: 'dashed',
      backgroundColor: withAlpha(colors.ink, 0.03),
      padding: spacing.md,
    },
    emptyText: { color: colors.inkMuted, fontSize: 12, lineHeight: 17 },
  });
