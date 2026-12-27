import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../../theme/tokens';
import { Section, useMoreStyles } from '../pieces';

/** How the app looks on this device. */
export function Theme() {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  const { setThemeName, themeName, themeOptions } = useAppTheme();
  return (
    <Section title="App Theme" about="Changes only this device.">
      {themeOptions.map(({ id, label, description, preview }) => {
        const isChosen = id === themeName;
        return (
          <Pressable
            key={id}
            testID={`theme-${id}`}
            accessibilityRole="button"
            accessibilityLabel={`Use the ${label} theme`}
            accessibilityState={{ selected: isChosen }}
            onPress={() => void setThemeName(id)}
            style={[own.theme, isChosen && own.themeChosen]}
          >
            <View style={styles.between}>
              <Text style={styles.label}>{label}</Text>
              <Text style={[styles.meta, isChosen && own.chosenText]}>{isChosen ? 'Selected' : 'Tap to apply'}</Text>
            </View>
            <Text style={styles.meta}>{description}</Text>
            <View style={styles.line}>
              {preview.map((color) => <View key={color} style={[own.swatch, { backgroundColor: color }]} />)}
            </View>
          </Pressable>
        );
      })}
    </Section>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    theme: { gap: spacing.sm, padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel },
    themeChosen: { borderColor: colors.accentMore, backgroundColor: withAlpha(colors.accentMore, 0.1) },
    chosenText: { color: colors.accentMore, fontWeight: '800' },
    swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.line },
  });
