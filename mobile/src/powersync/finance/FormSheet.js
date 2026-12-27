import React, { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { ModalSheet } from '../calendar/ModalSheet';
import { useSession } from '../session';
import { ANY_WAY_UP } from '../turning';
import { useLook } from './look';

/**
 * The sheet a change to money is made on. Its button is at the top, where the keyboard never covers it, with a line
 * under it that says why it cannot be pressed yet, or what the server said no to. `sheet` is from `useGoing`: once
 * `onSubmit` has gone through, the sheet goes. `reason` is why it cannot yet, or `null`.
 */
export function FormSheet({ sheet, title, about, submitLabel, savingLabel = 'Saving…', reason, isDanger = false, onSubmit, children }) {
  const { styles } = useLook();
  const { frozen } = useSession();
  const [isSaving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState('');
  const why = frozen ? 'Changes are paused on the family server' : reason;
  const isHeld = Boolean(why) || isSaving;

  // It stays until the server has answered.
  const leave = () => (isSaving ? false : sheet.go());
  const submit = async () => {
    setSaving(true);
    setRefusal('');
    try {
      await onSubmit();
      sheet.go();
    } catch (problem) {
      setRefusal(problem?.message || 'Try again in a moment.');
      setSaving(false);
    }
  };

  const header = (
    <View style={styles.sheetTop}>
      <View style={styles.sheetRow}>
        <Pressable testID="finance-cancel-action" accessibilityRole="button" disabled={isSaving} onPress={leave} hitSlop={8} style={styles.sheetSide}>
          <Text style={styles.cancel}>Cancel</Text>
        </Pressable>
        <Text style={styles.sheetTitle} accessibilityRole="header">{title}</Text>
        <View style={[styles.sheetSide, styles.sheetEnd]}>
          <Pressable
            testID="finance-submit-action"
            accessibilityRole="button"
            accessibilityState={{ disabled: isHeld }}
            disabled={isHeld}
            onPress={() => void submit()}
            hitSlop={6}
            style={[styles.submit, isDanger && styles.submitDanger, isHeld && styles.faint]}
          >
            <Text style={styles.submitText}>{submitLabel}</Text>
          </Pressable>
        </View>
      </View>
      <Text testID="finance-why-not" accessibilityLiveRegion="polite" style={[styles.sheetStatus, refusal && !isHeld && styles.negative]}>
        {isSaving ? savingLabel : why || refusal || about}
      </Text>
    </View>
  );

  return (
    <Modal {...sheet.modal} transparent animationType="slide" supportedOrientations={ANY_WAY_UP} onRequestClose={leave}>
      <ModalSheet testID="finance-sheet" header={header} onClose={leave}>{children}</ModalSheet>
    </Modal>
  );
}
