import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { addDays, assignmentOn, canPutBack, dayName, isDone, putBackChores, skippedOn } from '../lib/data';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, spacing } from '../theme/tokens';
import { memberName } from './names';
import { useSession } from './session';

const onDay = (day, today) =>
  day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : day === addDays(today, -1) ? 'yesterday' : `on ${dayName(day, 'short', { today })}`;

/** What a parent has called off for the day on the screen, so that nobody wonders where a chore went. A parent can put it back. */
export function SkippedChores({ chores, completions, day, today, memberId }) {
  const { family, frozen, member } = useSession();
  const { colors } = useAppTheme();
  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const skipped = skippedOn(chores, day).filter((chore) => assignmentOn(chore, day).people.includes(memberId));
  if (skipped.length === 0) return null;

  const ink = { color: colors.ink };
  const muted = { color: colors.inkMuted };
  const verb = day < today ? (skipped.length === 1 ? 'was' : 'were') : skipped.length === 1 ? 'is' : 'are';

  async function putBack(chore) {
    setBusy(true);
    setError('');
    try {
      await putBackChores([chore.id], day, today);
    } catch (problem) {
      setError(problem?.message || 'It could not be put back.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.panel, { backgroundColor: colors.panelElevated, borderColor: colors.line }]}>
      <Pressable testID="chores-skipped" accessibilityRole="button" accessibilityState={{ expanded: isOpen }} onPress={() => setIsOpen(!isOpen)} style={styles.row}>
        <Text style={[styles.title, ink]}>
          {skipped.length === 1 ? skipped[0].title : `${skipped.length} chores`} {verb} off {onDay(day, today)}
        </Text>
        <Text style={[styles.action, { color: colors.accentChores }]}>{isOpen ? 'Hide' : 'Show'}</Text>
      </Pressable>
      {isOpen &&
        skipped.map((chore) => {
          const reason = chore.skips?.find((skip) => skip.day === day)?.reason;
          // Checked off on a device that had not heard yet.
          const doneBy = completions.filter((entry) => entry.choreId === chore.id && isDone(entry)).map((entry) => memberName(family, entry.completedBy));
          return (
            <View key={chore.id} style={[styles.row, styles.chore, { borderTopColor: colors.line }]}>
              <View style={styles.copy}>
                <Text style={[styles.name, ink]}>{chore.title}</Text>
                {reason ? <Text style={[styles.detail, muted]}>{reason}</Text> : null}
                {doneBy.length > 0 ? <Text style={[styles.detail, { color: colors.warning }]}>{doneBy.join(', ')} had already done it.</Text> : null}
              </View>
              {member?.role === 'parent' && !frozen && canPutBack(chore, day, today) ? (
                <Pressable testID={`chore-put-back-${chore.id}`} accessibilityRole="button" accessibilityLabel={`Put back ${chore.title}`} disabled={busy} hitSlop={10} onPress={() => putBack(chore)}>
                  <Text style={[styles.action, { color: colors.accentChores, opacity: busy ? 0.55 : 1 }]}>Put back</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
      {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: radii.md, borderWidth: 1, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  chore: { borderTopWidth: 1, paddingTop: spacing.sm },
  copy: { flex: 1, gap: 2 },
  title: { flex: 1, fontSize: 14, fontWeight: '800' },
  name: { fontSize: 14, fontWeight: '700' },
  detail: { fontSize: 12, lineHeight: 17 },
  action: { fontSize: 13, fontWeight: '800' },
});
