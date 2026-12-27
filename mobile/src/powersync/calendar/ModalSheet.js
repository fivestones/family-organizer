import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeProvider';
import { spacing, withAlpha } from '../../theme/tokens';
import { usePull } from './pull';

// An event's sheets, inside a Modal. Pulling the handle or anything beside it down puts the sheet away. The keyboard
// comes up over the sheet, which stays where it is, and what is on it scrolls clear.

const BACK_MS = 180;
/** Pulled down this far, it goes. */
const FAR_ENOUGH = 110;
/** Wider than this, it is a column in the middle. */
const WIDEST = 640;

/**
 * `header` is over what scrolls and `footer` under it. `onClose` is for every way of putting it away without a button,
 * and returns `false` when the sheet is to stay. `isTall` keeps it one height whatever is on it.
 */
export function ModalSheet({ header, footer, onClose, isTall, testID, children, scrollRef }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isLow = height < 500;

  // iOS makes room for the keyboard by itself.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'ios') return undefined;
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) => setKeyboard(endCoordinates.height)),
      Keyboard.addListener('keyboardDidHide', () => setKeyboard(0)),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);

  const down = useSharedValue(0);
  const pull = usePull({
    onPull: (up) => {
      down.value = Math.max(0, -up);
    },
    onLetGo: (up) => {
      if (-up > FAR_ENOUGH) {
        Keyboard.dismiss();
        if (onClose() !== false) return;
      }
      down.value = withTiming(0, { duration: BACK_MS });
    },
  });
  const place = useAnimatedStyle(() => ({ transform: [{ translateY: down.value }] }));

  const most = Math.round(height * (isLow ? 0.96 : 0.88));
  const under = Math.max(isLow ? spacing.sm : spacing.lg, bottom);
  return (
    <GestureHandlerRootView style={styles.backdrop} testID={testID}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View style={[styles.sheet, { maxHeight: most }, isTall && { height: most }, width > WIDEST && { maxWidth: WIDEST }, place]}>
        <GestureDetector gesture={pull.gesture}>
          <View collapsable={false} testID={testID && `${testID}-top`} style={isLow ? styles.topLow : styles.top}>
            <View style={styles.handle} />
            {header}
          </View>
        </GestureDetector>
        <ScrollView
          ref={scrollRef}
          style={isTall ? styles.fills : styles.fits}
          contentContainerStyle={[styles.body, { paddingBottom: (footer ? spacing.md : under) + keyboard }]}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
        {footer ? <View style={[styles.footer, { paddingBottom: under }]}>{footer}</View> : null}
      </Animated.View>
    </GestureHandlerRootView>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: withAlpha(colors.ink, 0.35),
      justifyContent: 'flex-end',
      alignItems: 'center',
    },
    sheet: {
      width: '100%',
      backgroundColor: colors.panel,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderBottomWidth: 0,
      borderColor: colors.line,
      overflow: 'hidden',
    },
    top: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.md,
    },
    topLow: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
    },
    handle: {
      alignSelf: 'center',
      width: 46,
      height: 5,
      borderRadius: 999,
      backgroundColor: withAlpha(colors.locked, 0.76),
      marginTop: 10,
      marginBottom: 10,
    },
    fills: { flex: 1 },
    fits: { flexGrow: 0, flexShrink: 1 },
    body: {
      paddingHorizontal: spacing.lg,
      gap: spacing.md,
    },
    footer: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
    },
  });
