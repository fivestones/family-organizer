import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { getDayBoundaryMinute } from '@family-organizer/shared-core';
import { membersOnLogin, useSetting, useUnitDefinitions } from '../lib/data';
import { useAppTheme } from '../theme/ThemeProvider';
import { useDeviceSession } from '../providers/DeviceSessionProvider';
import { getServerUrl } from '../lib/server-url';
import { memberName } from './names';
import { useSession } from './session';
import { ANY_WAY_UP, useWayUp } from './turning';

/** The names to log in from, and what a household has set up. */
export function Household({ onClose }) {
  const { manager, principal, family: members } = useSession();
  const active = principal.familyMemberId;
  const { data: schedule } = useSetting('householdSchedule');
  const { data: zone } = useSetting('householdTimeZone');
  const { colors } = useAppTheme();
  const { isWide } = useWayUp();
  const { clearDeviceSession } = useDeviceSession();
  const [selected, select] = useState(null);
  const [pin, setPin] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { data: units } = useUnitDefinitions();
  const { data: currencies } = useSetting('enabledCurrencies');
  const minute = getDayBoundaryMinute(schedule);
  const boundary = String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
  const title = [styles.title, { color: colors.ink }];
  const label = [styles.name, { color: colors.ink }];
  const detail = { color: colors.inkMuted, lineHeight: 20 };

  async function change(person) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (person) await manager.signIn({ familyMemberId: person.id, pin, remember });
      else await manager.signOut();
      onClose();
    } catch (e) {
      setPin('');
      setError(e.code ? e.message : 'Could not switch people. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible presentationStyle="pageSheet" animationType="slide" onRequestClose={onClose} supportedOrientations={isWide ? ANY_WAY_UP : undefined}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={styles.row}>
            <Text style={[title, styles.flex]}>{selected ? memberName(members, selected.id) : 'Household'}</Text>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => {
              if (!selected) return onClose();
              select(null);
              setPin('');
              setError('');
            }} style={styles.action}>
              <Text style={label}>{selected ? 'Back' : 'Done'}</Text>
            </Pressable>
          </View>
          {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text> : null}
          {selected ? <>
            {selected.hasPin && <TextInput
              autoFocus secureTextEntry textContentType="oneTimeCode" keyboardType="number-pad" accessibilityLabel="PIN" testID="sync-pin"
              placeholder="Enter PIN" placeholderTextColor={colors.inkMuted} value={pin}
              onChangeText={setPin} style={[styles.card, label, { backgroundColor: colors.panel }]}
            />}
            <View style={styles.row}>
              <View style={styles.flex}>
                <Text style={label}>Remember me on this device</Text>
                <Text style={detail}>Leave this off on a shared device to be logged out after 15 minutes of inactivity.</Text>
              </View>
              <Switch accessibilityLabel="Remember me" value={remember} onValueChange={setRemember} />
            </View>
            <Pressable accessibilityRole="button" testID="sync-unlock" disabled={busy || (selected.hasPin && !pin)}
              onPress={() => change(selected)} style={[styles.card, { alignItems: 'center', backgroundColor: colors.canvas }]}>
              <Text style={[styles.name, { color: colors.canvasText }]}>{busy ? 'Logging in…' : 'Log in'}</Text>
            </Pressable>
          </> : <>
            <Text style={detail}>{active ? 'Switch profiles' : 'Choose your name to log in.'}</Text>
            {membersOnLogin(members).map(person => (
              <Pressable key={person.id} testID={'sync-member-' + person.id} accessibilityRole="button"
                disabled={busy || person.id === active} onPress={() => {
                  setError('');
                  setRemember(manager.getSnapshot().restsOn?.familyMemberId === person.id);
                  select(person);
                }} style={[styles.row, styles.card, { backgroundColor: colors.panel }]}>
                <View style={[styles.dot, { backgroundColor: person.color || colors.accentChores }]} />
                <Text style={[label, styles.flex]}>{memberName(members, person.id)}</Text>
                <Text style={detail}>{person.id === active ? 'Logged in' : person.hasPin ? 'PIN required  ›' : 'Log in  ›'}</Text>
              </Pressable>
            ))}
            {active && <Pressable accessibilityRole="button" testID="sync-signout" onPress={() => change(null)} disabled={busy} style={styles.action}>
              <Text style={[styles.name, { color: colors.danger }]}>Log out</Text>
            </Pressable>}
            <Text style={[label, { marginTop: 14 }]}>Family day</Text>
            <Text style={detail}>{boundary} · {zone || 'Device time zone'}</Text>
            <Text style={label}>Currencies and units</Text>
            <Text style={detail}>{currencies.join(' · ')}</Text>
            {units.map(unit => <Text key={unit.id} style={detail}>{unit.name} ({unit.code}) {unit.symbol}</Text>)}
            <Text style={label}>Family server</Text>
            <Text style={detail}>{getServerUrl()}</Text>
            {!active && <Pressable accessibilityRole="button" onPress={() => clearDeviceSession()} style={styles.action}>
              <Text style={label}>Change server</Text>
            </Pressable>}
          </>}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: { padding: 24, gap: 12, width: '100%', maxWidth: 620, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  action: { minHeight: 44, justifyContent: 'center' },
  flex: { flex: 1 },
  title: { fontSize: 26, fontWeight: '800' },
  name: { fontSize: 17, fontWeight: '700' },
  card: { padding: 16, borderRadius: 16 },
  dot: { width: 12, height: 12, borderRadius: 6 },
});
