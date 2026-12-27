import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { StatusBar } from 'expo-status-bar';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../theme/tokens';

// Bars over the app, for what whoever holds the phone is to know whichever page is open.

/** The app under its `bars`, which are NoticeBars, or nothing when there is none to show. */
export function UnderBars({ bars, children }) {
  const { colors } = useAppTheme();
  const { top } = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.app}>
      {bars ? (
        <View style={[styles.bars, { paddingTop: top + spacing.xs }]}>
          <StatusBar style="light" />
          {bars}
        </View>
      ) : null}
      {/* Measured afresh, so that what is under a bar does not leave room for the status bar a second time. */}
      <SafeAreaProvider>{children}</SafeAreaProvider>
    </View>
  );
}

/** `button` is `{ label, onPress, isBusy }`. */
export function NoticeBar({ icon, text, button, testID }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.bar} testID={testID} accessibilityRole="alert">
      <Ionicons name={icon} size={20} color={colors.warning} />
      <Text style={styles.text}>{text}</Text>
      {button ? (
        <Pressable accessibilityRole="button" accessibilityState={{ busy: Boolean(button.isBusy) }} disabled={button.isBusy} onPress={button.onPress} hitSlop={8} style={styles.button}>
          {button.isBusy ? <ActivityIndicator size="small" color={colors.canvasText} /> : <Text style={styles.buttonText}>{button.label}</Text>}
        </Pressable>
      ) : null}
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    app: { flex: 1, backgroundColor: colors.bg },
    bars: { backgroundColor: colors.canvasStrong, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm },
    bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
    text: { flex: 1, color: colors.canvasText, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    button: {
      minWidth: 68,
      minHeight: 32,
      paddingHorizontal: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.canvasLine,
      backgroundColor: withAlpha(colors.canvasText, 0.1),
    },
    buttonText: { color: colors.canvasText, fontSize: 13, fontWeight: '800' },
  });
