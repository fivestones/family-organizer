import React, { useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { updateFamilyMember } from '../../lib/data';
import { TimePicker } from '../calendar/TimePicker';
import { useSession } from '../session';
import { attempt } from './attempt';
import { useLook } from './look';
import { Sheet } from './sheets';

const EVERY_MINUTES = [15, 30, 60, 120];

const timeName = (time) => {
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
};

/** How someone wants to hear of messages. It is theirs, on every device they log in to. */
export function NotifySheet({ onClose }) {
  const { c, styles } = useLook();
  const { frozen, member } = useSession();
  // Which of the two times is being chosen.
  const [open, setOpen] = useState(null);
  const save = (changes) => void attempt('Unable to save notification preferences', () => updateFamilyMember(member.id, changes));

  const isQuiet = Boolean(member.messageQuietHoursEnabled);
  const [start, end] = [member.messageQuietHoursStart || '22:00', member.messageQuietHoursEnd || '07:00'].map((time) => time.slice(0, 5));
  const mode = member.messageDigestMode || 'immediate';
  const every = member.messageDigestWindowMinutes ?? 30;

  const choice = (label, isOn, onPress, name = label) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: isOn, disabled: frozen }} disabled={frozen} style={[styles.chip, isOn && styles.chipOn]} onPress={onPress}>
      <Text style={[styles.chipText, isOn && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
  const time = (key, label, value) => (
    <View style={styles.between}>
      <Text style={styles.personName}>{label}</Text>
      {choice(timeName(value), open === key, () => setOpen(open === key ? null : key), `${label}: ${timeName(value)}`)}
    </View>
  );

  return (
    <Sheet title="Notifications" testID="notify-sheet" onClose={onClose}>
      <View style={styles.between}>
        <Text style={styles.personName}>Quiet hours</Text>
        <Switch
          accessibilityLabel="Quiet hours"
          value={isQuiet}
          disabled={frozen}
          trackColor={{ true: c.own }}
          onValueChange={(messageQuietHoursEnabled) => save({ messageQuietHoursEnabled })}
        />
      </View>
      {isQuiet ? (
        <>
          <Text style={styles.soft}>Messages wait until they end, except urgent ones.</Text>
          {time('start', 'Start', start)}
          {open === 'start' ? <TimePicker time={start} onPick={(messageQuietHoursStart) => save({ messageQuietHoursStart })} /> : null}
          {time('end', 'End', end)}
          {open === 'end' ? <TimePicker time={end} onPick={(messageQuietHoursEnd) => save({ messageQuietHoursEnd })} /> : null}
        </>
      ) : null}

      <Text style={styles.soft}>Delivery</Text>
      <View style={styles.wrap}>
        {choice('Immediate', mode === 'immediate', () => save({ messageDigestMode: 'immediate' }))}
        {choice('Digest', mode === 'digest', () => save({ messageDigestMode: 'digest' }))}
      </View>
      {mode === 'digest' ? (
        <>
          <Text style={styles.soft}>Digest every</Text>
          <View style={styles.wrap}>
            {[...new Set([...EVERY_MINUTES, every])].sort((left, right) => left - right).map((minutes) => choice(`${minutes} minutes`, minutes === every, () => save({ messageDigestWindowMinutes: minutes })))}
          </View>
        </>
      ) : null}
    </Sheet>
  );
}
