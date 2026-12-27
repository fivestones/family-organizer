import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';

const ICONS = { date: 'calendar-outline', time: 'time-outline', repeat: 'repeat-outline', people: 'person-outline', tag: 'pricetag-outline' };

/**
 * An event in plain words, which fill in the rest of its form. `parts` is what was read in them, each of which can be
 * tapped to be only words again, and `example` is shown while there are no words.
 */
export function TypedField({ words, parts, example, disabled, autoFocus, onChange, onLeaveOut }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.block}>
      <TextInput
        accessibilityLabel="Describe the event"
        accessibilityHint="Fills in the form below"
        value={words}
        editable={!disabled}
        autoFocus={autoFocus}
        onChangeText={(typed) => onChange(typed.replace(/\s*\n\s*/g, ' '))}
        placeholder={example}
        placeholderTextColor={colors.inkMuted}
        style={styles.input}
        multiline
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
      />
      {parts.length > 0 ? (
        <View style={styles.parts} testID="calendar-typed-parts">
          {parts.map(({ kind, text }, index) => (
            <Pressable key={`${kind}-${text}-${index}`} style={styles.part} disabled={disabled} onPress={() => onLeaveOut(text)} hitSlop={4} accessibilityRole="button" accessibilityLabel={`Leave “${text}” in the title`}>
              <Ionicons name={ICONS[kind]} size={14} color={colors.accentCalendar} />
              <Text style={styles.partText}>{text}</Text>
              <Ionicons name="close" size={14} color={colors.inkMuted} />
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={styles.hint}>{words.trim() ? 'Add a day, a time, “every week”, “for” someone or a #tag.' : 'Say it all at once, or fill in what is below.'}</Text>
      )}
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    block: { gap: spacing.xs },
    input: {
      minHeight: 50,
      borderRadius: radii.md,
      borderWidth: 1.5,
      borderColor: withAlpha(colors.accentCalendar, 0.5),
      backgroundColor: withAlpha(colors.accentCalendar, 0.07),
      paddingHorizontal: 14,
      paddingTop: 13,
      paddingBottom: 13,
      color: colors.ink,
      fontSize: 17,
      fontWeight: '600',
    },
    parts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    part: {
      minHeight: 32,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: radii.pill,
      paddingLeft: 9,
      paddingRight: 8,
      backgroundColor: withAlpha(colors.accentCalendar, 0.12),
    },
    partText: { color: colors.accentCalendar, fontSize: 14, fontWeight: '700', flexShrink: 1 },
    hint: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
  });
