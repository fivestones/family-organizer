import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { isCurrencyCode } from '../../lib/data';
import { useLook } from './look';

// What the Finance tab's sheets are filled in with.

export function Field({ label, note, children }) {
  const { styles } = useLook();
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {note ? <Text style={styles.hint}>{note}</Text> : null}
      </View>
      {children}
    </View>
  );
}

/** Something to write in. `isLong` is for more than a line of it. */
export function Words({ isLong = false, style, ...props }) {
  const { colors, styles } = useLook();
  return <TextInput placeholderTextColor={colors.inkMuted} style={[styles.input, isLong && styles.inputLong, style]} {...(isLong ? { multiline: true, textAlignVertical: 'top' } : { returnKeyType: 'done' })} {...props} />;
}

/** An amount, as it was typed. Some keyboards have a comma where others have a point. */
export function Amount({ value, onChange, ...props }) {
  const { styles } = useLook();
  return <Words keyboardType="decimal-pad" placeholder="0" value={value} onChangeText={(typed) => onChange(typed.replace(',', '.'))} style={styles.inputAmount} {...props} />;
}

/** Envelopes to choose one of, each with `meta` under its name. `testID` starts each one's. */
export function EnvelopeOptions({ envelopes, chosen, onChoose, meta, testID }) {
  const { styles } = useLook();
  return envelopes.map((envelope) => {
    const isChosen = envelope.id === chosen;
    return (
      <Pressable
        key={envelope.id}
        testID={`${testID}-${envelope.id}`}
        accessibilityRole="button"
        accessibilityState={{ selected: isChosen }}
        onPress={() => onChoose(envelope.id)}
        style={[styles.option, isChosen && styles.chipChosen]}
      >
        <Text style={[styles.optionText, isChosen && styles.chipTextChosen]}>{envelope.name || 'Untitled envelope'}{envelope.isDefault ? ' (default)' : ''}</Text>
        <Text style={[styles.optionMeta, isChosen && styles.chipTextChosen]}>{meta(envelope)}</Text>
      </Pressable>
    );
  });
}

/** A few words to choose one of, side by side. */
export function Chips({ options, chosen, onChoose, testID }) {
  const { styles } = useLook();
  return (
    <View style={styles.chipsWrapped}>
      {options.map(({ value, label, meta }) => {
        const isChosen = value === chosen;
        return (
          <Pressable
            key={value}
            testID={`${testID}-${value}`}
            accessibilityRole="button"
            accessibilityState={{ selected: isChosen }}
            onPress={() => onChoose(value)}
            style={[styles.chip, isChosen && styles.chipChosen]}
          >
            <Text style={[styles.chipText, isChosen && styles.chipTextChosen]}>{label}</Text>
            {meta ? <Text style={[styles.chipMeta, isChosen && styles.chipTextChosen]}>{meta}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const OTHER = 'other';

/** A currency: one the family uses, or any other by its code. Given `null` until the code is a currency's. */
export function CurrencyChoice({ choices, chosen, onChoose }) {
  const [typed, setTyped] = useState(null);
  const isTyping = typed !== null;
  return (
    <Field label="Currency">
      <Chips
        testID="finance-currency"
        options={[...choices.map((code) => ({ value: code, label: code })), { value: OTHER, label: 'Other' }]}
        chosen={isTyping ? OTHER : chosen}
        onChoose={(code) => {
          setTyped(code === OTHER ? '' : null);
          onChoose(code === OTHER ? null : code);
        }}
      />
      {isTyping ? (
        <Words
          testID="finance-money-currency-input"
          accessibilityLabel="Currency code"
          autoFocus
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={3}
          placeholder="Its three letters, as in EUR"
          value={typed}
          onChangeText={(text) => {
            const code = text.trim().toUpperCase();
            setTyped(code);
            onChoose(isCurrencyCode(code) ? code : null);
          }}
        />
      ) : null}
    </Field>
  );
}
