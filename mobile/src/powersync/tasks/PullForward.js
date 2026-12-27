import React, { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { mayPullForward, pullForwardOf, pullSeriesForward, undoSeriesPullForward } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { useCheckingOff } from '../CheckingOff';
import { memberName } from '../names';
import { useSession } from '../session';

/**
 * Doing a series' next tasks today, once today's own are done, and putting them back while nobody has begun them. Nothing
 * shows until it can be used, but for a parent where it `tellsLater`: when it will be. On the web this is
 * components/sync/task-series/PullForward.tsx.
 */
export function PullForward({ tellsLater = false, ...props }) {
  const { series, chore, tasks, today } = props;
  const offer = chore ? pullForwardOf(series, chore, tasks, today) : null;
  if (!offer || (offer.kind === 'later' && !tellsLater)) return null;
  return <Offered offer={offer} series={series} chore={chore} />;
}

function Offered({ offer, series, chore }) {
  const { family, frozen, marker, member } = useSession();
  const { askWho } = useCheckingOff();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [isSaving, setIsSaving] = useState(false);
  if (offer.kind === 'later') return member?.role === 'parent' ? <Text style={styles.detail}>{offer.detail}</Text> : null;
  if (!mayPullForward(member || marker, series)) return null;
  const isReady = offer.kind === 'ready';
  const isLocked = isSaving || frozen;
  const color = isReady ? colors.success : colors.accentTasks;

  async function act() {
    const who = await askWho({ title: series.name || 'This series', kind: 'series', ownerId: series.familyMemberId });
    if (!who) return;
    if (!mayPullForward(who, series)) {
      Alert.alert(`These are ${memberName(family, series.familyMemberId)}’s tasks`, 'Only they or a parent can do them early.');
      return;
    }
    setIsSaving(true);
    try {
      if (isReady) await pullSeriesForward(series.id, offer.next, chore.id);
      else await undoSeriesPullForward(series.id);
    } catch (problem) {
      Alert.alert('Unable to change the tasks', problem?.message || 'Please try again.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <View testID={`pull-forward-${series.id}`} style={[styles.box, { borderColor: withAlpha(color, 0.3), backgroundColor: withAlpha(color, 0.1) }]}>
      <View style={styles.heading}>
        <Ionicons name={isReady ? 'checkmark-done-circle' : 'play-forward-circle'} size={20} color={color} />
        <Text style={styles.title}>{offer.title}</Text>
      </View>
      <Text style={styles.detail}>{offer.detail}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isLocked, busy: isSaving }}
        disabled={isLocked}
        onPress={act}
        style={[styles.button, isReady ? styles.buttonReady : styles.buttonBack, isLocked && styles.faint]}
      >
        <Ionicons name={isReady ? 'play-forward' : 'arrow-undo'} size={15} color={isReady ? colors.onAccent : colors.ink} />
        <Text style={[styles.buttonText, isReady && styles.buttonTextReady]}>{offer.action}</Text>
      </Pressable>
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    box: { borderRadius: radii.md, borderWidth: 1, padding: spacing.md, gap: spacing.sm },
    heading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    title: { flex: 1, color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '800' },
    detail: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
    button: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.pill, borderWidth: 1 },
    buttonReady: { borderColor: colors.accentTasks, backgroundColor: colors.accentTasks },
    buttonBack: { borderColor: colors.line, backgroundColor: colors.panel },
    buttonText: { flexShrink: 1, color: colors.ink, fontSize: 14, fontWeight: '800', textAlign: 'center' },
    buttonTextReady: { color: colors.onAccent },
    faint: { opacity: 0.5 },
  });
