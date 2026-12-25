import React from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { dismissRefusal, familyDay, momentName } from '../lib/data';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../theme/tokens';

const CHECKOFFS = new Set(['completeChore', 'completeJointChore', 'finishCountdownStep']);
const REASONS = {
  already_claimed: 'Someone else claimed it first.',
  marked_not_done: 'A parent had marked it not done.',
  conflict: 'It had already changed on another device.',
  not_yours: 'It belongs to someone else.',
  not_allowed: 'Only a parent can make that change.',
  column_not_allowed: 'Only a parent can change that detail.',
  invalid: 'It could not be saved.',
  too_large: 'It was too large to save at once.',
};

/** What the server declined: a checkoff, or some other change. */
export const declinedThing = (refusal) => (CHECKOFFS.has(refusal.mutation) ? 'checkoff' : 'change');

export const declinedTitle = (refusal) => `${refusal.familyMemberId ? 'Your' : 'This'} ${declinedThing(refusal)} was declined`;

/** Who has the chore of a declined claim, and when they did it. `clock` is what `useFamilyDay` gives. */
export function claimOf({ checkoff }, nameOf, { today, schedule, timeZone }) {
  if (!checkoff?.completedBy) return null;
  const doneAt = new Date(checkoff.completedAt);
  const isSameDay = familyDay(doneAt, schedule, timeZone) === checkoff.day;
  const time = doneAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return { name: nameOf(checkoff.completedBy), when: isSameDay ? `at ${time}` : momentName(checkoff.completedAt, 'short', { today }) };
}

/** Why. `claim` is who has the chore and when they did it, in words, where this device knows. */
export const declinedReason = (refusal, claim) =>
  refusal.reason === 'already_claimed' && claim ? `${claim.name} claimed it first, ${claim.when}.` : REASONS[refusal.reason];

export async function dismissDeclined(refusals) {
  try {
    for (const refusal of refusals) await dismissRefusal(refusal.id);
  } catch (problem) {
    Alert.alert('Unable to dismiss', problem?.message || 'Please try again.');
  }
}

/** On a chore's own card: what became of a change to it that the server declined, until it is dismissed. */
export function Declined({ refusals, claim, choreTitle, nodeRef, onLayout }) {
  const { colors } = useAppTheme();
  const [latest] = refusals;
  return (
    <View
      ref={nodeRef}
      onLayout={onLayout}
      collapsable={false}
      testID={`declined-${latest.checkoff.choreId}`}
      style={[styles.strip, { borderColor: withAlpha(colors.danger, 0.28), backgroundColor: withAlpha(colors.danger, 0.08) }]}
    >
      <Ionicons name="alert-circle" size={20} color={colors.danger} />
      <View style={styles.copy} accessibilityRole="alert">
        <Text style={[styles.title, { color: colors.ink }]}>{declinedTitle(latest)}</Text>
        <Text style={[styles.reason, { color: colors.inkMuted }]}>{declinedReason(latest, claim)}</Text>
      </View>
      <Pressable
        testID={`dismiss-${latest.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Dismiss the message about ${choreTitle}`}
        hitSlop={10}
        onPress={() => dismissDeclined(refusals)}
      >
        <Text style={[styles.dismiss, { color: colors.danger }]}>Dismiss</Text>
      </Pressable>
    </View>
  );
}

/** Which chore was declined and the way to it, while it is out of sight. It floats over the bottom of a list, unless it is `inline`. */
export function DeclinedPointer({ label, icon, onPress, inline = false }) {
  const { colors } = useAppTheme();
  return (
    <View style={inline ? styles.pointerInline : styles.pointerRow} pointerEvents="box-none">
      <Pressable
        testID="declined-pointer"
        accessibilityRole="button"
        accessibilityLabel={`${label}. Show it.`}
        onPress={onPress}
        style={[styles.pointer, { borderColor: withAlpha(colors.danger, 0.32), backgroundColor: colors.panelElevated }]}
      >
        <Ionicons name="alert-circle" size={18} color={colors.danger} />
        <Text style={[styles.pointerText, { color: colors.ink }]} numberOfLines={1}>{label}</Text>
        <Ionicons name={icon} size={16} color={colors.danger} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 10 },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 13, fontWeight: '800' },
  reason: { fontSize: 12, lineHeight: 16 },
  dismiss: { fontSize: 13, fontWeight: '800' },
  pointerRow: { position: 'absolute', left: spacing.md, right: spacing.md, bottom: spacing.md, alignItems: 'center' },
  pointerInline: { alignItems: 'center', paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  pointer: { ...shadows.card, flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%', borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 14, paddingVertical: 11 },
  pointerText: { flexShrink: 1, fontSize: 14, fontWeight: '700' },
});
