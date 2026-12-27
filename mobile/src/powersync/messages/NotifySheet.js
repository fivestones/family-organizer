import React, { useState } from 'react';
import { Modal, Pressable, Switch, Text, View } from 'react-native';
import { updateFamilyMember } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { ModalSheet } from '../calendar/ModalSheet';
import { TimePicker } from '../calendar/TimePicker';
import { ANY_WAY_UP } from '../turning';
import { useSession } from '../session';
import { attempt } from './Bubble';
import { useMessageStyles } from './styles';

const EVERY_MINUTES = [15, 30, 60, 120];

const timeName = (time) => {
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
};

/** How someone wants to hear of messages. It is theirs, on every device they log in to. */
export function NotifySheet({ onClose }) {
  const { colors } = useAppTheme();
  const styles = useMessageStyles();
  const { frozen, member } = useSession();
  // Which of the two times is being chosen.
  const [open, setOpen] = useState(null);
  const save = (changes) => void attempt('Unable to save notification preferences', () => updateFamilyMember(member.id, changes));

  const isQuiet = Boolean(member.messageQuietHoursEnabled);
  const [start, end] = [member.messageQuietHoursStart || '22:00', member.messageQuietHoursEnd || '07:00'].map((time) => time.slice(0, 5));
  const mode = member.messageDigestMode || 'immediate';
  const every = member.messageDigestWindowMinutes ?? 30;

  const choice = (label, isOn, onPress, name = label) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: isOn, disabled: frozen }} disabled={frozen} style={[styles.quick, isOn && styles.quickOn]} onPress={onPress}>
      <Text style={[styles.quickText, isOn && styles.quickTextOn]}>{label}</Text>
    </Pressable>
  );
  const time = (key, label, value) => (
    <View style={styles.between}>
      <Text style={styles.personText}>{label}</Text>
      {choice(timeName(value), open === key, () => setOpen(open === key ? null : key), `${label}: ${timeName(value)}`)}
    </View>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} supportedOrientations={ANY_WAY_UP}>
      <ModalSheet
        testID="notify-sheet"
        onClose={onClose}
        header={
          <View style={styles.between}>
            <Text style={styles.cardTitle}>Notification preferences</Text>
            <Pressable accessibilityRole="button" style={styles.quick} onPress={onClose}>
              <Text style={styles.quickText}>Done</Text>
            </Pressable>
          </View>
        }
      >
        <View style={styles.between}>
          <Text style={styles.personText}>Quiet hours</Text>
          <Switch
            accessibilityLabel="Quiet hours"
            value={isQuiet}
            disabled={frozen}
            trackColor={{ true: colors.accentDashboard }}
            onValueChange={(messageQuietHoursEnabled) => save({ messageQuietHoursEnabled })}
          />
        </View>
        {isQuiet ? (
          <>
            {time('start', 'Start', start)}
            {open === 'start' ? <TimePicker time={start} onPick={(messageQuietHoursStart) => save({ messageQuietHoursStart })} /> : null}
            {time('end', 'End', end)}
            {open === 'end' ? <TimePicker time={end} onPick={(messageQuietHoursEnd) => save({ messageQuietHoursEnd })} /> : null}
          </>
        ) : null}

        <Text style={styles.meta}>Delivery</Text>
        <View style={styles.wrap}>
          {choice('Immediate', mode === 'immediate', () => save({ messageDigestMode: 'immediate' }))}
          {choice('Digest', mode === 'digest', () => save({ messageDigestMode: 'digest' }))}
        </View>
        {mode === 'digest' ? (
          <>
            <Text style={styles.meta}>Digest every</Text>
            <View style={styles.wrap}>
              {[...new Set([...EVERY_MINUTES, every])].sort((left, right) => left - right).map((minutes) => choice(`${minutes} minutes`, minutes === every, () => save({ messageDigestWindowMinutes: minutes })))}
            </View>
          </>
        ) : null}
      </ModalSheet>
    </Modal>
  );
}
