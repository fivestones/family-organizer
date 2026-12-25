import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { dismissRefusal, useRefusals } from '../lib/data';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, spacing } from '../theme/tokens';
import { memberName } from './names';
import { useSession } from './session';

const REASONS = {
  already_claimed: 'Someone else claimed this chore first.',
  marked_not_done: 'A parent marked this not done before your checkoff arrived.',
  conflict: 'The entry changed on another device.',
  not_yours: 'This entry belongs to someone else.',
  not_allowed: 'You do not have permission to make that change.',
  column_not_allowed: 'Only a parent can change that detail.',
  invalid: 'The entry was no longer valid.',
  too_large: 'The change was too large to save at once.',
};

/**
 * What a person has to be told about changes made on this device: the ones the server declined, and the ones it cannot
 * be sent. `messages` are the screen's own. It is pinned above a list, so that whoever has scrolled down to a chore still
 * sees what happened to it, and takes no room with nothing to say.
 */
export function Notices({ messages = [], style }) {
  const { family, snapshot: { waiting, stranded } } = useSession();
  const { colors } = useAppTheme();
  const { data: refusals } = useRefusals();
  const [error, setError] = useState('');
  if (!error && messages.length + waiting.length + stranded.length + refusals.length === 0) return null;
  const ink = { color: colors.ink };
  const card = [styles.card, { backgroundColor: colors.panel, borderColor: colors.line }];
  return (
    <ScrollView style={[styles.notices, style]} contentContainerStyle={styles.list}>
      {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
      {refusals.map(item => (
        <View key={item.id} style={card}>
          <Text style={[styles.flex, ink]}>Change declined. {REASONS[item.reason]}</Text>
          <Pressable accessibilityRole="button" testID={'dismiss-' + item.id} onPress={() => { setError(''); dismissRefusal(item.id).catch(e => setError(e.message)); }} hitSlop={10}>
            <Text style={[styles.label, ink]}>Dismiss</Text>
          </Pressable>
        </View>
      ))}
      {waiting.map(({ principal, count }) => (
        <View key={principal.familyMemberId ?? 'shared'} style={card}>
          <Text style={[styles.flex, ink]}>
            {memberName(family, principal.familyMemberId)} needs to log in again to send {count} pending {count === 1 ? 'change' : 'changes'}.
          </Text>
        </View>
      ))}
      {stranded.length > 0 && (
        <View style={card}>
          <Text style={[styles.flex, ink]}>The family database was replaced. {stranded.reduce((sum, item) => sum + item.count, 0)} previous changes could not be sent.</Text>
        </View>
      )}
      {messages.map(message => <View key={message} style={card}><Text style={[styles.flex, ink]}>{message}</Text></View>)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  notices: { flexGrow: 0, flexShrink: 0, maxHeight: 200 },
  list: { gap: spacing.xs },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: 12, borderRadius: radii.md, borderWidth: 1 },
  label: { fontSize: 14, fontWeight: '700' },
});
