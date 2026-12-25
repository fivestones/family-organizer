import React from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { declinedByPerson, declinedReason, declinedTitle, dismissRefusal } from '../lib/data';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../theme/tokens';
import { memberName } from './names';
import { useSession } from './session';
import { useFamilyDay } from './time';

/** How to tell a declined change to whoever is logged in. */
export function useDeclinedWords() {
  const { family, member } = useSession();
  const clock = useFamilyDay();
  const nameOf = (id) => memberName(family, id);
  return {
    titleOf: (refusal) => declinedTitle(refusal, member?.id || null, nameOf),
    reasonOf: (refusal) => declinedReason(refusal, nameOf, clock),
  };
}

export async function dismissDeclined(refusals) {
  try {
    for (const refusal of refusals) await dismissRefusal(refusal.id);
  } catch (problem) {
    Alert.alert('Unable to dismiss', problem?.message || 'Please try again.');
  }
}

/** On a chore's own card: what became of a change to it that the server declined, until it is dismissed. */
export function Declined({ refusals, choreTitle, nodeRef, onLayout }) {
  const { colors } = useAppTheme();
  const { titleOf, reasonOf } = useDeclinedWords();
  return (
    <View ref={nodeRef} onLayout={onLayout} collapsable={false} testID={`declined-${refusals[0].checkoff.choreId}`} style={styles.strips}>
      {declinedByPerson(refusals).map((theirs) => {
        const [latest] = theirs;
        return (
          <View key={latest.id} style={[styles.strip, { borderColor: withAlpha(colors.danger, 0.28), backgroundColor: withAlpha(colors.danger, 0.08) }]}>
            <Ionicons name="alert-circle" size={20} color={colors.danger} />
            <View style={styles.copy} accessibilityRole="alert">
              <Text style={[styles.title, { color: colors.ink }]}>{titleOf(latest)}</Text>
              <Text style={[styles.reason, { color: colors.inkMuted }]}>{reasonOf(latest)}</Text>
            </View>
            <Pressable
              testID={`dismiss-${latest.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Dismiss the message about ${choreTitle}`}
              hitSlop={10}
              onPress={() => dismissDeclined(theirs)}
            >
              <Text style={[styles.dismiss, { color: colors.danger }]}>Dismiss</Text>
            </Pressable>
          </View>
        );
      })}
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
  strips: { gap: spacing.sm },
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
