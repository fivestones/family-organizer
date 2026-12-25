import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeProvider';

/** The whole screen while there is nothing to show yet, or once it has `stopped`, with what can be done about it. */
export function Loading({ message, stopped = false, actions = [] }) {
  const { colors } = useAppTheme();
  return (
    <View style={{ flex: 1, padding: 32, gap: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
      {!stopped && <ActivityIndicator color={colors.accentDashboard} />}
      <Text style={{ color: colors.ink, textAlign: 'center' }}>{message}</Text>
      {actions.map(({ label, onPress }, index) => (
        <Pressable key={label} accessibilityRole="button" onPress={onPress} style={{ padding: 12 }}>
          <Text style={index === 0 ? { color: colors.ink, fontWeight: '700' } : { color: colors.inkMuted }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
