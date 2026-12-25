import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, spacing } from '../theme/tokens';
import { dismissDeclined } from './Declined';
import { memberName } from './names';
import { useSession } from './session';

/**
 * What a person has to be told that belongs to no one thing on the screen: changes that cannot be sent from this device,
 * and the screen's own `messages`. A message is its words, or `{ id, text, refusal }` for a declined change the screen has
 * nowhere better to show. It is pinned above a list, and takes no room with nothing to say.
 */
export function Notices({ messages = [], style }) {
  const { family, snapshot: { waiting, stranded } } = useSession();
  const { colors } = useAppTheme();
  if (messages.length + waiting.length + stranded.length === 0) return null;
  const ink = { color: colors.ink };
  const card = [styles.card, { backgroundColor: colors.panel, borderColor: colors.line }];
  return (
    <ScrollView style={[styles.notices, style]} contentContainerStyle={styles.list}>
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
      {messages.map(message => (
        <View key={message.id ?? message} style={card}>
          <Text style={[styles.flex, ink]}>{message.text ?? message}</Text>
          {message.refusal ? (
            <Pressable accessibilityRole="button" testID={'dismiss-' + message.id} onPress={() => dismissDeclined([message.refusal])} hitSlop={10}>
              <Text style={[styles.label, ink]}>Dismiss</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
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
