import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../theme/tokens';

// What a chore is drawn with, on its card in the day's list and on its own page.

function useStyles() {
  const { colors, themeName } = useAppTheme();
  return useMemo(() => createStyles(colors, themeName === 'dark'), [colors, themeName]);
}

/** `tone` is `sky`, `warm`, `xp` or left out. */
export function Tag({ tone, children }) {
  const styles = useStyles();
  const [box, text] = { sky: [styles.sky, styles.skyText], warm: [styles.warm, styles.warmText], xp: [styles.xp, styles.xpText] }[tone] ?? [styles.neutral, styles.neutralText];
  return (
    <View style={[styles.tag, box]}>
      <Text style={[styles.tagText, text]}>{children}</Text>
    </View>
  );
}

/** When in the day a chore is, how it is shared and what it is worth. `timing` is from `sortForDay`, where it is due. */
export function ChoreTags({ chore, timing, style }) {
  const styles = useStyles();
  const isFixed = chore.rewardType === 'fixed';
  const weight = Number(chore.weight);
  return (
    <View style={[styles.tags, style]}>
      {timing?.label && timing.mode !== 'anytime' ? <Tag tone="sky">{timing.label}</Tag> : null}
      {chore.isUpForGrabs ? <Tag tone="warm">Up for grabs</Tag> : null}
      {!isFixed && Number.isFinite(weight) ? <Tag tone="xp">{`XP ${weight > 0 ? '+' : ''}${weight}`}</Tag> : null}
      {isFixed ? <Tag>Fixed reward</Tag> : null}
      {chore.isJoint ? <Tag>Joint</Tag> : null}
    </View>
  );
}

/** Checks a chore off for one person, or takes that back. `row` is from `standingOf`. */
export function MarkButton({ row: { chore, completion, blocked }, memberId, memberName, isBusy, isReadOnly, onPress }) {
  const styles = useStyles();
  const isOff = isBusy || blocked || isReadOnly;
  const isFaint = blocked || (isReadOnly && !completion);
  return (
    <Pressable
      testID={`chore-toggle-${chore.id}-${memberId}`}
      accessibilityRole="button"
      accessibilityState={{ disabled: isOff, busy: isBusy }}
      accessibilityLabel={`${completion ? 'Mark not done' : 'Mark done'} for ${memberName} on ${chore.title || 'chore'}`}
      disabled={isOff}
      onPress={onPress}
      style={[styles.button, completion && styles.buttonDone, isFaint && styles.buttonOff, isBusy && styles.buttonBusy]}
    >
      <Text style={[styles.buttonText, completion && styles.buttonTextDone, isFaint && styles.buttonTextOff]}>{isBusy ? '…' : completion ? 'Done' : 'Mark'}</Text>
    </Pressable>
  );
}

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    tags: { flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' },
    tag: { borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1 },
    tagText: { fontSize: 11, fontWeight: '700' },
    warm: { backgroundColor: withAlpha(colors.warning, 0.12), borderColor: withAlpha(colors.warning, 0.24) },
    warmText: { color: colors.warning },
    sky: { backgroundColor: withAlpha(colors.accentChores, 0.1), borderColor: withAlpha(colors.accentChores, 0.22) },
    skyText: { color: colors.accentChores },
    xp: { backgroundColor: withAlpha(colors.accentCalendar, 0.1), borderColor: withAlpha(colors.accentCalendar, 0.24) },
    xpText: { color: colors.accentCalendar },
    neutral: { backgroundColor: isDark ? colors.panel : colors.panelElevated, borderColor: colors.line },
    neutralText: { color: colors.inkMuted },
    button: {
      minWidth: 62,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: isDark ? colors.canvasText : withAlpha(colors.accentChores, 0.24),
      backgroundColor: isDark ? colors.canvasText : withAlpha(colors.accentChores, 0.08),
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    buttonDone: { borderColor: withAlpha(colors.success, 0.26), backgroundColor: withAlpha(colors.success, 0.12) },
    buttonOff: { opacity: 0.55, backgroundColor: withAlpha(colors.locked, 0.16), borderColor: withAlpha(colors.locked, 0.28) },
    buttonBusy: { opacity: 0.7 },
    buttonText: { color: isDark ? colors.canvasStrong : colors.accentChores, fontWeight: '800', fontSize: 12 },
    buttonTextDone: { color: colors.success },
    buttonTextOff: { color: colors.inkMuted },
  });
